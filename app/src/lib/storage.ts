/**
 * The phone's copy of everything (the local cache).
 *
 * Every record (taste, settings, reading progress, cached passages, the sync
 * outbox) is saved here with `load` / `save`, in AsyncStorage (localStorage
 * on the web). The app always reads and writes this copy first, so it works
 * the same offline.
 *
 * The cloud copy lives in Supabase; sync.ts keeps the two in step:
 *   phone -> cloud  each change is also queued in an outbox and sent when online
 *   cloud -> phone  `applyRemote` merges what the cloud has into a record, and
 *                   the screen showing it updates
 *
 * `usePersistedState` is a useState that loads its value once at startup,
 * saves it after every change and accepts those cloud merges; the providers
 * in taste.tsx, settings.tsx and reading.tsx are built on it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

/** Every stored record, with its key. */
export const KEYS = {
  taste: 'pf-taste', // hearts, bookmarks, recent taste signals
  settings: 'pf-settings', // text size, font, night mode, daily goal
  reading: 'pf-reading', // pages read per day, progress per book, Read shelf
  passages: 'pf-passages', // passages downloaded from the cloud (for offline reading)
  books: 'pf-books', // the cloud's book list (database ids, passage counts)
  positions: 'pf-positions', // where you are in each book (passage id + character offset)
  outbox: 'pf-outbox', // changes waiting to be sent to the cloud
  syncedUser: 'pf-synced-user', // the account this phone's data was last merged into
} as const;

export type StorageKey = (typeof KEYS)[keyof typeof KEYS];

/** The stored value, or null if there is none (or it can't be read). */
export async function load<T>(key: StorageKey): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null; // corrupt or unreadable: start fresh
  }
}

export async function save<T>(key: StorageKey, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: keep working with the in-memory state.
  }
}

// ---- Changes from the cloud ------------------------------------------------

/** A change from the cloud: given the phone's value, return the merged one. null = wipe it (sign-out). */
type Merge<T> = ((local: T) => T) | null;
type Listener = (merge: unknown) => void; // each provider knows its own record's type
const listeners = new Map<StorageKey, Set<Listener>>();

/** Merge cloud data into a record. The provider holding it updates (and saves) right away. */
export function applyRemote<T>(key: StorageKey, merge: Merge<T>): void {
  const subs = listeners.get(key);
  subs?.forEach((fn) => fn(merge));
}

/** For stores outside React (e.g. positions.ts): hear cloud merges and sign-out wipes. */
export function listenRemote<T>(key: StorageKey, fn: (merge: Merge<T>) => void): void {
  const subs = listeners.get(key) ?? new Set();
  listeners.set(key, subs);
  subs.add(fn as Listener);
}

/** Forget everything on this phone (used when signing out). */
export async function clearLocal(): Promise<void> {
  await AsyncStorage.multiRemove(Object.values(KEYS));
  for (const key of [KEYS.taste, KEYS.settings, KEYS.reading, KEYS.positions]) applyRemote(key, null);
}

/**
 * Like useState, but loaded from storage at startup and saved after each change.
 *
 * `restore` turns whatever was stored (possibly from an older app version,
 * with fields missing) into a complete value. `loaded` is false until the
 * stored value has arrived.
 */
export function usePersistedState<T>(key: StorageKey, initial: () => T, restore: (stored: Partial<T>) => T) {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const pending = useRef<Merge<T>[]>([]); // cloud merges that arrived before the stored value

  // Load once, then apply any cloud merges that came in meanwhile.
  // (`initial` and `restore` are read only here, so they aren't dependencies.)
  useEffect(() => {
    load<Partial<T>>(key).then((stored) => {
      setValue(() => {
        let v = stored ? restore(stored) : initial();
        for (const merge of pending.current) v = merge ? merge(v) : initial();
        pending.current = [];
        return v;
      });
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Listen for cloud merges.
  const isLoaded = useRef(false);
  useEffect(() => {
    isLoaded.current = loaded;
  }, [loaded]);
  useEffect(() => {
    const onRemote: Listener = (m) => {
      const merge = m as Merge<T>;
      if (!isLoaded.current) pending.current.push(merge);
      else setValue((v) => (merge ? merge(v) : initial()));
    };
    const subs = listeners.get(key) ?? new Set();
    listeners.set(key, subs);
    subs.add(onRemote);
    return () => {
      subs.delete(onRemote);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Save after every change, but not before loading, or we'd overwrite it.
  useEffect(() => {
    if (loaded) save(key, value);
  }, [key, value, loaded]);

  return [value, setValue, loaded] as const;
}
