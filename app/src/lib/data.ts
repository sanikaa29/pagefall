/**
 * The passages bundled with the app, built by pipeline/make_feed_sample.py.
 *
 * The sample holds ~40 passages per book: "hook" passages that appear as feed
 * cards, each followed by the next couple of passages so the reader can show
 * what happens next. (From Step 4 on, Supabase will serve whole books.)
 */
import type { Genre } from './theme';

export type Book = {
  title: string;
  author: string;
  genre: Genre;
  url: string; // the book's Project Gutenberg page
};

export type Passage = {
  id: string; // "<book_id>-<position>", e.g. "1342-0000"
  book_id: number;
  position: number; // order within the book
  chapter_hint: string;
  word_count: number;
  hook: boolean; // true = show as a feed card
  hook_score: number;
  text: string; // paragraphs separated by blank lines
  card_text?: string; // feed cards only: the best 100-160 word window, ending on a cliffhanger
};

type FeedSample = { books: Record<string, Book>; passages: Passage[] };

// require() rather than import: TypeScript would otherwise try to infer a
// type from the whole 3 MB file.
const sample = require('../../assets/feed_sample.json') as FeedSample;

export const allPassages: Passage[] = sample.passages;
export const feedPassages: Passage[] = allPassages.filter((p) => p.hook);

const byId = new Map(allPassages.map((p) => [p.id, p]));

export function getPassage(id: string): Passage | undefined {
  return byId.get(id);
}

export function getBook(bookId: number): Book {
  return sample.books[String(bookId)];
}

/**
 * The passage plus the ones that follow it in the book, as far as the sample
 * goes (we stop at the first gap in positions).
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

function makeId(bookId: number, position: number): string {
  return `${bookId}-${String(position).padStart(4, '0')}`;
}

/** Rough reading time at 230 words per minute, e.g. "about 1 min read". */
export function readingTime(words: number): string {
  const seconds = Math.round((words / 230) * 60);
  return seconds < 60 ? `about ${seconds} s read` : `about ${Math.round(seconds / 60)} min read`;
}
