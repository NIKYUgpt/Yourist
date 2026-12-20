import { ShieldCheck } from 'lucide-react';

export function PrivacyPill({ pii }: { pii: Record<string, number> }) {
  const entries = Object.entries(pii || {}).filter(([, count]) => count > 0);
  if (entries.length === 0) {
    return (
      <div className="privacy-pill">
        <ShieldCheck size={13} />
        <span>ПДн не обнаружены · защита 152-ФЗ</span>
      </div>
    );
  }
  const summary = entries.map(([cat, count]) => `${cat}: ${count}`).join(' · ');
  return (
    <div className="privacy-pill">
      <ShieldCheck size={13} />
      <span>Обезличено до отправки в ИИ ({summary})</span>
    </div>
  );
}
