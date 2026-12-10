/**
 * The books and passages: from Supabase when online, from the bundled sample
 * (assets/feed_sample.json, built by pipeline/make_feed_sample.py) when not.
 *
 * Every passage the app has seen sits in one in-memory cache, `byId`:
 *   - at startup it holds the bundled sample (~40 passages per book) plus
 *     passages downloaded earlier (saved on the phone, so shelves and the
 *     last book you read still work offline);
 *   - fetchPassages / fetchFeedIndex / fetchChapter add to it from the cloud.
 * Screens read it with getPassage(), and `useCatalog()` re-renders them when
 * new passages arrive.
 *
 * Ids: a book is known by its Project Gutenberg number (1342 = Pride and
 * Prejudice), and a passage id is "<book>-<position>", e.g. "1342-0007". The
 * database has its own book ids; `cloudBooks` maps between the two.
 */
import { useSyncExternalStore } from 'react';
import { KEYS, load, save } from './storage';
import { cloudEnabled, supabase } from './supabase';
import type { Genre } from './theme';

export type Book = {
  title: string;
  author: string;
  genre: Genre;
  url: string; // the book's Project Gutenberg page
  passageCount: number | null; // passages in the whole book (null until the cloud's book list has loaded)
  year: number | null; // first published (assets/book_meta.json, from pipeline/make_book_meta.py)
  words: number; // the whole book's word count (for page estimates)
};

export type Passage = {
  id: string; // "<book_id>-<position>", e.g. "1342-0000"
  book_id: number; // Gutenberg number
  position: number; // order within the book
  chapter_hint: string;
  word_count: number;
  text: string; // paragraphs separated by blank lines
  card_text?: string | null; // feed cards only: the best 100-160 word window, ending on a cliffhanger
  hook_score?: number | null; // 0-10, from the local LLM (Step 5)
  setup?: string | null; // AI-picked cards: one spoiler-free line of context, shown above the text
  moods?: string[]; // AI-picked cards: 1-3 mood ids (lib/ai.ts MOODS)
};

type SampleBook = Omit<Book, 'passageCount' | 'year' | 'words'>;
type FeedSample = { books: Record<string, SampleBook>; passages: (Passage & { hook: boolean })[] };

// require() rather than import: TypeScript would otherwise try to infer a
// type from the whole 3 MB file.
const sample = require('../../assets/feed_sample.json') as FeedSample;
const meta = require('../../assets/book_meta.json') as Record<string, { year: number | null; words: number }>;

/** The bundled feed cards: the feed's offline fallback. */
export const sampleFeedIds: string[] = sample.passages.filter((p) => p.hook).map((p) => p.id);

// ---- The cache, and re-rendering when it changes ----------------------------

const byId = new Map<string, Passage>(sample.passages.map((p) => [p.id, p]));
const sampleIds = new Set(byId.keys());
let version = 0;
const subscribers = new Set<() => void>();
const changed = () => {
  version++;
  subscribers.forEach((fn) => fn());
};

/** Re-render when passages or the book list arrive. Returns a number that changes each time. */
export function useCatalog(): number {
  return useSyncExternalStore(
    (fn) => (subscribers.add(fn), () => subscribers.delete(fn)),
    () => version,
  );
}

// Downloaded passages kept on the phone: the most recent ones, up to a limit
// (~250 words each, so 800 is about 1.5 MB).
const KEEP_DOWNLOADED = 800;
let downloaded: string[] = []; // ids, oldest first

function addPassages(list: Passage[]) {
  if (!list.length) return;
  for (const p of list) {
    byId.set(p.id, p);
    if (!sampleIds.has(p.id)) downloaded = [...downloaded.filter((id) => id !== p.id), p.id];
  }
  downloaded = downloaded.slice(-KEEP_DOWNLOADED);
  save(KEYS.passages, downloaded.map((id) => byId.get(id)).filter(Boolean));
  changed();
}

// ---- Books ----------------------------------------------------------------

type CloudBook = { id: number; gutenberg_id: number; passage_count: number };
let cloudBooks = new Map<number, CloudBook>(); // Gutenberg number -> database row

