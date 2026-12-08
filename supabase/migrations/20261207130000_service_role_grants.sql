-- =============================================================================
-- Pagefall, Step 4 fix: let the pipeline's secret key reach the tables.
--
-- Newer Supabase projects don't expose new tables to the Data API on their
-- own (the "automatically expose new tables" option is off), so the API roles
-- get no privileges by default. The first migration granted the app's roles
-- (anon, authenticated) what they need, but not service_role, the role the
-- pipeline's sb_secret_ key uses. Without these grants the REST API answers
-- "Could not find the table 'public.books'".
--
-- service_role skips Row Level Security, but it still needs table privileges.
-- How to apply: SQL Editor > New query, paste this file, Run. Safe to re-run.
-- =============================================================================

-- The catalogue: the pipeline inserts and updates books and passages.
grant select, insert, update, delete on public.books, public.passages to service_role;

-- Readers' tables and views: full access for admin scripts (never in the app).
grant select, insert, update, delete on public.library_items, public.reading_events, public.user_profile to service_role;
grant select on public.my_daily_pages, public.my_book_progress to service_role;

-- Tell the Data API to re-read the schema now instead of waiting.
notify pgrst, 'reload schema';
