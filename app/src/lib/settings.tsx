/**
 * Reader settings: text size, prose font, night reading mode, the daily page
 * goal and the whole-book reader's mode (scroll / single page / two pages). Saved on the phone (storage.ts) and in the cloud's user_profile
 * (sync.ts), so they follow you to a new phone.
 *
 * Also works out the colour "mode" every screen draws with:
 *   light / dark  follow the phone's own setting
 *   night         warm, low-blue colours for reading in bed; switched on in
 *                 Settings, or automatically from 9 pm to 6 am
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { KEYS, usePersistedState } from './storage';
import type { Genre } from './theme';
import { profileChanged, settingsToProfile } from './sync';

export const TEXT_SIZES = { S: 0.88, M: 1, L: 1.14, XL: 1.3 } as const; // multiplier on the base size
export type TextSize = keyof typeof TEXT_SIZES;

/**
 * The smallest a feed card may shrink its text to, per Text size setting (px).
 * Cards shrink a little on small screens to fit more of the passage, but never
 * below this, so the size you picked still means something.
 */
export const MIN_CARD_SIZE: Record<TextSize, number> = { S: 12.5, M: 14, L: 15.5, XL: 17 };

export type ProseFont = 'literata' | 'atkinson' | 'sans';
export type NightSetting = 'off' | 'on' | 'auto';
export type Mode = 'light' | 'dark' | 'night';
/**
 * How the whole-book reader lays out text. 'auto' = single page on phones,
 * a two-page spread on wide screens. 'spread' falls back to a single page on
 * screens too narrow for two (see canSpread in lib/paginate.ts).
 */
export type ReaderMode = 'auto' | 'scroll' | 'single' | 'spread';

export type Settings = {
  textSize: TextSize;
  font: ProseFont;
  night: NightSetting;
  dailyGoal: number; // pages per day
  readerMode: ReaderMode;
  // First-run onboarding (on this device only): the genres picked, and whether
  // the cloud taste vector has been started from them yet (see seedTaste).
  onboarded: boolean;
  favoriteGenres: Genre[];
  tasteSeeded: boolean;
};

const defaults = (): Settings => ({
  textSize: 'M',
  font: 'literata',
  night: 'off',
  dailyGoal: 5,
  readerMode: 'auto',
  onboarded: false,
  favoriteGenres: [],
  tasteSeeded: false,
});

type SettingsApi = Settings & {
  update: (change: Partial<Settings>) => void;
  loaded: boolean; // false until the saved settings have been read
};

const SettingsContext = createContext<SettingsApi | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings, loaded] = usePersistedState<Settings>(KEYS.settings, defaults, (stored) => ({
    ...defaults(),
    ...stored,
  }));
  // The reader's own changes go to the cloud too (not the ones that came from it).
  const ours = useRef(false);
  useEffect(() => {
    if (!ours.current) return;
    ours.current = false;
    profileChanged(settingsToProfile(settings));
  }, [settings]);
  const update = (change: Partial<Settings>) => {
    ours.current = true;
    setSettings((s) => ({ ...s, ...change }));
  };
  return <SettingsContext.Provider value={{ ...settings, update, loaded }}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsApi {
  const api = useContext(SettingsContext);
  if (!api) throw new Error('useSettings must be used inside <SettingsProvider>');
  return api;
}

/** "Auto" night mode runs from 9 pm until 6 am. */
export const isNightHour = (date: Date) => date.getHours() >= 21 || date.getHours() < 6;

/** The current hour's night status, re-checked every minute. */
function useNightHour(): boolean {
  const [night, setNight] = useState(() => isNightHour(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setNight(isNightHour(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return night;
}

/** Which colours to draw with right now: light, dark or night. */
export function useMode(): Mode {
  const scheme = useColorScheme();
  const nightHour = useNightHour();
  // Outside <SettingsProvider> (only the root layout) there's no night mode.
  const night = useContext(SettingsContext)?.night ?? 'off';
  if (night === 'on' || (night === 'auto' && nightHour)) return 'night';
  return scheme === 'dark' ? 'dark' : 'light';
}
