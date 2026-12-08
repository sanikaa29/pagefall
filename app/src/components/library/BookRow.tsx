/**
 * A compact row for the Bookshelf overview: a small book spine on the left
 * (same colour as on the library shelf), then the title, author and the
 * first line of the hook, plus a progress bar for books you've opened.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getBook } from '@/lib/data';
import { useReading } from '@/lib/reading';
import type { ShelfBook } from '@/lib/shelf';
import { FONTS, type Palette } from '@/lib/theme';
import { spineColours } from './wood';

type Props = { book: ShelfBook; c: Palette; onPress: () => void };

export function BookRow({ book, c, onPress }: Props) {
  const info = getBook(book.bookId);
  const { spine, text } = spineColours(c.genre[info.genre], book.bookId);
  const progress = useReading().progressOf(book.bookId);
  const hook = book.passages[0]; // missing for a Completed (whole) book

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint="Opens this shelf with the book pulled out."
      style={({ pressed }) => [styles.row, { borderColor: c.line, backgroundColor: c.paper, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.spine, { backgroundColor: spine }]}>
        <View style={[styles.band, { backgroundColor: text, top: 8 }]} />
        <View style={[styles.band, { backgroundColor: text, bottom: 8 }]} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: c.ink }]} numberOfLines={1}>
          {info.title}
        </Text>
        <Text style={[styles.meta, { color: c.mute }]} numberOfLines={1}>
          {info.author} · {info.genre}
          {book.passages.length > 1 ? ` · ${book.passages.length} passages` : ''}
        </Text>
        <Text style={[styles.hook, { color: c.ink }]} numberOfLines={2}>
          {hook ? (hook.card_text ?? hook.text).replace(/\n+/g, ' ') : `Finished · all ${progress?.total ?? ''} passages`}
        </Text>
        {progress ? (
          <View style={[styles.track, { backgroundColor: c.line }]}>
            <View style={[styles.fill, { backgroundColor: c.genre[info.genre], width: `${(progress.read / progress.total) * 100}%` }]} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, overflow: 'hidden', marginTop: 10, minHeight: 44 },
  spine: { width: 22, boxShadow: 'inset -3px 0 4px rgba(0,0,0,0.25)' },
  band: { position: 'absolute', left: 3, right: 3, height: 1.5, opacity: 0.5 },
  body: { flex: 1, paddingHorizontal: 12, paddingVertical: 10 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 16 },
  meta: { fontFamily: FONTS.ui, fontSize: 12, marginTop: 1 },
  hook: { fontFamily: FONTS.prose, fontSize: 14, lineHeight: 20, marginTop: 6 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 8 },
  fill: { height: '100%', borderRadius: 2 },
});
