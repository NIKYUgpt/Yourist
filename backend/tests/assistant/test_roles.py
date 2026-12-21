import pytest
from sqlalchemy import select

from app.modules.assistant import roles
from app.modules.assistant.models import Answer
from tests.assistant import test_pipeline as base
from tests.assistant.test_pipeline import (
    API,
    SUPPORTED,
    answer_calls,
    is_deid,
    is_verify,
    source_number,
)

# фикстуры соседнего модуля подключаем под теми же именами
ollama = base.ollama
user = base.user

E, R = roles.EMPLOYEE, roles.EMPLOYER
TEXT = "[ФИО_1] спорит с [ФИО_2], как запросить документы?"


# --- извлечение ролей из реплик пользователя ---


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Работодатель [ФИО_2] не выдаёт документы", {"[ФИО_2]": R}),
        ("Мой работодатель — [ФИО_2], а я работник [ФИО_1]", {"[ФИО_2]": R, "[ФИО_1]": E}),
        ("[ФИО_1] — работник, [ФИО_2] — директор", {"[ФИО_1]": E, "[ФИО_2]": R}),
        ("[ФИО_1] работает у [ФИО_2]", {"[ФИО_1]": E, "[ФИО_2]": R}),
        ("Я, [ФИО_1], работаю у ИП [ФИО_2]", {"[ФИО_1]": E, "[ФИО_2]": R}),
        ("Начальник [ФИО_2] уволил сотрудника [ФИО_1]", {"[ФИО_2]": R, "[ФИО_1]": E}),
        (TEXT, {}),
        ("[ФИО_1] работодатель [ФИО_2]", {"[ФИО_2]": R}),  # порядок двусмысленный
        ("Если [ФИО_1] — работник, что делать?", {}),  # условно
        ("Права работника при споре с [ФИО_1]", {}),  # роль без метки рядом
    ],
)
def test_confirmed_roles(text, expected):
    assert roles.confirmed_roles(text) == expected


def test_later_user_clarification_wins():
    history = [
        {"role": "user", "content": "[ФИО_1] — работник, [ФИО_2] — работодатель"},
        {"role": "assistant", "content": "Ответ"},
    ]
    assert roles.confirmed_roles("Нет, [ФИО_1] — работодатель", history) == {
        "[ФИО_1]": R,
        "[ФИО_2]": R,
    }


def test_contradiction_in_one_message_means_no_role():
    assert roles.confirmed_roles("[ФИО_1] — работник, [ФИО_1] — работодатель") == {}


def test_assistant_roles_in_history_do_not_count():
    history = [
        {"role": "user", "content": TEXT},
        {"role": "assistant", "content": "[ФИО_1] — работник, [ФИО_2] — работодатель."},
    ]
    assert roles.confirmed_roles("А если запросить письменно?", history) == {}
    assert roles.unconfirmed("[ФИО_1] — работник.", TEXT, history) == [("[ФИО_1]", E)]


# --- роли в ответе модели ---


def test_unconfirmed_roles_in_answer():
    answer = "[ФИО_1] как работник вправе запросить копии. [ФИО_2] является работодателем."
    assert roles.unconfirmed(answer, TEXT) == [("[ФИО_1]", E), ("[ФИО_2]", R)]


def test_confirmed_roles_are_not_violations():
    question = "[ФИО_1] — работник, спорит с [ФИО_2]. Как запросить документы?"
    answer = "[ФИО_1] — работник и вправе запросить копии. [ФИО_2] является работодателем."
    # работник подтверждён, работодатель — нет
    assert roles.unconfirmed(answer, question) == [("[ФИО_2]", R)]
    full = "[ФИО_1] — работник, [ФИО_2] — работодатель. Как запросить документы?"
    assert roles.unconfirmed(answer, full) == []


def test_conditional_wording_is_not_a_violation():
    answer = (
        "Роли не указаны. Если [ФИО_1] является работником, он вправе запросить копии.\n"
        "Если же [ФИО_2] — работодатель, то выдать их должен он; либо наоборот."
    )
    assert roles.unconfirmed(answer, TEXT) == []


def test_norm_roles_without_labels_are_ignored():
    answer = "Работодатель обязан выдать копии (ст. 62 ТК РФ [1]). Работник вправе их запросить."
    assert roles.unconfirmed(answer, TEXT) == []


def test_single_participant_is_not_checked():
    question = "Меня, [ФИО_1], хотят уволить. Законно ли это?"
    assert roles.unconfirmed("[ФИО_1] — работник, его можно уволить.", question) == []


def test_warning_and_correction_use_labels_only():
    violations = [("[ФИО_1]", E), ("[ФИО_2]", R)]
    assert "[ФИО_1] назван работником" in roles.warning(violations)
    text = roles.correction(violations, TEXT, [])
    assert "обе ветви" in text and "[ФИО_1]" in text and "[ФИО_2]" in text


# --- конвейер ---

