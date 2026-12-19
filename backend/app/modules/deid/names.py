"""Поиск ФИО по морфологическому словарю (pymorphy3, словари OpenCorpora).

Словарь помечает имена (Name), фамилии (Surn) и отчества (Patr) и даёт вероятность
каждого разбора. Отсюда правила:
- цепочка слов с заглавной буквы, где есть имя или отчество, — ФИО («Зайцев Иван Петрович»);
- фамилия рядом с инициалами — ФИО («Иванов И. И.», «И.И. Иванов»);
- одиночное слово — только если словарь уверен, что это имя или фамилия; в начале
  предложения порог выше: «Вера» и «Надежда» там скорее обычные слова.
"""

import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache

import pymorphy3

from app.modules.deid.entities import DICTIONARY, PERSON, Entity

_WORD = re.compile(r"[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?")
_INITIALS = re.compile(r"[А-ЯЁ]\.\s?(?:[А-ЯЁ]\.)?")
_PERSON_TAGS = ("Name", "Surn", "Patr")
# слова, которые словарь иногда принимает за имена, а в обращениях юристам — обычные
_NOT_NAMES = frozenset(
    {"Роса", "Мир", "Закон", "Суд", "Кодекс", "Работодатель", "Работник", "Директор", "Слава"}
)
SINGLE_WORD_SCORE = 0.5
SENTENCE_START_SCORE = 0.9


@lru_cache(maxsize=1)
def morph() -> pymorphy3.MorphAnalyzer:
    return pymorphy3.MorphAnalyzer()


@dataclass
class _Token:
    start: int
    end: int
    text: str
    person: float  # суммарная вероятность разборов «имя/фамилия/отчество»
    patronymic: bool
    first_name: float


def _token(m: re.Match[str]) -> _Token:
    word = m.group(0)
    parses = morph().parse(word.split("-")[0])
    person = sum(p.score for p in parses if any(t in p.tag for t in _PERSON_TAGS))
    first_name = sum(p.score for p in parses if "Name" in p.tag)
    patronymic = any("Patr" in p.tag for p in parses)
    if word in _NOT_NAMES:
        person = first_name = 0.0
    return _Token(m.start(), m.end(), word, person, patronymic, first_name)


def _sentence_start(text: str, pos: int) -> bool:
    before = text[:pos].rstrip(" «\"'(—-")
    return not before or before[-1] in ".!?\n:"


def find(text: str) -> list[Entity]:
    tokens = [_token(m) for m in _WORD.finditer(text)]
    found: list[Entity] = []
    used: set[int] = set()

    # цепочки соседних слов с заглавной буквы
    i = 0
    while i < len(tokens):
        j = i
        while j + 1 < len(tokens) and text[tokens[j].end : tokens[j + 1].start].strip() == "":
            j += 1
        chain = tokens[i : j + 1]
        # Заглавное слово должности перед ФИО не должно разбивать имя на три
        # независимых сущности: рассматриваем непрерывные словарные подпоследовательности.
        run_start = 0
        for offset in range(len(chain) + 1):
            if offset < len(chain) and chain[offset].person > 0:
                continue
            run = chain[run_start:offset]
            anchor = any(t.patronymic or t.first_name >= SINGLE_WORD_SCORE for t in run)
            if len(run) >= 2 and anchor:
                found.append(Entity(run[0].start, run[-1].end, PERSON, DICTIONARY))
                used.update(range(i + run_start, i + offset))
            run_start = offset + 1
        i = j + 1

    # фамилия с инициалами до или после
    for idx, tok in enumerate(tokens):
        if idx in used or tok.text in _NOT_NAMES:
            continue
        after = _INITIALS.match(text, tok.end + 1) if text[tok.end : tok.end + 1] == " " else None
        before = None
        for m in _INITIALS.finditer(text, max(0, tok.start - 6), tok.start):
            if text[m.end() : tok.start].strip() == "":
                before = m
        # два инициала — надёжный признак; один — только при слове-фамилии по словарю
        if after and (after.group(0).count(".") == 2 or tok.person > 0):
            found.append(Entity(tok.start, after.end(), PERSON, DICTIONARY))
            used.add(idx)
        elif before and tok.person > 0:
            found.append(Entity(before.start(), tok.end, PERSON, DICTIONARY))
            used.add(idx)

    # одиночные слова
    for idx, tok in enumerate(tokens):
        if idx in used:
            continue
        threshold = SENTENCE_START_SCORE if _sentence_start(text, tok.start) else SINGLE_WORD_SCORE
        known_variant = tok.first_name >= 0.1 and any(
            "Name" in p.tag and any(p.normal_form in family for family in _NAME_FAMILIES)
            for p in morph().parse(tok.text)
        )
        if tok.person >= threshold or known_variant:
            found.append(Entity(tok.start, tok.end, PERSON, DICTIONARY))
    return found + _lowercase_with_patronymic(text) + _context_names(text)


