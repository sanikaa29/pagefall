/**
 * Checks every genre theme for WCAG AA contrast.
 *
 * Run from app/:   node scripts/check-contrast.ts
 * (Node 22.18+ runs TypeScript directly by stripping the types.)
 *
 * For each light/dark/night theme, text colours are tested against both ends of
 * their background gradient. Area patterns (vignette, fog, glow) are also
 * blended in at full strength, as the worst case. Dot and line patterns
 * (stars, grid) are too thin to sit behind whole letters, so they're skipped.
 *
 * Thresholds (WCAG 2.x): 4.5:1 for normal text, 3:1 for icons.
 */
import { PAPER, coverColors } from '../src/lib/paper.ts';
import { THEMES, type Pattern } from '../src/lib/themes.ts';

type RGB = [number, number, number];

const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Relative luminance, per WCAG. */
const luminance = ([r, g, b]: RGB): number => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

const contrast = (a: RGB, b: RGB): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** Background colour `bg` with `overlay` painted on top at `alpha`. */
const blend = (bg: RGB, overlay: RGB, alpha: number): RGB =>
  bg.map((c, i) => Math.round(c * (1 - alpha) + overlay[i] * alpha)) as RGB;

/** The plain gradient stops, plus the stops with an area pattern at full strength. */
const backgrounds = (stops: string[], pattern: Pattern): RGB[] => {
  const plain = stops.map(hex);
  const area = ['vignette', 'fog', 'glow'].includes(pattern.kind);
  return area ? [...plain, ...plain.map((c) => blend(c, hex(pattern.color), pattern.opacity))] : plain;
};

let failures = 0;
const check = (label: string, fg: string, bgs: RGB[], min: number) => {
  const worst = Math.min(...bgs.map((bg) => contrast(hex(fg), bg)));
  const ok = worst >= min;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label.padEnd(34)} ${worst.toFixed(2)} (needs ${min})`);
};

for (const [genre, variants] of Object.entries(THEMES)) {
  for (const scheme of ['light', 'dark', 'night'] as const) {
    const t = variants[scheme];
    const name = `${genre} ${scheme}`;
    const card = backgrounds(t.card, t.cardPattern);
    const screen = backgrounds(t.screen, t.screenPattern);
    check(`${name}: passage text`, t.ink, card, 4.5);
    check(`${name}: secondary text`, t.mute, card, 4.5);
    check(`${name}: genre tag`, t.tag, card, 4.5);
    check(`${name}: button text`, t.onAccent, [hex(t.accent)], 4.5);
    check(`${name}: header/chips`, t.screenInk, screen, 4.5);
    check(`${name}: heart icon`, t.heart, card, 3);
    const cover = coverColors(t.accent, t.onAccent);
    check(`${name}: book cover title`, cover.ink, [hex(cover.top), hex(cover.bottom)], 4.5);
  }
}

// The reader's paper (the same for every genre).
for (const [scheme, p] of Object.entries(PAPER)) {
  const page = p.page.map(hex);
  check(`Paper ${scheme}: book text`, p.ink, page, 4.5);
  check(`Paper ${scheme}: page numbers, heads`, p.mute, page, 4.5);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll themes, covers and paper pass WCAG AA.');
process.exit(failures ? 1 : 0);
