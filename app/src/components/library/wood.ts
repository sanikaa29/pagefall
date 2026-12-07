/**
 * Colours for the library look: the shelf planks, the wall behind the books,
 * and the spine colours (each book's genre colour, a little lighter or darker
 * per book so a row of same-genre books doesn't look like one block).
 */
import { bookHash } from '@/lib/shelf';
import type { Mode } from '@/lib/settings';
import { isLight } from '@/lib/themes';

export const WOOD: Record<Mode, { plank: [string, string]; edge: string; wall: [string, string] }> = {
  light: { plank: ['#c2925f', '#93663c'], edge: '#6e4a2a', wall: ['#efe6d6', '#e3d6c0'] },
  dark: { plank: ['#5f4129', '#3e2a1a'], edge: '#2a1b10', wall: ['#211d19', '#16130f'] },
  night: { plank: ['#4d3220', '#311f13'], edge: '#1f130a', wall: ['#1c130c', '#130c07'] },
};

/** Mix a hex colour toward black (amount < 0) or white (amount > 0). */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const target = amount < 0 ? 0 : 255;
  const mix = (c: number) => Math.round(c + (target - c) * Math.abs(amount));
  const [r, g, b] = [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)];
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/** A book's spine colour and the text colour that reads on it. */
export function spineColours(genreColour: string, bookId: number): { spine: string; text: string } {
  const spine = shade(genreColour, (bookHash(bookId) - 0.6) * 0.4); // from 24% darker to 16% lighter
  return { spine, text: isLight(spine) ? '#1a1410' : '#fbf6ec' };
}

/**
 * Spine size, the same for a book every time: 44-56 px wide (never under the
 * 44 px minimum touch size) and 128-172 px tall.
 */
export function spineSize(bookId: number): { width: number; height: number } {
  const h = bookHash(bookId);
  return { width: Math.round(44 + ((h * 7) % 1) * 12), height: Math.round(128 + h * 44) };
}
