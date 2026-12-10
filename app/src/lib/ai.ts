/**
 * The Step 5 AI features, as calls to Supabase. The heavy lifting happens
 * elsewhere: passage vectors and hook scores were made offline by the
 * pipeline, ranking runs in Postgres, and search queries are embedded by the
 * vibe-search Edge Function. The phone only asks.
 *
 *   rankFeed      the next page of a feed from match_feed() (For you, a genre, a mood)
 *   vibeSearch    passages closest to a typed "vibe"
 *   fetchMyTaste  what your taste vector is closest to (genres, moods)
 *   fetchMetrics  continue rate, dwell time, For you vs random
 *
 * Every function returns null when it can't reach the cloud, so callers can
 * fall back to what's on the phone.
 */
import { cloudEnabled, supabase, waitForSession } from './supabase';
import { GENRES, type Genre } from './theme';

// ---- Moods ----------------------------------------------------------------------

/** The mood picker. Ids match the database's moods table (pipeline/make_moods.py). */
export const MOODS = [
  { id: 'cozy', label: 'Cozy', icon: 'cafe-outline' },
  { id: 'dark', label: 'Dark', icon: 'moon-outline' },
  { id: 'thrilling', label: 'Thrilling', icon: 'flash-outline' },
  { id: 'romantic', label: 'Romantic', icon: 'heart-half-outline' },
  { id: 'adventurous', label: 'Adventurous', icon: 'compass-outline' },
  { id: 'mind-bending', label: 'Mind-bending', icon: 'planet-outline' },
  { id: 'funny', label: 'Funny', icon: 'happy-outline' },
] as const;
export type MoodId = (typeof MOODS)[number]['id'];

// ---- Feed filters ------------------------------------------------------------------

/** What the feed shows: "For you", "All" (random), one genre, or a mood ("mood:cozy"). */
export type FeedFilter = 'For you' | 'All' | Genre | `mood:${MoodId}`;

export const moodOf = (f: FeedFilter): MoodId | null => (f.startsWith('mood:') ? (f.slice(5) as MoodId) : null);
export const isGenre = (f: FeedFilter): f is Genre => (GENRES as readonly string[]).includes(f);

/** Which feed an event happened in (reading_events.source), for the metrics. */
export type EventSource = 'for_you' | 'random' | 'genre' | 'mood' | 'search' | 'reader' | 'shelf';
export const sourceOf = (f: FeedFilter): EventSource =>
  f === 'For you' ? 'for_you' : f === 'All' ? 'random' : moodOf(f) ? 'mood' : 'genre';

// ---- Calls ---------------------------------------------------------------------------

/**
 * The next `limit` card ids for this feed, best first, skipping `exclude`
 * (the cards already in the feed). The server leaves out cards you've seen
 * in the last week and mixes in ~15% exploration on For you.
 */
export async function rankFeed(filter: FeedFilter, exclude: string[], limit = 20): Promise<string[] | null> {
  if (!cloudEnabled || filter === 'All') return null;
  const { data, error } = await supabase.rpc('match_feed', {
    p_limit: limit,
    p_genres: isGenre(filter) ? [filter] : null,
    p_mood: moodOf(filter),
    p_exclude: exclude,
  });
  if (error || !data) return null;
  return (data as { id: string }[]).map((r) => r.id);
}

/**
 * Start a new reader's taste vector from the genres they picked in onboarding
 * (only if they have none yet). true = done (or not needed), false = try again
 * later (offline, or the seed_taste migration hasn't run yet).
 */
export async function seedTaste(genres: Genre[]): Promise<boolean> {
  if (!cloudEnabled || genres.length === 0) return true;
  const { error } = await supabase.rpc('seed_taste', { p_genres: genres });
  return !error;
}

export type SearchResult = { id: string; similarity: number };

/** Passages matching a vibe ("foggy Victorian mystery"), closest first. */
export async function vibeSearch(query: string, limit = 12): Promise<SearchResult[] | null> {
  if (!cloudEnabled) return null;
  const { data, error } = await supabase.functions.invoke<{ results: SearchResult[] }>('vibe-search', {
    body: { query, limit },
  });
  if (error || !data) return null;
  return data.results;
}

export type TasteRow = { kind: 'genre' | 'mood'; label: string; score: number; events: number };

/** Genres and moods closest to your taste vector (score 0-1, 1 = closest). [] = no taste vector yet. */
export async function fetchMyTaste(): Promise<TasteRow[] | null> {
  if (!cloudEnabled) return null;
  const { data, error } = await supabase.rpc('my_taste');
  return error || !data ? null : (data as TasteRow[]);
}

export type MetricsRow = {
  source: EventSource;
  views: number;
  avg_dwell_ms: number;
  continue_rate: number;
  like_rate: number;
  skip_rate: number;
};

/** Per-feed engagement from reading_events: just you, or every reader together. */
export async function fetchMetrics(everyone: boolean): Promise<MetricsRow[] | null> {
  if (!cloudEnabled) return null;
  // Signed-in readers only: on a first visit the guest sign-in may still be on its way.
  if (!(await waitForSession(8000))) return null;
  const { data, error } = await supabase.rpc('feed_metrics', { p_everyone: everyone });
  return error || !data ? null : (data as MetricsRow[]);
}
