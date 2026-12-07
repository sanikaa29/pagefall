/**
 * Colours and fonts, copied from prototype/index.html so the app keeps its look:
 * paper cards on a warm grey (light) or near-black (dark) background, one ink
 * colour per genre, Literata for prose and Inter for the controls.
 */
import { useColorScheme } from 'react-native';

export const GENRES = ['Mystery', 'Horror', 'Romance', 'Adventure', 'Sci-fi', 'Fantasy', 'Classic'] as const;
export type Genre = (typeof GENRES)[number];

export const GENRE_COLORS: Record<Genre, string> = {
  Mystery: '#2f5bd3',
  Horror: '#b3261e',
  Romance: '#c2417a',
  Adventure: '#0f7c86',
  'Sci-fi': '#6a3df0',
  Fantasy: '#b8750c',
  Classic: '#3d3d45',
};

const light = {
  genre: GENRE_COLORS,
  bg: '#e9e7e2',
  paper: '#ffffff',
  ink: '#18181b',
  mute: '#62626a',
  line: '#dcdad4',
  chip: '#ffffffcc',
};

const dark: typeof light = {
  // Classic's dark grey disappears on a dark card, so it gets a lighter grey
  // (still dark enough for white button text).
  genre: { ...GENRE_COLORS, Classic: '#6b6b75' },
  bg: '#0d0d0f',
  paper: '#1a1a1d',
  ink: '#ecebe8',
  mute: '#a3a2a8',
  line: '#2c2c31',
  chip: '#1a1a1dcc',
};

export type Palette = typeof light;

/** The palette for the phone's current light/dark setting. */
export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/**
 * Font family names as loaded in _layout.tsx. Custom fonts need one family
 * per weight/style (fontWeight alone doesn't switch faces on Android).
 */
export const FONTS = {
  prose: 'Literata_400Regular',
  proseItalic: 'Literata_400Regular_Italic',
  proseMedium: 'Literata_500Medium',
  ui: 'Inter_400Regular',
  uiMedium: 'Inter_500Medium',
};
