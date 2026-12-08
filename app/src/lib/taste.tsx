/**
 * The toy taste profile from the prototype: one score per genre.
 *
 *   read for more than 4 s   +1
 *   quick skip (< 1.5 s)     -0.5
 *   Skip button              -0.5
 *   Save (bookmark)          +2
 *   Heart (I loved this)     +2.5
 *   Continue reading         +3
 *
 * Scores, saved and hearted passages are saved on the phone (storage.ts) and
 * in the cloud (sync.ts): scores in user_profile.taste, hearts and bookmarks
 * as library_items. In Step 5 this becomes a taste *vector* built from
 * passage embeddings.
 */
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { KEYS, usePersistedState } from './storage';
import { profileChanged, shelfChanged, type Shelf } from './sync';
import { GENRES, type Genre } from './theme';

export type Scores = Record<Genre, number>;

export type TasteState = {
  scores: Scores;
  saved: string[]; // bookmarked passage ids ("read later")
  hearted: string[]; // liked passage ids ("I loved this")
  log: string[]; // recent events, newest first, e.g. "Saved · Horror +2"
};

type TasteApi = TasteState & {
  bump: (genre: Genre, delta: number, why: string) => void;
  toggleSave: (passageId: string) => void;
  toggleHeart: (passageId: string) => void;
  reset: () => void;
};

const zeroScores = (): Scores => Object.fromEntries(GENRES.map((g) => [g, 0])) as Scores;
const empty = (): TasteState => ({ scores: zeroScores(), saved: [], hearted: [], log: [] });

/** Add `id` to the list if it's missing, remove it if it's there. */
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

const TasteContext = createContext<TasteApi | null>(null);

export function TasteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = usePersistedState<TasteState>(KEYS.taste, empty, (stored) => ({
    ...empty(),
    ...stored,
    scores: { ...zeroScores(), ...stored.scores },
  }));

  // Send the reader's own changes to the cloud. (Changes that came *from* the
  // cloud don't set `ours`, so they aren't sent back.) We compare with the
  // previous lists to see what was added or removed.
  const ours = useRef(false);
  const previous = useRef(state);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (!ours.current) return;
    ours.current = false;
    const diff = (shelf: Shelf, was: string[], now: string[]) => {
      now.filter((id) => !was.includes(id)).forEach((id) => shelfChanged(shelf, id, true));
      was.filter((id) => !now.includes(id)).forEach((id) => shelfChanged(shelf, id, false));
    };
    diff('save', before.saved, state.saved);
    diff('heart', before.hearted, state.hearted);
    if (before.scores !== state.scores) profileChanged({ taste: state.scores });
  }, [state]);

  // useCallback keeps these functions stable (setState never changes), so the
  // feed's scroll handlers can hold on to them safely.
  const bump = useCallback((genre: Genre, delta: number, why: string) => {
    ours.current = true;
    setState((s) => ({
      ...s,
      scores: { ...s.scores, [genre]: Math.round((s.scores[genre] + delta) * 10) / 10 },
      log: [`${why} · ${genre} ${delta > 0 ? '+' : ''}${delta}`, ...s.log].slice(0, 30),
    }));
  }, [setState]);

  // Add or remove a bookmark / heart. The taste signal (+2 / +2.5) is added
  // by the caller, and only when switching on, not off.
  const toggleSave = useCallback((passageId: string) => {
    ours.current = true;
    setState((s) => ({ ...s, saved: toggle(s.saved, passageId) }));
  }, [setState]);
  const toggleHeart = useCallback((passageId: string) => {
    ours.current = true;
    setState((s) => ({ ...s, hearted: toggle(s.hearted, passageId) }));
  }, [setState]);

  // Reset clears the taste scores and the log (not your shelves).
  const reset = useCallback(() => {
    ours.current = true;
    setState((s) => ({ ...s, scores: zeroScores(), log: [] }));
  }, [setState]);

  return <TasteContext.Provider value={{ ...state, bump, toggleSave, toggleHeart, reset }}>{children}</TasteContext.Provider>;
}

/** Access the taste profile from any component under <TasteProvider>. */
export function useTaste(): TasteApi {
  const api = useContext(TasteContext);
  if (!api) throw new Error('useTaste must be used inside <TasteProvider>');
  return api;
}
