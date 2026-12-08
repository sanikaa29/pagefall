/**
 * The reader, opened by "Continue reading" (or from the Bookshelf). It reads
 * the WHOLE book from the cloud, starting at the passage you tapped:
 *
 *  - It loads one chapter at a time (lib/data.ts fetchChapter): the rest of
 *    the tapped passage's chapter first, then the next chapter as you near
 *    the bottom, until the book's last passage ("The End").
 *  - "Start from the beginning" re-opens the book at its first page.
 *  - Offline, it shows what this device already has (the bundled sample, plus
 *    passages downloaded before) and picks up again when you're back online.
 *
 * It uses the book's genre theme (card colours), sizes the text to the screen
 * and the reader's Text size / Font settings, and records reading: a passage
 * counts as read (a page toward the daily goal, a read_complete event, and
 * whole-book progress) once you've scrolled 70% of the way through it. The
 * passage you opened then goes on the Bookshelf's "Read" shelf, and reading
 * the book to its last page (90%+ of it) puts it on "Completed".
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Atmosphere } from '@/components/Atmosphere';
import { StreakBadge } from '@/components/StreakBadge';
import {
  bookIdOf,
  fetchChapter,
  getBook,
  getPassage,
  makeId,
  passageWithContinuation,
  positionOf,
  useCatalog,
  type Passage,
} from '@/lib/data';
import { useProse } from '@/lib/layout';
import { useReading } from '@/lib/reading';
import { useMode } from '@/lib/settings';
import { FONTS } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const READER_COLUMN = 680; // a comfortable line length on wide screens
const READ_FRACTION = 0.7; // scrolled this far through a passage = read
const LOAD_AHEAD = 1.5; // load the next chapter when this many screens from the bottom

/** Where the book's text comes from: still loading, the cloud, or (offline) this device only. */
type Source = 'loading' | 'cloud' | 'offline';

