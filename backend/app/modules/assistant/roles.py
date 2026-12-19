"""Роли участников (работник / работодатель) при нескольких обезличенных ФИО.

Вопрос «[ФИО_1] спорит с [ФИО_2]» не говорит, кто работник, а кто работодатель.
Отвечающая модель иногда назначает роли сама, а проверяющая её не поправляет.
Здесь — детерминированная защита без LLM: берём роли, которые пользователь
назвал явно рядом с метками, и находим в ответе роли, которых он не называл.
Неуверенно — значит роли нет; условные формулировки («если [ФИО_1] — работник»)
нарушением не считаются.
"""

import re

from app.modules.ai.providers.base import Message

EMPLOYEE, EMPLOYER = "employee", "employer"
TITLE = {EMPLOYEE: "работник", EMPLOYER: "работодатель"}
_AS = {EMPLOYEE: "работником", EMPLOYER: "работодателем"}

_LABEL = r"\[ФИО_\d+\]"
_LABELS = re.compile(_LABEL)
_EMPLOYEE = r"(?:работник|сотрудник|подчинённ|подчиненн)\w*"
_EMPLOYER = r"(?:работодател|директор|руководител|начальник|начальниц|управляющ|заведующ)\w*"
_ROLE = rf"(?:(?P<employee>{_EMPLOYEE})|(?P<employer>{_EMPLOYER}))"
# связка между меткой и ролью: тире, двоеточие, скобка, «является», «как» и т. п.
_LINK = (
    r"(?:[—–:(,-]|является|являются|это|как|в\s+качестве|считается|"
    r"выступает(?:\s+(?:как|в\s+качестве))?|был[аи]?|будет)"
)
# роль, а за ней метка: «работодатель [ФИО_2]», «мой работодатель — [ФИО_2]»
_ROLE_LABEL = re.compile(rf"\b{_ROLE}\s*(?:[—–:(-]\s*)?(?P<label>{_LABEL})", re.IGNORECASE)
# метка, а за ней роль: «[ФИО_1] — работник»; роль, за которой снова метка,
# сюда не берём («[ФИО_1] работодатель [ФИО_2]» двусмысленно)
_LABEL_ROLE = re.compile(
    rf"(?P<label>{_LABEL})\)?,?\s*{_LINK}\s*(?:мой\s+|наш\s+|его\s+|её\s+|их\s+)?\b{_ROLE}\b"
    rf"(?!\s*[—–:-]?\s*{_LABEL})",
    re.IGNORECASE,
)
# «[ФИО_1] работает у [ФИО_2]»
_WORKS_FOR = re.compile(
    rf"(?P<employee>{_LABEL})\s+(?:работает|трудится|устроен\w*)\s+(?:у|в|на)\s+"
    rf"(?:(?:организации|компании|фирме|ИП)\s+)?(?P<employer>{_LABEL})",
    re.IGNORECASE,
)
# «я, [ФИО_1], работаю …»
_I_WORK = re.compile(
    rf"\bя\b,?\s*(?P<label>{_LABEL}),?\s*(?:работаю|тружусь)"
    rf"(?:\s+(?:у|в)\s+(?:(?:организации|компании|фирме|ИП)\s+)?(?P<employer>{_LABEL}))?",
    re.IGNORECASE,
)
# условие действует на свою часть предложения, а не на всё предложение
_IF = re.compile(
    r"\b(?:если|предполож\w*|допустим|допуская|при\s+условии|либо|или\s+наоборот)\b",
    re.IGNORECASE,
)
# вопрос о ролях или признание, что они неизвестны, — не назначение
_UNKNOWN = re.compile(
    r"\b(?:неизвестно|неясно|непонятно|уточните|не\s+указан\w*|кто\s+из)\b", re.IGNORECASE
)
_CLAUSES = re.compile(r"[.!?;\n]+")
# разметка ответа («**Работник:** [ФИО_1]») не должна прятать роль
_MARKUP = re.compile(r"[*_`#]+(?!\d)")


_GIVES_AS_EMPLOYER = re.compile(
    rf"(?P<employer>{_LABEL})\s+(?:[\w-]+\s+)*?(?:выдать|предоставить|дать)\s+"
    rf"(?P<employee>{_LABEL})[^.!?\n]*?(?:как|в\s+качестве)\s+(?:его|её|их)\s+{_EMPLOYER}",
    re.IGNORECASE,
)


def labels(text: str) -> list[str]:
    """Метки участников в порядке первого появления."""
    return list(dict.fromkeys(_LABELS.findall(text)))


