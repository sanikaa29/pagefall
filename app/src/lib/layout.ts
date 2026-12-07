/**
 * Screen-adaptive sizes, from the window size and the safe-area insets
 * (notches, the home bar, rounded corners).
 *
 *  - The feed lives in a column at most 520 px wide. On tablets and desktop
 *    browsers it's centred and the genre background fills the sides.
 *  - Passage font size and card padding grow with the column width:
 *    an iPhone SE (375 px) gets ~16 px text, a big phone ~17 px, the full
 *    520 px column ~18.5 px.
 *  - "Compact" mode (short screens, e.g. a phone in landscape) tightens
 *    spacing and puts the header on one row so the card keeps its space.
 */
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MIN_COLUMN = 320;
export const MAX_COLUMN = 520;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type FeedLayout = {
  columnWidth: number;
  compact: boolean;
  proseSize: number;
  proseLine: number; // line height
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

  // 0 on the narrowest phones, 1 at the full column width.
  const t = clamp((columnWidth - MIN_COLUMN) / (MAX_COLUMN - MIN_COLUMN), 0, 1);
  const proseSize = Math.round((15.5 + t * 3 - (compact ? 1 : 0)) * 2) / 2;

  return {
    columnWidth,
    compact,
    proseSize,
    proseLine: Math.round(proseSize * 1.55),
    pad: Math.round(compact ? 12 : 14 + t * 8),
    gutter: Math.round(compact ? 8 : 10 + t * 6),
    railWidth: columnWidth < 360 ? 50 : 58,
    insets,
  };
}