# Строчные имена распознаём по явному представлению/роли, а не глобальным
# снижением порогов: «вера и надежда» по-прежнему могут быть обычными словами.
_CONTEXT_NAME = re.compile(
    r"\b(?:(?:(?:меня|его|е[её])\s+зовут|по\s+имени|я)|"
    r"(?:работник(?:а|у|ом|е)?|работниц(?:а|ы|е|у|ей)|"
    r"сотрудник(?:а|у|ом|е)?|сотрудниц(?:а|ы|е|у|ей)|"
    r"начальник(?:а|у|ом|е)?|директор(?:а|у|ом|е)?|коллег(?:а|и|е|у|ой)))"
    r"[ \t]+(?P<name>[а-яё]+(?:-[а-яё]+)*)\b",
    re.IGNORECASE,
)
_EXPLICIT_ALIAS = re.compile(
    r"\b(?:по\s+прозвищу|под\s+псевдонимом|псевдоним)"
    r"[ \t]+[«\"]?(?P<name>[^\W\d_]+(?:-[^\W\d_]+)*)\b",
    re.IGNORECASE,
)


def _context_names(text: str) -> list[Entity]:
    found = []
    for match in _CONTEXT_NAME.finditer(text):
        word = match.group("name")
        if any("Name" in p.tag for p in morph().parse(word)):
            start, end = match.span("name")
            surname = re.match(r"[ \t]+(?P<word>[а-яё]+(?:-[а-яё]+)*)\b", text[end:], re.I)
            if (
                surname
                and sum(p.score for p in morph().parse(surname.group("word")) if "Surn" in p.tag)
                >= SINGLE_WORD_SCORE
            ):
                end += surname.end()
            found.append(Entity(start, end, PERSON, DICTIONARY))
    for match in _EXPLICIT_ALIAS.finditer(text):
        found.append(Entity(*match.span("name"), PERSON, "explicit_alias"))
    return found


# Это только предложения для подтверждения, не таблица тождества людей.
# «Саша» может означать Александра, Александру либо другого человека.
_NAME_FAMILIES = (
    {"александр", "александра", "саша", "шура", "шурик"},
    {"алексей", "алёша", "алеша", "лёша", "леша"},
    {"дмитрий", "дима"},
    {"павел", "паша"},
    {"михаил", "миша"},
    {"сергей", "серёжа", "сережа"},
    {"евгений", "евгения", "женя"},
    {"вячеслав", "владислав", "слава"},
    {"анна", "аня"},
    {"мария", "маша"},
    {"екатерина", "катя"},
    {"елена", "лена"},
    {"наталья", "наталия", "наташа"},
    {"татьяна", "таня"},
    {"валентин", "валентина", "валя"},
)


def possible_variant(left: str, right: str) -> bool:
    """Совместимые сокращения/формы; никогда не подтверждает личность."""
    a, b = set(left.split()), set(right.split())
    if a <= b or b <= a:
        return True
    for abbreviated, full in ((left.split(), right.split()), (right.split(), left.split())):
        initials = Counter(word for word in abbreviated if len(word) == 1)
        words = {word for word in abbreviated if len(word) > 1}
        if initials and words and words <= set(full):
            remaining = Counter(word[0] for word in full if word not in words)
            if initials <= remaining:
                return True
    if min(len(a), len(b)) != 1:
        return False
    short, long = (a, b) if len(a) == 1 else (b, a)
    return any(short <= family and bool(long & family) for family in _NAME_FAMILIES)


_REFERENCES = frozenset(
    [
        "я",
        "меня",
        "мне",
        "мной",
        "мною",
        "мы",
        "нас",
        "нам",
        "нами",
        "ты",
        "тебя",
        "тебе",
        "тобой",
        "тобою",
        "вы",
        "вас",
        "вам",
        "вами",
        "он",
        "она",
        "оно",
        "они",
        "его",
        "её",
        "ее",
        "ему",
        "ей",
        "им",
        "их",
        "ним",
        "нему",
        "ней",
        "нею",
        "него",
        "неё",
        "нее",
        "них",
        "себя",
        "себе",
        "собой",
        "собою",
    ]
)


def is_reference(value: str) -> bool:
    return value.casefold() in _REFERENCES


_ANY_WORD = re.compile(r"[а-яё]+(?:-[а-яё]+)?")
PATRONYMIC_SCORE = 0.5


def _lowercase_with_patronymic(text: str) -> list[Entity]:
    """ФИО строчными буквами — так их выдаёт распознавание речи («смирнова анна юрьевна»).

    Отчество — надёжный признак, регистр словарю не важен; к нему присоединяем
    соседние слова, которые словарь считает именем или фамилией.
    """
    words = list(_ANY_WORD.finditer(text))

    def adjacent(a: re.Match, b: re.Match) -> bool:
        return text[a.end() : b.start()].strip() == ""

    def person_score(word: str) -> float:
        parses = morph().parse(word)
        return sum(p.score for p in parses if any(t in p.tag for t in _PERSON_TAGS))

    found = []
    for i, m in enumerate(words):
        parses = morph().parse(m.group(0))
        if sum(p.score for p in parses if "Patr" in p.tag) < PATRONYMIC_SCORE:
            continue
        start, end = i, i
        while start > 0 and i - start < 2 and adjacent(words[start - 1], words[start]):
            if person_score(words[start - 1].group(0)) < 0.3:
                break
            start -= 1
        if end + 1 < len(words) and adjacent(words[end], words[end + 1]):
            nxt = morph().parse(words[end + 1].group(0))
            if sum(p.score for p in nxt if "Surn" in p.tag) >= 0.3:
                end += 1
        if start < i or end > i:  # одно отчество без имени — ещё не ФИО
            found.append(Entity(words[start].start(), words[end].end(), PERSON, DICTIONARY))
    return found