def _matches(clause: str) -> list[tuple[int, str, str]]:
    found: list[tuple[int, str, str]] = []
    for pattern in (_ROLE_LABEL, _LABEL_ROLE):
        for m in pattern.finditer(clause):
            found.append((m.start(), m["label"], EMPLOYEE if m["employee"] else EMPLOYER))
    for m in _WORKS_FOR.finditer(clause):
        found.append((m.start(), m["employee"], EMPLOYEE))
        found.append((m.start(), m["employer"], EMPLOYER))
    for m in _I_WORK.finditer(clause):
        found.append((m.start(), m["label"], EMPLOYEE))
        if m["employer"]:
            found.append((m.start(), m["employer"], EMPLOYER))
    for m in _GIVES_AS_EMPLOYER.finditer(clause):
        found.append((m.start(), m["employer"], EMPLOYER))
        found.append((m.start(), m["employee"], EMPLOYEE))
    return sorted(found)


def _is_conditional(clause: str, at: int) -> bool:
    """Стоит ли роль под «если». Продолжение «…, а [ФИО_2] — …» тоже под условием."""
    for m in _IF.finditer(clause):
        if m.start() > at:
            continue
        between = clause[m.end() : at]
        # «если срок прошёл, работник [ФИО_1]…»: условие кончилось, роль уже утверждается
        if all(re.match(r"\s*(?:а|и|или)\b", part) for part in between.split(",")[1:]):
            return True
    return False


def _found(text: str) -> tuple[list[tuple[str, str]], set[tuple[str, str]]]:
    """Роли, которые текст утверждает, и роли, названные только как предположение."""
    asserted: list[tuple[str, str]] = []
    assumed: set[tuple[str, str]] = set()
    for clause in _CLAUSES.split(_MARKUP.sub("", text)):
        if _UNKNOWN.search(clause):
            continue
        local: set[tuple[str, str]] = set()
        for at, label, role in _matches(clause):
            if _is_conditional(clause, at):
                local.add((label, role))
            # «если [ФИО_1] — работник, то работник [ФИО_1]…» остаётся предположением
            elif (label, role) not in local:
                asserted.append((label, role))
        assumed |= local
    return asserted, assumed


def confirmed_roles(question: str, history: list[Message] | None = None) -> dict[str, str]:
    """Роли, названные пользователем: в истории и в вопросе (реплики помощника не берём).

    Более позднее уточнение заменяет раннее. Если в одной реплике метке
    приписаны обе роли — это неуверенно, роли нет.
    """
    texts = [m["content"] for m in history or [] if m["role"] == "user"] + [question]
    roles: dict[str, str] = {}
    for text in texts:
        said: dict[str, set[str]] = {}
        for label, role in _found(text)[0]:
            said.setdefault(label, set()).add(role)
        for label, found in said.items():
            if len(found) == 1:
                roles[label] = next(iter(found))
            else:
                roles.pop(label, None)
    return roles


def unconfirmed(
    answer: str, question: str, history: list[Message] | None = None
) -> list[tuple[str, str]]:
    """Роли меткам из ответа, которых пользователь не называл (или назвал иначе).

    Проверка нужна, только если в вопросе и репликах пользователя есть две и более метки.
    """
    user_text = "\n".join([m["content"] for m in history or [] if m["role"] == "user"] + [question])
    if len(labels(user_text)) < 2:
        return []
    known = confirmed_roles(question, history)
    result: list[tuple[str, str]] = []
    asserted, assumed = _found(answer)
    for label, role in asserted:
        # ответ разобрал обе ветви («если работник… если работодатель…») — роль не назначена
        both = {(label, EMPLOYEE), (label, EMPLOYER)} <= assumed
        if known.get(label) != role and not both and (label, role) not in result:
            result.append((label, role))
    return result


def describe(violations: list[tuple[str, str]]) -> list[str]:
    """Нарушения в виде строк с метками, без исходных данных."""
    return [f"{label} назван {_AS[role]}" for label, role in violations]


def correction(violations: list[tuple[str, str]], question: str, history: list[Message]) -> str:
    """Просьба исправить ответ: роли в вопросе не названы, описать обе ветви."""
    problems = "\n".join(f"- {line}" for line in describe(violations))
    user_text = "\n".join([m["content"] for m in history if m["role"] == "user"] + [question])
    names = labels(user_text)
    pair = " и ".join(names[:2])
    return (
        "Автоматическая проверка нашла в ответе роли, которые пользователь не называл:\n"
        f"{problems}\n"
        "Пользователь не сказал, кто из участников работник, а кто работодатель. "
        "Не назначай роли сам. Перепиши ответ и опиши обе ветви: сначала «если "
        f"{names[0]} — работник, а {names[1] if len(names) > 1 else 'другой участник'} — "
        "работодатель», затем наоборот"
        f" (участники: {pair}). В конце попроси пользователя уточнить, кто есть кто."
    )


WARNING = (
    "Внимание: в вопросе не указано, кто из участников работник, а кто работодатель, "
    "но в ответе роли назначены ({details}). Уточните, кто есть кто, — от этого "
    "зависит вывод."
)


def warning(violations: list[tuple[str, str]]) -> str:
    return WARNING.format(details="; ".join(describe(violations)))
