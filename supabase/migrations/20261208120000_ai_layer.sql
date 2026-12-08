-- =============================================================================
-- Pagefall, Step 5: the AI layer.
--
-- How to apply: Supabase dashboard > SQL Editor > New query, paste this whole
-- file, Run. Run it once, after the two Step 4 migrations.
--
-- What it adds:
--   1. AI fields on passages (setup line, moods) and a vector index.
--   2. passage_ai: the local LLM's raw verdict on each feed-card candidate.
--   3. moods: the mood picker's moods, each with a precomputed vector.
--   4. A taste vector per reader, nudged by a trigger on every reading event.
--   5. match_feed(): the recommender (For you, genre chips, moods).
--   6. search_passages(): vibe search (the query is embedded by an Edge Function).
--   7. my_taste() and feed_metrics(): what the app shows about your taste and
--      how well the recommender works.
--
-- Vectors: 384 numbers from the gte-small model, normalised to length 1, so
-- cosine similarity = 1 - (a <=> b), where <=> is pgvector's cosine distance.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Passages: what the app shows on an AI-picked card.
--   setup       one spoiler-free line above the card ("A governess arrives...")
--   moods       1-3 of the mood ids below, chosen by the LLM
--   hook_score  (already there) 0-10 from the LLM, set on feed cards
--   embedding   (already there) gte-small vector, every passage
-- -----------------------------------------------------------------------------
alter table public.passages
  add column if not exists setup text,
  add column if not exists moods text[] not null default '{}';

-- Vibe search compares a query with all ~22,000 passage vectors. An HNSW index
-- finds the nearest ones without reading every row. (vector_cosine_ops: the
-- index is built for cosine distance, the <=> operator.)
create index if not exists passages_embedding_idx
  on public.passages using hnsw (embedding extensions.vector_cosine_ops);


-- -----------------------------------------------------------------------------
-- 2. passage_ai: the LLM's answer for each candidate (~80 per book), written
-- by pipeline/score_hooks.py. pick_feed_cards.py then picks the 30 best
-- non-spoiler passages per book and copies hook_score / setup / moods (and a
-- new card_text ending on `cliffhanger`) onto passages.
-- Only the pipeline (service_role) can see it: RLS on, no policies.
-- -----------------------------------------------------------------------------
create table if not exists public.passage_ai (
  passage_id  text primary key references public.passages (id) on delete cascade,
  model       text not null,                       -- e.g. "qwen3:8b"
  hook_score  real not null check (hook_score between 0 and 10),
  spoiler     boolean not null,
  setup       text not null,
  moods       text[] not null default '{}',
  cliffhanger text,                                -- the sentence the card should end on
  reason      text,                                -- the model's few words of why
  scored_at   timestamptz not null default now()
);
alter table public.passage_ai enable row level security;
grant select, insert, update, delete on public.passage_ai to service_role;


-- -----------------------------------------------------------------------------
-- 3. moods: Cozy, Dark, Thrilling... Each mood's vector is made offline by
-- pipeline/make_moods.py (a description of the mood, blended with the
-- passages the LLM tagged with it). Anyone can read them.
-- -----------------------------------------------------------------------------
create table if not exists public.moods (
  id          text primary key,                    -- 'cozy'
  label       text not null,                       -- 'Cozy'
  sort        integer not null,
  description text not null,                       -- the text that was embedded
  embedding   extensions.vector(384) not null
);
alter table public.moods enable row level security;
create policy "Anyone can read moods" on public.moods for select to anon, authenticated using (true);
grant select on public.moods to anon, authenticated;
grant select, insert, update, delete on public.moods to service_role;


-- -----------------------------------------------------------------------------
-- 4. Taste vectors.
-- Each reader has one vector in user_profile. Every reading event nudges it:
-- toward a passage you read for 4+ s, hearted, saved or continued, and away
-- from one you skipped. The old genre scores (user_profile.taste) are no
-- longer used for ranking.
-- -----------------------------------------------------------------------------
alter table public.user_profile
  add column if not exists taste_vector extensions.vector(384),
  add column if not exists taste_events integer not null default 0;  -- how many events shaped it

-- Which feed the reader was in when it happened, for the metrics:
-- for_you, random (the "All" chip), genre, mood, search, reader.
alter table public.reading_events
  add column if not exists source text
  check (source in ('for_you', 'random', 'genre', 'mood', 'search', 'reader', 'shelf'));

