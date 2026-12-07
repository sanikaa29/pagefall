/**
 * The one place the app saves data. Everything (taste profile, settings,
 * reading progress) goes through `load` / `save` here.
 *
 * For now it's AsyncStorage, on the phone (localStorage on the web). In Step 4
 * we point these two functions at Supabase, and nothing else has to change.
 *
 * `usePersistedState` is a useState that loads its value once at startup and
 * saves it after every change; the providers in taste.tsx, settings.tsx and
 * reading.tsx are built on it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

/** Every stored record, with its key. */
export const KEYS = {
  taste: 'pf-taste', // genre scores, hearts, bookmarks
  settings: 'pf-settings', // text size, font, night mode, daily goal
  reading: 'pf-reading', // pages read per day, progress per book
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

  // Load once. (`restore` is read only here, so it isn't a dependency.)
  useEffect(() => {
    load<Partial<T>>(key).then((stored) => {
      if (stored) setValue(restore(stored));
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Save after every change, but not before loading, or we'd overwrite it.
  useEffect(() => {
    if (loaded) save(key, value);
  }, [key, value, loaded]);

  return [value, setValue, loaded] as const;
}
