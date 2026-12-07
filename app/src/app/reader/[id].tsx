/**
 * The reader screen, opened by "Continue reading". Shows the passage plus the
 * passages that follow it in the book (as many as the bundled sample has),
 * then links to the full book on Project Gutenberg.
 *
 * It uses the book's genre theme (card colours) and sizes the text to the screen.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Atmosphere } from '@/components/Atmosphere';
import { getBook, getPassage, passageWithContinuation } from '@/lib/data';
import { FONTS } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const READER_COLUMN = 680; // a comfortable line length on wide screens

export default function ReaderScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const passage = getPassage(id);
  const t = getTheme(passage ? getBook(passage.book_id).genre : 'Classic', scheme);

  // 17 px on small phones up to 20 px on tablets and desktops.
  const size = Math.min(20, Math.max(17, 17 + (Math.min(width, READER_COLUMN) - 360) / 107));
  const line = Math.round(size * 1.65);

  // Back to the feed. A web link opened directly has no history, so go home instead.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const background = (
    <>
      <LinearGradient colors={t.card} style={StyleSheet.absoluteFill} />
      <Atmosphere pattern={t.cardPattern} />
    </>
  );

  if (!passage) {
    return (
      <View style={[styles.screen, styles.center]}>
        {background}
        <Text style={[styles.note, { color: t.mute }]}>Passage not found.</Text>
        <Pressable onPress={back} style={styles.touch}>
          <Text style={[styles.link, { color: t.ink }]}>Back to the feed</Text>
        </Pressable>
      </View>
    );
  }

  const book = getBook(passage.book_id);
  const parts = passageWithContinuation(passage);
  const sidePad = { paddingLeft: insets.left + 22, paddingRight: insets.right + 22 };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {background}
      <View style={[styles.column, styles.topBar, sidePad, { borderBottomColor: t.line }]}>
        <Pressable onPress={back} style={[styles.pill, { borderColor: t.line }]} accessibilityRole="button">
          <Text style={[styles.pillText, { color: t.ink }]}>‹ Feed</Text>
        </Pressable>
        <Text style={[styles.topTitle, { color: t.ink }]} numberOfLines={1}>
          {book.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.column, sidePad, { paddingTop: 20, paddingBottom: insets.bottom + 40 }]}>
        <LinearGradient colors={[t.accent, t.tag]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.band} />
        <Text style={[styles.title, { color: t.ink }]}>{book.title}</Text>
        <Text style={[styles.author, { color: t.mute }]}>
          {book.author} · <Text style={{ color: t.tag }}>{book.genre}</Text>
        </Text>

        {parts.map((part, i) => {
          // Show the chapter at the start, and again whenever it changes.
          const newChapter = part.chapter_hint && (i === 0 || part.chapter_hint !== parts[i - 1].chapter_hint);
          return (
            <View key={part.id}>
              {newChapter ? <Text style={[styles.chapter, { color: t.mute }]}>{part.chapter_hint}</Text> : null}
              {part.text.split('\n\n').map((para, j) => (
                <Text key={j} style={[styles.para, { color: t.ink, fontSize: size, lineHeight: line }]}>
                  {para}
                </Text>
              ))}
            </View>
          );
        })}

        <View style={[styles.endBox, { borderTopColor: t.line }]}>
          <Text style={[styles.note, { color: t.mute }]}>
            That’s as far as this sample goes. The whole book is free on Project Gutenberg.
          </Text>
          <Pressable
            onPress={() => Linking.openURL(book.url)}
            style={[styles.prim, { backgroundColor: t.accent }]}
            accessibilityRole="link"
          >
            <Text style={[styles.primText, { color: t.onAccent }]}>Keep reading on Project Gutenberg</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  column: { width: '100%', maxWidth: READER_COLUMN, alignSelf: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  topTitle: { flex: 1, fontFamily: FONTS.uiMedium, fontSize: 15 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 14 },
  touch: { minHeight: 44, justifyContent: 'center' },
  band: { height: 6, width: 48, borderRadius: 3, marginBottom: 16 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 28, lineHeight: 34 },
  author: { fontFamily: FONTS.ui, fontSize: 14, marginTop: 6, marginBottom: 8 },
  chapter: { fontFamily: FONTS.proseItalic, fontSize: 15, marginTop: 18, marginBottom: 10 },
  para: { fontFamily: FONTS.prose, marginBottom: 14 },
  endBox: { borderTopWidth: 1, marginTop: 16, paddingTop: 18, gap: 14 },
  note: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20 },
  link: { fontFamily: FONTS.uiMedium, fontSize: 15, textDecorationLine: 'underline' },
  prim: { borderRadius: 14, minHeight: 48, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
