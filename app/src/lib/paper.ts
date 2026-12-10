/**
 * The reader's paper: page colours for each colour mode. The pages are the
 * same for every genre (books are printed on cream paper whatever the story);
 * the genre's theme colours the "desk" around the book instead.
 *
 *   light  warm cream / ivory, never pure white, with dark brown-black ink
 *   dark   a warm charcoal page with soft off-white text (phone in dark mode)
 *   night  warm dark sepia with soft amber-cream text: low glare, no blue
 *
 * Text colours are checked for WCAG AA against both ends of the page
 * gradient by `node scripts/check-contrast.ts`.
 *
 * Plain data (no React Native imports) so that script can load it.
 */

export type PaperPalette = {
  page: [string, string]; // page gradient, top -> bottom
  ink: string; // body text
  mute: string; // running heads, page numbers, the kicker
  rule: string; // ornaments and hairlines (decorative)
  grain: string; // colour of the paper grain dots
  grainOpacity: number;
  shadow: string; // the page's drop shadow and the gutter shadow
  edge: string; // the page edge / stacked pages under it
};

export const PAPER: Record<'light' | 'dark' | 'night', PaperPalette> = {
  light: {
    page: ['#fbf7ec', '#f3ebd9'],
    ink: '#2b241c',
    mute: '#6c604f',
    rule: '#cdbd9c',
    grain: '#6b5433',
    grainOpacity: 0.07,
    shadow: '#2a1d0c',
    edge: '#e4d9c2',
  },
  dark: {
    page: ['#2b2824', '#24211d'],
    ink: '#ebe3d5',
    mute: '#a99e8d',
    rule: '#4a443b',
    grain: '#000000',
    grainOpacity: 0.18,
    shadow: '#000000',
    edge: '#1c1a17',
  },
  night: {
    page: ['#2c2117', '#241a11'],
    ink: '#e6cfa9',
    mute: '#b1977a',
    rule: '#4d3923',
    grain: '#000000',
    grainOpacity: 0.2,
    shadow: '#000000',
    edge: '#1a120b',
  },
};

// ---- Covers -------------------------------------------------------------------

const toRgb = (h: string) => {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: number[]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** `a` moved `amount` (0..1) of the way toward `b`. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * amount));
}

/**
 * A book cover's colours, from its genre theme: the accent colour (the
 * "Continue reading" button, already contrast-checked with its text),
 * deepened away from the text colour so the title only gets clearer.
 */
export function coverColors(accent: string, onAccent: string) {
  const lightText = toRgb(onAccent).reduce((a, b) => a + b, 0) > 384;
  const away = lightText ? '#000000' : '#ffffff';
  return {
    top: mix(accent, away, 0.08),
    bottom: mix(accent, away, 0.38),
    ink: onAccent,
    motif: mix(accent, onAccent, 0.28), // the shapes: a quiet step toward the text colour
    frame: mix(accent, onAccent, 0.55),
  };
}
