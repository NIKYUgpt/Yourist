import type { AnswerVerdict, QuestionSource, VerificationVerdict } from '../types/api.ts';

/**
 * Обезличенная клиентская телеметрия (152-ФЗ).
 * Строго запрещено сохранять тексты вопросов/ответов, ФИО или содержимое файлов.
 */
export interface TelemetryEvent {
  run_id: string;
  platform: 'web' | 'windows';
  client_version: string;
  timestamp: string;
  source: QuestionSource;
  payload_bytes: number;
  http_status: number;
  error_code: string | null;
  t_e2e_ms: number;
  t_server_ms: Record<string, number> | null;
  t_409_modal_ms: number | null;
  dropped_at_409: boolean;
  answer_verdict: AnswerVerdict | null;
  verify_verdict: VerificationVerdict | null;
  pii_counts: Record<string, number>;
  opened_trustbar: boolean;
  opened_citations_count: number;
  t_corpus_ms: number | null;
}

const MAX_EVENTS = 250;
let buffer: TelemetryEvent[] = [];

export function createRunId(): string {
  const iso = new Date().toISOString().slice(0, 10);
  return `${iso}-windows-session`;
}

export function recordTelemetry(event: TelemetryEvent): void {
  // Гарантируем, что попадают только разрешённые скалярные/числовые поля (без текстов и ПДн)
  const sanitized: TelemetryEvent = {
    run_id: String(event.run_id),
    platform: event.platform,
    client_version: String(event.client_version),
    timestamp: String(event.timestamp),
    source: event.source,
    payload_bytes: Math.max(0, Math.round(event.payload_bytes)),
    http_status: Math.round(event.http_status),
    error_code: event.error_code ? String(event.error_code) : null,
    t_e2e_ms: Math.max(0, Math.round(event.t_e2e_ms)),
    t_server_ms: event.t_server_ms ? { ...event.t_server_ms } : null,
    t_409_modal_ms: event.t_409_modal_ms !== null ? Math.round(event.t_409_modal_ms) : null,
    dropped_at_409: Boolean(event.dropped_at_409),
    answer_verdict: event.answer_verdict,
    verify_verdict: event.verify_verdict,
    pii_counts: Object.fromEntries(
      Object.entries(event.pii_counts || {}).map(([k, v]) => [String(k), Number(v) || 0]),
    ),
    opened_trustbar: Boolean(event.opened_trustbar),
    opened_citations_count: Math.max(0, Math.round(event.opened_citations_count)),
    t_corpus_ms: event.t_corpus_ms !== null ? Math.round(event.t_corpus_ms) : null,
  };
  buffer = [...buffer.slice(-(MAX_EVENTS - 1)), sanitized];
}

export function getTelemetryEvents(): TelemetryEvent[] {
  return [...buffer];
}

export function clearTelemetryEvents(): void {
  buffer = [];
}
