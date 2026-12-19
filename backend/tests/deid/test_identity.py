import hashlib
import json
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.modules.ai.profiles import ModelRef
from app.modules.deid.identity import (
    IdentityBindingError,
    IdentityRequired,
    PersonMapping,
    PersonResolution,
)
from app.modules.deid.service import deidentify, reidentify
from app.modules.deid.sessions import SessionLimit, SessionStore
from tests.deid.identity_helpers import resolution
from tests.fakes import FakeProvider

NAME = "Иванов Иван Иванович"
TEXT = f"Два разных работника: {NAME} из отдела А и {NAME} из отдела Б."


async def test_initial_namesakes_stop_without_mutating_state_or_exposing_names():
    state = PersonMapping()
    with pytest.raises(IdentityRequired) as required:
        await deidentify(TEXT, mapping=state)
    detail = required.value.detail
    assert detail["code"] == "person_identity_required"
    assert detail["masked_text"] == (
        "Два разных работника: [ФИО_1] из отдела А и [ФИО_2] из отдела Б."
    )
    mentions = detail["groups"][0]["mentions"]
    assert len(mentions) == 2
    assert all(TEXT[m["start"] : m["end"]] == NAME for m in mentions)
    assert "Иванов" not in json.dumps(detail, ensure_ascii=False)
    assert "Иванов" not in str(required.value)
    assert not state and not state.actors and not state.aliases


@pytest.mark.parametrize("participants,labels", [(("a", "b"), (1, 2)), (("a", "a"), (1, 1))])
async def test_explicit_same_or_different_people_preserve_roles(participants, labels):
    if participants[0] == participants[1]:
        text = f"Работник {NAME} пришёл. Затем {NAME} получил копию."
    else:
        text = TEXT
    state = PersonMapping()
    result = await deidentify(
        text,
        mapping=state,
        person_resolution=resolution(text, (NAME, participants[0]), (NAME, participants[1])),
    )
    first, suffix = text.split(NAME, 1)
    middle, last = suffix.split(NAME, 1)
    assert result.text == f"{first}[ФИО_{labels[0]}]{middle}[ФИО_{labels[1]}]{last}"
    assert reidentify(result.text, result.mapping) == text
    assert state.actors[participants[0]] == f"[ФИО_{labels[0]}]"
    assert state.actors[participants[1]] == f"[ФИО_{labels[1]}]"


async def test_capitalized_role_does_not_split_full_name_and_bypass_clarification():
    text = f"Директор {NAME} уволил работника {NAME}."
    with pytest.raises(IdentityRequired) as required:
        await deidentify(text)
    mentions = required.value.detail["groups"][0]["mentions"]
    assert len(mentions) == 2
    assert all(text[m["start"] : m["end"]] == NAME for m in mentions)


async def test_confirmed_actors_survive_turns_but_unbound_names_still_need_confirmation():
    store = SessionStore()
    info = store.create(uuid4())
    async with store.use(info.id, info.user_id) as state:
        await deidentify(
            TEXT, mapping=state, person_resolution=resolution(TEXT, (NAME, "a"), (NAME, "b"))
        )
    next_text = "Копию передали Иванову Ивану Ивановичу."
    before = store.entries[info.id].mapping.copy()
    with pytest.raises(IdentityRequired) as required:
        async with store.use(info.id, info.user_id) as state:
            await deidentify(next_text, mapping=state)
    assert required.value.detail["groups"][0]["candidates"] == ["[ФИО_1]", "[ФИО_2]"]
    assert store.entries[info.id].mapping == before
    assert store.entries[info.id].mapping.actors == before.actors
    async with store.use(info.id, info.user_id) as state:
        result = await deidentify(
            next_text,
            mapping=state,
            person_resolution=resolution(next_text, ("Иванову Ивану Ивановичу", "b")),
        )
    assert result.text == "Копию передали [ФИО_2]."
    assert len(result.mapping) == 2
    kept_state = store.entries[info.id].mapping
    store.remove(info.id, info.user_id)
    assert not kept_state and not kept_state.actors and not kept_state.aliases


async def test_alias_confirmed_by_user_remains_a_candidate_after_next_turn():
    state = PersonMapping()
    text = f"{NAME} пришёл. Затем Иван явился."
    await deidentify(
        text, mapping=state, person_resolution=resolution(text, (NAME, "a"), ("Иван", "a"))
    )
    with pytest.raises(IdentityRequired):
        await deidentify("Иван просит копию.", mapping=state)


