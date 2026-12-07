/**
 * Genre themes: each genre gets its own "atmosphere" for the card and the
 * screen behind it, built only from colours, gradients and faint SVG patterns.
 *
 * Every theme has a light, a dark and a night variant (night = warm, low-blue
 * colours for reading in bed; see nightTheme below). The text colours are checked
 * for WCAG AA contrast (4.5:1 for normal text) against both ends of each
 * gradient, with the pattern overlay at full strength, by
 * `node scripts/check-contrast.ts`. Run it after changing any colour here.
 *
 * This file is plain data (no React Native imports) so that script can load it.
 */

export type PatternKind = 'none' | 'vignette' | 'fog' | 'glow' | 'stars' | 'grid';

export type Pattern = {
  kind: PatternKind;
  color: string;
  opacity: number; // strongest point of the effect, 0..1
};

export type GenreTheme = {
  key: string; // e.g. "Horror-dark", used to detect theme changes
  // Screen behind the card (and behind the header and chips)
  screen: [string, string]; // vertical gradient, top -> bottom
  screenInk: string; // header text and chip text on the screen
  screenPattern: Pattern;
  // The card itself
  card: [string, string]; // vertical gradient, top -> bottom
  cardPattern: Pattern;
  ink: string; // passage text
  mute: string; // secondary text (meta, chapter, author, icon labels)
  line: string; // borders and dividers (decorative, no contrast rule)
  tag: string; // genre name text on the card
  accent: string; // "Continue reading" button and the colour band
  onAccent: string; // text on the accent button
  heart: string; // filled heart colour
};

type Variant = Omit<GenreTheme, 'key'>;

const none: Pattern = { kind: 'none', color: '#000', opacity: 0 };

/**
 * Night reading variant: every genre shares warm dark-brown cards and soft
 * cream text (less glare and blue light than white on black). Each genre keeps
 * its pattern and a toned-down, warm version of its accent, so you can still
 * tell genres apart, but bright themes like Romance don't flash.
 */
function nightTheme(genre: Partial<Variant> & Pick<Variant, 'screen' | 'tag' | 'accent' | 'onAccent'>): Variant {
  return {
    screenInk: '#ead6bd',
    screenPattern: { kind: 'vignette', color: '#000000', opacity: 0.5 },
    card: ['#26190f', '#1a110a'],
    cardPattern: { kind: 'vignette', color: '#000000', opacity: 0.25 },
    ink: '#e3cfae',
    mute: '#ad967a',
    line: '#3d2b1d',
    heart: '#e8705a',
    ...genre,
  };
}

const warmGlow = (opacity: number): Pattern => ({ kind: 'glow', color: '#d9826a', opacity });
const warmFog = (opacity: number): Pattern => ({ kind: 'fog', color: '#c9a679', opacity });

