-- Reader redesign: the reading mode setting and where you are in each book.
--
--   reader_mode        'auto' (single page on phones, two-page spread on wide
--                      screens), 'scroll', 'single' or 'spread'
--   reading_positions  {"<gutenberg id>": {"pid": "1342-0042", "offset": 812, "at": "<iso time>"}}
--                      a passage id + character offset, so it means the same
--                      spot in every mode, text size and screen
--
-- Run in the Supabase SQL Editor. The app works before this runs: it leaves
-- these two fields out if the server doesn't know them yet.

alter table public.user_profile
  add column if not exists reader_mode text not null default 'auto'
    check (reader_mode in ('auto', 'scroll', 'single', 'spread')),
  add column if not exists reading_positions jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
