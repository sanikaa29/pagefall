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
 * Scores, saved and hearted passages are stored on the phone with AsyncStorage, so
 * they survive app restarts. In Step 5 this becomes a taste *vector* built
 * from passage embeddings.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { GENRES, type Genre } from './theme';

const STORAGE_KEY = 'pf-taste';

export type Scores = Record<Genre, number>;

type TasteState = {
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
  const [state, setState] = useState<TasteState>(empty);
  const [loaded, setLoaded] = useState(false);

  // Load the saved profile once, when the app starts.
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const stored = JSON.parse(raw) as Partial<TasteState>;
          setState({ ...empty(), ...stored, scores: { ...zeroScores(), ...stored.scores } });
        }
      })
      .catch(() => {}) // corrupt or missing data: start fresh
      .finally(() => setLoaded(true));
  }, []);

  // Save after every change (but not before loading, or we'd overwrite it).
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [state, loaded]);

  // useCallback with no dependencies keeps these functions stable, so the
  // feed's scroll handlers can hold on to them safely.
  const bump = useCallback((genre: Genre, delta: number, why: string) => {
    setState((s) => ({
      ...s,
      scores: { ...s.scores, [genre]: Math.round((s.scores[genre] + delta) * 10) / 10 },
      log: [`${why} · ${genre} ${delta > 0 ? '+' : ''}${delta}`, ...s.log].slice(0, 30),
    }));
  }, []);

  // Add or remove a bookmark / heart. The taste signal (+2 / +2.5) is added
  // by the caller, and only when switching on, not off.
  const toggleSave = useCallback((passageId: string) => {
    setState((s) => ({ ...s, saved: toggle(s.saved, passageId) }));
  }, []);
  const toggleHeart = useCallback((passageId: string) => {
    setState((s) => ({ ...s, hearted: toggle(s.hearted, passageId) }));
  }, []);

  const reset = useCallback(() => setState(empty()), []);

  return <TasteContext.Provider value={{ ...state, bump, toggleSave, toggleHeart, reset }}>{children}</TasteContext.Provider>;
}

/** Access the taste profile from any component under <TasteProvider>. */
export function useTaste(): TasteApi {
  const api = useContext(TasteContext);
  if (!api) throw new Error('useTaste must be used inside <TasteProvider>');
  return api;
}
