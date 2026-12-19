"""Обезличивание без неявного объединения людей по совпадению ФИО.

Повторное имя требует явной привязки участника до ответа. Подтверждённые связи
хранятся в RAM сеанса; наружу модели получают только обезличенные метки.
"""

import hashlib
import re
from collections import defaultdict
from dataclasses import dataclass, field

from app.modules.ai.profiles import ModelRef
from app.modules.ai.providers.base import Provider
from app.modules.deid import llm, names, rules
from app.modules.deid.entities import PERSON, Entity
from app.modules.deid.identity import (
    IdentityBindingError,
    IdentityRequired,
    PersonMapping,
    PersonResolution,
)

_PLACEHOLDER = re.compile(r"\[([А-ЯЁA-Z_]+)_(\d+)\]")


@dataclass
class DeidResult:
    text: str
    entities: list[dict[str, str]] = field(default_factory=list)
    mapping: dict[str, str] = field(default_factory=dict)
    llm: dict | None = None


def _select(found: list[Entity], taken: list[tuple[int, int]] | None = None) -> list[Entity]:
    """Непересекающиеся находки; при пересечении побеждает более длинная."""
    chosen: list[Entity] = []
    spans = list(taken or [])
    for ent in sorted(
        found, key=lambda e: (-(e.end - e.start), e.source != "explicit_alias", e.start)
    ):
        if all(ent.end <= s or ent.start >= e for s, e in spans):
            chosen.append(ent)
            spans.append((ent.start, ent.end))
    return sorted(chosen, key=lambda e: e.start)


def _key(kind: str, value: str) -> str:
    if kind == PERSON:
        morph = names.morph()
        words = re.findall(r"[^\W\d_]+", value)
        return " ".join(morph.parse(w)[0].normal_form for w in words) or value.lower()
    return re.sub(r"[\s\-()]", "", value.lower())


def _known_aliases(text: str, mapping: dict[str, str] | None) -> list[Entity]:
    """Повторное обнаружение подтверждённых имён, включая неизвестные словарю.

    Здесь определяется только диапазон. Выбор человека всё равно требует 409.
    Сравниваются целые слова, поэтому «Лис» не поглощает часть «лист».
    """
    aliases = {key for key in getattr(mapping, "aliases", {}) if not names.is_reference(key)}
    if not aliases:
        return []
    trie = {}
    for alias in aliases:
        node = trie
        for key in alias.split():
            node = node.setdefault(key, {})
        node[""] = True
    words = list(re.finditer(r"[^\W\d_]+", text))
    keys = [_key(PERSON, word.group()) for word in words]
    found = []
    for i, word in enumerate(words):
        node = trie
        for end in range(i + 1, len(words) + 1):
            if end > i + 1 and not re.fullmatch(
                r"[ \t.-]+", text[words[end - 2].end() : words[end - 1].start()]
            ):
                break
            node = node.get(keys[end - 1])
            if node is None:
                break
            if "" in node:
                found.append(Entity(word.start(), words[end - 1].end(), PERSON, "confirmed_alias"))
    return found


