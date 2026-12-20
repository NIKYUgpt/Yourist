import { useEffect, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { isValidIsoDate, todayIsoDate } from '../utils/date';

interface DatePickerModalProps {
  visible: boolean;
  currentDate: string;
  onSelect: (isoDate: string) => void;
  onClose: () => void;
}

const PRESETS = [
  { label: 'Сегодня', value: () => todayIsoDate() },
  { label: '01.09.2026', value: () => '2026-09-01' },
  { label: '01.03.2026', value: () => '2026-03-01' },
  { label: '01.09.2024', value: () => '2024-09-01' },
  { label: '14.07.2022', value: () => '2022-07-14' },
];

export function DatePickerModal({ visible, currentDate, onSelect, onClose }: DatePickerModalProps) {
  const [draft, setDraft] = useState(currentDate);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(currentDate);
    setError(null);
  }, [currentDate, visible]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  if (!visible) return null;

  const apply = () => {
    if (!isValidIsoDate(draft)) {
      setError('Укажите корректную дату в формате ГГГГ-ММ-ДД.');
      return;
    }
    onSelect(draft);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog narrow" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={18} color="var(--accent)" />
            <h3>Машина времени ТК РФ</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Выберите дату редакции Трудового кодекса РФ. При смене даты внутри открытого чата
            создастся новый диалог.
          </p>

          <div className="field">
            <label htmlFor="law-date-input">Дата редакции</label>
            <input
              id="law-date-input"
              type="date"
              className="text-input"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
            />
          </div>

          <div className="preset-grid">
            {PRESETS.map((p) => {
              const val = p.value();
              return (
                <button
                  key={p.label}
                  type="button"
                  className="secondary-btn"
                  style={{
                    fontSize: 12.5,
                    padding: '6px 10px',
                    borderColor: draft === val ? 'var(--accent)' : undefined,
                  }}
                  onClick={() => {
                    setDraft(val);
                    setError(null);
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {error ? <div className="alert alert-danger">{error}</div> : null}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="primary-btn" onClick={apply}>
            Применить
          </button>
        </div>
      </div>
    </div>
  );
}
