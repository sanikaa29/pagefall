/**
 * Screen-adaptive sizes, from the window size and the safe-area insets
 * (notches, the home bar, rounded corners).
 *
 *  - The feed lives in a column at most 520 px wide. On tablets and desktop
 *    browsers it's centred and the genre background fills the sides.
 *  - Passage font size and card padding grow with the column width:
 *    an iPhone SE (375 px) gets ~16 px text, a big phone ~17 px, the full
 *    520 px column ~18.5 px.
 *  - The reader's Text size and Font settings scale and swap the prose
 *    (see useProse), on cards and in the reader alike.
 *  - "Compact" mode (short screens, e.g. a phone in landscape) tightens
 *    spacing and puts the header on one row so the card keeps its space.
 */
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MIN_CARD_SIZE, TEXT_SIZES, useSettings } from './settings';
import { PROSE_FONTS } from './theme';

const MIN_COLUMN = 320;
export const MAX_COLUMN = 520;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type Prose = {
  size: number;
  line: number; // line height
  min: number; // smallest size a card may shrink to (see MIN_CARD_SIZE)
  font: { regular: string; italic: string; medium: string }; // font family names
};

/** Prose size, line height and font, from a screen-based size and the user's settings. */
export function useProse(baseSize: number, lineFactor = 1): Prose {
  const { textSize, font } = useSettings();
  const face = PROSE_FONTS[font];
  const size = Math.round(baseSize * TEXT_SIZES[textSize] * 2) / 2;
  return { size, line: Math.round(size * face.line * lineFactor), min: Math.min(size, MIN_CARD_SIZE[textSize]), font: face };
}

export type FeedLayout = {
  columnWidth: number;
  compact: boolean;
  tight: boolean; // short or narrow screen: trim the spacing around the text
  prose: Prose;
  pad: number; // inner card padding
  gutter: number; // space around the card
  railWidth: number; // right-hand icon column
  insets: { top: number; bottom: number; left: number; right: number };
};

export function useFeedLayout(): FeedLayout {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const usableWidth = width - insets.left - insets.right;
  const usableHeight = height - insets.top - insets.bottom;
  const columnWidth = Math.min(usableWidth, MAX_COLUMN);
  const compact = usableHeight < 560;
  const smallPhone = columnWidth < 400; // iPhone SE / mini and small Androids

  // 0 on the narrowest phones, 1 at the full column width.
  const t = clamp((columnWidth - MIN_COLUMN) / (MAX_COLUMN - MIN_COLUMN), 0, 1);
  const prose = useProse(15.5 + t * 3 - (compact ? 1 : 0));

  return {
    columnWidth,
    compact,
    tight: compact || smallPhone,
    prose,
    // Small phones get tighter padding, so more of the passage fits on a card.
    pad: Math.round(compact || smallPhone ? 12 : 14 + t * 8),
    gutter: Math.round(compact || smallPhone ? 8 : 10 + t * 6),
    railWidth: columnWidth < 360 ? 50 : 58,
    insets,
  };
}
