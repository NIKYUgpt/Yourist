export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRuDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatTimeHm(isoDateTime: string): string {
  const dt = new Date(isoDateTime);
  if (Number.isNaN(dt.getTime())) return '';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function getSessionTtlStatus(expiresAtIso: string): {
  expired: boolean;
  label: string;
} {
  const exp = new Date(expiresAtIso).getTime();
  if (Number.isNaN(exp)) {
    return { expired: false, label: 'Сеанс активен' };
  }
  const diffMs = exp - Date.now();
  if (diffMs <= 0) {
    return { expired: true, label: 'Сеанс завершён (только чтение)' };
  }
  const hours = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (hours >= 1) {
    return { expired: false, label: `Защита ПДн: ещё ${hours} ч ${mins} мин` };
  }
  return { expired: false, label: `Защита ПДн: ещё ${Math.max(1, mins)} мин` };
}

export function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}
