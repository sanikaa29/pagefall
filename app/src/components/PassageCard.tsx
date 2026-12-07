/**
 * One full-screen "page" in the feed: genre colour band, genre and reading
 * time, chapter, the passage, the book, and Skip / Save / Continue buttons.
 *
 * A ~250-word passage is usually taller than a phone screen. A scrollable
 * text box inside a vertically swiping feed fights with the swipe gesture,
 * so instead we measure the space available and show as many lines as fit,
 * ending in "…". "Continue reading" opens the full passage and what follows.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { getBook, readingTime, type Passage } from '@/lib/data';
import { FONTS, usePalette } from '@/lib/theme';

const PROSE_SIZE = 17;
const PROSE_LINE = 27; // line height in px

type Props = {
  passage: Passage;
  height: number; // full height of the feed, so each card fills one screen
  saved: boolean;
  onSkip: () => void;
  onSave: () => void;
  onContinue: () => void;
};

export function PassageCard({ passage, height, saved, onSkip, onSave, onContinue }: Props) {
  const c = usePalette();
  const book = getBook(passage.book_id);
  const g = c.genre[book.genre];

  // How many lines of prose fit in the space left between header and buttons.
  const [lines, setLines] = useState<number | undefined>(undefined);
  const onProseLayout = (e: LayoutChangeEvent) =>
    setLines(Math.max(3, Math.floor(e.nativeEvent.layout.height / PROSE_LINE)));

  return (
    <View style={[styles.slot, { height }]}>
      <View style={[styles.page, { backgroundColor: c.paper, borderColor: c.line }]}>
        <View style={[styles.band, { backgroundColor: g }]} />

        <View style={styles.meta}>
          <Text style={[styles.tag, { color: g }]}>{book.genre}</Text>
          <Text style={[styles.metaText, { color: c.mute }]}> · {readingTime(passage.word_count)}</Text>
        </View>
        {passage.chapter_hint ? (
          <Text style={[styles.setup, { color: c.mute }]} numberOfLines={1}>
            {passage.chapter_hint}
          </Text>
        ) : null}

        <View style={styles.proseBox} onLayout={onProseLayout}>
          {/* Paragraph breaks become line breaks so one <Text> can be clamped to `lines`. */}
          <Text style={[styles.prose, { color: c.ink }]} numberOfLines={lines}>
            {passage.text.replace(/\n\n/g, '\n')}
          </Text>
        </View>

        <View style={[styles.book, { borderTopColor: c.line }]}>
          <Text style={[styles.bookText, { color: c.mute }]} numberOfLines={1}>
            <Text style={{ color: c.ink, fontFamily: FONTS.uiMedium }}>{book.title}</Text> · {book.author}
          </Text>
        </View>

        <View style={styles.actions}>
          <ActionButton label="Skip" onPress={onSkip} />
          <ActionButton label={saved ? 'Saved' : 'Save'} onPress={onSave} pressed={saved} />
          <ActionButton label="Continue reading" onPress={onContinue} color={g} wide />
        </View>
      </View>
    </View>
  );
}

/** A bottom button. `color` makes it filled (the main action); `pressed` inverts it. */
function ActionButton(props: { label: string; onPress: () => void; color?: string; pressed?: boolean; wide?: boolean }) {
  const c = usePalette();
  const filled = props.color ?? (props.pressed ? c.ink : undefined);
  const textColor = props.color ? '#fff' : props.pressed ? c.paper : c.ink;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityState={props.pressed !== undefined ? { selected: props.pressed } : undefined}
      style={[
        styles.act,
        { flex: props.wide ? 1.6 : 1, borderColor: filled ?? c.line, backgroundColor: filled ?? 'transparent' },
      ]}
    >
      <Text style={[styles.actText, { color: textColor, fontFamily: props.color ? FONTS.uiMedium : FONTS.ui }]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: { paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14 },
  page: { flex: 1, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  band: { height: 8 },
  meta: { flexDirection: 'row', paddingHorizontal: 20, paddingTop: 16 },
  tag: { fontFamily: FONTS.uiMedium, fontSize: 12 },
  metaText: { fontFamily: FONTS.ui, fontSize: 12 },
  setup: { fontFamily: FONTS.proseItalic, fontSize: 14, marginHorizontal: 20, marginTop: 8 },
  proseBox: { flex: 1, marginHorizontal: 20, marginTop: 12, overflow: 'hidden' },
  prose: { fontFamily: FONTS.prose, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  book: { borderTopWidth: 1, marginTop: 10, paddingHorizontal: 20, paddingTop: 12 },
  bookText: { fontFamily: FONTS.ui, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 8, padding: 14 },
  act: { borderWidth: 1, borderRadius: 12, minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  actText: { fontSize: 14 },
});
