/**
 * Keeps the phone's copy (storage.ts) and the cloud copy (Supabase) in step.
 *
 * Phone -> cloud: the outbox
 *   Every change is queued here (and saved on the phone, so it survives the
 *   app closing): reading events, shelf changes (add / remove), and profile
 *   changes (settings, streak). `flush` sends the queue in order when
 *   we're online and removes what got through. Offline, it simply waits and
 *   tries again: every 20 s, when the app comes back to the front, and (web)
 *   when the browser goes back online.
 *
 * Cloud -> phone: `pull`
 *   After a successful flush, we download the reader's shelves, profile and
 *   reading history and merge them into the phone's copy:
 *     - shelves (Saved, Liked, Read): the cloud's list, plus anything still
 *       waiting in the outbox;
 *     - settings: the cloud's values (the most recent change wins);
 *     - pages per day and book progress: everything from both (a union), so
 *       nothing read on either phone is lost.
 *
 * First run for an account: `migrate`
 *   The first time this phone syncs with an account (the very first launch,
 *   or after signing in with email on a new phone), everything already on
 *   the phone is queued for upload first. Events get ids made from their
 *   content, so if that's interrupted and runs again, nothing is doubled.
 */
import { AppState, Platform } from 'react-native';
import { useSyncExternalStore } from 'react';
import { bookIdOf, fetchPassages, loadBooks } from './data';
import { dayKey, KEEP_DAYS } from './days';
import { mergePositions, type Positions } from './positions';
import type { ReadingState } from './reading';
import type { Settings } from './settings';
import { applyRemote, clearLocal, KEYS, load, save } from './storage';
import type { Trouble } from './errors';
import { cloudEnabled, ensureSignedIn, lastSignInTrouble, supabase } from './supabase';
import type { EventSource } from './ai';
import type { TasteState } from './taste';

// ---- What we send ------------------------------------------------------------

export type EventAction = 'view' | 'skip' | 'heart' | 'save' | 'continue' | 'read_complete';
export type Shelf = 'heart' | 'save' | 'read';

/** user_profile columns we write (the database fills in user_id). */
type ProfilePatch = Partial<{
  text_size: Settings['textSize'];
  font: Settings['font'];
  night_mode: Settings['night'];
  daily_goal: number;
  reader_mode: Settings['readerMode'];
  reading_positions: Positions;
  streak_count: number;
  last_read_date: string | null;
}>;

type EventRow = {
  client_event_id: string;
  passage_id: string;
  action: EventAction;
  dwell_ms: number | null;
  local_day: string;
  created_at: string;
  source?: EventSource; // which feed it happened in (for the metrics)
};

type Op =
  | { type: 'event'; row: EventRow }
  | { type: 'library'; on: boolean; shelf: Shelf; passage_id: string; created_at: string }
  | { type: 'profile'; patch: ProfilePatch };

// ---- Status, for the "Save your library" screen -----------------------------

export type SyncStatus = {
  userId: string | null;
  email: string | null; // null = guest (anonymous) account
  pending: number; // changes waiting in the outbox
  online: boolean | null; // did the last attempt reach the cloud? null = not tried yet
  lastSynced: number | null; // when everything last got through (ms)
  trouble: Trouble; // why the cloud can't be reached: offline, or the free tier's sign-in limit
};

let status: SyncStatus = { userId: null, email: null, pending: 0, online: null, lastSynced: null, trouble: null };
const watchers = new Set<() => void>();
const setStatus = (change: Partial<SyncStatus>) => {
  status = { ...status, ...change };
  watchers.forEach((fn) => fn());
};

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (fn) => (watchers.add(fn), () => watchers.delete(fn)),
    () => status,
  );
}

// ---- The outbox ---------------------------------------------------------------

let outbox: Op[] = [];
const outboxReady = load<Op[]>(KEYS.outbox).then((saved) => {
  outbox = [...(saved ?? []), ...outbox];
  setStatus({ pending: outbox.length });
});

function enqueue(op: Op) {
  if (!cloudEnabled) return;
  // Profile changes are merged into one waiting change (only the latest values matter).
  const waiting = op.type === 'profile' ? outbox.find((o) => o.type === 'profile') : undefined;
  if (waiting && waiting.type === 'profile' && op.type === 'profile') waiting.patch = { ...waiting.patch, ...op.patch };
  else outbox.push(op);
  save(KEYS.outbox, outbox);
  setStatus({ pending: outbox.length });
  scheduleFlush();
}

