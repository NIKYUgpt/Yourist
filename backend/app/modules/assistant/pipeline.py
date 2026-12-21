"""Конвейер ответа на вопрос.

1. Деперсонализация (отдельный сервис). Если он недоступен — вопрос дальше не идёт.
2. Поиск норм, действующих на дату вопроса. Длинный вопрос из нескольких проблем
   модель сначала разбирает на проблемы, и нормы ищутся по каждой (analysis.py).
3. Ответ модели со ссылками на нумерованные источники.
4. Детерминированная проверка ссылок; при ошибках — одна попытка исправления
   с перечнем ошибок.
5. Проверяющая модель сверяет лучший ответ с источниками; если вывод
   не подтверждается или есть серьёзные замечания — ещё одна попытка с ними.
6. Если в вопросе несколько ФИО без указанных ролей, а ответ назначает им роли
   работника и работодателя (roles.py), это тоже повод для повторной попытки;
   если нарушение осталось в лучшей попытке, она не считается подтверждённой.
Из всех попыток остаётся лучшая: без нарушений ролей, меньше ошибок в ссылках,
затем лучше вердикт проверки.
"""

import re
import uuid
from dataclasses import asdict, dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.ai.profiles import ModelRef, Task
from app.modules.ai.providers.base import ChatResult, Message, ProviderError, Timer
from app.modules.ai.service import AIGateway
from app.modules.assistant import prompts, roles
from app.modules.assistant.analysis import Analysis, analyze, is_compound, sentences
from app.modules.assistant.citations import CheckReport, check
from app.modules.assistant.context import contextualize, fallback_query
from app.modules.assistant.models import Answer, Dialog, Question, QuestionSource, QuestionStatus
from app.modules.assistant.verifier import (
    RANK,
    UNSUPPORTED,
    Verification,
    needs_revision,
    revision,
    verify,
)
from app.modules.corpus.models import Act
from app.modules.deid.api import DeidClient
from app.modules.deid.identity import PersonResolution
from app.modules.deid.restoration import restore_grammar
from app.modules.deid.service import DeidResult, reidentify, summary
from app.modules.search.retrieval import Hit, search, search_issues

# попыток на исправление ссылок; плюс одна — по замечаниям проверяющей модели
MAX_ATTEMPTS = 2
SOURCES_K = 8
MAX_TOKENS = 1500
# ответ по нескольким проблемам длиннее
MAX_TOKENS_COMPOUND = 2000
_THINK = re.compile(r"<think>.*?</think>", re.DOTALL)


class AnswerFailed(Exception):
    def __init__(self, question: Question, message: str):
        super().__init__(message)
        self.question = question


@dataclass
class Attempt:
    result: ChatResult
    text: str
    report: CheckReport
    verification: Verification | None = None
    sources: list[Hit] = field(default_factory=list)
    # роли, назначенные меткам без указания пользователя: (метка, роль)
    role_issues: list[tuple[str, str]] = field(default_factory=list)


@dataclass
class Outcome:
    """Результат для ответа пользователю: с восстановленными данными, в БД не пишется."""

    question: Question
    answer: Answer
    mapping: dict[str, str] = field(default_factory=dict)
    grammar: bool = False

    def restore(self, text: str) -> str:
        return reidentify(text, self.mapping)

    def restore_answer(self, text: str) -> str:
        return restore_grammar(text, self.mapping).text if self.grammar else self.restore(text)


def _source_dump(hit: Hit, n: int) -> dict[str, Any]:
    return {
        "n": n,
        "chunk_id": hit.chunk_id,
        "act": hit.act,
        "key": hit.key,
        "heading": hit.heading,
        "refs": hit.refs,
        "text": hit.text,
        "valid_from": hit.valid_from.isoformat(),
        "rerank_score": hit.rerank_score,
        "title": prompts.source_title(hit),
        "origin": hit.origin,
        "offset": hit.offset,
        "next_offset": hit.next_offset,
    }


def _report_dump(report: CheckReport) -> dict[str, Any]:
    data = asdict(report)
    for c in data["citations"]:
        c["changes_on"] = [d.isoformat() for d in c["changes_on"]]
    return data


def _verification_brief(v: Verification | None) -> dict[str, Any] | None:
    if v is None:
        return None
    return {
        "verdict": v.verdict,
        "provider": v.provider,
        "model": v.model,
        "latency_ms": v.latency_ms,
        "issues": len(v.issues),
        "error": v.error,
    }


