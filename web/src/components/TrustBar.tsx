import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AnswerOut } from '../types/api';

interface TrustBarProps {
  answer: AnswerOut;
  onExpand?: () => void;
}

export function TrustBar({ answer, onExpand }: TrustBarProps) {
  const [open, setOpen] = useState(false);

  const linkBadge =
    answer.verdict === 'passed'
      ? { cls: 'ok', icon: <CheckCircle2 size={13} />, label: 'Ссылки подтверждены' }
      : answer.verdict === 'warnings'
        ? { cls: 'warn', icon: <AlertTriangle size={13} />, label: 'Есть предупреждения' }
        : answer.verdict === 'failed'
          ? { cls: 'err', icon: <ShieldAlert size={13} />, label: 'Ошибки в ссылках' }
          : { cls: 'neutral', icon: <AlertTriangle size={13} />, label: 'Без источников' };

  const v = answer.verification;
  const verifyBadge = v
    ? v.verdict === 'supported'
      ? { cls: 'ok', label: 'Сверка ИИ: подтверждено' }
      : v.verdict === 'partially'
        ? { cls: 'warn', label: 'Сверка ИИ: частично' }
        : v.verdict === 'unsupported'
          ? { cls: 'err', label: 'Сверка ИИ: не подтверждено' }
          : { cls: 'neutral', label: 'Сверка ИИ: неизвестно' }
    : null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) onExpand?.();
  };

  return (
    <div className="trust-bar">
      <button type="button" className="trust-header" onClick={toggle}>
        <div className="trust-badges">
          <span className={`trust-badge ${linkBadge.cls}`}>
            {linkBadge.icon}
            {linkBadge.label}
          </span>
          {verifyBadge ? (
            <span className={`trust-badge ${verifyBadge.cls}`}>
              <ShieldCheck size={13} />
              {verifyBadge.label}
            </span>
          ) : null}
          {answer.latency_ms ? (
            <span className="trust-badge neutral">{(answer.latency_ms / 1000).toFixed(1)} с</span>
          ) : null}
        </div>
        {open ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
      </button>

      {open ? (
        <div className="trust-details">
          <div>
            <strong>Модель ответа:</strong> {answer.model || 'не указана'} ({answer.provider || '—'})
            {answer.attempt > 1 ? ` · попытка №${answer.attempt}` : ''}
          </div>
          {v ? (
            <div>
              <strong>Проверяющая модель:</strong> {v.model || 'не указана'} ({v.provider || '—'})
              {v.latency_ms ? ` · ${(v.latency_ms / 1000).toFixed(1)} с` : ''}
            </div>
          ) : null}
          {answer.issues && answer.issues.length > 0 ? (
            <div>
              <strong>Замечания проверки ссылок:</strong>
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                {answer.issues.map((iss, i) => (
                  <li key={i}>{iss.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {v?.issues && v.issues.length > 0 ? (
            <div>
              <strong>Замечания второй модели:</strong>
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                {v.issues.map((iss, i) => (
                  <li key={i}>{iss.message || iss.problem || iss.claim}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {v?.missing ? (
            <div>
              <strong>Что стоит уточнить:</strong> {v.missing}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