export default function ReaderScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const mode = useMode();
  const router = useRouter();
  useCatalog(); // re-render when the book list (its length) arrives
  const { id } = useLocalSearchParams<{ id: string }>();
  const bookId = bookIdOf(id);
  const book = getBook(bookId);
  const known = Boolean(book.title); // false for a made-up link
  const t = getTheme(known ? book.genre : 'Classic', mode);
  const { markRead, markFinished, progressOf } = useReading();

  // 17 px on small phones up to 20 px on tablets and desktops (before the
  // Text size setting), with roomier lines than the cards.
  const base = Math.min(20, Math.max(17, 17 + (Math.min(width, READER_COLUMN) - 360) / 107));
  const prose = useProse(base, 1.065);

  // ---- Loading the book, chapter by chapter --------------------------------
  // Show the tapped passage at once if it's on the device, then the chapter.
  const [parts, setParts] = useState<Passage[]>(() => {
    const p = getPassage(id);
    return p ? [p] : [];
  });
  const [source, setSource] = useState<Source>('loading');
  const loadingMore = useRef(false);
  const last = parts.at(-1);
  const atEnd = Boolean(last && book.passageCount !== null && last.position >= book.passageCount - 1);

  useEffect(() => {
    let cancelled = false;
    fetchChapter(bookId, positionOf(id)).then((rows) => {
      if (cancelled) return;
      if (rows?.length) {
        setParts(rows);
        setSource('cloud');
      } else {
        // Offline (or not in the cloud): whatever this device has.
        const p = getPassage(id);
        setParts(p ? passageWithContinuation(p) : []);
        setSource('offline');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, bookId]);

  /** Add the next chapter at the bottom. */
  const loadNext = async () => {
    if (!last || atEnd || loadingMore.current) return;
    loadingMore.current = true;
    const rows = await fetchChapter(bookId, last.position + 1);
    loadingMore.current = false;
    if (rows?.length) {
      setParts((ps) => [...ps, ...rows.filter((r) => r.position > (ps.at(-1)?.position ?? -1))]);
      setSource('cloud');
    } else {
      setSource('offline'); // try again with the button, or by scrolling once back online
    }
  };

  // ---- Reading tracking ----------------------------------------------------
  // Where each passage sits in the scroll view, and which we've already marked.
  const sections = useRef(new Map<string, { y: number; height: number }>());
  const marked = useRef(new Set<string>());
  const viewport = useRef({ y: 0, height: 0 });

  const checkRead = () => {
    const bottom = viewport.current.y + viewport.current.height;
    for (const [partId, s] of sections.current) {
      if (!marked.current.has(partId) && viewport.current.height > 0 && bottom >= s.y + s.height * READ_FRACTION) {
        marked.current.add(partId);
        markRead(bookId, partId);
        // The passage you opened: it goes on the Bookshelf's "Read" shelf.
        if (partId === id) markFinished(id);
      }
    }
  };
  const onScroll = ({ nativeEvent: e }: { nativeEvent: NativeScrollEvent }) => {
    viewport.current = { y: e.contentOffset.y, height: e.layoutMeasurement.height };
    checkRead();
    const fromBottom = e.contentSize.height - (e.contentOffset.y + e.layoutMeasurement.height);
    if (source === 'cloud' && fromBottom < e.layoutMeasurement.height * LOAD_AHEAD) loadNext();
  };

  // Back to the feed. A web link opened directly has no history, so go home instead.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const background = (
    <>
      <LinearGradient colors={t.card} style={StyleSheet.absoluteFill} />
      <Atmosphere pattern={t.cardPattern} />
    </>
  );

  if (!known || (source !== 'loading' && parts.length === 0)) {
    return (
      <View style={[styles.screen, styles.center]}>
        {background}
        <Text style={[styles.note, { color: t.mute }]}>
          {known ? 'This passage isn’t on your device, and you’re offline.' : 'Passage not found.'}
        </Text>
        <Pressable onPress={back} style={styles.touch}>
          <Text style={[styles.link, { color: t.ink }]}>Back to the feed</Text>
        </Pressable>
      </View>
    );
  }

  const progress = progressOf(bookId);
  const percent = progress ? Math.floor((progress.read / progress.total) * 100) : 0;
  const sidePad = { paddingLeft: insets.left + 22, paddingRight: insets.right + 22 };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {background}
      <View style={[styles.column, styles.topBar, sidePad, { borderBottomColor: t.line }]}>
        <Pressable onPress={back} style={[styles.pill, { borderColor: t.line }]} accessibilityRole="button">
          <Text style={[styles.pillText, { color: t.ink }]}>‹ Feed</Text>
        </Pressable>
        <View style={styles.topMiddle}>
          <Text style={[styles.topTitle, { color: t.ink }]} numberOfLines={1}>
            {book.title}
          </Text>
          {progress ? (
            <View style={styles.topProgress} accessible accessibilityLabel={`${percent}% of the book read`}>
              <View style={[styles.track, { backgroundColor: t.line }]}>
                <View style={[styles.fill, { backgroundColor: t.accent, width: `${percent}%` }]} />
              </View>
              <Text style={[styles.small, { color: t.mute }]}>{progress.done ? 'Completed' : `${percent}%`}</Text>
            </View>
          ) : null}
        </View>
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
        {positionOf(id) > 0 ? (
          <Pressable
            onPress={() => router.replace({ pathname: '/reader/[id]', params: { id: makeId(bookId, 0) } })}
            accessibilityRole="button"
            style={styles.touch}
          >
            <Text style={[styles.link, { color: t.ink }]}>Start from the beginning</Text>
          </Pressable>
        ) : null}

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
          {atEnd ? (
            <>
              <Text style={[styles.theEnd, { color: t.ink, fontFamily: prose.font.italic }]}>The End</Text>
              <Text style={[styles.note, { color: t.mute }]}>
                {progress?.done
                  ? `You’ve finished ${book.title}. It’s on your Completed shelf.`
                  : `That’s the last page. Read ${book.title} from the beginning to put it on your Completed shelf.`}
              </Text>
            </>
          ) : source === 'offline' ? (
            <>
              <Text style={[styles.note, { color: t.mute }]}>
                You’re offline, and that’s as far as this device has. Reconnect to keep reading, or read the whole book on Project
                Gutenberg.
              </Text>
              <Pressable onPress={loadNext} style={[styles.prim, { backgroundColor: t.accent }]} accessibilityRole="button">
                <Text style={[styles.primText, { color: t.onAccent }]}>Try again</Text>
              </Pressable>
            </>
          ) : (
            // More to come: it loads by itself as you scroll; the button is for screens too tall to scroll.
            <Pressable onPress={loadNext} style={[styles.outline, { borderColor: t.line }]} accessibilityRole="button">
              <ActivityIndicator color={t.ink} />
              <Text style={[styles.pillText, { color: t.ink }]}>Next chapter</Text>
            </Pressable>
          )}
          <Pressable onPress={() => Linking.openURL(book.url)} style={styles.touch} accessibilityRole="link">
            <Text style={[styles.link, { color: t.ink }]}>This book on Project Gutenberg</Text>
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
  topMiddle: { flex: 1, gap: 4 },
  topTitle: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  topProgress: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  small: { fontFamily: FONTS.ui, fontSize: 12 },
  theEnd: { fontSize: 24, textAlign: 'center' },
  outline: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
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
