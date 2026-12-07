/**
 * The reader screen, opened by "Continue reading". Shows the passage plus the
 * passages that follow it in the book (as many as the bundled sample has),
 * then links to the full book on Project Gutenberg.
 *
 * It uses the book's genre theme (card colours), sizes the text to the screen
 * and the reader's Text size / Font settings, and records reading: a passage
 * counts as read (a page toward the daily goal, and Bookshelf progress) once
 * you've scrolled 70% of the way through it. Reading every page to the end
 * puts it on the "Completed reading" shelf.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Atmosphere } from '@/components/Atmosphere';
import { StreakBadge } from '@/components/StreakBadge';
import { getBook, getPassage, passageWithContinuation } from '@/lib/data';
import { useProse } from '@/lib/layout';
import { useReading } from '@/lib/reading';
import { useMode } from '@/lib/settings';
import { FONTS } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const READER_COLUMN = 680; // a comfortable line length on wide screens
const READ_FRACTION = 0.7; // scrolled this far through a passage = read

export default function ReaderScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const mode = useMode();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const passage = getPassage(id);
  const t = getTheme(passage ? getBook(passage.book_id).genre : 'Classic', mode);
  const { markRead, markFinished } = useReading();

  // 17 px on small phones up to 20 px on tablets and desktops (before the
  // Text size setting), with roomier lines than the cards.
  const base = Math.min(20, Math.max(17, 17 + (Math.min(width, READER_COLUMN) - 360) / 107));
  const prose = useProse(base, 1.065);

  // ---- Reading tracking ----------------------------------------------------
  // Where each passage sits in the scroll view, and which we've already marked.
  const sections = useRef(new Map<string, { y: number; height: number }>());
  const marked = useRef(new Set<string>());
  const viewport = useRef({ y: 0, height: 0 });

  const checkRead = () => {
    if (!passage) return;
    const bottom = viewport.current.y + viewport.current.height;
    for (const [partId, s] of sections.current) {
      if (!marked.current.has(partId) && viewport.current.height > 0 && bottom >= s.y + s.height * READ_FRACTION) {
        marked.current.add(partId);
        markRead(passage.book_id, partId);
      }
    }
    // Every page of this reading done: it goes on the "Completed reading" shelf.
    const parts = passageWithContinuation(passage);
    if (parts.every((part) => marked.current.has(part.id))) markFinished(passage.id);
  };
  const onScroll = ({ nativeEvent: e }: { nativeEvent: NativeScrollEvent }) => {
    viewport.current = { y: e.contentOffset.y, height: e.layoutMeasurement.height };
    checkRead();
  };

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
        <StreakBadge color={t.ink} onPress={() => router.push('/shelf')} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.column, sidePad, { paddingTop: 20, paddingBottom: insets.bottom + 40 }]}
        onScroll={onScroll}
        scrollEventThrottle={200}
        // Short content (e.g. on a tablet) may never scroll: check once it's laid out.
        onLayout={(e) => {
          viewport.current = { ...viewport.current, height: e.nativeEvent.layout.height };
          checkRead();
        }}
      >
        <LinearGradient colors={[t.accent, t.tag]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.band} />
        <Text style={[styles.title, { color: t.ink, fontFamily: prose.font.medium }]}>{book.title}</Text>
        <Text style={[styles.author, { color: t.mute }]}>
          {book.author} · <Text style={{ color: t.tag }}>{book.genre}</Text>
        </Text>

        {parts.map((part, i) => {
          // Show the chapter at the start, and again whenever it changes.
          const newChapter = part.chapter_hint && (i === 0 || part.chapter_hint !== parts[i - 1].chapter_hint);
          return (
            <View
              key={part.id}
              onLayout={(e) => {
                sections.current.set(part.id, e.nativeEvent.layout);
                checkRead();
              }}
            >
              {newChapter ? (
                <Text style={[styles.chapter, { color: t.mute, fontFamily: prose.font.italic }]}>{part.chapter_hint}</Text>
              ) : null}
              {part.text.split('\n\n').map((para, j) => (
                <Text
                  key={j}
                  style={[styles.para, { color: t.ink, fontFamily: prose.font.regular, fontSize: prose.size, lineHeight: prose.line }]}
                >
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
  title: { fontSize: 28, lineHeight: 34 },
  author: { fontFamily: FONTS.ui, fontSize: 14, marginTop: 6, marginBottom: 8 },
  chapter: { fontSize: 15, marginTop: 18, marginBottom: 10 },
  para: { marginBottom: 14 },
  endBox: { borderTopWidth: 1, marginTop: 16, paddingTop: 18, gap: 14 },
  note: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20 },
  link: { fontFamily: FONTS.uiMedium, fontSize: 15, textDecorationLine: 'underline' },
  prim: { borderRadius: 14, minHeight: 48, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
