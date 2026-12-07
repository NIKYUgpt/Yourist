// Контракты полностью синхронизированы с backend FastAPI (ветка feature/local-reranker от 04.12.2026)

export type Role = 'user' | 'support' | 'admin';

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  role: Role;
  is_active: boolean;
  is_verified: boolean;
  created_at?: string;
}

export type QuestionSource = 'text' | 'voice' | 'photo';
export type QuestionStatus = 'pending' | 'answered' | 'failed';
export type AnswerVerdict = 'passed' | 'warnings' | 'failed' | 'no_sources';
export type VerificationVerdict = 'supported' | 'partially' | 'unsupported' | 'unknown';
export type CitationStatus =
  | 'ok'
  | 'not_in_sources'
  | 'unit_not_found'
  | 'not_found'
  | 'repealed'
  | 'external';
export type Severity = 'ok' | 'info' | 'warning' | 'error';

export interface DialogOut {
  id: string;
  on_date: string; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
  expires_at: string;
  // Локальная подпись первого вопроса для удобного списка (опционально)
  preview?: string;
}

export interface DialogList {
  items: DialogOut[];
  total: number;
}

export interface SourceOut {
  n: number;
  act: string;
  key: string;
  heading: string;
  title: string;
  refs: string[][][];
  text: string;
  valid_from: string;
  origin?: string;
  offset?: number;
  next_offset?: number | null;
}

export interface CitationOut {
  text: string;
  act: string;
  key: string;
  part: string | null;
  point: string | null;
  subpoint: string | null;
  status: CitationStatus;
  severity: Severity;
  message: string;
  sources: number[];
  changes_on: string[];
}

export interface IssueOut {
  severity: Severity | string;
  code: string;
  message: string;
}

export interface VerificationIssue {
  claim?: string;
  problem?: string;
  severity?: string;
  message?: string;
}

export interface VerificationOut {
  verdict: VerificationVerdict;
  issues: VerificationIssue[];
  missing: string;
  provider: string | null;
  model: string | null;
  latency_ms: number | null;
  error: string | null;
  missing_norms?: Record<string, string>[];
}

export interface AnswerOut {
  text: string;
  verdict: AnswerVerdict;
  attempt: number;
  citations: CitationOut[];
  markers: number[];
  issues: IssueOut[];
  verification: VerificationOut | null;
  sources: SourceOut[];
  provider: string | null;
  model: string | null;
  latency_ms: number | null;
}

export interface QuestionOut {
  id: string;
  dialog_id: string | null;
  turn_no: number | null;
  created_at: string;
  on_date: string;
  source: QuestionSource;
  text: string;
  status: QuestionStatus;
  pii: Record<string, number>;
  answer: AnswerOut | null;
  trace?: Record<string, unknown> | null;
}

export interface DialogHistory {
  items: QuestionOut[];
  total: number;
}

// --- Контракт 409 person_identity_required / person_resolution ---

export interface PersonBinding {
  start: number; // Unicode code points (Python str index)
  end: number;   // exclusive, Unicode code points
  participant: string; // e.g. "p1" | "p2" | "[ФИО_1]"
}

export interface PersonResolution {
  text_sha256: string;
  bindings: PersonBinding[];
}

export interface IdentityMention {
  start: number;
  end: number;
  text?: string;
  placeholder: string;
}

export interface IdentityCandidate {
  placeholder: string; // e.g. "[ФИО_1]"
  label?: string;
  sample?: string;
}

export interface IdentityGroup {
  reason?: 'repeated_name' | 'name_variant' | 'explicit_alias' | string;
  mentions: IdentityMention[];
  candidates?: IdentityCandidate[];
}

export interface IdentityRequiredDetail {
  code: 'person_identity_required';
  message: string;
  text_sha256: string;
  masked_text: string;
  groups: IdentityGroup[];
}

export interface InvalidPersonResolutionDetail {
  code: 'invalid_person_resolution';
  message: string;
  reason?: string;
  fresh_identity?: IdentityRequiredDetail;
}

export interface DeidSessionErrorDetail {
  code: 'deid_unavailable' | 'session_limit' | 'session_busy' | 'session_expired';
  message: string;
}

export type ApiErrorDetail =
  | string
  | IdentityRequiredDetail
  | InvalidPersonResolutionDetail
  | DeidSessionErrorDetail
  | { code?: string; message?: string };

// --- Запрос пользователя (замороженный payload для безопасного повтора после 409) ---

export interface MediaAttachment {
  uri: string;
  name: string;
  mimeType: string;
  durationSec?: number;
}

export interface PendingQuestionPayload {
  kind: QuestionSource;
  text: string;
  dialog_id: string;
  date?: string;
  file?: MediaAttachment;
}

// --- Контракт сервиса корпуса (:8001/api/v1/corpus) ---

export interface RedactionOut {
  id?: number;
  valid_from: string;
  valid_to?: string | null;
  status?: string;
}

export interface FragmentOut {
  ref: string[][];
  text: string;
}

export interface ArticleOut {
  key: string;
  heading: string;
  title: string;
  text: string;
  path: string[];
  notes: string[];
  fragments: FragmentOut[];
  is_repealed: boolean;
  redaction: RedactionOut;
  text_valid_from: string;
  text_valid_to: string | null;
}

export interface PeriodOut {
  valid_from: string;
  valid_to: string | null;
  present: boolean;
  heading: string | null;
  is_repealed: boolean | null;
  version_id: number | null;
}
