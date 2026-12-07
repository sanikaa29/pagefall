/**
 * The feed screen: genre chips on top, then a vertical, snapping list with
 * one passage per screen.
 *
 * It also measures "dwell time", how long each passage stays on screen, and
 * turns it into taste signals: over 4 s counts as reading (+1), under 1.5 s
 * as a quick skip (-0.5).
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View, type ListViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header, type Filter } from '@/components/Header';
import { PassageCard } from '@/components/PassageCard';
import { TasteSheet } from '@/components/TasteSheet';
import { feedPassages, getBook, type Passage } from '@/lib/data';
import { forYouOrder, shuffle } from '@/lib/order';
import { useTaste } from '@/lib/taste';
import { FONTS, type Genre, usePalette } from '@/lib/theme';

/** A card counts as "on screen" once 60% of it is visible. */
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

/** The passage currently on screen, and when it appeared. */
type Viewing = { passage: Passage; index: number; since: number; skipped: boolean };

export default function FeedScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { scores, saved, bump, toggleSave } = useTaste();

  const [filter, setFilter] = useState<Filter>('All');
  const [order, setOrder] = useState(() => shuffle(feedPassages));
  const [listKey, setListKey] = useState(0); // changing it remounts the list at the top
  const [listHeight, setListHeight] = useState(0);
  const [tasteOpen, setTasteOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const listRef = useRef<FlatList<Passage>>(null);

  const genreOf = (p: Passage): Genre => getBook(p.book_id).genre;
  const items = useMemo(
    () => (filter === 'All' || filter === 'For you' ? order : order.filter((p) => genreOf(p) === filter)),
    [order, filter],
  );

  // ---- Dwell tracking ---------------------------------------------------
  const viewing = useRef<Viewing | null>(null);

  /** Score the passage we're leaving, based on how long it was on screen. */
  const settle = useCallback(() => {
    const v = viewing.current;
    if (!v || v.skipped) return; // the Skip button already counted it
    const ms = Date.now() - v.since;
    if (ms > 4000) bump(genreOf(v.passage), 1, `Read ${Math.round(ms / 1000)} s`);
    else if (ms < 1500) bump(genreOf(v.passage), -0.5, 'Quick skip');
  }, [bump]);

  // FlatList requires this callback to never change. It doesn't: `settle`
  // only depends on `bump`, which is stable (see taste.tsx).
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
      const top = viewableItems.find((v) => v.isViewable && v.item);
      const passage = top?.item as Passage | undefined; // the footer has no item
      if (!top || !passage || viewing.current?.passage.id === passage.id) return;
      settle();
      viewing.current = { passage, index: top.index ?? 0, since: Date.now(), skipped: false };
    },
    [settle],
  );

  // ---- Actions ------------------------------------------------------------
  const goTo = (index: number) => {
    if (index >= 0 && index < items.length) listRef.current?.scrollToIndex({ index, animated: true });
  };

  const selectFilter = (f: Filter) => {
    settle();
    viewing.current = null;
    if (f === 'For you') setOrder(forYouOrder(feedPassages, scores)); // re-tapping rebuilds it
    else if (f === 'All' && filter === 'For you') setOrder(shuffle(feedPassages));
    setFilter(f);
    setListKey((k) => k + 1);
  };

  const onSkip = (p: Passage, index: number) => {
    bump(genreOf(p), -0.5, 'Skipped');
    if (viewing.current?.passage.id === p.id) viewing.current.skipped = true;
    goTo(index + 1);
  };

  const onSave = (p: Passage) => {
    const wasSaved = saved.includes(p.id);
    toggleSave(p.id);
    if (!wasSaved) bump(genreOf(p), 2, 'Saved');
  };

  const onContinue = (p: Passage) => {
    bump(genreOf(p), 3, 'Continued');
    router.push({ pathname: '/reader/[id]', params: { id: p.id } });
  };

  // Hide the "swipe up" hint after 5 s (or on the first scroll, below).
  useEffect(() => {
    const t = setTimeout(() => setHint(false), 5000);
    return () => clearTimeout(t);
  }, []);

  // On the web, the arrow keys move between passages, like the prototype.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      goTo((viewing.current?.index ?? 0) + (e.key === 'ArrowDown' ? 1 : -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.column}>
        <Header active={filter} onSelect={selectFilter} onOpenTaste={() => setTasteOpen(true)} />

        {/* The list fills the rest of the screen; each card is exactly this tall. */}
        <View style={styles.listArea} onLayout={(e) => setListHeight(e.nativeEvent.layout.height)}>
          {listHeight > 0 && (
            <FlatList
              key={listKey}
              ref={listRef}
              data={items}
              keyExtractor={(p) => p.id}
              renderItem={({ item, index }) => (
                <PassageCard
                  passage={item}
                  height={listHeight}
                  saved={saved.includes(item.id)}
                  onSkip={() => onSkip(item, index)}
                  onSave={() => onSave(item)}
                  onContinue={() => onContinue(item)}
                />
              )}
              extraData={saved}
              pagingEnabled // snap to one card per screen
              decelerationRate="fast"
              showsVerticalScrollIndicator={false}
              getItemLayout={(_, index) => ({ length: listHeight, offset: listHeight * index, index })}
              initialNumToRender={2}
              maxToRenderPerBatch={3}
              windowSize={5}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={VIEWABILITY}
              onScrollBeginDrag={() => setHint(false)}
              ListFooterComponent={<EndCard height={listHeight} onRestart={() => goTo(0)} />}
            />
          )}
          {hint && (
            <View style={[styles.hint, { backgroundColor: c.ink }]} pointerEvents="none">
              <Text style={[styles.hintText, { color: c.paper }]}>Swipe up for the next page</Text>
            </View>
          )}
        </View>
      </View>

      <TasteSheet
        visible={tasteOpen}
        onClose={() => setTasteOpen(false)}
        onRebuild={() => {
          setTasteOpen(false);
          selectFilter('For you');
        }}
      />
    </View>
  );
}

/** Shown after the last card of the current filter. */
function EndCard({ height, onRestart }: { height: number; onRestart: () => void }) {
  const c = usePalette();
  return (
    <View style={[styles.end, { height }]}>
      <Text style={[styles.endTitle, { color: c.ink }]}>You’ve reached the end of this shelf</Text>
      <Text style={[styles.endText, { color: c.mute }]}>Pick another genre, or start over.</Text>
      <Pressable onPress={onRestart} style={[styles.endButton, { backgroundColor: c.ink }]} accessibilityRole="button">
        <Text style={[styles.endButtonText, { color: c.paper }]}>Start over</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' }, // phone-width column on the web
  listArea: { flex: 1 },
  hint: { position: 'absolute', bottom: 150, alignSelf: 'center', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  hintText: { fontFamily: FONTS.ui, fontSize: 13 },
  end: { alignItems: 'center', justifyContent: 'center', padding: 30 },
  endTitle: { fontFamily: FONTS.proseMedium, fontSize: 22, textAlign: 'center', marginBottom: 8 },
  endText: { fontFamily: FONTS.ui, fontSize: 15 },
  endButton: { marginTop: 14, borderRadius: 12, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  endButtonText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
