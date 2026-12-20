import { useEffect, useMemo, useState } from 'react';
import { Users, X } from 'lucide-react';
import type {
  IdentityGroup,
  IdentityRequiredDetail,
  PendingQuestionPayload,
  PersonBinding,
  PersonResolution,
} from '../types/api';
import { buildHighlightSegments, sliceCodePoints } from '../utils/unicode';

interface IdentityModalProps {
  visible: boolean;
  detail: IdentityRequiredDetail | null;
  pendingPayload: PendingQuestionPayload | null;
  submitting: boolean;
  errorText: string | null;
  onConfirm: (resolution: PersonResolution) => void;
  onCancel: () => void;
}

const MENTION_COLORS = [
  { bg: '#e3eefb', border: '#5a8cc4', text: '#163554' },
  { bg: '#fbebd6', border: '#c9892b', text: '#6d440a' },
  { bg: '#e5f5ec', border: '#3e9b6b', text: '#164e31' },
  { bg: '#f5e8f9', border: '#9e61b8', text: '#4f2462' },
];

// Уникальный префикс на каждый новый вопрос; при повторе того же pendingPayload (напр. 422) — сохраняется
const questionIds = new WeakMap<PendingQuestionPayload, string>();
let serial = 0;

export function getQuestionPrefix(payload: PendingQuestionPayload | null): string {
  if (!payload) return 'empty';
  if (!questionIds.has(payload)) {
    questionIds.set(payload, `${Date.now().toString(36)}_${(++serial).toString(36)}`);
  }
  return questionIds.get(payload)!;
}

export function makePersonId(prefix: string, groupIndex: number, mentionIndex: number): string {
  return `person_${prefix}_${groupIndex}_${mentionIndex}`;
}

export function buildGroupBindings(
  groups: IdentityGroup[],
  modeByGroup: Record<number, 'same' | 'different'>,
  chosenCandidateByGroup: Record<number, string>,
  prefix: string,
): PersonBinding[] {
  const bindings: PersonBinding[] = [];
  groups.forEach((group, gIdx) => {
    const mode = modeByGroup[gIdx] || 'different';
    if (mode === 'same') {
      const target =
        chosenCandidateByGroup[gIdx] || group.candidates?.[0] || makePersonId(prefix, gIdx, 0);
      group.mentions.forEach((m) => {
        bindings.push({ start: m.start, end: m.end, participant: target });
      });
    } else {
      group.mentions.forEach((m, mIdx) => {
        bindings.push({
          start: m.start,
          end: m.end,
          participant: makePersonId(prefix, gIdx, mIdx),
        });
      });
    }
  });
  return bindings;
}

export function IdentityModal({
  visible,
  detail,
  pendingPayload,
  submitting,
  errorText,
  onConfirm,
  onCancel,
}: IdentityModalProps) {
  const [modeByGroup, setModeByGroup] = useState<Record<number, 'same' | 'different'>>({});
  const [chosenCandidateByGroup, setChosenCandidateByGroup] = useState<Record<number, string>>({});

  const prefix = getQuestionPrefix(pendingPayload);

  useEffect(() => {
    if (!detail) return;
    const initModes: Record<number, 'same' | 'different'> = {};
    const initCandidates: Record<number, string> = {};
    detail.groups.forEach((g, idx) => {
      initModes[idx] = 'different';
      if (g.candidates && g.candidates.length > 0) {
        initCandidates[idx] = g.candidates[0];
      }
    });
    setModeByGroup(initModes);
    setChosenCandidateByGroup(initCandidates);
  }, [detail, prefix]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onCancel]);

  const sourceText = useMemo(() => {
    if (pendingPayload?.kind === 'text' && pendingPayload.text) {
      return pendingPayload.text;
    }
    return detail?.masked_text || '';
  }, [detail?.masked_text, pendingPayload]);

  const ranges = useMemo(() => {
    if (!detail) return [];
    const list: Array<{ start: number; end: number; mentionIndex: number }> = [];
    let counter = 0;
    detail.groups.forEach((g) => {
      g.mentions.forEach((m) => {
        list.push({ start: m.start, end: m.end, mentionIndex: counter });
        counter += 1;
      });
    });
    return list;
  }, [detail]);

  const segments = useMemo(() => buildHighlightSegments(sourceText, ranges), [ranges, sourceText]);

  if (!visible || !detail) return null;

  const handleConfirm = () => {
    const bindings = buildGroupBindings(detail.groups, modeByGroup, chosenCandidateByGroup, prefix);
    onConfirm({ text_sha256: detail.text_sha256, bindings });
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Users size={19} color="var(--accent)" />
            <h3>Уточнение участников (409)</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {detail.message}
          </p>

          {errorText ? <div className="alert alert-danger">{errorText}</div> : null}

          <div className="highlight-box">
            {segments.map((seg, i) => {
              if (seg.mentionIndex === null) return <span key={i}>{seg.text}</span>;
              const col = MENTION_COLORS[seg.mentionIndex % MENTION_COLORS.length];
              return (
                <span
                  key={i}
                  className="mention-chip"
                  style={{
                    backgroundColor: col.bg,
                    borderColor: col.border,
                    color: col.text,
                  }}
                >
                  {seg.text}
                </span>
              );
            })}
          </div>

          {detail.groups.map((group, gIdx) => {
            const current = modeByGroup[gIdx] || 'different';
            const candidates = group.candidates || [];
            const chosen = chosenCandidateByGroup[gIdx] || candidates[0];
            return (
              <div key={gIdx} className="mention-group">
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  Упоминания:{' '}
                  {group.mentions
                    .map((m) => m.text || sliceCodePoints(sourceText, m.start, m.end) || m.placeholder)
                    .join(' · ')}
                </div>
                <div className="mode-chips">
                  <button
                    type="button"
                    className={`mode-chip ${current === 'same' ? 'active' : ''}`}
                    onClick={() => setModeByGroup((prev) => ({ ...prev, [gIdx]: 'same' }))}
                  >
                    Один и тот же человек
                  </button>
                  <button
                    type="button"
                    className={`mode-chip ${current === 'different' ? 'active' : ''}`}
                    onClick={() => setModeByGroup((prev) => ({ ...prev, [gIdx]: 'different' }))}
                  >
                    Разные люди
                  </button>
                </div>
                {current === 'same' && candidates.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {candidates.map((cand, cIdx) => (
                      <button
                        key={cand}
                        type="button"
                        className={`mode-chip ${chosen === cand ? 'active' : ''}`}
                        style={{ flex: 'none', padding: '5px 10px', fontSize: 12 }}
                        onClick={() =>
                          setChosenCandidateByGroup((prev) => ({ ...prev, [gIdx]: cand }))
                        }
                      >
                        {cand} (уже в диалоге #{cIdx + 1})
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onCancel} disabled={submitting}>
            Отмена
          </button>
          <button type="button" className="primary-btn" onClick={handleConfirm} disabled={submitting}>
            {submitting ? 'Отправляем…' : 'Подтвердить и продолжить'}
          </button>
        </div>
      </div>
    </div>
  );
}
