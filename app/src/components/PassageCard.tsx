/**
 * One full-screen "page" in the feed, styled with its genre's theme:
 *
 *   ┌──────────────────────────────┐
 *   │▔▔▔▔▔▔▔▔ colour band ▔▔▔▔▔▔▔▔▔│
 *   │ Horror · about 1 min read     │
 *   │ Chapter IV                    │
 *   │ passage text…            ♥    │  ← icon column: Heart, Save, Share
 *   │                          ⌑    │
 *   │                          ↗    │
 *   │ Dracula · Bram Stoker         │
 *   │ [ Skip ] [ Continue reading ] │
 *   └──────────────────────────────┘
 *
 * Double-tapping anywhere on the text hearts the passage with a pop animation.
 *
 * A ~250-word passage is usually taller than the screen. A scrollable text box
 * inside a vertically swiping feed fights with the swipe gesture, so we measure
 * the space and show as many lines as fit, ending in "…".
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { getBook, readingTime, type Passage } from '@/lib/data';
import type { FeedLayout } from '@/lib/layout';
import { FONTS } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';
import { Atmosphere } from './Atmosphere';
import { HeartPop } from './HeartPop';
import { RailButton, TOUCH } from './RailButton';

const DOUBLE_TAP_MS = 300;

type Props = {
  passage: Passage;
  theme: GenreTheme;
  layout: FeedLayout;
  height: number; // full height of the feed, so each card fills one screen
  saved: boolean;
  hearted: boolean;
  onHeart: () => void; // the Heart button: toggles
  onDoubleTap: () => void; // double-tap: only ever hearts, never un-hearts
  onSave: () => void;
  onShare: () => void;
  onSkip: () => void;
  onContinue: () => void;
};

export function PassageCard(props: Props) {
  const { passage, theme: t, layout: l, height, saved, hearted } = props;
  const book = getBook(passage.book_id);

  // How many lines of prose fit in the space left for them.
  const [lines, setLines] = useState<number | undefined>(undefined);
  const onProseLayout = (e: LayoutChangeEvent) =>
    setLines(Math.max(2, Math.floor(e.nativeEvent.layout.height / l.proseLine)));

  // Double-tap: two taps on the text within 300 ms.
  const lastTap = useRef(0);
  const [pop, setPop] = useState(0);
  const onTextPress = () => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      setPop((n) => n + 1);
      props.onDoubleTap();
    } else {
      lastTap.current = now;
    }
  };

  const ring = t.ink + '14'; // the ink colour at ~8% opacity

  return (
    <View style={{ height, paddingHorizontal: l.gutter, paddingTop: 4, paddingBottom: l.gutter }}>
      <View style={[styles.page, { borderColor: t.line }]}>
        <LinearGradient colors={t.card} style={StyleSheet.absoluteFill} />
        <Atmosphere pattern={t.cardPattern} />
        <LinearGradient colors={[t.accent, t.tag]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.band} />

        <View style={styles.body}>
          {/* Text column: tap twice to heart. */}
          <Pressable onPress={onTextPress} style={[styles.textCol, { paddingLeft: l.pad }]} accessible={false}>
            <Text style={[styles.meta, { color: t.mute, marginTop: l.compact ? 10 : 16 }]}>
              <Text style={{ color: t.tag, fontFamily: FONTS.uiMedium }}>{book.genre}</Text> · {readingTime(passage.word_count)}
            </Text>
            {passage.chapter_hint && !l.compact ? (
              <Text style={[styles.setup, { color: t.mute }]} numberOfLines={1}>
                {passage.chapter_hint}
              </Text>
            ) : null}

            <View style={[styles.proseBox, { marginTop: l.compact ? 6 : 12 }]} onLayout={onProseLayout}>
              {/* Paragraph breaks become line breaks so one <Text> can be clamped to `lines`. */}
              <Text
                style={[styles.prose, { color: t.ink, fontSize: l.proseSize, lineHeight: l.proseLine }]}
                numberOfLines={lines}
              >
                {passage.text.replace(/\n\n/g, '\n')}
              </Text>
            </View>

            <Text style={[styles.book, { color: t.mute, borderTopColor: t.line }]} numberOfLines={1}>
              <Text style={{ color: t.ink, fontFamily: FONTS.uiMedium }}>{book.title}</Text> · {book.author}
            </Text>
          </Pressable>

          {/* Icon column on the right edge, like Reels. */}
          <View style={[styles.rail, { width: l.railWidth, gap: l.compact ? 6 : 14 }]}>
            <RailButton
              icon={hearted ? 'heart' : 'heart-outline'}
              label={hearted ? 'Loved' : 'Love'}
              onPress={props.onHeart}
              active={hearted}
              color={hearted ? t.heart : t.ink}
              labelColor={t.mute}
              ringColor={ring}
            />
            <RailButton
              icon={saved ? 'bookmark' : 'bookmark-outline'}
              label={saved ? 'Saved' : 'Save'}
              onPress={props.onSave}
              active={saved}
              color={t.ink}
              labelColor={t.mute}
              ringColor={ring}
            />
            <RailButton
              icon="share-outline"
              label="Share"
              onPress={props.onShare}
              color={t.ink}
              labelColor={t.mute}
              ringColor={ring}
            />
          </View>
        </View>

        <View style={[styles.actions, { padding: l.compact ? 8 : 12, paddingHorizontal: l.pad - 4 }]}>
          <Pressable
            onPress={props.onSkip}
            accessibilityRole="button"
            style={({ pressed }) => [styles.act, styles.skip, { borderColor: t.line, opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.actText, { color: t.ink }]}>Skip</Text>
          </Pressable>
          <Pressable
            onPress={props.onContinue}
            accessibilityRole="button"
            style={({ pressed }) => [styles.act, styles.go, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={[styles.actText, { color: t.onAccent, fontFamily: FONTS.uiMedium }]}>Continue reading</Text>
          </Pressable>
        </View>

        <HeartPop trigger={pop} color={t.heart} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    // A soft shadow lifts the card off the themed background. It's kept small
    // (2 + 8 px) so it stays inside the gutter: the list clips anything wider.
    boxShadow: '0 2px 8px rgba(0,0,0,0.22)',
  },
  band: { height: 6 },
  body: { flex: 1, flexDirection: 'row' },
  // userSelect: double-clicking on the web would otherwise select a word.
  textCol: { flex: 1, paddingRight: 4, ...(Platform.OS === 'web' ? { userSelect: 'none' as const } : null) },
  meta: { fontFamily: FONTS.ui, fontSize: 12 },
  setup: { fontFamily: FONTS.proseItalic, fontSize: 14, marginTop: 6 },
  proseBox: { flex: 1, overflow: 'hidden' },
  prose: { fontFamily: FONTS.prose },
  book: { fontFamily: FONTS.ui, fontSize: 13, borderTopWidth: 1, marginTop: 8, paddingTop: 10 },
  rail: { alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 },
  actions: { flexDirection: 'row', gap: 10 },
  act: { minHeight: TOUCH, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  skip: { flex: 1, borderWidth: 1 },
  go: { flex: 2.4 },
  actText: { fontFamily: FONTS.ui, fontSize: 15 },
});
