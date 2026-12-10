/**
 * Colours and fonts, copied from docs/prototype/index.html so the app keeps its look:
 * paper cards on a warm grey (light) or near-black (dark) background, one ink
 * colour per genre, Literata for prose and Inter for the controls.
 */
import { useMode, type ProseFont } from './settings';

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

// Night reading: warm browns and amber, soft cream text, no bright blues.
const night: typeof light = {
  genre: {
    Mystery: '#c9a878',
    Horror: '#d0705a',
    Romance: '#d98b7a',
    Adventure: '#a8a060',
    'Sci-fi': '#e3b06a',
    Fantasy: '#c49a3c',
    Classic: '#a89880',
  },
  bg: '#140d08',
  paper: '#1f160f',
  ink: '#e3cfae',
  mute: '#ad967a',
  line: '#3a2a1c',
  chip: '#1f160fcc',
};

export type Palette = typeof light;

const PALETTES = { light, dark, night };

/** The neutral palette (settings, shelf, taste sheet) for the current mode. */
export function usePalette(): Palette {
  return PALETTES[useMode()];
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

/**
 * The three prose font choices in Settings. Atkinson Hyperlegible was designed
 * by the Braille Institute so letters are hard to confuse (b/d, I/l/1), which
 * many readers with dyslexia find easier. Line height is per font because
 * the faces have different proportions.
 */
export const PROSE_FONTS: Record<ProseFont, { label: string; regular: string; italic: string; medium: string; line: number }> = {
  literata: {
    label: 'Literata',
    regular: 'Literata_400Regular',
    italic: 'Literata_400Regular_Italic',
    medium: 'Literata_500Medium',
    line: 1.55,
  },
  atkinson: {
    label: 'Atkinson Hyperlegible',
    regular: 'AtkinsonHyperlegible_400Regular',
    italic: 'AtkinsonHyperlegible_400Regular_Italic',
    medium: 'AtkinsonHyperlegible_700Bold',
    line: 1.5,
  },
  sans: { label: 'Plain sans', regular: 'Inter_400Regular', italic: 'Inter_400Regular', medium: 'Inter_500Medium', line: 1.5 },
};
