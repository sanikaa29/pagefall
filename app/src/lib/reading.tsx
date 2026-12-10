/**
 * Reading progress: pages per day (a card on screen 4 s+, or a passage read in
 * the reader; once per passage per day), progress per book (Completed = last
 * passage read and 90%+ of the book), the Read shelf, and the streak (days in
 * a row the daily goal was met).
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getBook, knownPassageCount, positionOf, useCatalog } from './data';
import { dayKey, KEEP_DAYS } from './days';
import { useSettings } from './settings';
import { KEYS, usePersistedState } from './storage';
import { logEvent, profileChanged, shelfChanged } from './sync';

export { dayKey } from './days';

export type ReadingState = {
  days: Record<string, string[]>; // "2026-12-07" -> passage ids counted that day
  books: Record<string, string[]>; // book id -> passage ids read in the reader
  finished: string[]; // the "Read" shelf: passages read in the reader, oldest first
};

export type Progress = { read: number; total: number; done: boolean };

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
  progressOf: (bookId: number) => Progress | null; // null = never opened
  completedBooks: number[]; // whole books read to the end
};

const COMPLETE_SHARE = 0.9; // read this much of a book (and its last page) to complete it

const empty = (): ReadingState => ({ days: {}, books: {}, finished: [] });

const addOnce = (list: string[] | undefined, id: string) => (list?.includes(id) ? list : [...(list ?? []), id]);

const ReadingContext = createContext<ReadingApi | null>(null);

export function ReadingProvider({ children }: { children: ReactNode }) {
  useCatalog(); // re-render when the book list (passage counts) arrives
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

  // Opening a book shows it with a progress bar on the Bookshelf, even before
  // you've read a page of it.
  const openBook = useCallback(
    (bookId: number) => setState((s) => (s.books[bookId] ? s : { ...s, books: { ...s.books, [bookId]: [] } })),
    [setState],
  );

  const markRead = useCallback(
    (bookId: number, passageId: string) => {
      setState((s) => ({ ...s, books: { ...s.books, [bookId]: addOnce(s.books[bookId], passageId) } }));
      countPage(passageId);
      logEvent(passageId, 'read_complete', null, 'reader');
    },
    [setState, countPage],
  );

  // The Read shelf: added on the phone, and sent to the cloud below.
  const ours = useRef(false);
  const markFinished = useCallback(
    (passageId: string) => {
      ours.current = true;
      setState((s) => (s.finished.includes(passageId) ? s : { ...s, finished: [...s.finished, passageId] }));
    },
    [setState],
  );
  const previousFinished = useRef(state.finished);
  useEffect(() => {
    const before = previousFinished.current;
    previousFinished.current = state.finished;
    if (!ours.current) return;
    ours.current = false;
    state.finished.filter((id) => !before.includes(id)).forEach((id) => shelfChanged('read', id, true));
  }, [state.finished]);

  const progressOf = (bookId: number): Progress | null => {
    const read = state.books[bookId];
    if (!read) return null;
    // The whole book's length comes from the cloud's book list; offline before
    // it ever loaded, we can only count the bundled sample.
    const total = getBook(bookId).passageCount ?? Math.max(knownPassageCount(bookId), read.length);
    const readLast = read.some((id) => positionOf(id) === total - 1);
    return { read: read.length, total, done: readLast && read.length >= total * COMPLETE_SHARE };
  };
  const completedBooks = Object.keys(state.books)
    .map(Number)
    .filter((bookId) => progressOf(bookId)?.done);

  // Streak: count back from today while each day met the goal. Today
  // doesn't break the streak until it's over, so we start from yesterday if
  // today's goal isn't met yet.
  const pagesOn = (daysAgo: number) => state.days[dayKey(daysAgo)]?.length ?? 0;
  const todayPages = pagesOn(0);
  const goalMet = todayPages >= dailyGoal;
  let streak = 0;
  for (let i = goalMet ? 0 : 1; i < KEEP_DAYS && pagesOn(i) >= dailyGoal; i++) streak++;
  const readDays = Object.keys(state.days).filter((d) => state.days[d].length > 0);
  const lastReadDate = readDays.length ? readDays.sort().at(-1)! : null;

  // Keep the cloud's copy of the streak current.
  const sent = useRef('');
  useEffect(() => {
    const key = `${streak}|${lastReadDate}`;
    if (!loaded || sent.current === key) return;
    sent.current = key;
    profileChanged({ streak_count: streak, last_read_date: lastReadDate });
  }, [loaded, streak, lastReadDate]);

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
        completedBooks,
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