-- How much each action says about your taste (the same weights the app used
-- for genre scores). Zero = no signal.
create or replace function public.event_weight(action text, dwell_ms integer)
returns real
language sql
immutable
set search_path = ''
as $$
  select case action
    when 'continue' then 3.0
    when 'heart'    then 2.5
    when 'save'     then 2.0
    when 'skip'     then -0.5
    when 'view'     then case when dwell_ms >= 4000 then 1.0       -- read it
                              when dwell_ms < 1500  then -0.5      -- quick skip
                              else 0 end
    else 0                                                        -- read_complete: "continue" already counted
  end::real
$$;

-- pgvector can add and subtract vectors but not multiply by a number, so:
-- every element times s.
create or replace function public.vec_scale(v extensions.vector, s real)
returns extensions.vector
language sql
immutable
set search_path = ''
as $$
  select array_agg(x * s order by i)::real[]::extensions.vector
  from unnest(v::real[]) with ordinality as t (x, i)
$$;

-- The trigger: after an event is stored, move the reader's taste vector.
--   new = normalise(old + LEARNING_RATE * weight * passage_vector)
-- A positive weight pulls it toward the passage, a negative one pushes it
-- away. The first positive event just takes the passage's vector.
-- Runs as the table owner (security definer) so it can write user_profile,
-- but only ever for the event's own user_id, which RLS already checked.
-- Any error here is swallowed: a taste update must never lose an event.
create or replace function public.nudge_taste_vector()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  learning_rate constant real := 0.15;
  weight real := public.event_weight(new.action, new.dwell_ms);
  passage_vec vector(384);
  taste vector(384);
  moved vector(384);
begin
  if weight = 0 then return null; end if;
  select embedding into passage_vec from public.passages where id = new.passage_id;
  if passage_vec is null then return null; end if;

  select taste_vector into taste from public.user_profile where user_id = new.user_id;
  if taste is null then
    if weight < 0 then return null; end if;   -- nothing to move away from yet
    moved := passage_vec;
  else
    moved := taste + public.vec_scale(passage_vec, learning_rate * weight);
    moved := public.vec_scale(moved, (1.0 / greatest(vector_norm(moved), 1e-6))::real);
  end if;

  -- A new profile row gets an old updated_at, so its default settings never
  -- win over the phone's (sync.ts: latest change wins).
  insert into public.user_profile (user_id, taste_vector, taste_events, updated_at)
  values (new.user_id, moved, 1, '2000-01-01')
  on conflict (user_id) do update
    set taste_vector = excluded.taste_vector,
        taste_events = public.user_profile.taste_events + 1;
  return null;
exception when others then
  raise warning 'nudge_taste_vector: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists reading_events_nudge_taste on public.reading_events;
create trigger reading_events_nudge_taste
  after insert on public.reading_events
  for each row execute function public.nudge_taste_vector();