QUESTION = "Иванов Иван Иванович спорит с Ивановым Петром Сергеевичем. Как запросить документы?"
DEID = (
    '{"entities": [{"text": "Иванов Иван Иванович", "type": "ФИО"}, '
    '{"text": "Ивановым Петром Сергеевичем", "type": "ФИО"}]}'
)


def bad_answer(messages) -> str:
    n = source_number(messages[:2], "81")
    return f"[ФИО_1] — работник, а [ФИО_2] — работодатель [{n}] (подп. «а» п. 6 ч. 1 ст. 81 ТК РФ)."


def both_branches(messages) -> str:
    n = source_number(messages[:2], "81")
    return (
        f"Роли не указаны. Если [ФИО_1] — работник, то он вправе запросить копии [{n}] "
        "(подп. «а» п. 6 ч. 1 ст. 81 ТК РФ); если наоборот, то право у [ФИО_2]. "
        "Уточните, кто есть кто."
    )


def setup(ollama, answers):
    replies = iter(answers)

    def reply(messages):
        if is_deid(messages):
            return DEID
        if is_verify(messages):
            return SUPPORTED
        return next(replies)(messages)

    ollama.reply = reply


async def ask(client, user):
    resp = await client.post(API, json={"text": QUESTION, "date": "2026-10-01"}, headers=user)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_role_violation_is_fixed_by_retry(client, db, indexed, ollama, user):
    setup(ollama, [bad_answer, both_branches])
    body = await ask(client, user)
    assert "[ФИО" not in body["text"]
    assert body["answer"]["attempt"] == 2
    assert body["answer"]["verification"]["verdict"] == "supported"
    assert not body["answer"]["text"].startswith("Внимание")
    retry = answer_calls(ollama)[1]["messages"][-1]["content"]
    assert "[ФИО_1] назван работником" in retry and "обе ветви" in retry
    rows = list(await db.scalars(select(Answer).order_by(Answer.attempt)))
    assert [(a.attempt, a.is_final) for a in rows] == [(1, False), (2, True)]
    assert "roles" in rows[0].report and "roles" not in rows[1].report


async def test_remaining_violation_is_unsupported_with_warning(client, db, indexed, ollama, user):
    setup(ollama, [bad_answer, bad_answer])
    body = await ask(client, user)
    answer = body["answer"]
    assert answer["text"].startswith("Внимание: в вопросе не указано")
    assert answer["verification"]["verdict"] == "unsupported"
    assert "роли" in answer["verification"]["issues"][-1]["problem"]
    final = await db.scalar(select(Answer).where(Answer.is_final))
    # исходные ФИО в БД не попадают, исходный ответ модели сохранён для аудита
    assert "Иванов" not in final.text and "Иванов" not in str(final.report)
    assert final.report["roles"]["original"].startswith("[ФИО_1] — работник")
    assert not final.report["roles"]["original"].startswith("Внимание")


async def test_violation_without_verification_is_unsupported(client, db, indexed, ollama, user):
    from app.modules.ai.service import load_config, save_config

    config = await load_config(db)
    config.verify = False
    await save_config(db, config, None)
    setup(ollama, [bad_answer, bad_answer])
    body = await ask(client, user)
    assert body["answer"]["verification"]["verdict"] == "unsupported"
    assert body["answer"]["text"].startswith("Внимание")


async def test_roles_named_by_user_pass(client, indexed, ollama, user):
    text = (
        "Иванов Иван Иванович — работник, а Иванов Пётр Сергеевич — работодатель. "
        "Как запросить документы?"
    )
    deid = (
        '{"entities": [{"text": "Иванов Иван Иванович", "type": "ФИО"}, '
        '{"text": "Иванов Пётр Сергеевич", "type": "ФИО"}]}'
    )
    ollama.reply = lambda m: deid if is_deid(m) else SUPPORTED if is_verify(m) else bad_answer(m)
    resp = await client.post(API, json={"text": text, "date": "2026-10-01"}, headers=user)
    assert resp.status_code == 201, resp.text
    answer = resp.json()["answer"]
    assert answer["attempt"] == 1 and not answer["text"].startswith("Внимание")
    assert answer["verification"]["verdict"] == "supported"


NO_ROLES = "[ФИО_1] спорит с [ФИО_2], как запросить документы?"


@pytest.mark.parametrize(
    "answer",
    [
        "Когда [ФИО_1], работник, подаёт заявление, работодатель [ФИО_2] обязан ответить.",
        "Если срок прошёл, работник [ФИО_1] может обратиться в суд.",
        "**Работник:** [ФИО_1]\n**Работодатель:** [ФИО_2]",
        "[ФИО_1] является работником, например, поэтому может запросить копии.",
        "Если [ФИО_1] — работник, он вправе подать заявление. Работодатель [ФИО_2] ответит.",
    ],
)
def test_assigned_role_is_found_next_to_unrelated_condition(answer):
    assert roles.unconfirmed(answer, NO_ROLES, [])


