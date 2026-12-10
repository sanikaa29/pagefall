/**
 * The reader, opened by "Continue reading" (or from the Bookshelf): the
 * whole book, made to feel like a real one.
 *
 * Three reading modes (Settings > Reading mode, or the icons in the top bar;
 * saved and synced with your other settings):
 *   - Scroll: one long sheet of paper (components/book/ScrollBook).
 *   - Single page: one page at a time, turned left/right (PageTurner).
 *   - Two pages: an open book, on screens wide enough (tablets, desktop, a
 *     phone on its side); elsewhere it shows a single page.
 * "Automatic" picks single page on phones and two pages on wide screens.
 *
 * The text comes one chapter at a time (lib/data.ts fetchChapter going
 * forward, fetchBefore going back), and each chapter is paginated as it
 * arrives (lib/paginate.ts), so even Les Misérables opens at once. Where you
 * are is a passage id + character offset (an Anchor), so switching modes,
 * text size, font or turning the phone re-paginates and stays on the same
 * spot. It's saved per book (lib/positions.ts) and reopened next time.
 *
 * The book starts with a designed cover and a title page ("Start from the
 * beginning" opens the cover); every chapter starts on a new page; pages have
 * running heads and numbers; the bottom bar shows the page, what's left of
 * the book and the chapter, and a scrubber to jump anywhere. Page totals are
 * estimated from the book's word count until the whole book is known.
 *
 * Reading still counts the same in every mode: a passage is read (a page
 * toward the daily goal, a read_complete event, book progress) once 70% of
 * it has been on screen. The passage you opened then goes on the Bookshelf's
 * "Read" shelf, and reading to the last page puts the book on "Completed".
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Atmosphere } from '@/components/Atmosphere';
import { BookPage, type Side } from '@/components/book/BookPage';
import { ModeSwitcher } from '@/components/book/ModeSwitcher';
import { PageTurner } from '@/components/book/PageTurner';
import { ProgressBar, type ProgressInfo } from '@/components/book/ProgressBar';
import { ScrollBook } from '@/components/book/ScrollBook';
import { useBookLayout, useGlyphWidths, type ViewMode } from '@/lib/bookLayout';
import {
  bookIdOf,
  fetchBefore,
  fetchChapter,
  getBook,
  getPassage,
  makeId,
  passageWithContinuation,
  positionOf,
  useCatalog,
  type Passage,
} from '@/lib/data';
import { anchorOf, COVER, pageOf, paginate, wordsPerPage, type Anchor, type Page } from '@/lib/paginate';
import { PAPER } from '@/lib/paper';
import { getPosition, setPosition } from '@/lib/positions';
import { useReading } from '@/lib/reading';
import { useMode, useSettings } from '@/lib/settings';
import { FONTS } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const READ_FRACTION = 0.7; // this much of a passage on screen = read
const PREFETCH_PAGES = 4; // load the next (or previous) chapter this many pages from the edge

/** Where the book's text comes from: still loading, the cloud, or (offline) this device only. */
type Source = 'loading' | 'cloud' | 'offline';
/** The loaded text: consecutive passages, and whether the first one starts a chapter. */
type Run = { passages: Passage[]; startsChapter: boolean };
/** Page numbering carried from one render to the next (see "How many pages come before"). */
type Numbering = { firstPid: string; geo: string; before: number; total: number };

