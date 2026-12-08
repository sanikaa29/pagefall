/**
 * A plain shuffle, for the "All" feed (and the offline fallback). The other
 * feeds are ranked by the database's match_feed() since Step 5 (lib/ai.ts).
 */

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
