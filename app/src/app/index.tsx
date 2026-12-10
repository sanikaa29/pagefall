/**
 * The feed screen: genre chips on top, then a vertical, snapping list with
 * one passage per screen, over a background themed by the passage's genre.
 *
 * It also measures "dwell time", how long each passage stays on screen. Over
 * 4 s counts as reading (+1), under 1.5 s as a quick skip (-0.5). A card on
 * screen for 4 s also counts as a page toward the daily goal. Everything you
 * do is logged to the cloud's reading_events (view with its dwell time, skip,
 * heart, save, continue), tagged with the feed it happened in (For you,
 * All, a genre, a mood) for the Metrics. In the database, each event moves
 * your taste vector, which ranks the next For you page.
 *
 * The cards come from useFeed (lib/feed.ts), 20 at a time: "All" is a
 * shuffle; For you, genres and moods are ranked by the database.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, StyleSheet, Text, View, type ListViewToken } from 'react-native';
import { EndCard } from '@/components/EndCard';
import { Header } from '@/components/Header';
import { MoodSheet } from '@/components/MoodSheet';
import { PassageCard } from '@/components/PassageCard';
import { StatusBanner } from '@/components/StatusBanner';
import { TasteSheet } from '@/components/TasteSheet';
import { ThemedBackground } from '@/components/ThemedBackground';
import { isGenre, seedTaste, sourceOf, type EventSource, type FeedFilter } from '@/lib/ai';
import { getBook, type Passage } from '@/lib/data';
import { useFeed } from '@/lib/feed';
import { useFeedLayout } from '@/lib/layout';
import { useGoalCelebration, useReading } from '@/lib/reading';
import { useMode, useSettings } from '@/lib/settings';
import { sharePassage } from '@/lib/share';
import { useSession } from '@/lib/supabase';
import { logEvent } from '@/lib/sync';
import { useTaste } from '@/lib/taste';
import { FONTS, type Genre } from '@/lib/theme';
import { getTheme, isLight } from '@/lib/themes';

/** A card counts as "on screen" once 60% of it is visible. */
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

/** Seconds on a card before it counts as read (a page toward the goal, and +1 taste). */
const READ_MS = 4000;

/** The passage currently on screen, when it appeared, and which feed it's in. */
type Viewing = { passage: Passage; index: number; since: number; skipped: boolean; source: EventSource };

const genreOf = (p: Passage): Genre => getBook(p.book_id).genre;

/** How long the card on screen has been there (ms), if it's this passage. */
const dwellOn = (v: Viewing | null, passageId: string) => (v?.passage.id === passageId ? Date.now() - v.since : null);