// At startup: bring back what was downloaded before.
const restored = Promise.all([
  load<Passage[]>(KEYS.passages).then((list) => {
    for (const p of list ?? []) byId.set(p.id, p);
    downloaded = (list ?? []).map((p) => p.id);
  }),
  load<CloudBook[]>(KEYS.books).then((rows) => {
    if (rows) cloudBooks = new Map(rows.map((b) => [b.gutenberg_id, b]));
  }),
]).then(changed);

/** The book's Gutenberg number, from a passage id ("1342-0007" -> 1342). */
export const bookIdOf = (passageId: string) => Number(passageId.split('-')[0]);
/** Its position in the book ("1342-0007" -> 7). */
export const positionOf = (passageId: string) => Number(passageId.split('-')[1]);

export function makeId(bookId: number, position: number): string {
  return `${bookId}-${String(position).padStart(4, '0')}`;
}

export function getBook(bookId: number): Book {
  const m = meta[String(bookId)];
  return {
    ...sample.books[String(bookId)],
    passageCount: cloudBooks.get(bookId)?.passage_count ?? null,
    year: m?.year ?? null,
    words: m?.words ?? 0,
  };
}

/** Download the book list (49 small rows) once per launch. */
let booksRequest: Promise<boolean> | null = null;
export function loadBooks(): Promise<boolean> {
  if (!cloudEnabled) return Promise.resolve(false);
  booksRequest ??= (async () => {
    const { data, error } = await supabase.from('books').select('id, gutenberg_id, passage_count');
    if (error || !data) {
      booksRequest = null; // try again next time
      return cloudBooks.size > 0;
    }
    cloudBooks = new Map(data.map((b) => [b.gutenberg_id, b]));
    save(KEYS.books, data);
    changed();
    return true;
  })();
  return booksRequest;
}

// ---- Passages -------------------------------------------------------------

export function getPassage(id: string): Passage | undefined {
  return byId.get(id);
}

// Every column but the embedding. The database's book_id is its own id, so
// we work out the Gutenberg number from the passage id instead.
const COLUMNS = 'id, position, chapter_hint, word_count, text, card_text, hook_score, setup, moods';
const fromRow = (row: Omit<Passage, 'book_id'>): Passage => ({ ...row, book_id: bookIdOf(row.id) });

/**
 * Make sure these passages are in the cache, downloading the missing ones.
 * Returns false if the download failed (offline).
 */
export async function fetchPassages(ids: string[]): Promise<boolean> {
  await restored;
  const missing = [...new Set(ids)].filter((id) => !byId.has(id));
  if (!missing.length) return true;
  if (!cloudEnabled) return false;
  for (let i = 0; i < missing.length; i += 100) {
    const { data, error } = await supabase.from('passages').select(COLUMNS).in('id', missing.slice(i, i + 100));
    if (error || !data) return false;
    addPassages(data.map(fromRow));
  }
  return true;
}

/**
 * The ids of every feed card in the cloud (~1,500; just the ids, the text
 * comes 20 cards at a time with fetchPassages). null when offline.
 */
export async function fetchFeedIndex(): Promise<string[] | null> {
  if (!cloudEnabled) return null;
  const ids: string[] = [];
  // The API returns at most 1,000 rows per request, so we ask page by page.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('passages')
      .select('id')
      .not('card_text', 'is', null)
      .order('id')
      .range(from, from + 999);
    if (error || !data) return null;
    ids.push(...data.map((r) => r.id));
    if (data.length < 1000) return ids;
  }
}

const CHAPTER_LIMIT = 40; // at most this many passages per request (long chapters come in parts)

/** The first chapter of a run of passages (passages without a chapter heading stay with it). */
function firstChapter(rows: Passage[]): { rows: Passage[]; complete: boolean } {
  const chapter = rows[0]?.chapter_hint;
  const end = rows.findIndex((p, i) => i > 0 && p.chapter_hint !== '' && p.chapter_hint !== chapter);
  return end === -1 ? { rows, complete: false } : { rows: rows.slice(0, end), complete: true };
}

/**
 * The reader's next piece of a book: passages from `fromPosition` to the end
 * of that chapter (or CHAPTER_LIMIT passages, if the chapter is longer).
 *
 * Passages already on the device are used first; only the rest is
 * downloaded (CHAPTER_LIMIT at a time, so what comes after this chapter is
 * then on the device for the next call). Returns null when offline.
 */
