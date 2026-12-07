/**
 * The reader screen, opened by "Continue reading". Shows the passage plus the
 * passages that follow it in the book (as many as the bundled sample has),
 * then links to the full book on Project Gutenberg.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getBook, getPassage, passageWithContinuation } from '@/lib/data';
import { FONTS, usePalette } from '@/lib/theme';

export default function ReaderScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const passage = getPassage(id);

  // Back to the feed. A web link opened directly has no history, so go home instead.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!passage) {
    return (
      <View style={[styles.screen, styles.center, { backgroundColor: c.bg }]}>
        <Text style={[styles.note, { color: c.mute }]}>Passage not found.</Text>
        <Pressable onPress={back}>
          <Text style={[styles.link, { color: c.ink }]}>Back to the feed</Text>
        </Pressable>
      </View>
    );
  }

  const book = getBook(passage.book_id);
  const parts = passageWithContinuation(passage);

  return (
    <View style={[styles.screen, { backgroundColor: c.paper, paddingTop: insets.top }]}>
      <View style={[styles.column, styles.topBar, { borderBottomColor: c.line }]}>
        <Pressable onPress={back} style={[styles.pill, { borderColor: c.line }]} accessibilityRole="button">
          <Text style={[styles.pillText, { color: c.ink }]}>‹ Feed</Text>
        </Pressable>
        <Text style={[styles.topTitle, { color: c.ink }]} numberOfLines={1}>
          {book.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.column, styles.body, { paddingBottom: insets.bottom + 40 }]}>
        <View style={[styles.band, { backgroundColor: c.genre[book.genre] }]} />
        <Text style={[styles.title, { color: c.ink }]}>{book.title}</Text>
        <Text style={[styles.author, { color: c.mute }]}>{book.author}</Text>

        {parts.map((part, i) => {
          // Show the chapter at the start, and again whenever it changes.
          const newChapter = part.chapter_hint && (i === 0 || part.chapter_hint !== parts[i - 1].chapter_hint);
          return (
            <View key={part.id}>
              {newChapter ? <Text style={[styles.chapter, { color: c.mute }]}>{part.chapter_hint}</Text> : null}
              {part.text.split('\n\n').map((para, j) => (
                <Text key={j} style={[styles.para, { color: c.ink }]}>
                  {para}
                </Text>
              ))}
            </View>
          );
        })}

        <View style={[styles.endBox, { borderTopColor: c.line }]}>
          <Text style={[styles.note, { color: c.mute }]}>
            That’s as far as this sample goes. The whole book is free on Project Gutenberg.
          </Text>
          <Pressable
            onPress={() => Linking.openURL(book.url)}
            style={[styles.prim, { backgroundColor: c.genre[book.genre] }]}
            accessibilityRole="link"
          >
            <Text style={styles.primText}>Keep reading on Project Gutenberg</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
  topTitle: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 13 },
  body: { paddingHorizontal: 22, paddingTop: 20 },
  band: { height: 6, width: 48, borderRadius: 3, marginBottom: 16 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 26, lineHeight: 32 },
  author: { fontFamily: FONTS.ui, fontSize: 14, marginTop: 4, marginBottom: 8 },
  chapter: { fontFamily: FONTS.proseItalic, fontSize: 15, marginTop: 18, marginBottom: 10 },
  para: { fontFamily: FONTS.prose, fontSize: 18, lineHeight: 30, marginBottom: 14 },
  endBox: { borderTopWidth: 1, marginTop: 16, paddingTop: 18, gap: 14 },
  note: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20 },
  link: { fontFamily: FONTS.uiMedium, fontSize: 15, textDecorationLine: 'underline' },
  prim: { borderRadius: 12, minHeight: 46, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primText: { color: '#fff', fontFamily: FONTS.uiMedium, fontSize: 15 },
});