/** A random id for an event. */
function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** An id made from some text: the same text always gives the same id (used by migrate). */
function idFrom(text: string): string {
  let hex = '';
  for (let seed = 1; hex.length < 32; seed++) {
    let h = 2166136261 ^ seed; // FNV-1a, a simple string hash
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    hex += (h >>> 0).toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Record something the reader did: the recommender's raw signal. In the
 * database, a trigger moves the reader's taste vector with every event.
 */
export function logEvent(passageId: string, action: EventAction, dwellMs: number | null = null, source?: EventSource) {
  enqueue({
    type: 'event',
    row: {
      client_event_id: randomId(),
      passage_id: passageId,
      action,
      dwell_ms: dwellMs === null ? null : Math.round(dwellMs),
      local_day: dayKey(),
      created_at: new Date().toISOString(),
      ...(source ? { source } : {}),
    },
  });
}

/** A passage was put on, or taken off, a shelf. */
export function shelfChanged(shelf: Shelf, passageId: string, on: boolean) {
  enqueue({ type: 'library', on, shelf, passage_id: passageId, created_at: new Date().toISOString() });
}

/** Taste, settings or streak changed. */
export function profileChanged(patch: ProfilePatch) {
  enqueue({ type: 'profile', patch });
}

/** Settings as database columns. */
export const settingsToProfile = (s: Settings): ProfilePatch => ({
  text_size: s.textSize,
  font: s.font,
  night_mode: s.night,
  daily_goal: s.dailyGoal,
  reader_mode: s.readerMode,
});

/**
 * Columns added by a later migration (20261209120000_reader_modes.sql). Until
 * it has run, the server refuses a change that has them, so they're left out
 * and the rest of the change still goes through.
 */
const NEWER_COLUMNS = ['reader_mode', 'reading_positions'] as const;

// ---- Sending ----------------------------------------------------------------

/** No HTTP status means the request never reached the server: we're offline. Keep the change for later. */
const offline = (status: number) => !status || status === 401 || status === 408 || status === 429 || status >= 500;

/** Send one change. true = done (or rejected for good), false = try again later. */
async function send(op: Op, userId: string): Promise<boolean> {
  let result: { error: { message: string } | null; status: number };
  if (op.type === 'event') {
    result = await supabase.from('reading_events').upsert(op.row, { onConflict: 'client_event_id', ignoreDuplicates: true });
  } else if (op.type === 'library' && op.on) {
    const row = { user_id: userId, kind: op.shelf, passage_id: op.passage_id, created_at: op.created_at };
    result = await supabase.from('library_items').upsert(row, { onConflict: 'user_id,kind,passage_id', ignoreDuplicates: true });
  } else if (op.type === 'library') {
    result = await supabase.from('library_items').delete().match({ kind: op.shelf, passage_id: op.passage_id });
  } else {
    const row = { ...op.patch, user_id: userId, updated_at: new Date().toISOString() };
    result = await supabase.from('user_profile').upsert(row, { onConflict: 'user_id' });
    if (result.error && NEWER_COLUMNS.some((col) => col in row && result.error!.message.includes(col))) {
      const older: Record<string, unknown> = { ...row };
      for (const col of NEWER_COLUMNS) delete older[col];
      result = await supabase.from('user_profile').upsert(older, { onConflict: 'user_id' });
    }
  }
  if (!result.error) return true;
  if (offline(result.status)) return false;
  // Rejected (e.g. a passage that's no longer in the database): drop it rather than block the queue.
  console.warn('Pagefall sync: dropped a change the server refused:', result.error.message);
  return true;
}

let flushing: Promise<boolean> | null = null;
// The account the outbox may be sent to. Set only once that account's first-
// run migration is queued, so nothing reaches a new account before it.
let readyFor: string | null = null;

/** Send the outbox, oldest first. Resolves true if it's now empty. */
function flush(): Promise<boolean> {
  flushing ??= (async () => {
    await outboxReady;
    const userId = readyFor;
    if (!userId) return false;
    try {
      // Events can go in one request each batch; shelf and profile changes go one by one, in order.
      while (outbox.length) {
        const op = outbox[0];
        let done: Op[];
        if (op.type === 'event') {
          done = outbox.slice(0, 200).filter((o) => o.type === 'event');
          const rows = done.map((o) => (o as Extract<Op, { type: 'event' }>).row);
          const { error, status: code } = await supabase
            .from('reading_events')
            .upsert(rows, { onConflict: 'client_event_id', ignoreDuplicates: true });
          if (error && offline(code)) throw new Error('offline');
          if (error) {
            // One bad row fails the whole batch: send them one at a time to find it.
            for (const o of done) if (!(await send(o, userId))) throw new Error('offline');
          }
        } else {
          if (!(await send(op, userId))) throw new Error('offline');
          done = [op];
        }
        outbox = outbox.filter((o) => !done.includes(o));
        save(KEYS.outbox, outbox);
        setStatus({ pending: outbox.length });
      }
      setStatus({ online: true });
      return true;
    } catch {
      setStatus({ online: false, trouble: 'offline' });
      return false;
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

let flushTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleFlush(delay = 1500) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, delay);
}

// ---- Receiving ----------------------------------------------------------------

/** Every row of a query, 1,000 at a time (the API's limit per request). */
async function selectAll<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error || !data) throw new Error('pull failed');
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

type LibraryRow = { kind: Shelf; passage_id: string; created_at: string };
type ProfileRow = Required<ProfilePatch>;
type HistoryRow = { passage_id: string; local_day: string; action: EventAction };

/** A shelf from the cloud (oldest first), with outbox changes not yet sent applied on top. */
function shelfIds(rows: LibraryRow[], shelf: Shelf): string[] {
  let ids = rows.filter((r) => r.kind === shelf).map((r) => r.passage_id);
  for (const op of outbox) {
    if (op.type !== 'library' || op.shelf !== shelf) continue;
    ids = ids.filter((id) => id !== op.passage_id);
    if (op.on) ids.push(op.passage_id);
  }
  return ids;
}

/** Union of two id lists, keeping the first list's order. */
const union = (a: string[] = [], b: string[] = []) => [...a, ...b.filter((id) => !a.includes(id))];

/** Download the reader's data and merge it into the phone's copy. */
async function pull(): Promise<void> {
  const oldest = dayKey(KEEP_DAYS);
  const [library, profileRes, history] = await Promise.all([
    selectAll<LibraryRow>((from, to) =>
      supabase.from('library_items').select('kind, passage_id, created_at').order('created_at').range(from, to),
    ),
    supabase.from('user_profile').select('*').maybeSingle<ProfileRow>(),
    // Pages (cards read 4+ s in the last 90 days) and everything read in the reader.
    selectAll<HistoryRow>((from, to) =>
      supabase
        .from('reading_events')
        .select('passage_id, local_day, action')
        .or(`action.eq.read_complete,and(action.eq.view,dwell_ms.gte.4000,local_day.gt.${oldest})`)
        .order('id')
        .range(from, to),
    ),
  ]);
  if (profileRes.error) throw new Error('pull failed');
  const profile = profileRes.data;

  // Shelves need their passages on the phone (the bookshelf shows them, offline too).
  await fetchPassages(library.map((r) => r.passage_id));

  applyRemote<TasteState>(KEYS.taste, (s) => ({
    ...s,
    saved: shelfIds(library, 'save'),
    hearted: shelfIds(library, 'heart'),
  }));

  if (profile) {
    const p = { ...profile, ...pendingProfile() };
    applyRemote<Settings>(KEYS.settings, (s) => ({
      ...s,
      textSize: p.text_size,
      font: p.font,
      night: p.night_mode,
      dailyGoal: p.daily_goal,
      readerMode: p.reader_mode ?? s.readerMode ?? 'auto',
    }));
    if (p.reading_positions) mergePositions(p.reading_positions);
  }

  const days: Record<string, string[]> = {};
  const books: Record<string, string[]> = {};
  for (const row of history) {
    if (row.local_day > oldest) days[row.local_day] = union(days[row.local_day], [row.passage_id]);
    if (row.action === 'read_complete') {
      const book = String(bookIdOf(row.passage_id));
      books[book] = union(books[book], [row.passage_id]);
    }
  }
  applyRemote<ReadingState>(KEYS.reading, (s) => ({
    ...s,
    finished: shelfIds(library, 'read'),
    days: Object.fromEntries(
      [...new Set([...Object.keys(s.days), ...Object.keys(days)])].map((d) => [d, union(s.days[d], days[d])]),
    ),
    books: Object.fromEntries(
      [...new Set([...Object.keys(s.books), ...Object.keys(books)])].map((b) => [b, union(s.books[b], books[b])]),
    ),
  }));
}

const pendingProfile = (): ProfilePatch => {
  const op = outbox.find((o) => o.type === 'profile');
  return op?.type === 'profile' ? op.patch : {};
};

// ---- First sync with an account ---------------------------------------------

/** Queue everything already on the phone for upload to this account. */
async function migrate(userId: string): Promise<void> {
  const [taste, settings, reading] = await Promise.all([
    load<TasteState>(KEYS.taste),
    load<Settings>(KEYS.settings),
    load<ReadingState>(KEYS.reading),
  ]);
  const { data: profile, error } = await supabase.from('user_profile').select('user_id').maybeSingle();
  if (error) throw new Error('offline');

  // Shelves. Times a millisecond apart keep their order.
  const base = Date.now() - 1_000_000;
  const add = (shelf: Shelf, ids: string[] = []) =>
    ids.forEach((id, i) => outbox.push({ type: 'library', on: true, shelf, passage_id: id, created_at: new Date(base + i).toISOString() }));
  add('save', taste?.saved);
  add('heart', taste?.hearted);
  add('read', reading?.finished);

  // Reading history, as the events that would have produced it. Ids come from
  // the content (account + day + passage), so a second run adds nothing.
  const event = (passageId: string, action: EventAction, day: string, dwell: number | null) =>
    outbox.push({
      type: 'event',
      row: {
        client_event_id: idFrom(`${userId}|${day}|${passageId}|${action}`),
        passage_id: passageId,
        action,
        dwell_ms: dwell,
        local_day: day,
        created_at: new Date(`${day}T12:00:00`).toISOString(),
      },
    });
  const readInReader = new Set(Object.values(reading?.books ?? {}).flat());
  const dated = new Set<string>();
  for (const [day, ids] of Object.entries(reading?.days ?? {})) {
    for (const id of ids) {
      // A page was either a passage read in the reader or a card read for 4+ s.
      if (readInReader.has(id)) {
        event(id, 'read_complete', day, null);
        dated.add(id);
      } else event(id, 'view', day, 4000);
    }
  }
  // Read in the reader longer ago than we keep days for: file it just outside that window.
  for (const id of readInReader) if (!dated.has(id)) event(id, 'read_complete', dayKey(KEEP_DAYS + 1), null);

  // Taste and settings only for a new account; an existing one keeps its own
  // (so profile changes still waiting from before signing in are dropped).
  if (profile) outbox = outbox.filter((o) => o.type !== 'profile');
  else if (taste || settings) {
    outbox.push({
      type: 'profile',
      patch: settings ? settingsToProfile(settings) : {},
    });
  }
  save(KEYS.outbox, outbox);
  setStatus({ pending: outbox.length });
}

// ---- Putting it together ------------------------------------------------------

let syncing: Promise<void> | null = null;

/** Sign in if needed, send the outbox, then download and merge. Safe to call any time. */
export function syncNow(): Promise<void> {
  if (!cloudEnabled) return Promise.resolve();
  syncing ??= (async () => {
    try {
      const userId = await ensureSignedIn();
      if (!userId) return setStatus({ online: false, trouble: lastSignInTrouble ?? 'offline' });
      const { data } = await supabase.auth.getSession();

      await outboxReady;
      if ((await load<string>(KEYS.syncedUser)) !== userId) {
        readyFor = null; // hold the outbox until the migration is queued
        await migrate(userId);
        readyFor = userId;
        setStatus({ userId, email: data.session?.user.email || null });
        if (!(await flush())) return;
        await save(KEYS.syncedUser, userId);
      }
      readyFor = userId;
      setStatus({ userId, email: data.session?.user.email || null });
      if (!(await flush())) return;
      await pull();
      setStatus({ online: true, lastSynced: Date.now(), trouble: null });
    } catch {
      setStatus({ online: false, trouble: 'offline' });
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

let started = false;

/** Start syncing (once, from the root layout): now, every 20 s if anything is waiting, and on reconnect. */
export function startSync(): void {
  if (started || !cloudEnabled) return;
  started = true;
  loadBooks(); // each book's length, for reading progress (kept on the device for offline)
  syncNow();
  // A new login (magic link, another account) or a confirmed email: sync again.
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
      if (session?.user.id !== status.userId || (session?.user.email || null) !== status.email) setTimeout(syncNow, 0);
    }
  });
  setInterval(() => {
    if (outbox.length || status.online === false) {
      loadBooks();
      syncNow();
    }
  }, 20_000);
  AppState.addEventListener('change', (state) => state === 'active' && syncNow());
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', () => syncNow());
}

/** Sign out: wipe this phone's copy and start again as a new guest. */
export async function signOut(): Promise<void> {
  await flush(); // don't lose changes that haven't been sent
  await supabase.auth.signOut();
  outbox = [];
  readyFor = null;
  await clearLocal();
  setStatus({ userId: null, email: null, pending: 0, lastSynced: null });
  await syncNow();
}
