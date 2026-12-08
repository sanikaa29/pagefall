/** Local date as "YYYY-MM-DD", `daysAgo` days before today (the reader's own calendar day). */
export function dayKey(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Pages older than this many days are dropped (the streak and goal only look back this far). */
export const KEEP_DAYS = 90;
