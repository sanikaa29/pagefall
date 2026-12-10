/**
 * Scroll mode: the book as one long sheet of paper. The cover sits at the
 * top (when reading from the beginning), then the title page, then each
 * chapter with a heading block, in the same type as the paged modes.
 *
 * It reports where you are as a passage id + character offset (the
 * paragraph at the top of the screen, and how far down it you are), so
 * switching to a paged mode opens the same spot, and scrolls to `target`
 * when that changes (opening the reader, switching from a paged mode, the
 * progress scrubber).
 *
 * A passage counts as read once you've scrolled 70% of the way through it
 * (onRead), and it asks for the next chapter as you near the bottom.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type ScrollViewInstance } from 'react-native';
import type { BookLayout } from '@/lib/bookLayout';
import type { Book, Passage } from '@/lib/data';
import { chapters, COVER, INDENT, paragraphs, parseChapter, TITLE, type Anchor } from '@/lib/paginate';
import type { PaperPalette } from '@/lib/paper';
import { FONTS } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';
import { Cover } from './Cover';
import { PaperGrain } from './PaperGrain';

const READ_FRACTION = 0.7;
const LOAD_AHEAD = 1.5; // screens from the bottom

type Props = {
  passages: Passage[];
  startsBook: boolean;
  startsChapter: boolean;
  target: { anchor: Anchor; key: number }; // scroll here when key changes
  layout: BookLayout;
  width: number; // the sheet's width
  paper: PaperPalette;
  theme: GenreTheme;
  book: Book;
  footer: ReactNode; // "The End", "Next chapter" or the offline note
  canLoadEarlier: boolean;
  onLoadEarlier: () => void;
  onAnchor: (a: Anchor) => void;
  onRead: (pid: string) => void;
  onNearEnd: () => void;
};

type Spot = { y: number; height: number; pid: string; start: number; length: number };

export function ScrollBook(props: Props) {
  const { passages, layout, paper, book, width } = props;
  const { prose } = layout;
  const scroll = useRef<ScrollViewInstance>(null);
  // Paragraph positions in the scroll content, by `${pid}:${start}`. They're all
  // direct children of one column, so their layout y + the column's top = position.
  const spots = useRef(new Map<string, Spot>());
  const coverBox = useRef<{ y: number; height: number } | null>(null);
  const viewport = useRef({ y: 0, height: 0 });
  const marked = useRef(new Set<string>());
  const pendingTarget = useRef<Anchor | null>(props.target.anchor);

  // ---- Scrolling to a spot --------------------------------------------------
  const tryScroll = () => {
    const a = pendingTarget.current;
    if (!a) return;
    let y: number | null = null;
    if (a.offset === COVER || a.offset === TITLE) y = 0;
    else {
      // The paragraph holding the offset, and how far into it.
      for (const s of spots.current.values()) {
        if (s.pid === a.pid && a.offset >= s.start && a.offset <= s.start + s.length) y = s.y + s.height * ((a.offset - s.start) / Math.max(1, s.length));
      }
      if (y === null) for (const s of spots.current.values()) if (s.pid === a.pid && (y === null || s.y < y)) y = s.y;
    }
    if (y === null) return; // not laid out yet: try again on the next layout
    pendingTarget.current = null;
    scroll.current?.scrollTo({ y: Math.max(0, y - 24), animated: false });
  };
  // Forget paragraphs that are no longer shown (after a jump with the scrubber).
  useEffect(() => {
    const ids = new Set(passages.map((p) => p.id));
    for (const [key, spot] of spots.current) if (!ids.has(spot.pid)) spots.current.delete(key);
  }, [passages]);

  useEffect(() => {
    pendingTarget.current = props.target.anchor;
    tryScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target.key]);

  // ---- Where we are, and what's been read ----------------------------------
  const report = () => {
    const top = viewport.current.y + 32;
    if (coverBox.current && top < coverBox.current.y + coverBox.current.height) {
      props.onAnchor({ pid: passages[0]?.id ?? '', offset: COVER });
    } else {
      let best: Spot | null = null;
      for (const s of spots.current.values()) if (s.y <= top && (!best || s.y > best.y)) best = s;
      if (best) props.onAnchor({ pid: best.pid, offset: best.start + Math.round(best.length * Math.min(1, (top - best.y) / Math.max(1, best.height))) });
    }
    const bottom = viewport.current.y + viewport.current.height;
    const boxes = new Map<string, { y: number; end: number }>();
    for (const s of spots.current.values()) {
      const b = boxes.get(s.pid);
      boxes.set(s.pid, { y: Math.min(b?.y ?? s.y, s.y), end: Math.max(b?.end ?? 0, s.y + s.height) });
    }
    for (const [pid, b] of boxes) {
      if (!marked.current.has(pid) && viewport.current.height > 0 && bottom >= b.y + (b.end - b.y) * READ_FRACTION) {
        marked.current.add(pid);
        props.onRead(pid);
      }
    }
  };
  const onScroll = ({ nativeEvent: e }: { nativeEvent: NativeScrollEvent }) => {
    viewport.current = { y: e.contentOffset.y, height: e.layoutMeasurement.height };
    if (!pendingTarget.current) report();
    const fromBottom = e.contentSize.height - (e.contentOffset.y + e.layoutMeasurement.height);
    if (fromBottom < e.layoutMeasurement.height * LOAD_AHEAD) props.onNearEnd();
  };

  // Layout positions come from nested views: each chapter box, then its paragraphs.
  const sheetPad = Math.round(Math.min(56, Math.max(20, width * 0.08)));
  const columnTop = layout.desk + Math.round(sheetPad * 0.8); // where the column starts in the scroll content
  const coverW = Math.min(width - sheetPad * 2, 420);

  return (
    <ScrollView
      ref={scroll}
      onScroll={onScroll}
      scrollEventThrottle={100}
      contentContainerStyle={[styles.content, { paddingHorizontal: layout.desk, paddingVertical: layout.desk }]}
      onLayout={(e) => {
        viewport.current = { ...viewport.current, height: e.nativeEvent.layout.height };
        report();
      }}
    >
      <View style={[styles.sheet, { width, shadowColor: paper.shadow }]}>
        <LinearGradient colors={paper.page} style={StyleSheet.absoluteFill} />
        <PaperGrain color={paper.grain} opacity={paper.grainOpacity} edge={0} />
        <View style={{ paddingHorizontal: sheetPad, paddingTop: Math.round(sheetPad * 0.8), paddingBottom: sheetPad }}>
          {props.startsBook ? (
            <View
              onLayout={(e) => {
                const l = e.nativeEvent.layout;
                coverBox.current = { y: columnTop + l.y, height: l.height };
                tryScroll();
              }}
              style={styles.front}
            >
              <View style={[styles.coverShadow, { shadowColor: paper.shadow }]}>
                <Cover book={book} theme={props.theme} width={coverW} height={Math.round(coverW * 1.5)} serif={prose.font} />
              </View>
              <Text style={[styles.frontTitle, { color: paper.ink, fontFamily: prose.font.medium }]}>{book.title}</Text>
              <Text style={[styles.frontAuthor, { color: paper.ink, fontFamily: prose.font.italic }]}>{book.author}</Text>
              {book.year ? <Text style={[styles.small, { color: paper.mute }]}>First published {book.year}</Text> : null}
            </View>
          ) : props.canLoadEarlier ? (
            <Pressable onPress={props.onLoadEarlier} style={[styles.earlier, { borderColor: paper.rule }]} accessibilityRole="button">
              <Text style={[styles.earlierText, { color: paper.ink }]}>↑ Earlier in the book</Text>
            </Pressable>
          ) : null}

          {chapters(passages).flatMap((group, gi) => {
            const opening = gi > 0 || props.startsBook || props.startsChapter;
            const heading = opening && group[0].chapter_hint ? parseChapter(group[0].chapter_hint) : null;
            let firstParagraph = true;
            const items: ReactNode[] = [];
            if (heading) {
              items.push(
                <View key={`h${group[0].id}`} style={styles.chapter} accessibilityRole="header">
                  {heading.kicker ? <Text style={[styles.kicker, { color: paper.mute }]}>{heading.kicker.toUpperCase()}</Text> : null}
                  {heading.title ? (
                    <Text style={[styles.chapterTitle, { color: paper.ink, fontFamily: prose.font.medium, fontSize: Math.round(prose.size * 1.32), lineHeight: Math.round(prose.size * 1.72) }]}>
                      {heading.title}
                    </Text>
                  ) : null}
                  <View style={styles.ornament}>
                    <View style={[styles.ornamentLine, { backgroundColor: paper.rule }]} />
                    <View style={[styles.diamond, { borderColor: paper.rule }]} />
                    <View style={[styles.ornamentLine, { backgroundColor: paper.rule }]} />
                  </View>
                </View>,
              );
            }
            for (const p of group) {
              for (const para of paragraphs(p.text)) {
                const indent = !(firstParagraph && opening);
                firstParagraph = false;
                items.push(
                  <Text
                    key={`${p.id}:${para.start}`}
                    onLayout={(e) => {
                      const l = e.nativeEvent.layout;
                      spots.current.set(`${p.id}:${para.start}`, { y: columnTop + l.y, height: l.height, pid: p.id, start: para.start, length: para.text.length });
                      tryScroll();
                    }}
                    style={[styles.prose, { color: paper.ink, fontFamily: prose.font.regular, fontSize: prose.size, lineHeight: prose.line }]}
                    android_hyphenationFrequency="normal"
                    {...({ dataSet: { bookprose: 'p' } } as object)}
                  >
                    {indent ? INDENT : ''}
                    {para.text.replace(/\s+/g, ' ').replace(/--/g, '—')}
                  </Text>,
                );
              }
            }
            return items;
          })}
          {props.footer}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center' },
  sheet: {
    borderRadius: 4,
    overflow: Platform.OS === 'web' ? 'hidden' : 'visible',
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  front: { alignItems: 'center', gap: 10, paddingVertical: 12, marginBottom: 12 },
  coverShadow: { shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 8, marginBottom: 18 },
  frontTitle: { fontSize: 26, lineHeight: 32, textAlign: 'center' },
  frontAuthor: { fontSize: 17, textAlign: 'center' },
  small: { fontFamily: FONTS.ui, fontSize: 12 },
  earlier: { borderWidth: 1, borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  earlierText: { fontFamily: FONTS.uiMedium, fontSize: 14 },
  chapter: { alignItems: 'center', paddingTop: 44, paddingBottom: 22, gap: 6 },
  kicker: { fontFamily: FONTS.uiMedium, fontSize: 12, letterSpacing: 2.2 },
  chapterTitle: { textAlign: 'center' },
  ornament: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  ornamentLine: { width: 28, height: 1 },
  diamond: { width: 7, height: 7, borderWidth: 1, transform: [{ rotate: '45deg' }] },
  prose: { textAlign: 'justify' },
});
