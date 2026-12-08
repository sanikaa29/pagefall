/**
 * The Bookshelf's four shelves and how books are arranged on them.
 *
 *   completed  "Completed": whole books read to the end in the reader
 *   read       "Read": passages you opened with Continue reading and read
 *   saved      bookmarked passages
 *   liked      hearted passages
 *
 * Each shelf holds books; a book holds the passages of that book on that
 * shelf, newest first (its "hook" is the newest one). A Completed book is the
 * whole book, so it holds no passages (`whole` is true).
 */
import { useEffect } from 'react';
import { fetchPassages, getBook, getPassage, useCatalog, type Passage } from './data';
import { useReading } from './reading';
import { useTaste } from './taste';
import { GENRES } from './theme';

export const SHELF_KINDS = ['completed', 'read', 'saved', 'liked'] as const;
export type ShelfKind = (typeof SHELF_KINDS)[number];

type Icon = 'trophy' | 'checkmark-done' | 'bookmark' | 'heart';
export const SHELVES: Record<ShelfKind, { title: string; icon: Icon; empty: string }> = {
  completed: {
    title: 'Completed',
    icon: 'trophy',
    empty: 'No whole books yet. Open one with “Continue reading” and read it to the last page.',
  },
  read: {
    title: 'Read',
    icon: 'checkmark-done',
    empty: 'Nothing read yet. Tap “Continue reading” and read the passage.',
  },
  saved: { title: 'Saved', icon: 'bookmark', empty: 'Nothing saved yet. Tap the bookmark to keep a page for later.' },
  liked: { title: 'Liked', icon: 'heart', empty: 'Nothing liked yet. Double-tap a page you love.' },
};

export type ShelfBook = { bookId: number; passages: Passage[]; whole?: boolean };

/** Group passage ids (stored oldest first) into books, most recently added first. */
export function booksFrom(ids: string[]): ShelfBook[] {
  const groups = new Map<number, Passage[]>();
  for (const id of [...ids].reverse()) {
    const p = getPassage(id);
    if (!p) continue; // not downloaded yet (useShelf fetches it)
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
 * The books on a shelf, and a toggle to take a passage off (or put it back,
 * for Undo). Read and Completed are history, so they have no toggle.
 * Passages that aren't on the phone yet (e.g. saved on another phone) are
 * downloaded, and the shelf fills in when they arrive.
 */
export function useShelf(kind: ShelfKind): { books: ShelfBook[]; toggle?: (id: string) => void } {
  useCatalog();
  const { saved, hearted, toggleSave, toggleHeart } = useTaste();
  const { finished, completedBooks } = useReading();
  const ids = kind === 'saved' ? saved : kind === 'liked' ? hearted : kind === 'read' ? finished : [];

  const missing = ids.filter((id) => !getPassage(id)).join(',');
  useEffect(() => {
    if (missing) fetchPassages(missing.split(','));
  }, [missing]);

  if (kind === 'completed') return { books: completedBooks.map((bookId) => ({ bookId, passages: [], whole: true })) };
  const books = booksFrom(ids);
  if (kind === 'saved') return { books, toggle: toggleSave };
  if (kind === 'liked') return { books, toggle: toggleHeart };
  return { books };
}