-- -----------------------------------------------------------------------------
-- 5. match_feed: the next page of the feed for the signed-in reader.
--
--   p_limit    how many cards (a page is 20)
--   p_genres   genre chips: only these genres (null = all)
--   p_mood     mood picker: rank by the mood's vector instead of your taste
--   p_exclude  cards already in the feed on the phone (so pages don't repeat)
--
-- Score for each feed card = 0.7 x similarity + 0.3 x hook_score / 10
--   similarity: to your taste vector (or the mood's), rescaled to 0-1 across
--   the candidates (gte-small similarities all sit in a narrow ~0.7-0.9 band,
--   so raw values would barely matter next to the hook score);
--   a mood feed also adds 0.15 when the LLM tagged the card with that mood;
--   plus a little randomness so two pages never look identical.
-- No taste vector yet (a brand-new reader): best hooks first, shuffled a bit.
--
-- Exploration (For you only): ~15% of each page comes from genres outside
-- your top two, picked at random among good hooks, and placed every ~7 cards.
-- Never repeating: cards you've viewed or skipped in the last 7 days come
-- last (only if everything else has been seen). At most 2 cards per book per
-- page, so one loved book can't fill the feed.
-- -----------------------------------------------------------------------------
create or replace function public.match_feed(
  p_limit   integer default 20,
  p_genres  text[]  default null,
  p_mood    text    default null,
  p_exclude text[]  default '{}'
)
returns table (id text, score real, reason text)
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  target vector(384);
  n_explore integer := 0;
begin
  if p_mood is not null then
    select m.embedding into target from public.moods m where m.id = p_mood;
  else
    select u.taste_vector into target from public.user_profile u where u.user_id = me;
  end if;
  if p_mood is null and p_genres is null and target is not null then
    n_explore := round(p_limit * 0.15);
  end if;

  return query
  with seen as (
    -- What you've seen lately (view or skip), and when.
    select e.passage_id, max(e.created_at) as at
    from public.reading_events e
    where e.user_id = me and e.action in ('view', 'skip') and e.created_at > now() - interval '7 days'
    group by e.passage_id
  ),
  cards as (
    -- Every feed card that passes the filters.
    select p.id, p.book_id, b.genre, coalesce(p.hook_score, 5) as hook, p.moods,
           case when target is null then null else 1 - (p.embedding <=> target) end as sim,
           s.at as seen_at
    from public.passages p
    join public.books b on b.id = p.book_id
    left join seen s on s.passage_id = p.id
    where p.card_text is not null
      and p.embedding is not null
      and not (p.id = any (p_exclude))
      and (p_genres is null or b.genre = any (p_genres))
  ),
  scored as (
    select c.*,
           case when c.sim is null then c.hook / 10 + random() * 0.3
                else 0.7 * (c.sim - min(c.sim) over ()) / greatest(max(c.sim) over () - min(c.sim) over (), 1e-6)
                     + 0.3 * c.hook / 10
                     + case when p_mood is not null and p_mood = any (c.moods) then 0.15 else 0 end
                     + random() * 0.05
           end as total
    from cards c
  ),
  ranked as (
    -- Each card's place within its book (unseen first, then best score).
    select sc.*, row_number() over (partition by sc.book_id order by sc.seen_at is not null, sc.total desc) as nth_in_book
    from scored sc
  ),
  top_genres as (
    -- Your two best-matching genres, by the average score of their best cards.
    select r.genre from ranked r
    where r.nth_in_book <= 5
    group by r.genre order by avg(r.total) desc limit 2
  ),
  exploit as (
    -- The best matches, at most 2 per book; anything seen lately goes last.
    select r.id, r.total, row_number() over (order by r.seen_at is not null, r.total desc) as pos
    from ranked r
    where r.nth_in_book <= 2
    order by r.seen_at is not null, r.total desc
    limit p_limit - n_explore
  ),
  explore as (
    -- A few unseen cards from other genres: random, but good hooks are likelier.
    select r.id, r.total, row_number() over (order by r.pick) as k
    from (
      select r2.id, r2.total, r2.hook * random() as pick
      from ranked r2
      where n_explore > 0 and r2.nth_in_book <= 2 and r2.seen_at is null
        and r2.genre not in (select t.genre from top_genres t)
        and r2.id not in (select x.id from exploit x)
      order by pick desc
      limit n_explore
    ) r
  ),
  merged as (
    -- Matches keep their rank (1, 2, 3...); exploration cards slot in at
    -- evenly spaced places (with 3 in 20: after the 5th, 10th and 15th).
    select x.id, x.total, 'match'::text as why, x.pos::real as place from exploit x
    union all
    select y.id, y.total, 'explore', (y.k * p_limit::real / (n_explore + 1)) + 0.5 from explore y
  )
  select m.id, m.total::real, m.why from merged m order by m.place;
end;
$$;

grant execute on function public.match_feed(integer, text[], text, text[]) to authenticated;


-- -----------------------------------------------------------------------------
-- 6. Vibe search: the passages closest to a query vector.
-- The app sends the query to the Edge Function `vibe-search`, which embeds it
-- with Supabase's built-in gte-small (the same model as our passage vectors)
-- and calls this. Only passages in the first 85% of each book (no endings),
-- at most 2 per book, so the results are a spread of books.
-- The HNSW index finds the 200 nearest; ef_search must be at least that.
-- -----------------------------------------------------------------------------
create or replace function public.search_passages(
  query_embedding extensions.vector(384),
  match_count integer default 12,
  p_genres text[] default null
)
returns table (id text, similarity real)
language sql
stable
security invoker
set search_path = public, extensions
set hnsw.ef_search = 200
as $$
  with nearest as (
    select p.id, p.book_id, p.position, 1 - (p.embedding <=> query_embedding) as similarity
    from public.passages p
    where p.embedding is not null
    order by p.embedding <=> query_embedding
    limit 200
  ),
  allowed as (
    select n.*, row_number() over (partition by n.book_id order by n.similarity desc) as nth_in_book
    from nearest n
    join public.books b on b.id = n.book_id
    where n.position < b.passage_count * 0.85
      and (p_genres is null or b.genre = any (p_genres))
  )
  select a.id, a.similarity::real from allowed a
  where a.nth_in_book <= 2
  order by a.similarity desc
  limit least(match_count, 50)
$$;

grant execute on function public.search_passages(extensions.vector, integer, text[]) to anon, authenticated;


-- -----------------------------------------------------------------------------
-- 7a. my_taste: what your taste vector is closest to, for the "Your taste"
-- sheet. Similarity to each genre (the average vector of its feed cards) and
-- each mood, rescaled to 0-1 within each group (1 = your closest).
-- -----------------------------------------------------------------------------
create or replace function public.my_taste()
returns table (kind text, label text, score real, events integer)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with me as (
    select taste_vector as v, taste_events from public.user_profile where user_id = auth.uid()
  ),
  raw as (
    select 'genre'::text as kind, b.genre as label, 1 - (avg(p.embedding) <=> (select v from me)) as sim
    from public.passages p join public.books b on b.id = p.book_id
    where p.card_text is not null and p.embedding is not null
    group by b.genre
    union all
    select 'mood', m.label, 1 - (m.embedding <=> (select v from me)) from public.moods m
  )
  select r.kind, r.label,
         ((r.sim - min(r.sim) over w) / greatest(max(r.sim) over w - min(r.sim) over w, 1e-6))::real,
         (select taste_events from me)
  from raw r
  where (select v from me) is not null
  window w as (partition by r.kind)
  order by r.kind, 3 desc
$$;

grant execute on function public.my_taste() to authenticated;


-- -----------------------------------------------------------------------------
-- 7b. feed_metrics: is the recommender working? Per feed (source), from
-- reading_events:
--   views           feed cards seen
--   avg_dwell_ms    average time on a card (cut at 2 min, so a card left on
--                   screen while you make tea doesn't skew it)
--   continue_rate   share of seen cards you opened with Continue reading
--   like_rate       share you hearted or saved
--   skip_rate       share skipped (Skip button, or under 1.5 s)
-- p_everyone = false: just you; true: all readers together (only totals,
-- never anyone's rows, which is why it runs as security definer).
-- -----------------------------------------------------------------------------
create or replace function public.feed_metrics(p_everyone boolean default false)
returns table (source text, views integer, avg_dwell_ms integer, continue_rate real, like_rate real, skip_rate real)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select e.* from public.reading_events e
    where e.source in ('for_you', 'random', 'genre', 'mood', 'search')
      and (p_everyone or e.user_id = (select auth.uid()))
      and (select auth.uid()) is not null
  ),
  per_card as (
    -- One row per (reader, source, card): what happened to that card.
    select user_id, source, passage_id,
           bool_or(action = 'view' or action = 'skip') as seen,
           max(least(dwell_ms, 120000)) filter (where action = 'view') as dwell,
           bool_or(action = 'continue') as continued,
           bool_or(action in ('heart', 'save')) as liked,
           bool_or(action = 'skip' or (action = 'view' and dwell_ms < 1500)) as skipped
    from mine
    group by user_id, source, passage_id
  )
  select c.source,
         count(*)::int,
         coalesce(avg(c.dwell), 0)::int,
         (count(*) filter (where c.continued)::real / count(*))::real,
         (count(*) filter (where c.liked)::real / count(*))::real,
         (count(*) filter (where c.skipped)::real / count(*))::real
  from per_card c
  where c.seen
  group by c.source
  order by c.source
$$;

revoke execute on function public.feed_metrics(boolean) from public, anon;
grant execute on function public.feed_metrics(boolean) to authenticated;


-- Let the pipeline call the PostgREST API on the new tables right away.
notify pgrst, 'reload schema';
