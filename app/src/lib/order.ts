/**
 * Feed ordering (of passage ids): a plain shuffle for "All", and a taste-based
 * order for "For you". (Step 5 replaces this with the embedding recommender.)
 */
import { bookIdOf, getBook } from './data';
import type { Scores } from './taste';

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const EXPLORATION = 0.15; // share of cards placed at random, so we keep testing other genres
const JITTER = 0.6; // random nudge so the feed is a mix, not one solid block per genre

/**
 * "For you" order. Each card gets a sort key:
 *   - usually its genre's taste score, scaled to -1..1 by the largest score,
 *   - but for 15% of cards a random value instead (exploration),
 *   - plus a small random jitter.
 * Cards are then sorted by key, highest first. Favourite genres come first
 * without completely hiding the others.
 */
export function forYouOrder(passageIds: string[], scores: Scores): string[] {
  const maxAbs = Math.max(1, ...Object.values(scores).map(Math.abs));
  return passageIds
    .map((id) => {
      const taste = scores[getBook(bookIdOf(id)).genre] / maxAbs;
      const base = Math.random() < EXPLORATION ? Math.random() * 2 - 1 : taste;
      return { id, key: base + Math.random() * JITTER };
    })
    .sort((a, b) => b.key - a.key)
    .map(({ id }) => id);
}