export default function ReaderScreen() {
  const insets = useSafeAreaInsets();
  const mode = useMode();
  const router = useRouter();
  const settings = useSettings();
  useCatalog(); // re-render when the book list (its length) arrives
  const { id, at } = useLocalSearchParams<{ id: string; at?: string }>();
  const bookId = bookIdOf(id);
  const book = getBook(bookId);
  const known = Boolean(book.title); // false for a made-up link
  const t = getTheme(known ? book.genre : 'Classic', mode);
  const paper = PAPER[mode];
  const { markRead, markFinished, progressOf } = useReading();
  const reduceMotion = useReduceMotion();

  // ---- Page size and fonts -------------------------------------------------
  const layoutProbe = useBookLayout(settings.readerMode, 0);
  const compact = layoutProbe.compact;
  const topBar = compact ? 48 : 58;
  const bottomBar = compact ? 40 : 70;
  const layout = useBookLayout(settings.readerMode, topBar + bottomBar);
  const view = layout.view;
  const { widths, probe } = useGlyphWidths(layout.prose.font.regular);
  const g = layout.geometry;
  const space = ((widths?.chars[' '] ?? 25) * g.size) / 100; // a space at the text size
  const geoKey = `${g.width.toFixed(1)}x${g.lines}@${g.size}/${g.line}:${widths?.key}`;

  // ---- Where we are ---------------------------------------------------------
  const startAnchor = (): Anchor => ({ pid: id, offset: at ? Number(at) : positionOf(id) === 0 ? COVER : 0 });
  const [anchor, setAnchorState] = useState<Anchor>(startAnchor);
  const [target, setTarget] = useState({ anchor: anchor, key: 0 }); // scroll mode scrolls here when key changes
  const anchorRef = useRef(anchor);
  const setAnchor = (a: Anchor, alsoScroll = false) => {
    anchorRef.current = a;
    setAnchorState(a);
    if (alsoScroll) setTarget((tg) => ({ anchor: a, key: tg.key + 1 }));
    if (a.pid) setPosition(bookId, a.pid, Math.max(0, a.offset));
  };

  // ---- Loading the book, chapter by chapter --------------------------------
  const [run, setRun] = useState<Run>(() => {
    const p = getPassage(id);
    return { passages: p ? [p] : [], startsChapter: positionOf(id) === 0 };
  });
  const runRef = useRef(run); // for the loaders, which run after awaits
  useEffect(() => {
    runRef.current = run;
  }, [run]);
  useEffect(() => {
    anchorRef.current = anchor;
  }, [anchor]);
  const [source, setSource] = useState<Source>('loading');
  const [jumping, setJumping] = useState(false);
  const [numbering, setNumbering] = useState<Numbering | null>(null);

  // A different passage opened in the same screen ("Start from the beginning"): start over.
  const [openedId, setOpenedId] = useState(id);
  if (openedId !== id) {
    const a = startAnchor();
    const p = getPassage(id);
    setOpenedId(id);
    setAnchorState(a);
    setTarget((tg) => ({ anchor: a, key: tg.key + 1 }));
    setRun({ passages: p ? [p] : [], startsChapter: positionOf(id) === 0 });
    setSource('loading');
    setNumbering(null);
  }
  const busy = useRef({ next: false, prev: false });
  const first = run.passages[0];
  const last = run.passages.at(-1);
  const startsBook = first?.position === 0;
  const endsBook = Boolean(last && book.passageCount !== null && last.position >= book.passageCount - 1);

  /** Add the chapter before (or the start of this one) at the front. */
  const loadPrev = async () => {
    const f = runRef.current.passages[0];
    if (!f || f.position === 0 || busy.current.prev) return;
    busy.current.prev = true;
    const res = await fetchBefore(bookId, f.position);
    busy.current.prev = false;
    if (!res) return;
    setRun((cur) => (cur.passages[0]?.id !== f.id ? cur : { passages: [...res.rows, ...cur.passages], startsChapter: res.boundary }));
    // Scroll mode: text added above moves everything down; stay on the same spot.
    setTarget((tg) => ({ anchor: anchorRef.current, key: tg.key + 1 }));
  };

  /** Add the next chapter at the end. */
  const loadNext = async () => {
    const l = runRef.current.passages.at(-1);
    if (!l || busy.current.next) return;
    if (book.passageCount !== null && l.position >= book.passageCount - 1) return;
    busy.current.next = true;
    const rows = await fetchChapter(bookId, l.position + 1);
    busy.current.next = false;
    if (rows?.length) {
      setRun((cur) => ({ ...cur, passages: [...cur.passages, ...rows.filter((r) => r.position > (cur.passages.at(-1)?.position ?? -1))] }));
      setSource('cloud');
    } else {
      setSource('offline'); // try again with the button, or once back online
    }
  };

  /** Load the book from a passage: that chapter, then (in the background) what comes before it. */
  const openAt = async (pos: number, isCancelled: () => boolean) => {
    const rows = await fetchChapter(bookId, pos);
    if (isCancelled()) return;
    if (rows?.length) {
      setRun({ passages: rows, startsChapter: pos === 0 });
      setSource('cloud');
      runRef.current = { passages: rows, startsChapter: pos === 0 };
      loadPrev();
    } else {
      const p = getPassage(makeId(bookId, pos));
      setRun({ passages: p ? passageWithContinuation(p) : [], startsChapter: pos === 0 });
      setSource('offline');
    }
    setJumping(false);
  };

  useEffect(() => {
    let cancelled = false;
    // Back in a passage you were reading: reopen at the exact spot.
    if (!at)
      getPosition(bookId).then((saved) => {
        if (!cancelled && saved && saved.pid === id && saved.offset > 0) setAnchor({ pid: saved.pid, offset: saved.offset }, true);
      });
    // (openAt only sets state after its download finishes, not synchronously.)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    openAt(positionOf(id), () => cancelled);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, bookId]);

  // ---- Pages ----------------------------------------------------------------
  const pages: Page[] = useMemo(
    () => (widths && run.passages.length ? paginate({ passages: run.passages, startsBook, startsChapter: run.startsChapter, endsBook }, g, widths) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, startsBook, endsBook, geoKey, widths],
  );
  const index = pages.length ? pageOf(pages, anchor) : 0;

  // Page numbers: text pages count from 1 (the cover and title page aren't numbered).
  const textBefore = useMemo(() => {
    const out: number[] = [];
    let n = 0;
    for (const p of pages) {
      out.push(n);
      if (p.kind === 'text') n++;
    }
    return { out, total: n };
  }, [pages]);

  // How many pages come before the loaded text: 0 from the beginning, otherwise an
  // estimate from the word count. When earlier chapters load, the estimate shrinks by
  // the pages they turned out to have, so page numbers already on screen don't move.
  const wpp = widths ? wordsPerPage(pages, g, widths) : 250;
  const bookWords = book.words || (book.passageCount ?? 400) * 250;
  const perPassage = book.passageCount ? bookWords / book.passageCount : 250;
  const prev = numbering;
  let before = 0;
  if (first && !startsBook) {
    const oldFirst = prev && prev.geo === geoKey ? pages.findIndex((p) => p.kind === 'text' && p.first.pid === prev.firstPid) : -1;
    if (prev && prev.geo === geoKey && prev.firstPid === first.id) before = prev.before;
    else if (prev && oldFirst >= 0) before = Math.max(0, prev.before - textBefore.out[oldFirst]);
    else before = Math.round((first.position * perPassage) / wpp);
  }

  const runWords = run.passages.reduce((n, p) => n + p.word_count, 0);
  const after = endsBook ? 0 : Math.max(0, Math.round((bookWords - (first?.position ?? 0) * perPassage - runWords) / wpp));
  const estimated = !(startsBook && endsBook);
  // Keep the estimated total steady: small refinements as chapters load aren't worth a jump.
  let total = Math.max(1, before + textBefore.total + after);
  if (estimated && prev?.total && prev.geo === geoKey && Math.abs(total - prev.total) / prev.total < 0.04) total = prev.total;
  // Remember these for the next render (React's way to keep a value derived from the one before).
  if (first && pages.length && (prev?.firstPid !== first.id || prev.geo !== geoKey || prev.before !== before || prev.total !== total)) {
    setNumbering({ firstPid: first.id, geo: geoKey, before, total });
  }

  const numberOf = (i: number) => (pages[i]?.kind === 'text' ? before + textBefore.out[i] + 1 : null);
  const current = pages[index];
  const pageNumber = current?.kind === 'text' ? numberOf(index)! : current?.kind === 'end' ? total : 0;
  let chapterLeft: number | null = null;
  if (current?.kind === 'text') {
    chapterLeft = 0;
    for (let i = index + 1; i < pages.length; i++) {
      const p = pages[i];
      if (p.kind !== 'text' || p.heading) break;
      chapterLeft++;
    }
  }
  const info: ProgressInfo = { page: pageNumber, total, estimated, chapterLeft, fraction: Math.min(1, pageNumber / total) };

  // Two-page spreads: odd page numbers on the right, the cover alone on the right.
  const firstText = pages.findIndex((p) => p.kind === 'text');
  const shift: 0 | 1 = firstText >= 0 ? ((((numberOf(firstText)! - firstText) % 2) + 2) % 2 as 0 | 1) : 1;
  const shownPages = view === 'spread' ? [2 * Math.floor((index + shift) / 2) - shift, 2 * Math.floor((index + shift) / 2) + 1 - shift] : [index];

  // ---- Reading tracking (paged modes) ---------------------------------------
  const marked = useRef(new Set<string>());
  const read = (pid: string) => {
    if (marked.current.has(pid)) return;
    marked.current.add(pid);
    markRead(bookId, pid);
    if (pid === id) markFinished(id);
  };
  const shownKey = shownPages.join(',');
  useEffect(() => {
    if (view === 'scroll' || !pages.length) return;
    const length = new Map(run.passages.map((p) => [p.id, p.text.length]));
    for (const i of shownPages) {
      const p = pages[i];
      if (p?.kind === 'text') for (const b of p.blocks) if (b.end >= (length.get(b.pid) ?? Infinity) * READ_FRACTION) read(b.pid);
    }
    // Near either end of what's loaded: fetch more.
    if (index >= pages.length - PREFETCH_PAGES && !endsBook && source !== 'loading') loadNext();
    if (index <= PREFETCH_PAGES && !startsBook && source !== 'loading') loadPrev();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, pages, view, source]);

  // ---- Jumping with the scrubber ------------------------------------------------
  const seek = (fraction: number) => {
    const wanted = Math.max(1, Math.round(fraction * total));
    // On a page we already have?
    const i = pages.findIndex((p, k) => p.kind === 'text' && numberOf(k) === wanted);
    if (i >= 0 && (fraction > 0 || startsBook)) return setAnchor(anchorOf(pages, i, first!.id), true);
    if (fraction <= 0 && startsBook) return setAnchor({ pid: first!.id, offset: COVER }, true);
    if (book.passageCount === null) return;
    const pos = Math.min(book.passageCount - 1, Math.max(0, Math.round(fraction * (book.passageCount - 1))));
    setJumping(true);
    setAnchor({ pid: makeId(bookId, pos), offset: pos === 0 ? COVER : 0 }, true);
    openAt(pos, () => false);
  };

  // ---- Screen -------------------------------------------------------------------
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const desk = (
    <>
      <LinearGradient colors={t.screen} style={StyleSheet.absoluteFill} />
      <Atmosphere pattern={t.screenPattern} />
    </>
  );

  if (!known || (source !== 'loading' && run.passages.length === 0 && !jumping)) {
    return (
      <View style={[styles.screen, styles.center]}>
        {desk}
        <Text style={[styles.note, { color: t.screenInk }]}>
          {known ? 'This passage isn’t on your device, and you’re offline.' : 'Passage not found.'}
        </Text>
        <Pressable onPress={back} style={styles.touch}>
          <Text style={[styles.link, { color: t.screenInk }]}>Back to the feed</Text>
        </Pressable>
      </View>
    );
  }

  const progress = progressOf(bookId);
  const endNote = progress?.done
    ? `You’ve finished ${book.title}. It’s on your Completed shelf.`
    : `That’s the last page. Read ${book.title} from the beginning to put it on your Completed shelf.`;
  const openGutenberg = () => Linking.openURL(book.url);

  const renderPage = (i: number, side: Side) => {
    const p = pages[i];
    if (!p) {
      // Off the ends: the inside of the cover before it, plain paper elsewhere.
      return i < 0 && pages[0]?.kind === 'cover' ? (
        <BookPage page={null} side={side} number={null} layout={layout} space={space} paper={paper} theme={t} book={book} endNote="" onOpenGutenberg={openGutenberg} />
      ) : (
        <BookPage page={{ kind: 'text', chapter: '', heading: null, headingLines: 0, blocks: [], first: anchor, last: anchor, used: 0, words: 0 }} blank side={side} number={null} layout={layout} space={space} paper={paper} theme={t} book={book} endNote="" onOpenGutenberg={openGutenberg} />
      );
    }
    return <BookPage page={p} side={side} number={numberOf(i)} layout={layout} space={space} paper={paper} theme={t} book={book} endNote={endNote} onOpenGutenberg={openGutenberg} />;
  };

  const changeMode = (m: ViewMode) => {
    settings.update({ readerMode: m });
    setTarget((tg) => ({ anchor: anchorRef.current, key: tg.key + 1 }));
  };
  const ready = Boolean(widths && pages.length && !jumping);
  const sheetWidth = Math.min(layout.page.width + 40, 720, layout.page.width * 1.2);

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {desk}
      {probe}
      {/* Top bar: back, title, mode switcher, text settings. */}
      <View style={[styles.topBar, { height: topBar }]}>
        <Pressable onPress={back} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back to the feed">
          <Ionicons name="chevron-back" size={24} color={t.screenInk} />
        </Pressable>
        <View style={styles.titleBox}>
          <Text style={[styles.topTitle, { color: t.screenInk }]} numberOfLines={1}>
            {book.title}
          </Text>
          {!compact ? (
            <Text style={[styles.topAuthor, { color: t.screenInk }]} numberOfLines={1}>
              {book.author}
            </Text>
          ) : null}
        </View>
        <ModeSwitcher value={view} canSpread={layout.canSpread} ink={t.screenInk} onInk={t.screen[0]} line={t.screenInk + '40'} onChange={changeMode} />
        <Pressable onPress={() => router.push('/settings')} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Text size and font">
          <Ionicons name="text-outline" size={21} color={t.screenInk} />
        </Pressable>
      </View>

      {/* The book. */}
      <View style={styles.middle}>
        {!ready ? (
          <ActivityIndicator color={t.screenInk} />
        ) : view === 'scroll' ? (
          <ScrollBook
            passages={run.passages}
            startsBook={startsBook}
            startsChapter={run.startsChapter}
            target={target}
            layout={layout}
            width={sheetWidth}
            paper={paper}
            theme={t}
            book={book}
            canLoadEarlier={!startsBook && source === 'cloud'}
            onLoadEarlier={loadPrev}
            onAnchor={(a) => {
              if (a.pid !== anchorRef.current.pid || Math.abs(a.offset - anchorRef.current.offset) > 40) setAnchor(a);
            }}
            onRead={read}
            onNearEnd={() => source === 'cloud' && !endsBook && loadNext()}
            footer={
              <View style={[styles.endBox, { borderTopColor: paper.rule }]}>
                {endsBook ? (
                  <>
                    <Text style={[styles.theEnd, { color: paper.ink, fontFamily: layout.prose.font.italic }]}>The End</Text>
                    <Text style={[styles.note, { color: paper.mute }]}>{endNote}</Text>
                  </>
                ) : source === 'offline' ? (
                  <>
                    <Text style={[styles.note, { color: paper.mute }]}>You’re offline, and that’s as far as this device has. Reconnect to keep reading.</Text>
                    <Pressable onPress={loadNext} style={[styles.outline, { borderColor: paper.rule }]} accessibilityRole="button">
                      <Text style={[styles.pillText, { color: paper.ink }]}>Try again</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable onPress={loadNext} style={[styles.outline, { borderColor: paper.rule }]} accessibilityRole="button">
                    <ActivityIndicator color={paper.ink} />
                    <Text style={[styles.pillText, { color: paper.ink }]}>Next chapter</Text>
                  </Pressable>
                )}
                <Pressable onPress={openGutenberg} style={styles.touch} accessibilityRole="link">
                  <Text style={[styles.link, { color: paper.ink }]}>This book on Project Gutenberg</Text>
                </Pressable>
              </View>
            }
          />
        ) : (
          <View style={[styles.book, { shadowColor: paper.shadow }]}>
            {/* The page edges of the rest of the book, peeking out underneath. */}
            <View style={[styles.edges, { backgroundColor: paper.edge, borderColor: paper.rule + '66' }]} />
            <PageTurner
              count={pages.length}
              index={index}
              spread={view === 'spread'}
              shift={shift}
              pageWidth={layout.page.width}
              pageHeight={layout.page.height}
              reduceMotion={reduceMotion}
              renderPage={renderPage}
              onTurn={(i) => setAnchor(anchorOf(pages, i, first!.id))}
            />
          </View>
        )}
      </View>

      {/* Bottom bar: page, what's left, scrubber. */}
      <View style={[styles.bottomBar, { height: bottomBar + insets.bottom, paddingBottom: insets.bottom }]}>
        {ready ? (
          <ProgressBar
            info={info}
            ink={t.screenInk}
            mute={t.screenInk}
            track={t.screenInk + '33'}
            fill={t.screenInk}
            compact={compact}
            enabled={book.passageCount !== null && source !== 'offline'}
            onSeek={seek}
          />
        ) : null}
      </View>
    </View>
  );
}

/** The system's Reduce Motion setting (page turns become a simple slide). */
function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, width: '100%', maxWidth: 1240, alignSelf: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleBox: { flex: 1, minWidth: 0 },
  topTitle: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  topAuthor: { fontFamily: FONTS.ui, fontSize: 12, opacity: 0.9 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  book: { shadowOpacity: 0.32, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 10, borderRadius: 4 },
  edges: { position: 'absolute', top: 3, bottom: -4, left: 2, right: -4, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth },
  bottomBar: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 18, justifyContent: 'center' },
  theEnd: { fontSize: 24, textAlign: 'center' },
  outline: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 14 },
  touch: { minHeight: 44, justifyContent: 'center' },
  endBox: { borderTopWidth: 1, marginTop: 16, paddingTop: 18, gap: 14 },
  note: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20 },
  link: { fontFamily: FONTS.uiMedium, fontSize: 15, textDecorationLine: 'underline' },
});