def _better(a: Attempt, b: Attempt) -> Attempt:
    """Без нарушений ролей, меньше ошибок в ссылках, лучше вердикт проверки, меньше предупреждений;
    при равенстве — более поздняя попытка."""

    def cost(x: Attempt) -> tuple[bool, int, int, int]:
        rank = RANK[x.verification.verdict] if x.verification else 1
        return bool(x.role_issues), len(x.report.errors), rank, len(x.report.issues)

    return a if cost(a) < cost(b) else b


class Pipeline:
    def __init__(
        self,
        session: AsyncSession,
        ai: AIGateway,
        deid: DeidClient,
        *,
        dialog: Dialog | None = None,
        history: list[Message] | None = None,
    ):
        self.session = session
        self.ai = ai
        self.deid = deid
        self.dialog = dialog
        self.history = history or []

    def deid_context(self) -> dict:
        if self.dialog is None:
            return {}
        return {"session_id": self.dialog.deid_session_id, "user_id": self.dialog.user_id}

    def deid_model(self) -> ModelRef | None:
        """Модель второго прохода деперсонализации, если он включён."""
        return self.ai.resolve(Task.DEID)[1] if self.ai.config.deid_llm else None

    async def ask(
        self,
        user_id: uuid.UUID,
        text: str,
        on: date,
        *,
        person_resolution: PersonResolution | None = None,
    ) -> Outcome:
        timer = Timer()
        context = self.deid_context()
        if person_resolution is not None:
            context["person_resolution"] = person_resolution
        deid: DeidResult = await self.deid.deidentify(text, self.deid_model(), **context)
        trace = {"deid": {"ms": timer.ms, "found": summary(deid.entities), "llm": deid.llm}}
        return await self.answer(user_id, deid, on, QuestionSource.TEXT, trace)

    async def answer(
        self,
        user_id: uuid.UUID,
        deid: DeidResult,
        on: date,
        source: QuestionSource,
        trace: dict[str, Any],
    ) -> Outcome:
        """Ответ на уже обезличенный вопрос (текст, распознанный голос или документ)."""
        question = Question(
            user_id=user_id,
            dialog_id=self.dialog.id if self.dialog else None,
            turn_no=self.dialog.next_turn - 1 if self.dialog else None,
            text=deid.text,
            on_date=on,
            source=source,
            pii=summary(deid.entities),
            status=QuestionStatus.ANSWERED,
            trace=trace,
        )
        # в сессию — только в конце: запросы поиска не должны сбрасывать вопрос в БД раньше

        search_text = deid.text
        context_queries = []
        if self.history:
            history_query = fallback_query(deid.text, self.history)
            if self.ai.config.analyze:

                async def chat(messages, **kwargs):
                    return await self.ai.chat(Task.ANALYZE, messages, **kwargs)

                context = await contextualize(chat, deid.text, self.history)
                search_text = context.query
                trace["context"] = asdict(context)
            else:
                search_text = history_query
                trace["context"] = {
                    "query": search_text,
                    "fallback": True,
                    "error": "analysis_disabled",
                }
            trace["context"]["history_turns"] = sum(m["role"] == "user" for m in self.history)
            trace["context"]["history_chars"] = sum(len(m["content"]) for m in self.history)
            # Валидный JSON ещё не означает сохранения темы. Независимый запрос
            # из слов пользователя страхует поиск от смысловой ошибки rewrite.
            context_queries = list(dict.fromkeys([search_text, history_query]))
            trace["context"]["retrieval_queries"] = context_queries

        analysis = await self._analyze(search_text, trace)
        timer = Timer()
        issues: list[tuple[str, list[int]]] = []
        if analysis is not None and analysis.compound:
            # ищем и по каждому предложению вопроса: если модель упустила проблему,
            # её нормы всё равно попадут в источники (evaluation/results/
            # 2026-10-28-labor-compound: статья проблемы в источниках 79% → 84%)
            queries = [i.query for i in analysis.issues] + sentences(deid.text)
            if self.history:
                queries.extend(context_queries)
            found, linked = await search_issues(self.session, self.ai, deid.text, queries, on)
            linked = linked[: len(analysis.issues)]
            issues = [
                (i.issue, numbers) for i, numbers in zip(analysis.issues, linked, strict=True)
            ]
            for item, numbers in zip(trace["analysis"]["issues"], linked, strict=True):
                item["sources"] = numbers
        elif self.history:
            found, _ = await search_issues(self.session, self.ai, deid.text, context_queries, on)
        else:
            found = await search(self.session, self.ai, deid.text, on, k=SOURCES_K)
        trace["search"] = {
            "ms": timer.ms,
            "space": found.space,
            "notes": found.notes,
            "timings_ms": found.timings_ms,
            "hits": [[h.key, h.refs[:2], h.score] for h in found.hits],
        }
        sources = found.hits
        if self.ai.config.corpus_navigation:
            from app.modules.assistant.navigation import Navigation

            try:
                navigation = await Navigation.create(self.session, self.ai, on)
                sources = await navigation.supplement(search_text, self.history, sources)
                trace["navigation"] = navigation.trace()
            except ValueError as exc:
                trace["navigation"] = {"error_type": type(exc).__name__}
        max_tokens = MAX_TOKENS_COMPOUND if issues else MAX_TOKENS

        if not sources:
            answer = Answer(
                attempt=0,
                is_final=True,
                text=prompts.NO_SOURCES.format(on=f"{on:%d.%m.%Y}"),
                verdict="no_sources",
                report={"citations": [], "markers": [], "issues": [], "verdict": "no_sources"},
                sources=[],
            )
            return await self._save(question, [answer], deid)

        base = prompts.build_messages(deid.text, sources, on, issues, self.history)
        messages = base
        attempts: list[Attempt] = []
        try:
            for _ in range(MAX_ATTEMPTS):
                attempt = await self._answer(messages, sources, on, max_tokens, deid.text)
                attempts.append(attempt)
                if attempt.report.verdict != "failed" and not attempt.role_issues:
                    break
                fixes = []
                if attempt.report.verdict == "failed":
                    fixes.append(prompts.correction(attempt.report))
                if attempt.role_issues:
                    fixes.append(roles.correction(attempt.role_issues, deid.text, self.history))
                messages = [
                    *messages,
                    {"role": "assistant", "content": attempt.text},
                    {"role": "user", "content": "\n\n".join(fixes)},
                ]
            best = attempts[0]
            for attempt in attempts[1:]:
                best = _better(best, attempt)

            if self.ai.config.verify:
                best.verification = await self._verify(deid.text, sources, best.text, on)
                added = False
                if self.ai.config.corpus_navigation and best.verification.missing_norms:
                    from app.modules.assistant.navigation import missing_sources

                    try:
                        expanded, missing_trace = await missing_sources(
                            self.session, on, best.verification.missing_norms, sources
                        )
                    except ValueError as exc:
                        expanded = sources
                        missing_trace = {"error_type": type(exc).__name__}
                    trace["missing_norms"] = missing_trace
                    added = len(expanded) > len(sources)
                    sources = expanded
                if needs_revision(best.verification) or added:
                    base = prompts.build_messages(deid.text, sources, on, issues, self.history)
                    fixes = [revision(best.verification)]
                    if best.role_issues:
                        fixes.append(roles.correction(best.role_issues, deid.text, self.history))
                    messages = [
                        *base,
                        {"role": "assistant", "content": best.text},
                        {"role": "user", "content": "\n\n".join(fixes)},
                    ]
                    revised = await self._answer(messages, sources, on, max_tokens, deid.text)
                    revised.verification = await self._verify(deid.text, sources, revised.text, on)
                    attempts.append(revised)
                    best = _better(best, revised)
        except ProviderError as exc:
            if not attempts:
                question.status = QuestionStatus.FAILED
                question.error = str(exc)
                trace["answer"] = {"error": str(exc)}
                self.session.add(question)
                await self.session.commit()
                raise AnswerFailed(question, str(exc)) from exc
            best = attempts[0]
            for attempt in attempts[1:]:
                best = _better(best, attempt)

        if best.role_issues:
            # роли не названы пользователем: ответ нельзя выдавать как подтверждённый
            reason = "; ".join(roles.describe(best.role_issues))
            issue = {
                "claim": f"{reason}, хотя в вопросе роли не указаны",
                "problem": "роли участников не подтверждены вопросом",
                "severity": "error",
            }
            if best.verification is None:
                best.verification = Verification(UNSUPPORTED, [issue], provider="roles")
            else:
                best.verification.verdict = UNSUPPORTED
                best.verification.issues.append(issue)

        trace["answer"] = {
            "attempts": [
                {
                    "provider": a.result.provider,
                    "model": a.result.model,
                    "latency_ms": a.result.latency_ms,
                    "prompt_tokens": a.result.usage.prompt_tokens,
                    "completion_tokens": a.result.usage.completion_tokens,
                    "verdict": a.report.verdict,
                    "verification": _verification_brief(a.verification),
                    "role_issues": roles.describe(a.role_issues),
                }
                for a in attempts
            ]
        }
        answers = [
            Answer(
                attempt=i,
                is_final=a is best,
                text=f"{roles.warning(a.role_issues)}\n\n{a.text}"
                if a is best and a.role_issues
                else a.text,
                verdict=a.report.verdict,
                report={
                    **_report_dump(a.report),
                    "verification": asdict(a.verification) if a.verification else None,
                    # исходный ответ модели (только метки) — для аудита
                    **(
                        {"roles": {"issues": roles.describe(a.role_issues), "original": a.text}}
                        if a.role_issues
                        else {}
                    ),
                },
                sources=[_source_dump(h, n) for n, h in enumerate(a.sources, 1)],
                provider=a.result.provider,
                model=a.result.model,
                latency_ms=a.result.latency_ms,
                prompt_tokens=a.result.usage.prompt_tokens,
                completion_tokens=a.result.usage.completion_tokens,
            )
            for i, a in enumerate(attempts, 1)
        ]
        return await self._save(question, answers, deid)

    async def _analyze(self, question: str, trace: dict[str, Any]) -> Analysis | None:
        """Разбор длинного вопроса на проблемы; None — разбор не нужен или выключен.

        Сбой разбора не останавливает ответ: вопрос идёт обычным поиском.
        """
        if not self.ai.config.analyze or not is_compound(question):
            return None

        async def chat(messages, **kwargs):
            return await self.ai.chat(Task.ANALYZE, messages, **kwargs)

        analysis = await analyze(chat, question)
        trace["analysis"] = {
            "provider": analysis.provider,
            "model": analysis.model,
            "latency_ms": analysis.latency_ms,
            "issues": [asdict(i) for i in analysis.issues],
            "error": analysis.error,
        }
        return analysis

    async def _answer(
        self,
        messages: list[dict[str, str]],
        sources: list[Hit],
        on: date,
        max_tokens: int = MAX_TOKENS,
        question: str = "",
    ) -> Attempt:
        # рассуждающая модель может истратить весь лимит до начала ответа: пустой ответ
        # повторяем один раз, а пользователю не показываем
        for _ in range(2):
            result = await self.ai.chat(
                Task.ANSWER, messages, temperature=0.1, max_tokens=max_tokens
            )
            text = _THINK.sub("", result.text).strip()
            if text:
                break
        else:
            raise ProviderError(result.provider, "модель вернула пустой ответ")
        return Attempt(
            result,
            text,
            await check(self.session, text, sources, on),
            sources=list(sources),
            role_issues=roles.unconfirmed(text, question, self.history),
        )

    async def _verify(
        self, question: str, sources: list[Hit], answer: str, on: date
    ) -> Verification:
        async def chat(messages, **kwargs):
            return await self.ai.chat(Task.VERIFY, messages, **kwargs)

        allowed_acts = None
        if self.ai.config.corpus_navigation:
            allowed_acts = {
                f"{a.source}:{a.external_id}": a.short_title or a.title
                for a in await self.session.scalars(select(Act).where(Act.is_tracked))
            }
        return await verify(
            chat,
            question,
            sources,
            answer,
            on,
            self.history,
            allowed_acts=allowed_acts,
        )

    async def _save(self, question: Question, answers: list[Answer], deid: DeidResult) -> Outcome:
        self.session.add(question)
        await self.session.flush()
        for answer in answers:
            answer.question_id = question.id
        self.session.add_all(answers)
        await self.session.commit()
        final = next(a for a in answers if a.is_final)
        return Outcome(
            question=question,
            answer=final,
            mapping=deid.mapping,
            grammar=self.ai.config.restore_grammar,
        )
