/**
 * Бэкенд Yourist (Python) передаёт диапазоны start/end для 409 person_identity_required
 * в Unicode code points, а не в UTF-16 code units (String.prototype.slice в JS).
 * Например, эмодзи 💼 занимает 2 UTF-16 unit, но 1 code point.
 */

export function toCodePoints(str: string): string[] {
  return Array.from(str);
}

export function sliceCodePoints(str: string, start: number, end: number): string {
  const cps = toCodePoints(str);
  return cps.slice(Math.max(0, start), Math.min(cps.length, end)).join('');
}

export interface HighlightSegment {
  text: string;
  mentionIndex: number | null; // null = обычный текст
}

/**
 * Разбивает строку на обычные и подсвеченные сегменты по непересекающимся
 * диапазонам в Unicode code points.
 */
export function buildHighlightSegments(
  sourceText: string,
  ranges: Array<{ start: number; end: number; mentionIndex: number }>,
): HighlightSegment[] {
  const cps = toCodePoints(sourceText);
  const sorted = [...ranges]
    .filter((r) => r.start >= 0 && r.end > r.start && r.start < cps.length)
    .sort((a, b) => a.start - b.start);

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const range of sorted) {
    const start = Math.max(cursor, range.start);
    const end = Math.min(cps.length, range.end);
    if (start >= end) continue;

    if (start > cursor) {
      segments.push({
        text: cps.slice(cursor, start).join(''),
        mentionIndex: null,
      });
    }
    segments.push({
      text: cps.slice(start, end).join(''),
      mentionIndex: range.mentionIndex,
    });
    cursor = end;
  }

  if (cursor < cps.length) {
    segments.push({
      text: cps.slice(cursor).join(''),
      mentionIndex: null,
    });
  }

  return segments;
}
