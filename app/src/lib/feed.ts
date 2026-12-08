/**
 * Which cards the feed shows, loaded 20 at a time.
 *
 *  1. The feed opens straight away with the bundled sample (no waiting for
 *     the network), shuffled.
 *  2. Meanwhile we download the cloud's list of feed card ids (~1,500 ids,
 *     no text). When it arrives, the cards already on screen stay where they
 *     are and the cloud's cards are added after them.
 *  3. The order is worked out on the phone: a shuffle for "All", the taste
 *     order for "For you" (order.ts), or one genre.
 *  4. Cards appear in pages of PAGE_SIZE: as you near the end, the next 20
 *     cards' text is downloaded (data.ts keeps them, for offline too).
 *
 * Offline, a page that can't be downloaded is skipped: the feed carries on
 * with the cards already on the phone (the sample, plus anything seen before).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bookIdOf, fetchFeedIndex, fetchPassages, getBook, getPassage, sampleFeedIds, useCatalog, type Passage } from './data';
import { forYouOrder, shuffle } from './order';
import type { Scores } from './taste';
import type { Genre } from './theme';

export const PAGE_SIZE = 20;

export type FeedFilter = 'All' | 'For you' | Genre;

const genreOf = (id: string): Genre => getBook(bookIdOf(id)).genre;
const matches = (filter: FeedFilter) => (id: string) => filter === 'All' || filter === 'For you' || genreOf(id) === filter;

export function useFeed(filter: FeedFilter) {
  useCatalog(); // re-render when downloaded passages arrive
  const [allIds, setAllIds] = useState<string[]>(sampleFeedIds); // every card we could show
  const [order, setOrder] = useState<string[]>(() => shuffle(sampleFeedIds));
  const [pages, setPages] = useState(1); // how many pages of the current list to show
  const [source, setSource] = useState<'sample' | 'cloud'>('sample');

  // The current list, and the part of it we want on screen.
  const list = useMemo(() => order.filter(matches(filter)), [order, filter]);
  const wanted = list.slice(0, pages * PAGE_SIZE);
  // Shown: the wanted cards up to the first one still downloading, so cards
  // are only ever added at the end (the list never jumps under your finger).
  const firstMissing = wanted.findIndex((id) => !getPassage(id));
  const shownIds = firstMissing === -1 ? wanted : wanted.slice(0, firstMissing);
  const items = shownIds.map((id) => getPassage(id) as Passage);

  // Remember what's on screen for when the cloud list arrives.
  const onScreen = useRef<string[]>([]);
  useEffect(() => {
    onScreen.current = shownIds;
  });

  // 2. The cloud's card list.
  useEffect(() => {
    let cancelled = false;
    fetchFeedIndex().then((ids) => {
      if (cancelled || !ids?.length) return;
      setSource('cloud');
      setAllIds(ids);
      // The cards on screen stay first; every other cloud card follows, shuffled.
      const keep = onScreen.current;
      const kept = new Set(keep);
      setOrder([...keep, ...shuffle(ids.filter((id) => !kept.has(id)))]);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 4. Download the wanted cards that aren't on the phone yet.
  const missingKey = wanted.filter((id) => !getPassage(id)).join(',');
  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    fetchPassages(missingKey.split(',')).then((ok) => {
      if (cancelled) return;
      // Offline: drop every card we don't have, and carry on with the rest.
      if (!ok) setOrder((o) => o.filter((id) => getPassage(id)));
    });
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  /** Show the next page (called as you near the end of the list). */
  const loadMore = useCallback(() => setPages((n) => (n * PAGE_SIZE < list.length ? n + 1 : n)), [list.length]);

  /** A fresh order for this filter: a shuffle, or the taste order for "For you". */
  const reorder = useCallback(
    (f: FeedFilter, scores: Scores): string[] => {
      const next = f === 'For you' ? forYouOrder(allIds, scores) : shuffle(allIds);
      setOrder(next);
      setPages(1);
      return next;
    },
    [allIds],
  );

  /** Back to the first page (switching genre filters keeps the order). */
  const firstPage = useCallback(() => setPages(1), []);

  return { items, hasMore: shownIds.length < list.length, loadMore, reorder, firstPage, source };
}