export async function fetchChapter(bookId: number, fromPosition: number): Promise<Passage[] | null> {
  await restored;
  if (!(await loadBooks())) return null;
  const book = cloudBooks.get(bookId);
  if (!book) return null;

  // What the device already has, from fromPosition on, without gaps.
  const have: Passage[] = [];
  for (let pos = fromPosition; byId.has(makeId(bookId, pos)) && have.length < CHAPTER_LIMIT; pos++) {
    have.push(byId.get(makeId(bookId, pos))!);
  }
  const fromCache = firstChapter(have);
  const bookEnds = fromPosition + have.length >= book.passage_count;
  if (have.length && (fromCache.complete || have.length >= CHAPTER_LIMIT || bookEnds)) return fromCache.rows;

  const { data, error } = await supabase
    .from('passages')
    .select(COLUMNS)
    .eq('book_id', book.id)
    .gte('position', fromPosition + have.length)
    .order('position')
    .limit(CHAPTER_LIMIT);
  if (error || !data) return null;
  const rows = data.map(fromRow);
  addPassages(rows);
  return firstChapter([...have, ...rows]).rows;
}

/**
 * The reader going backwards: the chapter (or the rest of the chapter) that
 * ends just before `beforePosition`. Turning back past the first loaded page,
 * or opening the book mid-chapter (to find where that chapter starts, for its
 * opening page and page numbers).
 *
 * `boundary` is true when the rows start exactly at a chapter's first passage
 * (or the book's); false when the chapter is longer than one request, and
 * there's more of it before.
 */
export async function fetchBefore(
  bookId: number,
  beforePosition: number,
): Promise<{ rows: Passage[]; boundary: boolean } | null> {
  if (beforePosition <= 0) return { rows: [], boundary: true };
  await restored;
  const from = Math.max(0, beforePosition - CHAPTER_LIMIT);
  let rows: Passage[] = [];
  for (let pos = from; pos < beforePosition && byId.has(makeId(bookId, pos)); pos++) rows.push(byId.get(makeId(bookId, pos))!);
  if (rows.length < beforePosition - from) {
    if (!(await loadBooks())) return null;
    const book = cloudBooks.get(bookId);
    if (!book) return null;
    const { data, error } = await supabase
      .from('passages')
      .select(COLUMNS)
      .eq('book_id', book.id)
      .gte('position', from)
      .lt('position', beforePosition)
      .order('position');
    if (error || !data) return null;
    rows = data.map(fromRow);
    addPassages(rows);
  }
  if (!rows.length) return { rows: [], boundary: true };

  // Each row's chapter ('' continues the one before), then the trailing rows in the last row's chapter.
  const chapterOf: (string | undefined)[] = [];
  rows.forEach((r, i) => chapterOf.push(r.chapter_hint !== '' ? r.chapter_hint : chapterOf[i - 1]));
  const last = chapterOf.at(-1);
  let start = rows.length - 1;
  while (start > 0 && chapterOf[start - 1] === last) start--;
  return { rows: rows.slice(start), boundary: start > 0 || rows[0].position === 0 };
}

/**
 * Offline: the passage plus the ones that follow it in the book, as far as the
 * cache goes (we stop at the first gap in positions).
 */
export function passageWithContinuation(start: Passage): Passage[] {
  const result = [start];
  let next = byId.get(makeId(start.book_id, start.position + 1));
  while (next) {
    result.push(next);
    next = byId.get(makeId(next.book_id, next.position + 1));
  }
  return result;
}

/** How many passages of each book the bundled sample has (progress fallback when the book list hasn't loaded). */
export function knownPassageCount(bookId: number): number {
  let n = 0;
  for (const id of sampleIds) if (bookIdOf(id) === bookId) n++;
  return n;
}

/** Rough reading time at 230 words per minute, e.g. "about 1 min read". */
export function readingTime(words: number): string {
  const seconds = Math.round((words / 230) * 60);
  return seconds < 60 ? `about ${seconds} s read` : `about ${Math.round(seconds / 60)} min read`;
}