@pytest.mark.parametrize(
    "case", ["stale", "outside", "partial", "unknown_label", "provisional_label"]
)
async def test_invalid_bindings_do_not_change_mapping(case):
    state = PersonMapping()
    binding = resolution(TEXT, (NAME, "a"), (NAME, "b")).model_dump()
    if case == "stale":
        binding["text_sha256"] = "0" * 64
    elif case == "outside":
        binding["bindings"][1]["end"] = len(TEXT) + 1
    elif case == "partial":
        binding["bindings"][0]["end"] -= 1
    else:
        binding["bindings"][1]["participant"] = "[ФИО_99]" if case == "unknown_label" else "[ФИО_1]"
    with pytest.raises(IdentityBindingError):
        await deidentify(TEXT, mapping=state, person_resolution=PersonResolution(**binding))
    assert not state and not state.actors and not state.aliases


def test_overlapping_bindings_are_rejected_before_masking():
    raw = resolution(TEXT, (NAME, "a"), (NAME, "b")).model_dump()
    raw["bindings"][1]["start"] = raw["bindings"][0]["start"] + 1
    with pytest.raises(ValidationError):
        PersonResolution(**raw)


async def test_llm_mentions_use_original_offsets_after_dictionary_replacements():
    text = "Петров Сергей Петрович позвал шурик и шурик."
    provider = FakeProvider("ollama")
    provider.reply = lambda messages: '{"entities": [{"text": "шурик", "type": "ФИО"}]}'
    with pytest.raises(IdentityRequired) as required:
        await deidentify(text, (provider, ModelRef(provider="ollama", model="fixture")))
    detail = required.value.detail
    assert len(detail["groups"]) == 1
    mentions = detail["groups"][0]["mentions"]
    assert len(mentions) == 2 and all(text[m["start"] : m["end"]] == "шурик" for m in mentions)
    assert detail["text_sha256"] == hashlib.sha256(text.encode("utf-8")).hexdigest()
    assert "Петров" not in detail["masked_text"] and "шурик" not in detail["masked_text"]
    resolved = await deidentify(
        text, person_resolution=resolution(text, ("шурик", "a"), ("шурик", "b"))
    )
    assert resolved.text == "[ФИО_1] позвал [ФИО_2] и [ФИО_3]."


async def test_identity_metadata_obeys_session_limits_and_rolls_back():
    store = SessionStore(max_entities=1)
    info = store.create(uuid4())
    with pytest.raises(SessionLimit):
        async with store.use(info.id, info.user_id) as state:
            await deidentify(
                TEXT, mapping=state, person_resolution=resolution(TEXT, (NAME, "a"), (NAME, "b"))
            )
    kept = store.entries[info.id].mapping
    assert not kept and not kept.actors and not kept.aliases


async def test_evaluation_does_not_count_withheld_identity_pairs_as_success():
    from app.evaluation.restoration_eval import evaluate

    report = await evaluate(
        {
            "status": "synthetic",
            "restoration": [],
            "masking": [
                {
                    "id": "namesakes",
                    "text": TEXT,
                    "entities": [{"text": NAME, "person": "a"}, {"text": NAME, "person": "b"}],
                }
            ],
        }
    )
    row = report["masking"][0]
    assert row["clarification_required"]
    assert row["identity_merges"] is None and row["identity_splits"] is None
    assert row["identity_pairs_evaluated"] == 0 and row["identity_pairs_unresolved"] == 1
    assert report["summary"]["identity_clarifications"] == 1


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("Александр Иванов", "Александр"),
        ("Александр", "Саша"),
        ("Александра", "Саше"),
        ("Дмитрий", "Дима"),
        ("Вячеслав", "Слава"),
        ("Иванов Иван Иванович", "Иванов И.И."),
    ],
)
@pytest.mark.parametrize("same", [False, True])
async def test_name_variants_are_only_suggestions_and_require_confirmation(left, right, same):
    text = f"Работник {left} пришёл. Работник {right} получил копию."
    state = PersonMapping()
    with pytest.raises(IdentityRequired) as raised:
        await deidentify(text, mapping=state)
    assert not state
    group = raised.value.detail["groups"][0]
    assert group["reason"] == "name_variant"
    assert [text[m["start"] : m["end"]] for m in group["mentions"]] == [left, right]
    result = await deidentify(
        text,
        mapping=state,
        person_resolution=resolution(text, (left, "a"), (right, "a" if same else "b")),
    )
    labels = [e["placeholder"] for e in result.entities]
    assert labels == ["[ФИО_1]", "[ФИО_1]" if same else "[ФИО_2]"]


async def test_distinct_full_names_do_not_become_variants_from_a_shared_first_name():
    result = await deidentify("Александр Иванов и Александр Петров пришли.")
    assert result.text == "[ФИО_1] и [ФИО_2] пришли."


async def test_incompatible_initials_are_not_suggested_as_variants():
    result = await deidentify("Иванов Иван Иванович и Иванов А.П. пришли.")
    assert result.text == "[ФИО_1] и [ФИО_2] пришли."