class _Masker:
    def __init__(self, mapping: dict[str, str] | None = None) -> None:
        self.mapping = dict(mapping or {})
        self.initial_labels = set(self.mapping)
        self.actors = dict(getattr(mapping, "actors", {}))
        self.by_key: dict[tuple[str, str], set[str]] = defaultdict(set)
        self.counters: dict[str, int] = {}
        self.entities: list[dict[str, str]] = []
        self.mentions: dict[str, list[dict]] = defaultdict(list)
        self.unbound: set[tuple[int, int]] = set()
        self.alias_edges: set[frozenset[str]] = set()
        for label, value in self.mapping.items():
            match = _PLACEHOLDER.fullmatch(label)
            if match:
                kind, number = match.groups()
                if kind != PERSON or not names.is_reference(value):
                    self.by_key[kind, _key(kind, value)].add(label)
                self.counters[kind] = max(self.counters.get(kind, 0), int(number))
        for alias, labels in getattr(mapping, "aliases", {}).items():
            if not names.is_reference(alias):
                self.by_key[PERSON, alias].update(labels)
        self.previous = {key: set(labels) for key, labels in self.by_key.items()}

    def reserve(self, text: str) -> None:
        for match in _PLACEHOLDER.finditer(text):
            kind, number = match.groups()
            self.counters[kind] = max(self.counters.get(kind, 0), int(number))

    def new_label(self, kind: str, value: str) -> str:
        self.counters[kind] = self.counters.get(kind, 0) + 1
        label = f"[{kind}_{self.counters[kind]}]"
        self.mapping[label] = value
        return label

    def placeholder(self, kind: str, value: str, participant: str | None) -> str:
        key = (kind, _key(kind, value))
        labels = self.by_key[key]
        if kind != PERSON:
            label = sorted(labels)[0] if labels else self.new_label(kind, value)
        elif participant is None:
            label = self.new_label(kind, value)
        elif participant.startswith("["):
            if participant not in self.initial_labels:
                raise IdentityBindingError("Участник недоступен в этом сеансе")
            label = participant
        elif participant in self.actors:
            label = self.actors[participant]
        else:
            label = self.new_label(kind, value)
            self.actors[participant] = label
        # Местоимение — ссылка в этой фразе, а не псевдоним человека на будущее.
        if kind != PERSON or not names.is_reference(value):
            labels.add(label)
            if kind == PERSON and names.is_reference(self.mapping[label]):
                self.mapping[label] = value
        return label

    def apply(self, text, found, origins, bindings):
        parts, positions, pos = [], [], 0
        last_person = None
        for ent in found:
            start, end = origins[ent.start][0], origins[ent.end - 1][1]
            participant = bindings.get((start, end)) if ent.type == PERSON else None
            value = text[ent.start : ent.end]
            label = self.placeholder(ent.type, value, participant)
            parts += [text[pos : ent.start], label]
            positions += origins[pos : ent.start] + [(start, end)] * len(label)
            pos = ent.end
            self.entities.append({"type": ent.type, "placeholder": label, "source": ent.source})
            if ent.type == PERSON and not names.is_reference(value):
                key = _key(PERSON, value)
                if (
                    ent.source == "explicit_alias"
                    and last_person is not None
                    and ent.start - last_person[1] <= 120
                    and not re.search(r"[.!?\n]", text[last_person[1] : ent.start])
                ):
                    self.alias_edges.add(frozenset((key, last_person[0])))
                last_person = (key, ent.end)
                self.mentions[key].append({"start": start, "end": end, "placeholder": label})
                if participant is None:
                    self.unbound.add((start, end))
        parts.append(text[pos:])
        positions += origins[pos:]
        return "".join(parts), positions

    def identity_detail(self, original: str, masked: str, *, force_all: bool = False) -> dict:
        groups = []
        pending = set(self.mentions) | {key for kind, key in self.previous if kind == PERSON}
        while pending:
            component = {min(pending)}
            frontier = list(component)
            pending -= component
            while frontier:
                key = frontier.pop()
                related = {
                    other
                    for other in pending
                    if names.possible_variant(key, other)
                    or frozenset((key, other)) in self.alias_edges
                }
                pending -= related
                component |= related
                frontier.extend(related)
            mentions = sorted(
                [m for key in component for m in self.mentions.get(key, [])],
                key=lambda mention: mention["start"],
            )
            previous = sorted(
                {label for key in component for label in self.previous.get((PERSON, key), set())}
            )
            has_unbound = any((m["start"], m["end"]) in self.unbound for m in mentions)
            if mentions and has_unbound and (force_all or len(mentions) > 1 or previous):
                groups.append(
                    {
                        "mentions": mentions,
                        "candidates": previous,
                        "reason": (
                            "explicit_alias"
                            if any(edge <= component for edge in self.alias_edges)
                            else "name_variant"
                            if len(component) > 1
                            else "repeated_name"
                        ),
                    }
                )
        return {
            "code": "person_identity_required",
            "message": "Уточните, какие упоминания относятся к одному человеку, "
            "а какие к разным. Повторите вопрос с привязками участников.",
            "text_sha256": hashlib.sha256(original.encode("utf-8")).hexdigest(),
            "masked_text": masked,
            "groups": sorted(groups, key=lambda group: group["mentions"][0]["start"]),
        }

    def require_identity(self, original: str, masked: str) -> None:
        detail = self.identity_detail(original, masked)
        if detail["groups"]:
            raise IdentityRequired(detail)


