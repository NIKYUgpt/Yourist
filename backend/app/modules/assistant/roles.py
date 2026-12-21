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
_ROLE_LABEL = re.compile(
    rf"(?<!\bне\s)\b{_ROLE}\s*(?:[—–:(-]\s*)?(?P<label>{_LABEL})", re.IGNORECASE
)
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
    r"\b(?:неизвестно|неясно|непонятно|уточните|не\s+указан\w*|кто\s+(?:именно\s+)?из|"
    r"не\s+(?:видно|ясно|понятно|известно|установлено)|"
    r"кем\s+(?:именно\s+)?(?:является|являются|приходится|выступает))\b",
    re.IGNORECASE,
)
_CLAUSES = re.compile(r"[.!?;\n]+")
# разметка ответа («**Работник:** [ФИО_1]») не должна прятать роль
_MARKUP = re.compile(r"[*_`#]+(?!\d)")


# «[ФИО_1] подчинён [ФИО_2]»
_SUBORDINATE = re.compile(
    rf"(?P<employee>{_LABEL})\s+(?:подчин[её]н[аы]?|подчиняется)\s+(?P<employer>{_LABEL})",
    re.IGNORECASE,
)
# «[ФИО_2] является руководителем [ФИО_1]»: роль у первого, у второго — обратная
_ROLE_OF = re.compile(
    rf"(?P<label>{_LABEL})\s*(?:[—–-]|является|это|выступает|был[аи]?|будет)\s*"
    rf"\b{_ROLE}\s+(?P<other>{_LABEL})",
    re.IGNORECASE,
)
# «[ФИО_2] обязан выдать [ФИО_1] копии как его работодатель»: роль у того, кто даёт;
# «[ФИО_1] обязан дать [ФИО_2] объяснения как его работодателю»: у того, кому дают
_GIVES_AS = re.compile(
    rf"(?P<giver>{_LABEL})\s+(?:[\w-]+\s+){{0,4}}?"
    r"(?:выда(?:ть|ёт|ет|ст|л[аи]?)|да(?:ть|ёт|ет|ст|л[аи]?)|переда(?:ть|ёт|ет|ст|л[аи]?)|"
    r"предостав(?:ить|ит|ил[аи]?|ляет)|направ(?:ить|ит|ил[аи]?|ляет)|вруч(?:ить|ит|ил[аи]?|ает))\s+"
    rf"(?:[\w-]+\s+){{0,6}}?(?P<receiver>{_LABEL})[^\[\]]*?"
    r"\b(?<!так\s)(?<!тогда\s)(?<!время\s)(?:как|в\s+качестве)\s+"
    rf"(?:(?:его|её|их|сво\w+)\s+)?\b{_ROLE}\b",
    re.IGNORECASE,
)
# «[ФИО_1] не является (непосредственным) руководителем [ФИО_2]»: отрицание связи
# ролей не назначает ни одному из двоих, простые шаблоны внутри него не берём
_NEGATED = re.compile(
    rf"{_LABEL}\s+(?:[\w-]+\s+){{0,2}}?не\s+"
    r"(?:является|являлся|являлась|был[аи]?|будет|считается|выступает|работает|подчин\w*)\b"
    rf"[^\[\]]{{0,60}}?{_LABEL}",
    re.IGNORECASE,
)
_TO_WHOM = re.compile(r"(?:ю|у|ице)$", re.IGNORECASE)
_OTHER = {EMPLOYEE: EMPLOYER, EMPLOYER: EMPLOYEE}


def labels(text: str) -> list[str]:
    """Метки участников в порядке первого появления."""
    return list(dict.fromkeys(_LABELS.findall(text)))


def _matches(clause: str) -> list[tuple[int, str, str]]:
    found: list[tuple[int, str, str]] = []
    # в этих фразах видно обоих участников, простые шаблоны внутри них путают стороны
    pairs: list[tuple[int, int]] = [m.span() for m in _NEGATED.finditer(clause)]
    for m in _ROLE_OF.finditer(clause):
        role = EMPLOYEE if m["employee"] else EMPLOYER
        found += [(m.start(), m["label"], role), (m.start(), m["other"], _OTHER[role])]
        pairs.append(m.span())
    for m in _GIVES_AS.finditer(clause):
        role = EMPLOYEE if m["employee"] else EMPLOYER
        if not _TO_WHOM.search(m["employee"] or m["employer"]):
            holder, other = m["giver"], m["receiver"]
        else:
            holder, other = m["receiver"], m["giver"]
        found += [(m.start(), holder, role), (m.start(), other, _OTHER[role])]
        pairs.append((m.start("receiver"), m.end()))
    for pattern in (_ROLE_LABEL, _LABEL_ROLE):
        for m in pattern.finditer(clause):
            if not any(start <= m.start() and m.end() <= end for start, end in pairs):
                found.append((m.start(), m["label"], EMPLOYEE if m["employee"] else EMPLOYER))
    for pattern in (_WORKS_FOR, _SUBORDINATE):
        for m in pattern.finditer(clause):
            found.append((m.start(), m["employee"], EMPLOYEE))
            found.append((m.start(), m["employer"], EMPLOYER))
    for m in _I_WORK.finditer(clause):
        found.append((m.start(), m["label"], EMPLOYEE))
        if m["employer"]:
            found.append((m.start(), m["employer"], EMPLOYER))
    return sorted(found)


def _is_conditional(clause: str, at: int) -> bool:
    """Стоит ли роль под «если». Продолжение «…, а [ФИО_2] — …» тоже под условием."""
    for m in _IF.finditer(clause):
        if m.start() > at:
            continue
        # «при условии, что …», «допустим, …»: запятая сразу после слова условие не кончает
        between = re.sub(r"^\s*,(?:\s*что\b)?", "", clause[m.end() : at])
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
            # «если [ФИО_1] — работник, то работник [ФИО_1]…» остаётся предположением,
            # как и «…, то [ФИО_2] отвечает как его работодатель»
            elif (label, role) not in local and not any(
                other != label and assumed_role == _OTHER[role] for other, assumed_role in local
            ):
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
