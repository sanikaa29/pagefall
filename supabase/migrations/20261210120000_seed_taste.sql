-- First-run onboarding: start a new reader's taste vector from the 2-3 genres
-- they pick, so For you is personal from the first card instead of "best hooks
-- for everyone".
--
--   seed_taste(p_genres)  taste_vector = normalise(average of those genres'
--                         feed card vectors), only if the reader has no taste
--                         vector yet (reading always wins over a first guess).
--                         Returns true if it set one.
--
-- Runs as the table owner (security definer, like nudge_taste_vector) but only
-- ever writes the caller's own row. Run in the Supabase SQL Editor; the app
-- works before it runs (onboarding then only opens the feed on For you).

create or replace function public.seed_taste(p_genres text[])
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  centre vector(384);
  rows_changed integer;
begin
  if me is null or coalesce(array_length(p_genres, 1), 0) = 0 then
    return false;
  end if;

  select avg(p.embedding) into centre
  from public.passages p
  join public.books b on b.id = p.book_id
  where p.card_text is not null
    and p.embedding is not null
    and b.genre = any (p_genres[1:3]);
  if centre is null then
    return false;
  end if;
  centre := public.vec_scale(centre, (1.0 / greatest(vector_norm(centre), 1e-6))::real);

  -- A new profile row gets an old updated_at, so its default settings never
  -- win over the phone's (sync.ts: latest change wins).
  insert into public.user_profile (user_id, taste_vector, updated_at)
  values (me, centre, '2000-01-01')
  on conflict (user_id) do update
    set taste_vector = excluded.taste_vector
    where public.user_profile.taste_vector is null;
  get diagnostics rows_changed = row_count;
  return rows_changed > 0;
end;
$$;

revoke all on function public.seed_taste(text[]) from public, anon;
grant execute on function public.seed_taste(text[]) to authenticated;

notify pgrst, 'reload schema';
