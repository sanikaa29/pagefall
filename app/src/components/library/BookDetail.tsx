/**
 * The panel at the bottom of the library that describes the book you're
 * hovering over (web) or have tapped: genre, title, author, reading progress,
 * and the hook you saw in the feed. If you kept several passages from the
 * book, arrows step through them.
 *
 * It's pinned to the bottom of the screen rather than placed next to the
 * book, so the shelves never jump around while you move between books.
 * Swipe it down (or tap ×) to close it.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { getBook } from '@/lib/data';
import { useReading } from '@/lib/reading';
import type { ShelfBook } from '@/lib/shelf';
import { FONTS, type Palette } from '@/lib/theme';

const CLOSE_DISTANCE = 80; // drag down this far (or flick) to close

type Props = {
  book: ShelfBook;
  c: Palette;
  onRead: (passageId?: string) => void; // no id: a whole book, from the start
  onRemove?: (passageId: string) => void; // missing on the "Read" shelf
  onClose: () => void;
  bottomInset: number;
};

export function BookDetail({ book, c, onRead, onRemove, onClose, bottomInset }: Props) {
  const info = getBook(book.bookId);
  const progress = useReading().progressOf(book.bookId);
  const [index, setIndex] = useState(0);
  const i = Math.min(index, book.passages.length - 1); // the list can shrink after a removal
  const passage = book.passages[i] as (typeof book.passages)[number] | undefined; // none for a Completed book
  const colour = c.genre[info.genre];

  // Swipe down to close: the panel follows your finger down (never up). Let
  // go far enough, or flick, and it slides away; otherwise it springs back.
  const [drag] = useState(() => new Animated.Value(0));
  const [pan] = useState(() =>
    PanResponder.create({
      // Only take over for a mostly-vertical downward drag, so taps on the
      // buttons and sideways moves still work.
      onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        const native = Platform.OS !== 'web';
        if (g.dy > CLOSE_DISTANCE || g.vy > 0.8) {
          Animated.timing(drag, { toValue: 600, duration: 180, useNativeDriver: native }).start(onClose);
        } else {
          Animated.spring(drag, { toValue: 0, useNativeDriver: native }).start();
        }
      },
    }),
  );

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[
        styles.panel,
        { backgroundColor: c.paper, borderColor: c.line, paddingBottom: bottomInset + 14, transform: [{ translateY: drag }] },
      ]}
    >
      {/* Grab handle: a hint that the panel can be swiped down. */}
      <View style={[styles.handle, { backgroundColor: c.line }]} />
      <View style={styles.head}>
        <View style={[styles.dot, { backgroundColor: colour }]} />
        <Text style={[styles.genre, { color: c.mute }]}>
          {info.genre}
          {passage?.chapter_hint ? ` · ${passage.chapter_hint}` : ''}
        </Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.icon}>
          <Ionicons name="close" size={22} color={c.ink} />
        </Pressable>
      </View>

      <Text style={[styles.title, { color: c.ink }]} numberOfLines={2}>
        {info.title}
      </Text>
      <Text style={[styles.author, { color: c.mute }]}>{info.author}</Text>

      {progress ? (
        <View style={styles.progress} accessible accessibilityLabel={`Read ${progress.read} of ${progress.total} passages`}>
          <View style={[styles.track, { backgroundColor: c.line }]}>
            <View style={[styles.fill, { backgroundColor: colour, width: `${(progress.read / progress.total) * 100}%` }]} />
          </View>
          <Text style={[styles.small, { color: c.mute }]}>
            {progress.read} of {progress.total}
          </Text>
        </View>
      ) : null}

      {/* The hook: the start of the card text you saw in the feed. */}
      <Text style={[styles.hook, { color: c.ink }]} numberOfLines={4}>
        {passage ? (passage.card_text ?? passage.text).replace(/\n+/g, ' ') : 'You read this whole book, to the last page.'}
      </Text>

      <View style={styles.actions}>
        <Pressable onPress={() => onRead(passage?.id)} accessibilityRole="button" style={[styles.read, { backgroundColor: c.ink }]}>
          <Text style={[styles.readText, { color: c.paper }]}>{passage ? 'Read this passage' : 'Read it again'}</Text>
        </Pressable>
        {book.passages.length > 1 ? (
          <View style={styles.pager}>
            <Pressable onPress={() => setIndex((i - 1 + book.passages.length) % book.passages.length)} accessibilityRole="button" accessibilityLabel="Previous passage" style={styles.icon}>
              <Ionicons name="chevron-back" size={20} color={c.ink} />
            </Pressable>
            <Text style={[styles.small, { color: c.mute }]}>
              {i + 1}/{book.passages.length}
            </Text>
            <Pressable onPress={() => setIndex((i + 1) % book.passages.length)} accessibilityRole="button" accessibilityLabel="Next passage" style={styles.icon}>
              <Ionicons name="chevron-forward" size={20} color={c.ink} />
            </Pressable>
          </View>
        ) : null}
        {onRemove && passage ? (
          <Pressable onPress={() => onRemove(passage.id)} accessibilityRole="button" accessibilityLabel="Remove from this shelf" style={styles.icon}>
            <Ionicons name="trash-outline" size={21} color={c.ink} />
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    width: '100%',
    maxWidth: 680,
    borderTopWidth: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 18,
    paddingTop: 8,
    boxShadow: '0 -6px 16px rgba(0,0,0,0.18)',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  genre: { flex: 1, fontFamily: FONTS.ui, fontSize: 13 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: FONTS.proseMedium, fontSize: 20, lineHeight: 26 },
  author: { fontFamily: FONTS.ui, fontSize: 13, marginTop: 2 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  small: { fontFamily: FONTS.ui, fontSize: 12 },
  hook: { fontFamily: FONTS.prose, fontSize: 15, lineHeight: 22, marginTop: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  read: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  readText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  pager: { flexDirection: 'row', alignItems: 'center' },
});
