/** Date -> 'YYYY-MM-DD' (로컬 시간 기준) */
export function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 오늘이 주일이면 오늘, 아니면 지난 주일 */
export function lastSunday(): string {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  return toYmd(d);
}

/** '2026-01-04' -> '1월 4일' */
export function shortDate(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}월 ${Number(d)}일`;
}

/** 'YYYY-MM-DD' -> 로컬 시간 Date */
export function fromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** 날짜에 n 주를 더함 */
export function addWeeks(ymd: string, n: number): string {
  const d = fromYmd(ymd);
  d.setDate(d.getDate() + n * 7);
  return toYmd(d);
}

/** 그 해의 몇 번째 주일인지 (1월 첫 주일 = 1주차) */
export function weekOfYear(ymd: string): number {
  const date = fromYmd(ymd);
  const jan1 = new Date(date.getFullYear(), 0, 1);
  const dayOfYear = Math.round((date.getTime() - jan1.getTime()) / 86_400_000) + 1;
  return Math.ceil(dayOfYear / 7);
}

/** 주일 표시: '2026-12-13' -> '50주차 - 2026년 12월 13일' */
export function sundayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${weekOfYear(ymd)}주차 - ${y}년 ${m}월 ${d}일`;
}

/** 이번 주일부터 작년 1월 첫 주일까지 (최신순) */
export function recentSundays(): string[] {
  const latest = lastSunday();
  const from = `${fromYmd(latest).getFullYear() - 1}-01-01`;
  const list: string[] = [];
  for (let d = latest; d >= from; d = addWeeks(d, -1)) list.push(d);
  return list;
}
