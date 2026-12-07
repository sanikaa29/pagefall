/**
 * The Bookshelf's three shelves and how books are arranged on them.
 *
 *   completed  "Read": passages you read to the end in the reader
 *              (a true "Completed" shelf for whole books comes after Step 4)
 *   saved      bookmarked passages
 *   liked      hearted passages
 *
 * Each shelf holds books; a book holds the passages of that book on that
 * shelf, newest first (its "hook" is the newest one).
 */
import { getBook, getPassage, type Passage } from './data';
import { useReading } from './reading';
import { useTaste } from './taste';
import { GENRES } from './theme';

export const SHELF_KINDS = ['completed', 'saved', 'liked'] as const;
export type ShelfKind = (typeof SHELF_KINDS)[number];

export const SHELVES: Record<ShelfKind, { title: string; icon: 'checkmark-done' | 'bookmark' | 'heart'; empty: string }> = {
  completed: {
    title: 'Read',
    icon: 'checkmark-done',
    empty: 'Nothing finished yet. Tap “Continue reading” and read to the end of a passage.',
  },
  saved: { title: 'Saved', icon: 'bookmark', empty: 'Nothing saved yet. Tap the bookmark to keep a page for later.' },
  liked: { title: 'Liked', icon: 'heart', empty: 'Nothing liked yet. Double-tap a page you love.' },
};

export type ShelfBook = { bookId: number; passages: Passage[] };

/** Group passage ids (stored oldest first) into books, most recently added first. */
export function booksFrom(ids: string[]): ShelfBook[] {
  const groups = new Map<number, Passage[]>();
  for (const id of [...ids].reverse()) {
    const p = getPassage(id);
    if (!p) continue; // e.g. a passage dropped from a newer sample
    groups.set(p.book_id, [...(groups.get(p.book_id) ?? []), p]);
  }
  return [...groups].map(([bookId, passages]) => ({ bookId, passages }));
}

/** Library order: by genre (same order as the feed chips), then by title. */
export function libraryOrder(books: ShelfBook[]): ShelfBook[] {
  return [...books].sort((a, b) => {
    const [x, y] = [getBook(a.bookId), getBook(b.bookId)];
    return GENRES.indexOf(x.genre) - GENRES.indexOf(y.genre) || x.title.localeCompare(y.title);
  });
}

/** A small number that's always the same for a book: used to vary spine height, width and shade. */
export function bookHash(bookId: number): number {
  let h = bookId * 2654435761;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h % 1000) / 1000; // 0..1
}

/**
 * The passage ids on a shelf, and a toggle to take one off (or put it back,
 * for Undo). The Read shelf is history, so it has no toggle.
 */
export function useShelf(kind: ShelfKind): { ids: string[]; toggle?: (id: string) => void } {
  const { saved, hearted, toggleSave, toggleHeart } = useTaste();
  const { finished } = useReading();
  if (kind === 'saved') return { ids: saved, toggle: toggleSave };
  if (kind === 'liked') return { ids: hearted, toggle: toggleHeart };
  return { ids: finished };
}