def _bindings(text, resolution, found):
    if resolution is None:
        return {}, found
    extra = []
    result = {}
    for binding in resolution.bindings:
        start, end = binding.start, binding.end
        if (
            end > len(text)
            or (start > 0 and (text[start - 1].isalpha() or text[start - 1] == "-"))
            or (end < len(text) and (text[end].isalpha() or text[end] == "-"))
            or not re.fullmatch(r"[^\W\d_]+(?:[. \t-]+[^\W\d_]+)*\.?", text[start:end])
        ):
            raise IdentityBindingError("Некорректный диапазон упоминания")
        overlapping = [e for e in found if start < e.end and e.start < end]
        if overlapping and not (
            len(overlapping) == 1
            and overlapping[0].type == PERSON
            and (overlapping[0].start, overlapping[0].end) == (start, end)
        ):
            raise IdentityBindingError("Привязка пересекает другую находку")
        if not overlapping:
            extra.append(Entity(start, end, PERSON, "user"))
        result[start, end] = binding.participant
    return result, sorted([*found, *extra], key=lambda e: e.start)


async def deidentify(
    text: str,
    model: tuple[Provider, ModelRef] | None = None,
    *,
    mapping: dict[str, str] | None = None,
    person_resolution: PersonResolution | None = None,
) -> DeidResult:
    masker = _Masker(mapping)
    masker.reserve(text)
    found = _select([*rules.find(text), *names.find(text), *_known_aliases(text, mapping)])
    if (
        person_resolution is not None
        and person_resolution.text_sha256 != hashlib.sha256(text.encode("utf-8")).hexdigest()
    ):
        masked, _ = masker.apply(text, found, [(i, i + 1) for i in range(len(text))], {})
        raise IdentityBindingError(
            "Текст изменился; подтвердите участников заново или введите вопрос текстом",
            reason="text_changed",
            fresh_identity=masker.identity_detail(text, masked, force_all=True),
        )
    bindings, found = _bindings(text, person_resolution, found)
    masked, origins = masker.apply(text, found, [(i, i + 1) for i in range(len(text))], bindings)
    masker.require_identity(text, masked)
    llm_info = None
    if model is not None:
        extra, llm_info = await llm.find(masked, *model)
        taken = [(m.start(), m.end()) for m in _PLACEHOLDER.finditer(masked)]
        applied = _select(extra, taken)
        masked, _ = masker.apply(masked, applied, origins, bindings)
        if "error" not in llm_info:
            llm_info["found"] = len(applied)
        masker.require_identity(text, masked)
    if mapping is not None:
        mapping.update(masker.mapping)
        if isinstance(mapping, PersonMapping):
            mapping.actors = masker.actors.copy()
            mapping.aliases = {
                key: set(labels)
                for (kind, key), labels in masker.by_key.items()
                if kind == PERSON and labels
            }
    return DeidResult(text=masked, entities=masker.entities, mapping=masker.mapping, llm=llm_info)


def reidentify(text: str, mapping: dict[str, str]) -> str:
    """Вернуть исходные значения в ответ — только для показа пользователю."""
    return _PLACEHOLDER.sub(lambda m: mapping.get(m.group(0), m.group(0)), text)


def summary(entities: list[dict[str, str]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for ent in entities:
        counts[ent["type"]] = counts.get(ent["type"], 0) + 1
    return counts