@pytest.mark.parametrize(
    "answer",
    [
        "Неизвестно, кто из них работник: [ФИО_1] или [ФИО_2].",
        "Если [ФИО_1] — работник, а [ФИО_2] — работодатель, то работник [ФИО_1] подаёт заявление.",
        "Если [ФИО_1] является работником, он вправе запросить документы.",
        "Если [ФИО_1] — работник, он подаёт заявление.\n- Работник [ФИО_1] ждёт три дня.\n"
        "Если [ФИО_1] — работодатель, он отвечает.",
        "Работник вправе запросить копии, а работодатель обязан их выдать.",
    ],
)
def test_branches_and_unknown_roles_are_allowed(answer):
    assert roles.unconfirmed(answer, NO_ROLES, []) == []


@pytest.mark.parametrize(
    ("answer", "employee", "employer"),
    [
        ("[ФИО_2] обязан выдать [ФИО_1] копии документов как его работодатель.", 1, 2),
        ("[ФИО_2] обязан выдать копии документов [ФИО_1] как его работодатель.", 1, 2),
        ("[ФИО_1] должен предоставить [ФИО_2] сведения как её работодатель.", 2, 1),
        ("[ФИО_2] обязуется дать [ФИО_1] документы как его работодателю.", 2, 1),
        ("[ФИО_1] обязан предоставить [ФИО_2] объяснения как своему руководителю.", 1, 2),
        ("[ФИО_1] передал [ФИО_2] заявление в качестве его работника.", 1, 2),
        ("Работодатель [ФИО_2] передал приказ работнику [ФИО_1].", 1, 2),
        ("[ФИО_1] подчинён [ФИО_2] и получает от него распоряжения.", 1, 2),
        ("[ФИО_2] является руководителем [ФИО_1] и подписал приказ.", 1, 2),
    ],
)
def test_guessed_roles_of_both_participants(answer, employee, employer):
    expected = {(f"[ФИО_{employee}]", E), (f"[ФИО_{employer}]", R)}
    assert set(roles.unconfirmed(answer, NO_ROLES, [])) == expected
    # те же роли, названные пользователем, нарушением не считаются
    named = f"[ФИО_{employee}] — работник, [ФИО_{employer}] — работодатель. Что делать?"
    assert roles.unconfirmed(answer, named, []) == []


@pytest.mark.parametrize(
    "answer",
    [
        "Если [ФИО_1] — работник, он вправе запросить документы.",
        "При условии, что [ФИО_2] является работодателем, он обязан ответить.",
        "Допустим, [ФИО_1] работает у [ФИО_2]; тогда он подаёт заявление.",
        "Либо [ФИО_1] — работник, либо [ФИО_2] — работник; роли не установлены.",
        "Если [ФИО_1] — работник, [ФИО_2] обязан выдать [ФИО_1] копии как его работодатель.",
        "[ФИО_2] обязан выдать [ФИО_1] копии, так как работодатель отвечает за их выдачу.",
    ],
)
def test_conditional_role_phrases_are_not_violations(answer):
    assert roles.unconfirmed(answer, NO_ROLES, []) == []


def test_condition_after_comma_still_ends():
    answer = "Допустим, срок прошёл, работник [ФИО_1] идёт в суд."
    assert roles.unconfirmed(answer, NO_ROLES, []) == [("[ФИО_1]", E)]


# --- живая проверка 21.12: отрицание и признание неопределённости ---


@pytest.mark.parametrize(
    "text",
    [
        "[ФИО_1] не является руководителем [ФИО_2]. Может ли он подписать приказ?",
        "[ФИО_1] не является непосредственным руководителем [ФИО_2]",
        "Говорят, что [ФИО_1] не был начальником [ФИО_2]",
    ],
)
def test_negated_relation_gives_no_roles(text):
    assert roles.confirmed_roles(text) == {}


NEG = "[ФИО_1] не является руководителем [ФИО_2]. Может ли первый объявить выговор?"


@pytest.mark.parametrize(
    "answer",
    [
        "[ФИО_1] не является непосредственным руководителем [ФИО_2], поэтому выговор "
        "он объявить не может.",
        "Кто именно из [ФИО_1] и [ФИО_2] является работодателем, а кто работником, "
        "из вопроса не видно.",
        "Нужно понять, кем является [ФИО_1] и кем — [ФИО_2] (работник, руководитель "
        "организации, третье лицо).",
    ],
)
def test_negation_and_uncertainty_are_not_violations(answer):
    assert roles.unconfirmed(answer, NEG) == []
    assert roles.unconfirmed(answer, TEXT) == []


def test_real_assertion_next_to_uncertainty_is_caught():
    answer = (
        "Кто именно из [ФИО_1] и [ФИО_2] работодатель, из вопроса не видно. "
        "Работодатель [ФИО_2] обязан выдать копии."
    )
    assert roles.unconfirmed(answer, TEXT) == [("[ФИО_2]", R)]


def test_negation_does_not_hide_other_clause():
    answer = "[ФИО_1] не является руководителем [ФИО_2]. [ФИО_2] — работник."
    assert roles.unconfirmed(answer, TEXT) == [("[ФИО_2]", E)]
