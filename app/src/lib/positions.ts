/**
 * Where you are in each book: a passage id plus a character offset into that
 * passage's text. Not a page number, because page numbers change with the
 * reading mode, text size, font and screen; "1342-0042 at character 812" is
 * the same spot everywhere.
 *
 * Saved on the phone (pf-positions) and in the cloud's
 * user_profile.reading_positions (sent with the other profile changes, see
 * sync.ts), so another phone opens the book where you left off. When both
 * have a spot for a book, the more recent one wins.
 */
import { profileChanged } from './sync';
import { KEYS, listenRemote, load, save } from './storage';

export type Position = { pid: string; offset: number; at: string };
export type Positions = Record<string, Position>; // by Gutenberg book id

let positions: Positions = {};
const ready = load<Positions>(KEYS.positions).then((stored) => {
  positions = newest(stored ?? {}, positions);
});

// Sign-out wipes this phone's copy.
listenRemote<Positions>(KEYS.positions, (merge) => {
  positions = merge ? merge(positions) : {};
});

/** Both sets, keeping the more recent spot for each book. */
function newest(a: Positions, b: Positions): Positions {
  const out = { ...a };
  for (const [book, p] of Object.entries(b)) if (!out[book] || out[book].at < p.at) out[book] = p;
  return out;
}

/** The saved spot in a book, once the phone's copy has loaded. */
export async function getPosition(bookId: number): Promise<Position | undefined> {
  await ready;
  return positions[String(bookId)];
}

let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Remember the spot (called as you turn pages or scroll). Saved on the phone
 * at once; sent to the cloud a few seconds after you stop, so flicking
 * through pages doesn't send a change per page.
 */
export function setPosition(bookId: number, pid: string, offset: number) {
  positions = { ...positions, [String(bookId)]: { pid, offset: Math.max(0, Math.round(offset)), at: new Date().toISOString() } };
  save(KEYS.positions, positions);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => profileChanged({ reading_positions: positions }), 4000);
}

/** Spots from the cloud (sync.ts pull). */
export function mergePositions(remote: Positions) {
  positions = newest(positions, remote);
  save(KEYS.positions, positions);
}