export default function FeedScreen() {
  const router = useRouter();
  const mode = useMode(); // light, dark or night
  const layout = useFeedLayout();
  const { saved, hearted, log, loaded: tasteLoaded, signal, toggleSave, toggleHeart } = useTaste();
  const settings = useSettings();
  const params = useLocalSearchParams<{ feed?: string }>();
  const session = useSession();
  const { countPage, openBook, todayPages, goal, streak } = useReading();

  const [filter, setFilter] = useState<FeedFilter>('All');
  const filterRef = useRef(filter); // for the (never-changing) viewability callback
  const [moodOpen, setMoodOpen] = useState(false);
  const [listKey, setListKey] = useState(0); // changing it remounts the list at the top
  const [listHeight, setListHeight] = useState(0);
  const [tasteOpen, setTasteOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const listRef = useRef<FlatList<Passage>>(null);

  const feed = useFeed(filter);
  const { items } = feed;

  // The background and header follow the genre of the card on screen.
  const [screenGenre, setScreenGenre] = useState<Genre>(() => (items[0] ? genreOf(items[0]) : 'Classic'));
  const screenTheme = getTheme(screenGenre, mode);

  // ---- Dwell tracking ---------------------------------------------------
  const viewing = useRef<Viewing | null>(null);
  const pageTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The next page downloads only when you're within a few cards of the end.
  // (On the web the list also reports "end reached" each time a page arrives,
  // which on its own would keep asking for more, page after page.)
  const loadNearEnd = useRef<() => void>(() => {});
  // Web: no scroll anchoring on the feed (new cards must never move the one you're on).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = (listRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
    if (node) node.style.overflowAnchor = 'none';
  });
  useEffect(() => {
    loadNearEnd.current = () => {
      if ((viewing.current?.index ?? 0) >= items.length - 6) feed.loadMore();
    };
  });

  /** Score the passage we're leaving, based on how long it was on screen. */
  const settle = useCallback(() => {
    const v = viewing.current;
    if (!v || v.skipped) return; // the Skip button already counted it
    const ms = Date.now() - v.since;
    logEvent(v.passage.id, 'view', ms, v.source);
    if (ms > READ_MS) signal(genreOf(v.passage), 1, `Read ${Math.round(ms / 1000)} s`);
    else if (ms < 1500) signal(genreOf(v.passage), -0.5, 'Quick skip');
  }, [signal]);

  // FlatList requires this callback to never change. It doesn't: `settle`
  // only depends on `signal`, which is stable (see taste.tsx).
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
      const top = viewableItems.find((v) => v.isViewable && v.item);
      const passage = top?.item as Passage | undefined; // the footer has no item
      if (!top || !passage || viewing.current?.passage.id === passage.id) return;
      settle();
      viewing.current = { passage, index: top.index ?? 0, since: Date.now(), skipped: false, source: sourceOf(filterRef.current) };
      setScreenGenre(genreOf(passage));
      // Count a page once this card has been on screen for 4 s. A timer (not
      // waiting for the swipe away) lets the goal ring fill while you read.
      clearTimeout(pageTimer.current);
      pageTimer.current = setTimeout(() => countPage(passage.id), READ_MS);
      loadNearEnd.current();
    },
    [settle, countPage],
  );
  useEffect(() => () => clearTimeout(pageTimer.current), []);

  // ---- Actions ------------------------------------------------------------
  const goTo = (index: number) => {
    if (index < 0 || index >= items.length) return;
    // Start the background fade now, so it runs alongside the scroll instead
    // of waiting until the next card is mostly on screen.
    const next = items[index];
    if (next) setScreenGenre(genreOf(next));
    listRef.current?.scrollToIndex({ index, animated: true });
  };

  // Switching feeds (or re-tapping one) starts it fresh from the top: a new
  // shuffle for All, a new first page from the recommender for the others.
  const selectFilter = (f: FeedFilter) => {
    settle();
    viewing.current = null;
    filterRef.current = f;
    setFilter(f);
    setListKey((k) => k + 1);
    feed.reorder(f);
    if (isGenre(f)) setScreenGenre(f);
  };
  const source = sourceOf(filter);

  // ---- First run --------------------------------------------------------------
  // New readers pick their genres first. Someone who has already used the app
  // (hearts, bookmarks or reading on this device) just carries on.
  const firstRun = settings.loaded && tasteLoaded && !settings.onboarded;
  const hasHistory = saved.length + hearted.length + log.length > 0;
  const { update: updateSettings } = settings;
  const sentToWelcome = useRef(false);
  useEffect(() => {
    if (!firstRun || sentToWelcome.current) return;
    sentToWelcome.current = true;
    if (hasHistory) updateSettings({ onboarded: true });
    else router.replace('/welcome');
  }, [firstRun, hasHistory, router, updateSettings]);

  // Coming from onboarding: open For you (ranked by the taste the genres started).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || params.feed !== 'foryou') return;
    opened.current = true;
    selectFilter('For you');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.feed]);

  // The genres couldn't start the taste vector yet (offline): try again once signed in.
  const { favoriteGenres, tasteSeeded } = settings;
  useEffect(() => {
    if (!session || tasteSeeded || favoriteGenres.length === 0) return;
    let cancelled = false;
    seedTaste(favoriteGenres).then((ok) => {
      if (cancelled || !ok) return;
      updateSettings({ tasteSeeded: true });
      if (filterRef.current === 'For you') selectFilter('For you');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tasteSeeded, favoriteGenres]);

  const onSkip = (p: Passage, index: number) => {
    signal(genreOf(p), -0.5, 'Skipped');
    const v = viewing.current;
    logEvent(p.id, 'skip', dwellOn(v, p.id), source);
    if (v?.passage.id === p.id) v.skipped = true;
    goTo(index + 1);
  };

  const onSave = (p: Passage) => {
    const wasSaved = saved.includes(p.id);
    toggleSave(p.id);
    if (!wasSaved) {
      signal(genreOf(p), 2, 'Saved');
      logEvent(p.id, 'save', null, source);
    }
  };

  const onHeart = (p: Passage) => {
    const wasHearted = hearted.includes(p.id);
    toggleHeart(p.id);
    if (!wasHearted) {
      signal(genreOf(p), 2.5, 'Loved');
      logEvent(p.id, 'heart', null, source);
    }
  };

  // Double-tap only ever adds a heart (like Instagram); a second double-tap
  // replays the animation without un-hearting.
  const onDoubleTap = (p: Passage) => {
    if (!hearted.includes(p.id)) onHeart(p);
  };

  const onShare = async (p: Passage) => {
    const result = await sharePassage(p, getBook(p.book_id));
    if (result === 'copied') setToast('Copied to clipboard');
  };

  const onContinue = (p: Passage) => {
    signal(genreOf(p), 3, 'Continued');
    logEvent(p.id, 'continue', null, source);
    openBook(p.book_id); // the Bookshelf shows progress for books you've opened
    router.push({ pathname: '/reader/[id]', params: { id: p.id } });
  };

  // A gentle message when today's goal is reached (the streak badge also sparkles).
  const celebrate = useGoalCelebration();
  const [celebrated, setCelebrated] = useState(celebrate);
  if (celebrated !== celebrate) {
    setCelebrated(celebrate);
    setToast(`Daily goal reached · ${streak}-day streak`);
  }

  // Hide the "swipe up" hint after 5 s (or on the first scroll, below).
  useEffect(() => {
    const t = setTimeout(() => setHint(false), 5000);
    return () => clearTimeout(t);
  }, []);

  // Hide the toast after a moment.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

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

  const { insets } = layout;
  return (
    <View style={styles.screen}>
      {/* Fills the whole window, including the sides on tablets and desktops. */}
      <ThemedBackground theme={screenTheme} />
      {/* Light status-bar icons on dark backgrounds, dark icons on light ones. */}
      <StatusBar style={isLight(screenTheme.screenInk) ? 'light' : 'dark'} />

      <View
        style={[
          styles.column,
          {
            maxWidth: layout.columnWidth,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            marginLeft: insets.left,
            marginRight: insets.right,
          },
        ]}
      >
        <Header
          active={filter}
          onSelect={selectFilter}
          onOpenMood={() => setMoodOpen(true)}
          onOpenSearch={() => router.push('/search')}
          onOpenTaste={() => setTasteOpen(true)}
          onOpenShelf={() => router.push('/shelf')}
          onOpenSettings={() => router.push('/settings')}
          onStreak={() =>
            setToast(`${Math.min(todayPages, goal)} of ${goal} pages today · ${streak}-day streak`)
          }
          theme={screenTheme}
          compact={layout.compact}
          gutter={layout.gutter}
        />

        {/* The list fills the rest of the screen; each card is exactly this tall. */}
        <View style={styles.listArea} onLayout={(e) => setListHeight(e.nativeEvent.layout.height)}>
          <StatusBanner feedOffline={feed.offline} />
          {listHeight > 0 && (
            <FlatList
              key={listKey}
              ref={listRef}
              data={items}
              keyExtractor={(p) => p.id}
              renderItem={({ item, index }) => (
                <PassageCard
                  passage={item}
                  theme={getTheme(genreOf(item), mode)}
                  layout={layout}
                  height={listHeight}
                  saved={saved.includes(item.id)}
                  hearted={hearted.includes(item.id)}
                  onHeart={() => onHeart(item)}
                  onDoubleTap={() => onDoubleTap(item)}
                  onSave={() => onSave(item)}
                  onShare={() => onShare(item)}
                  onSkip={() => onSkip(item, index)}
                  onContinue={() => onContinue(item)}
                />
              )}
              extraData={[saved, hearted, layout, mode]}
              pagingEnabled // snap to one card per screen
              decelerationRate="fast"
              showsVerticalScrollIndicator={false}
              getItemLayout={(_, index) => ({ length: listHeight, offset: listHeight * index, index })}
              initialNumToRender={2}
              maxToRenderPerBatch={3}
              windowSize={5}
              onViewableItemsChanged={onViewableItemsChanged}
              // The next 20 cards download when you're a few cards from the end.
              onEndReached={() => loadNearEnd.current()}
              onEndReachedThreshold={3}
              viewabilityConfig={VIEWABILITY}
              onScrollBeginDrag={() => setHint(false)}
              // While the list is empty, the spinner stands in for it (not a footer):
              // a footer on screen when the first cards arrive is what browsers'
              // scroll anchoring holds on to, scrolling the feed to its end.
              ListEmptyComponent={
                <View style={[styles.loadingCard, { height: listHeight }]}>
                  <ActivityIndicator color={screenTheme.screenInk} />
                </View>
              }
              ListFooterComponent={
                items.length === 0 ? undefined : feed.hasMore ? (
                  <View style={[styles.loadingCard, { height: listHeight }]}>
                    <ActivityIndicator color={screenTheme.screenInk} />
                  </View>
                ) : (
                  <EndCard height={listHeight} theme={screenTheme} onRestart={() => goTo(0)} />
                )
              }
            />
          )}
          {hint && <Bubble text="Swipe up for the next page" ink={screenTheme.screenInk} bg={screenTheme.screen[1]} />}
          {toast && <Bubble text={toast} ink={screenTheme.screenInk} bg={screenTheme.screen[1]} />}
        </View>
      </View>

      <MoodSheet
        visible={moodOpen}
        active={filter}
        onClose={() => setMoodOpen(false)}
        onPick={(f) => {
          setMoodOpen(false);
          selectFilter(f);
        }}
      />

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

/** A small floating message near the bottom of the feed ("Swipe up…", "Copied…"). */
function Bubble({ text, ink, bg }: { text: string; ink: string; bg: string }) {
  return (
    <View style={[styles.bubble, { backgroundColor: ink }]} pointerEvents="none">
      <Text style={[styles.bubbleText, { color: bg }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { flex: 1, width: '100%', alignSelf: 'center' }, // phone-width column, centred on wide screens
  listArea: { flex: 1 },
  loadingCard: { alignItems: 'center', justifyContent: 'center' },
  bubble: { position: 'absolute', bottom: 140, alignSelf: 'center', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  bubbleText: { fontFamily: FONTS.ui, fontSize: 13 },
});
