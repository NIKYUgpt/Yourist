import { useEffect } from 'react';
import { BookOpen, History, X } from 'lucide-react';
import type { ArticleOut, CitationOut, PeriodOut } from '../types/api';
import { formatRuDate } from '../utils/date';

interface ArticleSheetProps {
  visible: boolean;
  loading: boolean;
  citation: CitationOut | null;
  article: ArticleOut | null;
  history: PeriodOut[];
  onClose: () => void;
}

export function ArticleSheet({
  visible,
  loading,
  citation,
  article,
  history,
  onClose,
}: ArticleSheetProps) {
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  if (!visible) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <BookOpen size={19} color="var(--accent)" />
            <h3 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {article?.title || citation?.text || 'Норма ТК РФ'}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '24px 0', justifyContent: 'center' }}>
              <div className="spinner spinner-sm" />
              <span style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
                Загружаем текст статьи из сервиса Corpus…
              </span>
            </div>
          ) : !article ? (
            <div className="alert alert-danger">
              Не удалось загрузить текст статьи. Проверьте доступность сервиса Corpus (:8001).
            </div>
          ) : (
            <>
              <div style={{ fontWeight: 700, fontFamily: 'var(--font-serif)', fontSize: 16 }}>
                {article.heading}
              </div>

              {article.path?.length > 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {article.path.join(' → ')}
                </div>
              ) : null}

              <div className="dialog-meta-row">
                <span className="meta-pill ok">
                  Редакция от {formatRuDate(article.text_valid_from)}
                </span>
                {article.text_valid_to ? (
                  <span className="meta-pill">до {formatRuDate(article.text_valid_to)}</span>
                ) : (
                  <span className="meta-pill ok">действует</span>
                )}
              </div>

              {article.notes?.length > 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                  {article.notes.join(' · ')}
                </div>
              ) : null}

              <div className="article-text">{article.text}</div>

              {history.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      letterSpacing: '0.05em',
                    }}
                  >
                    <History size={13} />
                    <span>ИСТОРИЯ РЕДАКЦИЙ</span>
                  </div>
                  {history.map((h, i) => (
                    <div key={`${h.valid_from}-${i}`} className="history-item">
                      <span>{h.heading || `Версия ${h.version_id ?? i + 1}`}</span>
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {formatRuDate(h.valid_from)} — {h.valid_to ? formatRuDate(h.valid_to) : 'н.в.'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
