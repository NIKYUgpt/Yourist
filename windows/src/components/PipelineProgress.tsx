import type { QuestionSource } from '../types/api';

const LABELS: Record<QuestionSource, string> = {
  text: 'Обезличивание → поиск норм ТК РФ → ответ и проверка ссылок…',
  voice: 'Распознавание речи → обезличивание → поиск норм ТК РФ → ответ и проверка…',
  photo: 'Распознавание документа (OCR) → обезличивание → проверка норм ТК РФ…',
};

export function PipelineProgress({ source }: { source: QuestionSource }) {
  return (
    <div className="pipeline-card">
      <div className="spinner spinner-sm" />
      <span>{LABELS[source]}</span>
    </div>
  );
}
