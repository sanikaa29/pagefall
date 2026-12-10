/**
 * The reader's bottom bar: where you are and how much is left, and a slim
 * scrubber to jump anywhere in the book.
 *
 *   Page 34 of 412 · 92% left · 378 pages left
 *   12 pages left in this chapter
 *
 * Before the whole book has been paginated the totals are estimates (from
 * the book's word count), shown with "≈". Drag or tap the scrubber to pick a
 * spot; the label shows the page you'd land on, and letting go jumps there.
 */
import { useEffect, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { FONTS } from '@/lib/theme';

export type ProgressInfo = {
  page: number; // 0 on the cover and title page
  total: number;
  estimated: boolean; // the total (and page numbers) are estimates
  chapterLeft: number | null; // pages left in this chapter, after this one
  fraction: number; // 0..1 through the book
};

type Props = {
  info: ProgressInfo;
  ink: string;
  mute: string;
  track: string;
  fill: string;
  compact: boolean;
  enabled: boolean; // false offline (can't jump to text that isn't on the phone)
  onSeek: (fraction: number) => void;
};

export function ProgressBar({ info, ink, mute, track, fill, compact, enabled, onSeek }: Props) {
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1);
  const left = useRef(0);
  const latest = useRef({ enabled, onSeek });
  useEffect(() => {
    latest.current = { enabled, onSeek };
  });

  // The refs are only read inside the touch handlers, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => scrubber({ width, left, latest }, setDrag));

  const approx = info.estimated ? '≈' : '';
  const pagesLeft = Math.max(0, info.total - info.page);
  const percentLeft = Math.max(0, Math.round((1 - info.fraction) * 100));
  const main =
    info.page === 0
      ? `${approx}${info.total} pages · ${percentLeft}% left`
      : `Page ${info.page} of ${approx}${info.total} · ${percentLeft}% left · ${approx}${pagesLeft} pages left`;
  const chapter =
    info.chapterLeft === null ? null : info.chapterLeft === 0 ? 'Last page of this chapter' : `${info.chapterLeft} ${info.chapterLeft === 1 ? 'page' : 'pages'} left in this chapter`;
  const shown = drag ?? info.fraction;

  return (
    <View style={[styles.bar, compact && styles.compact]}>
      <View style={styles.texts}>
        <Text style={[styles.main, { color: ink }]} numberOfLines={1}>
          {drag !== null ? `Go to page ${approx}${Math.max(1, Math.round(drag * info.total))}` : main}
        </Text>
        {chapter && !compact ? (
          <Text style={[styles.sub, { color: mute }]} numberOfLines={1}>
            {chapter}
          </Text>
        ) : null}
      </View>
      <View
        style={[styles.hit, compact && styles.compactHit]}
        onLayout={(e: LayoutChangeEvent) => {
          width.current = Math.max(1, e.nativeEvent.layout.width);
        }}
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Position in the book"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(info.fraction * 100), text: `${Math.round(info.fraction * 100)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => enabled && onSeek(Math.min(1, Math.max(0, info.fraction + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))}
      >
        <View style={[styles.track, { backgroundColor: track }]}>
          <View style={[styles.fill, { backgroundColor: fill, width: `${shown * 100}%` }]} />
        </View>
        <View style={[styles.thumb, { left: `${shown * 100}%`, backgroundColor: fill, opacity: enabled ? 1 : 0.4, transform: [{ scale: drag !== null ? 1.35 : 1 }] }]} />
      </View>
    </View>
  );
}

type Refs = {
  width: { current: number };
  left: { current: number };
  latest: { current: { enabled: boolean; onSeek: (f: number) => void } };
};

/** The scrubber's touch handling: made once, reading the latest values through refs. */
function scrubber(r: Refs, setDrag: (f: number | null) => void) {
  const at = (x: number) => Math.min(1, Math.max(0, x / r.width.current));
  return PanResponder.create({
    onStartShouldSetPanResponder: () => r.latest.current.enabled,
    onMoveShouldSetPanResponder: () => r.latest.current.enabled,
    onPanResponderGrant: (e) => {
      r.left.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
      setDrag(at(e.nativeEvent.locationX));
    },
    onPanResponderMove: (e) => setDrag(at(e.nativeEvent.pageX - r.left.current)),
    onPanResponderRelease: (e) => {
      const f = at(e.nativeEvent.pageX - r.left.current);
      setDrag(null);
      r.latest.current.onSeek(f);
    },
    onPanResponderTerminate: () => setDrag(null),
  });
}

const styles = StyleSheet.create({
  bar: { gap: 4, paddingTop: 6 },
  compact: { flexDirection: 'row-reverse', alignItems: 'center', gap: 14, paddingTop: 0 },
  compactHit: { flexGrow: 1, flexBasis: 120 },
  texts: { gap: 1, flexShrink: 1 },
  main: { fontFamily: FONTS.uiMedium, fontSize: 13, textAlign: 'center' },
  sub: { fontFamily: FONTS.ui, fontSize: 12, textAlign: 'center' },
  hit: { height: 28, justifyContent: 'center' },
  track: { height: 3, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%' },
  thumb: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, top: 7 },
});
