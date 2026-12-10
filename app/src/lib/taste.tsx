/**
 * Your hearts, bookmarks, and a log of recent taste signals.
 *
 * Since Step 5 your taste itself is a *vector* in the cloud
 * (user_profile.taste_vector), moved by a database trigger with every
 * reading event (sync.ts logEvent), with these weights:
 *
 *   read for more than 4 s   +1
 *   quick skip (< 1.5 s)     -0.5
 *   Skip button              -0.5
 *   Save (bookmark)          +2
 *   Heart (I loved this)     +2.5
 *   Continue reading         +3
 *
 * On the phone we only keep the log of those signals ("Loved · Horror
 * +2.5") for the Your taste sheet. Hearts and bookmarks are saved on the
 * phone (storage.ts) and in the cloud as library_items (sync.ts).
 */
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { KEYS, usePersistedState } from './storage';
import { shelfChanged, type Shelf } from './sync';
import type { Genre } from './theme';

export type TasteState = {
  saved: string[]; // bookmarked passage ids ("read later")
  hearted: string[]; // liked passage ids ("I loved this")
  log: string[]; // recent events, newest first, e.g. "Saved · Horror +2"
};

type TasteApi = TasteState & {
  loaded: boolean; // false until the saved state has been read
  signal: (genre: Genre, delta: number, why: string) => void; // add a line to the log
  toggleSave: (passageId: string) => void;
  toggleHeart: (passageId: string) => void;
  reset: () => void;
};

const empty = (): TasteState => ({ saved: [], hearted: [], log: [] });

/** Add `id` to the list if it's missing, remove it if it's there. */
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

const TasteContext = createContext<TasteApi | null>(null);

export function TasteProvider({ children }: { children: ReactNode }) {
  // (Older versions also stored genre scores here; they're simply ignored.)
  const [state, setState, loaded] = usePersistedState<TasteState>(KEYS.taste, empty, (stored) => ({
    saved: stored.saved ?? [],
    hearted: stored.hearted ?? [],
    log: stored.log ?? [],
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
  }, [state]);

  // useCallback keeps these functions stable (setState never changes), so the
  // feed's scroll handlers can hold on to them safely.
  const signal = useCallback((genre: Genre, delta: number, why: string) => {
    setState((s) => ({ ...s, log: [`${why} · ${genre} ${delta > 0 ? '+' : ''}${delta}`, ...s.log].slice(0, 30) }));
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

  // Clears the log on this phone (your taste vector lives in the cloud).
  const reset = useCallback(() => {
    setState((s) => ({ ...s, log: [] }));
  }, [setState]);

  return <TasteContext.Provider value={{ ...state, signal, toggleSave, toggleHeart, reset, loaded }}>{children}</TasteContext.Provider>;
}

/** Access the taste profile from any component under <TasteProvider>. */
export function useTaste(): TasteApi {
  const api = useContext(TasteContext);
  if (!api) throw new Error('useTaste must be used inside <TasteProvider>');
  return api;
}
