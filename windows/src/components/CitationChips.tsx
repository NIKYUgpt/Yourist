import { AlertTriangle, BookOpen, XCircle } from 'lucide-react';
import type { CitationOut } from '../types/api';
import { formatRuDate } from '../utils/date';

interface CitationChipsProps {
  citations: CitationOut[];
  onPressCitation: (citation: CitationOut) => void;
}

export function CitationChips({ citations, onPressCitation }: CitationChipsProps) {
  if (!citations || citations.length === 0) return null;

  return (
    <div className="citations-wrap">
      {citations.map((c, idx) => {
        const isErr = c.status === 'not_found' || c.status === 'repealed' || c.severity === 'error';
        const isWarn =
          !isErr &&
          (c.status === 'unit_not_found' || c.status === 'not_in_sources' || c.severity === 'warning');
        return (
          <button
            key={`${c.key}-${idx}`}
            type="button"
            className={`citation-chip ${isErr ? 'err' : isWarn ? 'warn' : ''}`}
            onClick={() => onPressCitation(c)}
            title={c.message || 'Открыть текст статьи'}
          >
            {isErr ? <XCircle size={13} /> : isWarn ? <AlertTriangle size={13} /> : <BookOpen size={13} />}
            <span>{c.text}</span>
            {c.changes_on && c.changes_on.length > 0 ? (
              <span className="citation-future">изменится {formatRuDate(c.changes_on[0])}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
