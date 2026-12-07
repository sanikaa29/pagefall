/**
 * Reading progress, saved through storage.ts:
 *
 *  - Pages read per day, for the daily goal and the streak. A "page" is one
 *    passage: it counts when a feed card stays on screen for over 4 seconds,
 *    or when you read it in the reader. Each passage counts once per day.
 *  - Progress per book, for books opened with "Continue reading": which of
 *    the book's passages in our sample you've read.
 *  - Completed readings: passages you opened in the reader and read to the
 *    end (through every continuation page). The Bookshelf's "Read" shelf.
 *
 * The streak is the number of days in a row you hit your daily goal, ending
 * today (or yesterday, if today's goal isn't reached yet).
 */
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { allPassages } from './data';
import { useSettings } from './settings';
import { KEYS, usePersistedState } from './storage';

type ReadingState = {
  days: Record<string, string[]>; // "2026-12-07" -> passage ids counted that day
  books: Record<string, string[]>; // book id -> passage ids read in the reader
  finished: string[]; // passages read to the end in the reader, oldest first
};

type ReadingApi = {
  loaded: boolean;
  todayPages: number;
  goal: number;
  goalMet: boolean;
  streak: number;
  countPage: (passageId: string) => void;
  openBook: (bookId: number) => void;
  markRead: (bookId: number, passageId: string) => void;
  finished: string[];
  markFinished: (passageId: string) => void;
  progressOf: (bookId: number) => { read: number; total: number } | null; // null = never opened
};

const KEEP_DAYS = 90; // older days are dropped to keep storage small

const empty = (): ReadingState => ({ days: {}, books: {}, finished: [] });

/** Local date as "YYYY-MM-DD", `daysAgo` days before today. */
export function dayKey(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** How many passages of each book the bundled sample has (the progress bar's 100%). */
const passagesPerBook = new Map<number, number>();
for (const p of allPassages) passagesPerBook.set(p.book_id, (passagesPerBook.get(p.book_id) ?? 0) + 1);

const addOnce = (list: string[] | undefined, id: string) => (list?.includes(id) ? list : [...(list ?? []), id]);

const ReadingContext = createContext<ReadingApi | null>(null);

export function ReadingProvider({ children }: { children: ReactNode }) {
  const { dailyGoal } = useSettings();
  const [state, setState, loaded] = usePersistedState<ReadingState>(KEYS.reading, empty, (stored) => ({
    ...empty(),
    ...stored,
  }));

  // Stable callbacks, so the feed's scroll handlers can use them.
  const countPage = useCallback(
    (passageId: string) =>
      setState((s) => {
        const today = dayKey();
        if (s.days[today]?.includes(passageId)) return s; // already counted today
        const oldest = dayKey(KEEP_DAYS);
        const days = Object.fromEntries(Object.entries(s.days).filter(([day]) => day > oldest));
        return { ...s, days: { ...days, [today]: addOnce(days[today], passageId) } };
      }),
    [setState],
  );

  const openBook = useCallback(
    (bookId: number) => setState((s) => (s.books[bookId] ? s : { ...s, books: { ...s.books, [bookId]: [] } })),
    [setState],
  );

  const markRead = useCallback(
    (bookId: number, passageId: string) => {
      setState((s) => ({ ...s, books: { ...s.books, [bookId]: addOnce(s.books[bookId], passageId) } }));
      countPage(passageId);
    },
    [setState, countPage],
  );

  const markFinished = useCallback(
    (passageId: string) => setState((s) => (s.finished.includes(passageId) ? s : { ...s, finished: [...s.finished, passageId] })),
    [setState],
  );

  const progressOf = (bookId: number) => {
    const read = state.books[bookId];
    return read ? { read: read.length, total: passagesPerBook.get(bookId) ?? read.length } : null;
  };

  // Streak: count back from today while each day met the goal. Today
  // doesn't break the streak until it's over, so we start from yesterday if
  // today's goal isn't met yet.
  const pagesOn = (daysAgo: number) => state.days[dayKey(daysAgo)]?.length ?? 0;
  const todayPages = pagesOn(0);
  const goalMet = todayPages >= dailyGoal;
  let streak = 0;
  for (let i = goalMet ? 0 : 1; i < KEEP_DAYS && pagesOn(i) >= dailyGoal; i++) streak++;

  return (
    <ReadingContext.Provider
      value={{
        loaded,
        todayPages,
        goal: dailyGoal,
        goalMet,
        streak,
        countPage,
        openBook,
        markRead,
        finished: state.finished,
        markFinished,
        progressOf,
      }}
    >
      {children}
    </ReadingContext.Provider>
  );
}

export function useReading(): ReadingApi {
  const api = useContext(ReadingContext);
  if (!api) throw new Error('useReading must be used inside <ReadingProvider>');
  return api;
}

/**
 * A number that goes up by one at the moment today's goal is reached, so a
 * component can play a celebration when it changes. It ignores the jump that
 * happens when saved data loads at startup (that's not a new achievement).
 */
export function useGoalCelebration(): number {
  const { loaded, goalMet } = useReading();
  const [seen, setSeen] = useState({ loaded, goalMet, count: 0 });
  // Compare with the previous render (React's "adjust state on prop change" pattern).
  if (seen.loaded !== loaded || seen.goalMet !== goalMet) {
    const reached = seen.loaded && loaded && !seen.goalMet && goalMet;
    setSeen({ loaded, goalMet, count: seen.count + (reached ? 1 : 0) });
  }
  return seen.count;
}