export const THEMES: Record<string, { light: Variant; dark: Variant; night: Variant }> = {
  // Near-black with deep blood-red accents and a faint vignette.
  Horror: {
    light: {
      screen: ['#2b0d10', '#0f0607'],
      screenInk: '#f3e9e7',
      screenPattern: { kind: 'vignette', color: '#000000', opacity: 0.55 },
      card: ['#f6f1ec', '#ece3dc'], // bone
      cardPattern: { kind: 'vignette', color: '#3a0a0e', opacity: 0.08 },
      ink: '#1c1011',
      mute: '#5c4746',
      line: '#d9ccc4',
      tag: '#9e1b22',
      accent: '#9e1b22',
      onAccent: '#ffffff',
      heart: '#c8102e',
    },
    dark: {
      screen: ['#160708', '#050203'],
      screenInk: '#efe6e4',
      screenPattern: { kind: 'vignette', color: '#000000', opacity: 0.7 },
      card: ['#1c0e10', '#0f0708'],
      cardPattern: { kind: 'vignette', color: '#000000', opacity: 0.35 },
      ink: '#efe6e4',
      mute: '#bba7a5',
      line: '#3a1d20',
      tag: '#ec5a60',
      accent: '#b3151c',
      onAccent: '#ffffff',
      heart: '#ff4d5e',
    },
    night: nightTheme({ screen: ['#1e0f0a', '#0c0604'], tag: '#e08a6e', accent: '#9a3f2c', onAccent: '#f5e6d3' }),
  },

  // Foggy slate grey / noir, with a muted gold accent.
  Mystery: {
    light: {
      screen: ['#c7cdd3', '#929ca5'],
      screenInk: '#11161b',
      screenPattern: { kind: 'fog', color: '#ffffff', opacity: 0.5 },
      card: ['#eef0f2', '#dfe3e7'],
      cardPattern: { kind: 'fog', color: '#ffffff', opacity: 0.45 },
      ink: '#14181c',
      mute: '#475059',
      line: '#c9cfd5',
      tag: '#735a12',
      accent: '#7d6418',
      onAccent: '#ffffff',
      heart: '#c8102e',
    },
    dark: {
      screen: ['#1c2127', '#0b0e11'],
      screenInk: '#e8eaec',
      screenPattern: { kind: 'fog', color: '#9fb0c0', opacity: 0.12 },
      card: ['#222830', '#151a1f'],
      cardPattern: { kind: 'fog', color: '#9fb0c0', opacity: 0.08 },
      ink: '#e8eaec',
      mute: '#a8b1b9',
      line: '#333b44',
      tag: '#d6b65e',
      accent: '#c9a54a',
      onAccent: '#14181c',
      heart: '#ff4d5e',
    },
    night: nightTheme({
      screen: ['#1b1610', '#0b0906'],
      screenPattern: warmFog(0.08),
      cardPattern: warmFog(0.05),
      tag: '#cfb48a',
      accent: '#a88e62',
      onAccent: '#1a120b',
    }),
  },

  // Soft blush and rose, warm and light.
  Romance: {
    light: {
      screen: ['#f8e1e5', '#eebfc9'],
      screenInk: '#3a1520',
      screenPattern: { kind: 'glow', color: '#ffffff', opacity: 0.55 },
      card: ['#fff8f9', '#fdebef'],
      cardPattern: { kind: 'glow', color: '#f7b6c6', opacity: 0.25 },
      ink: '#2b1219',
      mute: '#6b4350',
      line: '#f1cfd8',
      tag: '#a3284f',
      accent: '#ad2e58',
      onAccent: '#ffffff',
      heart: '#d4145a',
    },
    dark: {
      screen: ['#2c101b', '#15060c'],
      screenInk: '#f7e8ec',
      screenPattern: { kind: 'glow', color: '#e0608a', opacity: 0.18 },
      card: ['#2e1521', '#1e0c15'],
      cardPattern: { kind: 'glow', color: '#e0608a', opacity: 0.1 },
      ink: '#f7e8ec',
      mute: '#d2adb9',
      line: '#4a2434',
      tag: '#f28fae',
      accent: '#e2638c',
      onAccent: '#1e0c15',
      heart: '#ff5c8a',
    },
    night: nightTheme({
      screen: ['#221310', '#100806'],
      screenPattern: warmGlow(0.1),
      cardPattern: warmGlow(0.06),
      tag: '#e8998a',
      accent: '#c97a66',
      onAccent: '#1a0e0a',
    }),
  },

  // Deep indigo / space with a faint star-dot pattern and a cyan accent.
  'Sci-fi': {
    light: {
      screen: ['#dde1fb', '#bcc3f0'],
      screenInk: '#14163a',
      screenPattern: { kind: 'stars', color: '#3b3f9e', opacity: 0.35 },
      card: ['#f6f7ff', '#e8ebfd'],
      cardPattern: { kind: 'stars', color: '#3b3f9e', opacity: 0.18 },
      ink: '#14163a',
      mute: '#474c78',
      line: '#d3d8f5',
      tag: '#0a6880',
      accent: '#4527c9',
      onAccent: '#ffffff',
      heart: '#d4145a',
    },
    dark: {
      screen: ['#0c0d2e', '#03030f'],
      screenInk: '#e9ebff',
      screenPattern: { kind: 'stars', color: '#ffffff', opacity: 0.7 },
      card: ['#151742', '#0a0b24'],
      cardPattern: { kind: 'stars', color: '#ffffff', opacity: 0.35 },
      ink: '#e9ebff',
      mute: '#a9aedb',
      line: '#272a5e',
      tag: '#5ee3f5',
      accent: '#22d3ee',
      onAccent: '#061024',
      heart: '#ff4d7a',
    },
    night: nightTheme({
      screen: ['#1c1214', '#0b0708'],
      screenPattern: { kind: 'stars', color: '#e8c48a', opacity: 0.35 },
      cardPattern: { kind: 'stars', color: '#e8c48a', opacity: 0.16 },
      tag: '#e3b06a',
      accent: '#c99a50',
      onAccent: '#140d08',
    }),
  },

  // Parchment and forest green with gold.
  Fantasy: {
    light: {
      screen: ['#304b34', '#1b2d1f'],
      screenInk: '#f4ecd8',
      screenPattern: { kind: 'vignette', color: '#07120a', opacity: 0.5 },
      card: ['#f7eed8', '#ecdfbc'], // parchment
      cardPattern: { kind: 'vignette', color: '#6b4e1a', opacity: 0.12 },
      ink: '#2a2114',
      mute: '#5b4e33',
      line: '#c9a85a', // thin gold rule
      tag: '#2f5d3a',
      accent: '#2f5d3a',
      onAccent: '#fff8e6',
      heart: '#c8102e',
    },
    dark: {
      screen: ['#14261b', '#08120c'],
      screenInk: '#f1e9d2',
      screenPattern: { kind: 'vignette', color: '#000000', opacity: 0.55 },
      card: ['#1d2c21', '#122016'],
      cardPattern: { kind: 'vignette', color: '#000000', opacity: 0.3 },
      ink: '#f1e9d2',
      mute: '#c4b690',
      line: '#8a6d2a', // dim gold rule
      tag: '#e2bb57',
      accent: '#d4a73a',
      onAccent: '#13241a',
      heart: '#ff5c6c',
    },
    night: nightTheme({
      screen: ['#151a0e', '#090b06'],
      line: '#5a4520',
      tag: '#d9b45a',
      accent: '#c49a3c',
      onAccent: '#13100a',
    }),
  },

  // Ocean teal and sand, with a faint map-grid pattern.
  Adventure: {
    light: {
      screen: ['#cbe7e4', '#eadcbd'],
      screenInk: '#0d2a2b',
      screenPattern: { kind: 'grid', color: '#0f6e78', opacity: 0.12 },
      card: ['#fcf7eb', '#f1e5c9'], // sand
      cardPattern: { kind: 'grid', color: '#0f6e78', opacity: 0.07 },
      ink: '#1d2420',
      mute: '#4c5750',
      line: '#e0d2ae',
      tag: '#0c6670',
      accent: '#0f6e78',
      onAccent: '#ffffff',
      heart: '#c8102e',
    },
    dark: {
      screen: ['#072c30', '#0a1a1c'],
      screenInk: '#eaf4f1',
      screenPattern: { kind: 'grid', color: '#6fd0d4', opacity: 0.1 },
      card: ['#103438', '#0a2427'],
      cardPattern: { kind: 'grid', color: '#6fd0d4', opacity: 0.06 },
      ink: '#eaf4f1',
      mute: '#a9c6c1',
      line: '#1f4a4f',
      tag: '#76d6da',
      accent: '#e0c27a',
      onAccent: '#0a2427',
      heart: '#ff5c6c',
    },
    night: nightTheme({
      screen: ['#17150d', '#0a0906'],
      screenPattern: { kind: 'grid', color: '#c9a679', opacity: 0.07 },
      cardPattern: { kind: 'grid', color: '#c9a679', opacity: 0.05 },
      tag: '#c8bc80',
      accent: '#a89a5a',
      onAccent: '#14110a',
    }),
  },

  // Warm paper and ink black.
  Classic: {
    light: {
      screen: ['#e8e2d6', '#d4cab8'],
      screenInk: '#16140f',
      screenPattern: { kind: 'vignette', color: '#5a4a2a', opacity: 0.18 },
      card: ['#fcf9f2', '#f3ede1'],
      cardPattern: { kind: 'vignette', color: '#8a7448', opacity: 0.08 },
      ink: '#16140f',
      mute: '#575145',
      line: '#ddd5c4',
      tag: '#16140f',
      accent: '#1d1b16',
      onAccent: '#fcf9f2',
      heart: '#c8102e',
    },
    dark: {
      screen: ['#161511', '#0a0907'],
      screenInk: '#efe9dc',
      screenPattern: { kind: 'vignette', color: '#000000', opacity: 0.5 },
      card: ['#1f1d18', '#15130f'],
      cardPattern: { kind: 'vignette', color: '#000000', opacity: 0.25 },
      ink: '#efe9dc',
      mute: '#b5ad9c',
      line: '#35322a',
      tag: '#ddd3bc',
      accent: '#efe9dc',
      onAccent: '#15130f',
      heart: '#ff5c6c',
    },
    night: nightTheme({ screen: ['#1a140e', '#0b0805'], tag: '#d8c6a5', accent: '#d8c6a5', onAccent: '#1a120b' }),
  },
};

/** The theme for a genre in light, dark or night mode (Classic for anything unknown). */
export function getTheme(genre: string, mode: 'light' | 'dark' | 'night'): GenreTheme {
  const variants = THEMES[genre] ?? THEMES.Classic;
  return { key: `${genre}-${mode}`, ...variants[mode] };
}

/** True for light colours: used to pick light or dark status-bar icons. */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

export { none as NO_PATTERN };
