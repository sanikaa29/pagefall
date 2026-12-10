/**
 * Which cards the feed shows, 20 at a time.
 *
 * Two kinds of feed:
 *
 *  - "All" (random): every card, shuffled on the phone. It opens instantly on
 *    the bundled sample; when the cloud's list of card ids (~1,500, no text)
 *    arrives, the cards on screen stay and the cloud's cards follow. As you
 *    near the end, the next 20 cards' text is downloaded. This is also the
 *    "random" baseline the Metrics compare For you with.
 *
 *  - Ranked: "For you", a genre chip, or a mood. Each page of 20 comes from
 *    the database's match_feed() (lib/ai.ts): ranked by your taste vector (or
 *    the mood's vector) plus the AI hook score, with ~15% exploration on For
 *    you, skipping cards you've seen lately and cards already in the feed.
 *
 * Offline (or before the Step 5 database is set up), a ranked feed falls back
 * to the cards on the phone: shuffled for For you, filtered for a genre, and
 * the cards the AI tagged with that mood for a mood.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isGenre, moodOf, rankFeed, type FeedFilter } from './ai';
import { bookIdOf, fetchFeedIndex, fetchPassages, getBook, getPassage, sampleFeedIds, useCatalog, type Passage } from './data';
import { shuffle } from './order';

export type { FeedFilter } from './ai';

export const PAGE_SIZE = 20;

const isRanked = (f: FeedFilter) => f !== 'All';

/** The phone-only version of a filter (offline fallback). */
const matchesOffline = (f: FeedFilter) => (id: string) => {
  if (isGenre(f)) return getBook(bookIdOf(id)).genre === f;
  const mood = moodOf(f);
  if (mood) return getPassage(id)?.moods?.includes(mood) ?? false;
  return true;
};

/** A ranked feed: the ids match_feed has given us so far. */
type Ranked = { filter: FeedFilter; ids: string[]; done: boolean; offline: boolean; loading: boolean };

export function useFeed(filter: FeedFilter) {
  useCatalog(); // re-render when downloaded passages arrive
  const [order, setOrder] = useState<string[]>(() => shuffle(sampleFeedIds)); // the random feed
  const [pages, setPages] = useState(1); // pages of the random feed to show
  const [ranked, setRanked] = useState<Ranked | null>(null);

  // ---- Ranked feeds ------------------------------------------------------------
  const rankedRef = useRef(ranked);
  useEffect(() => {
    rankedRef.current = ranked;
  });

  /** Ask match_feed for the next page of `f` and add it once its text is here. */
  const requestPage = useCallback(async (f: FeedFilter, have: string[]) => {
    setRanked((r) => (r && r.filter === f ? { ...r, loading: true } : r));
    const ids = await rankFeed(f, have, PAGE_SIZE);
    const ok = ids !== null && (await fetchPassages(ids));
    setRanked((r) => {
      if (!r || r.filter !== f) return r; // the reader switched feeds meanwhile
      if (!ok) return { ...r, offline: true, loading: false };
      const fresh = ids.filter((id) => !r.ids.includes(id));
      return { ...r, ids: [...r.ids, ...fresh], done: ids.length < PAGE_SIZE, loading: false };
    });
  }, []);

  // ---- The random feed -----------------------------------------------------------
  const onScreen = useRef<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchFeedIndex().then((ids) => {
      if (cancelled || !ids?.length) return;
      // The cards on screen stay first; every other cloud card follows, shuffled.
      const kept = new Set(onScreen.current);
      setOrder([...onScreen.current, ...shuffle(ids.filter((id) => !kept.has(id)))]);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- What's on screen ------------------------------------------------------------
  const rankedOn = isRanked(filter) && ranked?.filter === filter && !ranked.offline;
  const fallback = useMemo(() => order.filter(matchesOffline(filter)), [order, filter]);
  const list = rankedOn ? ranked.ids : fallback;
  const wanted = rankedOn ? list : list.slice(0, pages * PAGE_SIZE);
  // Shown: the wanted cards up to the first one still downloading, so cards
  // are only ever added at the end (the list never jumps under your finger).
  const firstMissing = wanted.findIndex((id) => !getPassage(id));
  const shownIds = firstMissing === -1 ? wanted : wanted.slice(0, firstMissing);
  const items = shownIds.map((id) => getPassage(id) as Passage);
  useEffect(() => {
    onScreen.current = shownIds;
  });

  // Random feed: download the wanted cards that aren't on the phone yet.
  const missingKey = rankedOn ? '' : wanted.filter((id) => !getPassage(id)).join(',');
  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    fetchPassages(missingKey.split(',')).then((ok) => {
      // Offline: drop every card we don't have, and carry on with the rest.
      if (!cancelled && !ok) setOrder((o) => o.filter((id) => getPassage(id)));
    });
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  const hasMore = rankedOn ? !ranked.done : shownIds.length < list.length;

  /** Show the next page (called as you near the end of the list). */
  const loadMore = useCallback(() => {
    const r = rankedRef.current;
    if (isRanked(filter) && r?.filter === filter && !r.offline) {
      if (!r.done && !r.loading) requestPage(filter, r.ids);
    } else {
      setPages((n) => n + 1);
    }
  }, [filter, requestPage]);

  /**
   * Start feed `f` from the top: a fresh shuffle for All, a fresh first page
   * from match_feed for the others (re-tapping For you rebuilds it).
   */
  const reorder = useCallback(
    (f: FeedFilter) => {
      setPages(1);
      if (!isRanked(f)) {
        setOrder((o) => shuffle(o));
        setRanked(null);
        return;
      }
      setRanked({ filter: f, ids: [], done: false, offline: false, loading: true });
      requestPage(f, []);
    },
    [requestPage],
  );

  // A ranked feed that couldn't reach the server (showing the phone's own cards instead).
  const offline = isRanked(filter) && ranked?.filter === filter && ranked.offline;
  return { items, hasMore, loading: rankedOn && ranked.loading, offline, loadMore, reorder };
}