async def test_short_form_in_new_turn_offers_all_compatible_existing_people():
    state = PersonMapping()
    await deidentify("Александр Иванов и Александр Петров пришли.", mapping=state)
    with pytest.raises(IdentityRequired) as raised:
        await deidentify("Саша получил копию.", mapping=state)
    assert raised.value.detail["groups"][0]["candidates"] == ["[ФИО_1]", "[ФИО_2]"]
    assert len(state) == 2


@pytest.mark.parametrize("alias", ["Рыжий", "Fox"])
async def test_explicit_alias_requires_confirmation_and_is_detected_in_later_turn(alias):
    text = f"{NAME} по прозвищу {alias} пришёл."
    state = PersonMapping()
    with pytest.raises(IdentityRequired) as raised:
        await deidentify(text, mapping=state)
    assert raised.value.detail["groups"][0]["reason"] == "explicit_alias"
    assert not state and not state.aliases
    await deidentify(
        text,
        mapping=state,
        person_resolution=resolution(text, (NAME, "a"), (alias, "a")),
    )
    later = f"{alias.lower()} получил копию."
    before = state.copy()
    with pytest.raises(IdentityRequired) as raised:
        await deidentify(later, mapping=state)
    group = raised.value.detail["groups"][0]
    assert group["candidates"] == ["[ФИО_1]"]
    assert alias.lower() not in raised.value.detail["masked_text"]
    assert state == before and state.aliases == before.aliases
    result = await deidentify(
        later,
        mapping=state,
        person_resolution=resolution(later, (alias.lower(), "[ФИО_1]")),
    )
    assert result.text == "[ФИО_1] получил копию."
    assert state["[ФИО_1]"] == NAME


async def test_known_alias_matches_whole_words_only():
    state = PersonMapping()
    text = "Человек по прозвищу Лис пришёл."
    await deidentify(text, mapping=state, person_resolution=resolution(text, ("Лис", "a")))
    result = await deidentify("лист подписан", mapping=state)
    assert result.text == "лист подписан"


async def test_user_pronoun_binding_does_not_create_a_persistent_name_alias():
    state = PersonMapping()
    await deidentify(NAME + " пришёл.", mapping=state)
    before = state.aliases.copy()
    text = "он получил копию, ему ответили."
    result = await deidentify(
        text,
        mapping=state,
        person_resolution=resolution(text, ("он", "[ФИО_1]"), ("ему", "[ФИО_1]")),
    )
    assert result.text == "[ФИО_1] получил копию, [ФИО_1] ответили."
    assert state.aliases == before and state["[ФИО_1]"] == NAME
    assert (await deidentify("он ушёл", mapping=state)).text == "он ушёл"


async def test_pronoun_before_name_does_not_become_the_canonical_name():
    state = PersonMapping()
    text = "Он пришёл. Это Иван."
    result = await deidentify(
        text,
        mapping=state,
        person_resolution=resolution(text, ("Он", "a"), ("Иван", "a")),
    )
    assert result.text == "[ФИО_1] пришёл. Это [ФИО_1]."
    assert state["[ФИО_1]"] == "Иван" and "он" not in state.aliases


async def test_without_user_binding_pronouns_are_not_silently_resolved():
    result = await deidentify("Иван и Пётр пришли. Он получил копию.")
    assert result.text == "[ФИО_1] и [ФИО_2] пришли. Он получил копию."


@pytest.mark.parametrize("text,word", [("закон", "он"), ("работник-саша", "саша")])
async def test_manual_mentions_cannot_cut_a_word(text, word):
    with pytest.raises(IdentityBindingError):
        await deidentify(text, person_resolution=resolution(text, (word, "a")))


async def test_detected_initials_can_be_bound_without_spaces_between_them():
    text = "Сидоренко А.В. пришёл. Сидоренко А.В. ушёл."
    result = await deidentify(
        text,
        person_resolution=resolution(text, ("Сидоренко А.В.", "a"), ("Сидоренко А.В.", "b")),
    )
    assert result.text == "[ФИО_1] пришёл. [ФИО_2] ушёл."


async def test_stale_binding_has_fresh_preview_without_mutation_even_after_disambiguation_ends():
    state = PersonMapping()
    stale = resolution(TEXT, (NAME, "a"), (NAME, "b"))
    changed = NAME + " получил копию."
    with pytest.raises(IdentityBindingError) as raised:
        await deidentify(changed, mapping=state, person_resolution=stale)
    assert not state and not state.aliases and not state.actors
    detail = raised.value.detail
    assert detail["code"] == "invalid_person_resolution" and detail["reason"] == "text_changed"
    fresh = detail["fresh_identity"]
    assert fresh["text_sha256"] == hashlib.sha256(changed.encode()).hexdigest()
    assert fresh["masked_text"] == "[ФИО_1] получил копию."
    assert fresh["groups"][0]["mentions"] == [
        {"start": 0, "end": len(NAME), "placeholder": "[ФИО_1]"}
    ]
    assert "Иванов" not in json.dumps(detail, ensure_ascii=False)
