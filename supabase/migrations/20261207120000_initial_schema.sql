-- =============================================================================
-- Pagefall, Step 4: the initial database schema.
--
-- How to apply: Supabase dashboard > SQL Editor > New query, paste this whole
-- file, Run. (Or `supabase db push` with the Supabase CLI.) It's written to be
-- run once on a fresh project.
--
-- Two kinds of data:
--   * The catalogue (books, passages): public-domain text, readable by anyone,
--     written only by the pipeline with the service_role key.
--   * Each reader's own data (library_items, reading_events, user_profile):
--     Row Level Security lets a signed-in user (anonymous or email) see and
--     change only their own rows.
-- =============================================================================

-- pgvector, for passage embeddings in Step 5.
create extension if not exists vector with schema extensions;


-- -----------------------------------------------------------------------------
-- books: one row per public-domain book from Project Gutenberg.
-- `id` is our own key; `gutenberg_id` is the ebook number on gutenberg.org
-- (the app's ids, like passage "1342-0000", are built from it).
-- `passage_count` is the 100% mark for reading progress.
-- -----------------------------------------------------------------------------
create table public.books (
  id            bigint generated always as identity primary key,
  gutenberg_id  integer not null unique,
  title         text not null,
  author        text not null,
  genre         text not null check (genre in ('Mystery', 'Horror', 'Romance', 'Adventure', 'Sci-fi', 'Fantasy', 'Classic')),
  word_count    integer not null check (word_count > 0),
  passage_count integer not null default 0,
  gutenberg_url text not null
);


-- -----------------------------------------------------------------------------
-- passages: every ~250-word passage of every book, in reading order.
-- `id` is "<gutenberg_id>-<position>" (e.g. "1342-0000"), the same ids the app
-- has always used, so passages saved on a phone before Step 4 still match.
-- `card_text` is set only for feed cards (the hook passages): the 100-160 word
-- "cliffhanger" window shown on the card. Feed card = card_text is not null.
-- `hook_score` and `embedding` stay empty until Step 5 (LLM hook score and
-- local sentence-transformer embeddings; 384 dimensions fits all-MiniLM-L6-v2
-- and bge-small-en).
-- -----------------------------------------------------------------------------
create table public.passages (
  id           text primary key,
  book_id      bigint not null references public.books (id) on delete cascade,
  position     integer not null check (position >= 0),
  chapter_hint text not null default '',
  word_count   integer not null,
  text         text not null,
  card_text    text,
  hook_score   real,
  embedding    extensions.vector(384),
  -- Loading a book's passages in order (the reader): this unique constraint's
  -- index serves "where book_id = ? and position >= ? order by position".
  unique (book_id, position)
);

-- The feed: "all feed cards" (optionally for some books) without touching the
-- big text column. A partial index holds only the ~1,500 card rows.
create index passages_feed_idx on public.passages (book_id, id) where card_text is not null;


-- -----------------------------------------------------------------------------
-- library_items: a reader's Bookshelf, one row per passage per shelf.
--   heart = Liked, save = Saved, read = read to the end in the reader.
-- (The "Completed" shelf is for whole books; it's worked out from
-- reading_events, see my_book_progress below.)
-- -----------------------------------------------------------------------------
create table public.library_items (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  passage_id text not null references public.passages (id) on delete cascade,
  kind       text not null check (kind in ('heart', 'save', 'read')),
  created_at timestamptz not null default now(),
  primary key (user_id, kind, passage_id)
);


-- -----------------------------------------------------------------------------
-- reading_events: everything a reader does, one row per action. This is the
-- raw signal for the Step 5 recommender, and the source of reading progress
-- and the daily goal.
--   view          a feed card was on screen (dwell_ms = how long)
--   skip          the Skip button
--   heart / save  the Love / Save buttons (switching on)
--   continue      "Continue reading"
--   read_complete a passage read in the reader (scrolled 70% through)
-- `local_day` is the reader's own calendar date when it happened, so streaks
-- follow their time zone. `client_event_id` is made on the phone, so an event
-- re-sent after a dropped connection is stored only once.
-- -----------------------------------------------------------------------------
create table public.reading_events (
  id              bigint generated always as identity primary key,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  passage_id      text not null references public.passages (id) on delete cascade,
  action          text not null check (action in ('view', 'skip', 'heart', 'save', 'continue', 'read_complete')),
  dwell_ms        integer check (dwell_ms >= 0),
  local_day       date not null default current_date,
  created_at      timestamptz not null default now(),
  client_event_id uuid not null unique
);

-- A reader's recent history (daily pages, streaks, progress).
create index reading_events_user_day_idx on public.reading_events (user_id, local_day desc);
create index reading_events_user_action_idx on public.reading_events (user_id, action, passage_id);


-- -----------------------------------------------------------------------------
-- user_profile: one row per reader.
--   taste          genre -> score, e.g. {"Horror": 4.5, "Romance": -0.5}
--   text_size, font, night_mode, daily_goal: the Settings screen
--   streak_count, last_read_date: the streak as of the last reading day
-- -----------------------------------------------------------------------------
create table public.user_profile (
  user_id        uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  taste          jsonb not null default '{}'::jsonb,
  text_size      text not null default 'M' check (text_size in ('S', 'M', 'L', 'XL')),
  font           text not null default 'literata' check (font in ('literata', 'atkinson', 'sans')),
  night_mode     text not null default 'off' check (night_mode in ('off', 'on', 'auto')),
  daily_goal     integer not null default 5 check (daily_goal between 1 and 50),
  streak_count   integer not null default 0,
  last_read_date date,
  updated_at     timestamptz not null default now()
);


-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.books          enable row level security;
alter table public.passages       enable row level security;
alter table public.library_items  enable row level security;
alter table public.reading_events enable row level security;
alter table public.user_profile   enable row level security;

-- The catalogue: anyone can read it. Nobody but the service_role key (which
-- skips RLS) can write it, because there are no insert/update policies.
create policy "Anyone can read books"    on public.books    for select to anon, authenticated using (true);
create policy "Anyone can read passages" on public.passages for select to anon, authenticated using (true);

-- A reader's own rows. `(select auth.uid())` is evaluated once per query.
create policy "Read own library"   on public.library_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add to own library" on public.library_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Remove from own library" on public.library_items for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Read own events" on public.reading_events for select to authenticated using ((select auth.uid()) = user_id);
create policy "Log own events"  on public.reading_events for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Read own profile"   on public.user_profile for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own profile" on public.user_profile for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own profile" on public.user_profile for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Table privileges (RLS above then narrows them to the reader's own rows).
grant select on public.books, public.passages to anon, authenticated;
grant select, insert, delete on public.library_items to authenticated;
grant select, insert on public.reading_events to authenticated;
grant select, insert, update on public.user_profile to authenticated;


-- =============================================================================
-- Views over the reader's own events. security_invoker makes them run with
-- the reader's permissions, so RLS above still applies.
-- =============================================================================

-- Pages read per day (last 90 days), for the daily goal and streak on a new
-- phone. A page = a feed card on screen 4+ s, or a passage read in the reader;
-- each passage counts once a day.
create view public.my_daily_pages with (security_invoker = true) as
select local_day, count(distinct passage_id)::int as pages
from public.reading_events
where user_id = (select auth.uid())
  and local_day > current_date - 90
  and ((action = 'view' and dwell_ms >= 4000) or action = 'read_complete')
group by local_day;

-- Reading progress per book: how many of the book's passages you've read in
-- the reader, and whether you've read its last passage. A book is "Completed"
-- when you've read its last passage and at least 90% of it (the app decides).
create view public.my_book_progress with (security_invoker = true) as
select b.gutenberg_id,
       count(distinct e.passage_id)::int as passages_read,
       b.passage_count,
       bool_or(p.position = b.passage_count - 1) as read_last
from public.reading_events e
join public.passages p on p.id = e.passage_id
join public.books b on b.id = p.book_id
where e.user_id = (select auth.uid()) and e.action = 'read_complete'
group by b.gutenberg_id, b.passage_count;

grant select on public.my_daily_pages, public.my_book_progress to authenticated;


-- =============================================================================
-- Storage report for the pipeline (service_role only): total database size
-- and the size of each table, to compare with the free tier's 500 MB.
-- =============================================================================
create function public.db_usage()
returns table (name text, bytes bigint)
language sql
security definer
set search_path = ''
as $$
  select 'database (total)', pg_database_size(current_database())
  union all
  select c.relname::text, pg_total_relation_size(c.oid)
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
$$;

revoke execute on function public.db_usage() from public, anon, authenticated;
grant execute on function public.db_usage() to service_role;
