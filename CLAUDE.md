# Pagefall: Reels-style story reading app

## What this is
A mobile app where each vertical swipe shows a passage (~150–300 words) from a different book,
like scrolling Instagram Reels. Users pick genres. If a passage hooks them, they tap
"Continue reading" and the full book opens at that spot. A recommender learns each user's taste
from reading signals (dwell time, quick skips, saves, continues).

## Hard rules
- **Everything must be free and publicly available.** No paid APIs, no paid hosting, no paid tiers.
  If a step would need something paid, stop and propose a free alternative.
- **Only public-domain or openly licensed text.** Source: Project Gutenberg via the Gutendex API
  (https://gutendex.com). Never use copyrighted modern books.
- The repo is public on GitHub. Never commit secrets: keep keys in `.env` and list it in `.gitignore`.
- Build in small steps. After each step, run it, show me how to test it, and wait before moving on.

## Free stack
| Layer | Choice |
|---|---|
| Data pipeline | Python 3, `requests`, scripts in `pipeline/` |
| Book source | Gutendex API (Project Gutenberg) |
| Mobile app | Expo + React Native (TypeScript), tested in Expo Go, in `app/` |
| Database + auth | Supabase free tier (Postgres + pgvector), added in Step 4 |
| Embeddings | Open-source `sentence-transformers` run locally (e.g. `all-MiniLM-L6-v2` or `bge-small-en`) |
| LLM (hook scoring, setup lines) | Ollama with a small local open model, or a free API tier; batch offline only |
| Public demo | Expo web build on Vercel, Netlify or GitHub Pages (free) |

## Roadmap
1. ✅ HTML prototype of the swipe feed: `prototype/index.html` (genre chips, snap-scroll cards,
   Save / Skip / Continue, toy taste profile from dwell time). Use it as the UI reference.
2. ✅ **Data pipeline:** fetch ~50 English books across genres (Mystery, Horror, Romance, Adventure,
   Sci-fi, Fantasy, Classic) from Gutendex; strip Gutenberg header and footer; split into ~250-word
   passages on paragraph boundaries; output `data/passages.json`
   (`id, book_id, title, author, genre, chapter_hint, position, word_count, text`).
   - `pipeline/fetch_books.py` → `data/raw/*.txt` (gitignored) + `data/books.json` (committed).
   - `pipeline/make_passages.py` → `data/passages.json` (~35 MB, gitignored; rebuild with the script).
   - Gutendex topic search is often overloaded; the script falls back to a seed list of IDs whose
     metadata comes from Gutenberg's own RDF records, via gutenberg.org or the official
     gutenberg.pglaf.org mirror.
   - Public-domain rule in code: Gutenberg says public domain in the USA **and** every author died
     70+ years ago (so it's also free in UK/EU). This excluded Agatha Christie.
3. ✅ **Expo app:** rebuild the prototype feed in React Native, reading from `passages.json`.
   - `pipeline/make_feed_sample.py` → `app/assets/feed_sample.json` (~3.3 MB, committed): 13 hook
     passages per book (simple heuristic, skips the last 15%) + the 2 passages after each, for the reader.
   - Expo SDK 58 + Expo Router; screens in `app/src/app/` (feed `index.tsx`, `reader/[id].tsx`),
     logic in `app/src/lib/`, UI in `app/src/components/`. Taste profile in AsyncStorage (`pf-taste`).
   - Feed cards clamp the passage to the lines that fit (no nested scrolling); the reader shows the
     full passage + continuation, then links to Project Gutenberg. Step 4 should serve whole books.
   - ✅ **UI upgrade:** Heart (like, +2.5, double-tap with a pop) is separate from Save (bookmark,
     +2). Heart, Save and Share sit in a right-edge icon column. Genre themes are in `lib/themes.ts`
     (colours + gradients + SVG patterns in `Atmosphere.tsx`, no images), and the background
     cross-fades between genres. `npm run check:contrast` checks WCAG AA for every theme in light and
     dark mode. `lib/layout.ts` scales type and padding, centres a ≤520 px column on wide screens and
     has a compact mode for landscape. Every button is ≥44 px. Screenshots are in `docs/screenshots/`.
3.5 ✅ **Reader features** (all stored on the phone for now):
   - `app/src/lib/storage.ts` is the only module that touches storage (`load` / `save` +
     `usePersistedState`); keys `pf-taste`, `pf-settings`, `pf-reading`. Step 4 points it at Supabase.
   - Settings screen (`app/settings.tsx`, gear icon): text size S/M/L/XL, prose font (Literata,
     Atkinson Hyperlegible for dyslexia, plain sans Inter), night reading (off / on / after 9 pm until
     6 am), daily goal. Night mode = a warm low-blue `night` variant of every genre theme in
     `lib/themes.ts` (contrast-checked like the others); `useMode()` gives light / dark / night.
   - Bookshelf (`app/shelf/index.tsx`): three sections in order Read (passages read to the end in
     the reader; a true "Completed" shelf for whole books comes after Step 4), Saved, Liked; each shows its 4 newest books as rows, with a progress bar
     for books opened with Continue reading. "Open shelf" (or a row) opens `app/shelf/[kind].tsx`, a
     bookcase of genre-coloured spines in library order (genre, then title). Hover (web) or tap
     slides a book out and a bottom panel shows title + the hook, Read, and Remove (with Undo; not on
     Read). On touch a second tap puts the book back; the panel closes with × or a swipe down. Shelf logic in `lib/shelf.ts`, components in `components/library/`.
   - Streaks and goals (`lib/reading.tsx`): a page = a card on screen > 4 s or a passage read in the
     reader (scrolled 70% through); each passage counts once a day. Header badge = ring toward
     today's goal + flame + streak days (days in a row the goal was met); a pulse, sparks and a short
     toast when the goal is hit.
   - Cliffhanger cards: `make_feed_sample.py` adds `card_text` to each hook, the best 100-160 word
     window of full sentences. Scoring: windows an iPhone SE card shows 90+ words of at 14 px always
     win (`se_words` simulates word-wrap + sentence dropping on a 41-char x 17-line card, so short
     dialogue lines and very long sentences cost space), then a suspenseful last sentence
     (rule-based for now), then paragraph start and length. The card's
     `FittedProse` first shrinks the font if the card would show < ~90 words (never below the
     Text size's floor in `MIN_CARD_SIZE`: S 12.5, M 14, L 15.5, XL 17 px), then drops as few whole
     sentences as fit (from the start, or from the end for a book's opening passage, never after
     "…he said:"), so cards never show "…". Small phones get tighter padding and no chapter line. The reader shows the full passage.
4. ✅ **Supabase** (free tier; project URL + keys in `app/.env` and `pipeline/.env`, gitignored;
   new-format keys: `sb_publishable_` in the app, `sb_secret_` only in the pipeline).
   - Schema in `supabase/migrations/` (run in the SQL Editor): `books`, `passages` (with `card_text`,
     `hook_score` and a 384-dim pgvector `embedding`, both empty until Step 5), `library_items`
     (heart / save / read), `reading_events` (view with dwell_ms, skip, heart, save, continue,
     read_complete; `local_day`; `client_event_id` makes re-sends safe), `user_profile` (taste,
     settings, streak). RLS: anyone reads the catalogue, users only their own rows. The second
     migration grants `service_role` table access (this project doesn't auto-expose tables).
   - `pipeline/upload_to_supabase.py` upserts 49 books + 22,223 passages (30 feed cards per book get
     `card_text`) and prints the database size (~53 MB after a fresh upload; re-runs leave dead rows
     that Postgres reuses).
   - App: `lib/supabase.ts` (client, guest sign-in, magic link), `lib/storage.ts` (the device copy +
     `applyRemote` for cloud merges), `lib/sync.ts` (outbox → cloud, pull → device, first-run
     migration of data already on the phone). Shelves and history merge as a union; taste and
     settings: latest change wins, and an existing account keeps its own on sign-in.
   - Everyone starts as an anonymous user; `app/account.tsx` ("Save your library", from Settings and
     the Bookshelf banner) adds an email by magic link, or signs in to an existing library on a new
     phone. Sign out wipes the device.
   - Feed (`lib/feed.ts`): opens on the bundled sample, then the cloud's ~1,470 card ids, ordered on
     the device (shuffle / For you), text downloaded 20 cards at a time. Offline: the sample plus
     cached passages (last 800 downloaded, `pf-passages`).
   - Reader loads the whole book chapter by chapter from the tapped passage (`fetchChapter`, 40 rows
     a request, reusing cached passages), "Start from the beginning", % progress in the top bar.
     Completed = read the last passage and 90%+ of the book; the Bookshelf is now Completed (books)
     · Read (passages) · Saved · Liked.
   - Web build: `asyncRoutes: false` in app.json so every screen works offline.
   - Screenshots in `docs/screenshots/step-4/`.
5. ✅ **AI layer**: all free and local; see README. The full batch is done: 3,919 passages scored,
   all 1,470 feed cards picked by AI score (10 spoilers dropped).
   - Migration `20261208120000_ai_layer.sql`: `passages.setup` + `moods`, HNSW index on
     `embedding`, `passage_ai` (raw LLM results, service_role only), `moods` (7 mood vectors),
     `user_profile.taste_vector`, `reading_events.source` (for_you / random / genre / mood / search /
     reader), trigger `nudge_taste_vector`, functions `match_feed`, `search_passages`, `my_taste`,
     `feed_metrics`.
   - Python 3.14 works for torch + sentence-transformers: one venv `pipeline/.venv`,
     `pipeline/requirements-ai.txt`.
   - `embed_passages.py`: gte-small (thenlper/gte-small, 384-d, mean pooling, normalised) on the
     Mac's GPU, ~100 s for 22,223 passages. Vectors are **mean-centred** (the average passage vector
     subtracted, then re-normalised): old prose all shares one direction, which squeezed similarities
     into 0.83-0.84 and broke short searches. The mean is saved to
     `supabase/functions/vibe-search/embedding_mean.json`; moods and queries are centred the same way.
   - `score_hooks.py`: Qwen3 8B through Ollama, JSON schema output, ~80 candidates per book (the
     30 rule cards first, round-robin, then the next 50 by the rule's score). Asking for one score
     gave everything 7-8, so it rates tension / curiosity / standalone / prose and each mood 0-9,
     and takes the **expected value from Ollama's logprobs**. hook_score = weighted average x 10/9.
     Resumable: `data/ai/hook_scores.jsonl` (committed) + `passage_ai`; log in
     `data/ai/score_hooks.log`. ~8-12 s a passage on an M5, so ~10 h awake time (lid open and
     plugged in: `caffeinate -ims` doesn't stop sleep on a closed lid).
   - `pick_feed_cards.py`: 30 per book by hook_score, spoilers dropped, card_text ends on the AI's
     cliffhanger sentence (`card_window(end_at=)`) unless that can't fit an iPhone SE (then the
     rule's window); tops up with rule cards; writes `data/feed_cards.json`, which
     `upload_to_supabase.py` and `make_feed_sample.py` now use. Cards show the `setup` line in
     place of the chapter line (or the chapter line if the card has none).
   - Mood tags (`mood_tags.py`) are relative: a passage gets a mood if it's in the top 18% of all
     scored passages for it (ties by hook_score) and rated 3+/9; max 3, may be none. A fixed > 4.5
     cut-off put "thrilling" on 99% of cards (the model rates most hooks 8-9) and "cozy" on 2.
     `pick_feed_cards.py` also reserves up to 3 cozy cards per book (hook 5+) where they exist.
   - Card endings: never a sentence under 4 words ("Hi!"); `ai_card_window` falls back to the
     last good sentence before the AI's pick.
   - Result of the full run: 917 setup lines passed first time, 355 regenerated, 198 hidden (of 1,470).
     Then two deterministic guards in `pick_feed_cards.py`: hand fixes in `data/ai/setup_overrides.json`,
     and `setup_names.py` hides a line if any capitalized name in it (titles included: "Mr. Collins"
     needs "Mr. Collins" in the card) isn't in that card's `card_text`: 178 more hidden, 1,094 shown.
     Card examples in `docs/screenshots/step-5/cards/`.
   - `fix_setups.py` rewrites the setup line of every feed card from the card text alone (strict
     prompt: only names/relationships/events in the text, generic descriptions otherwise, <= 15
     words, asks for 12), fact-checks it with a second call (`{consistent, reason}`), regenerates
     once on failure and hides the line if it fails again. Overlong lines are shortened first and
     don't use up the regeneration. Resumable: `data/ai/setups.jsonl` (committed), log
     `data/ai/fix_setups.log`; `--report` prints counts + 20 random cards. Re-run it after
     `pick_feed_cards.py` whenever the picks change, then pick again so the lines are used.
   - Recommender: the trigger moves the taste vector on every event (lr 0.15 x weight: view 4 s+ +1,
     quick view -0.5, skip -0.5, save +2, heart +2.5, continue +3). `match_feed(limit, genres, mood,
     exclude)`: 0.7 x min-max-rescaled similarity + 0.3 x hook/10 (+0.15 if the card has the mood),
     max 2 per book a page, ~15% exploration from outside your top 2 genres on For you (every ~7th
     card), cards viewed/skipped in the last 7 days last. Genre chips and moods also go through it;
     "All" stays a phone-side shuffle (the random baseline). Offline: phone-side fallback.
     The app no longer keeps genre scores (`taste.tsx` keeps hearts, saves and a signal log).
   - Moods (`make_moods.py`): description vector blended 40/60 with the centroid of LLM-tagged
     passages. Mood chip + `MoodSheet`; filter value `mood:<id>`.
   - Vibe search: Edge Function `vibe-search` (Supabase.ai gte-small, query wrapped as "A scene from
     a classic novel: ...", centred) then `search_passages` (HNSW, first 85% of books, max 2 per
     book). Deploy: `npx supabase functions deploy vibe-search --remote=<ref> --yes`
     (`verify_jwt = false` in `supabase/config.toml`; the function checks the session itself).
     Screen `app/search.tsx` (search chip at the start of the chip row).
   - Settings > Metrics (`MetricsPanel`): per feed views, avg dwell, continue / liked / skip rate,
     For you vs random headline, You / Everyone.
   - Screenshots in `docs/screenshots/step-5/`.
5.5 ✅ **Book-like reader** (the feed is unchanged): `reader/[id].tsx` has three modes, Scroll, Single
   page and Two-page spread (spread only where `canSpread`: landscape ≥600 px or ≥1100 px wide).
   Switcher in the top bar + Settings > Reading mode (`readerMode`: auto = single on phones, spread
   on wide screens), synced as `user_profile.reader_mode`. Migration
   `20261209120000_reader_modes.sql` adds `reader_mode` + `reading_positions` (sync retries without
   them if the migration hasn't run).
   - Position = passage id + character offset (`lib/positions.ts`, `pf-positions`, merged by newest
     `at`); every mode, resize, orientation and text-size change reopens at the same spot.
   - `lib/paginate.ts` paginates chapter by chapter (`fetchChapter` / `fetchBefore`): own line
     breaker with measured glyph widths (canvas on web, `GlyphProbe` on native, `lib/bookLayout.tsx`),
     Liang hyphenation (`hyphen`, ISC), breaks after em dashes, `--` drawn as an em dash (also on feed
     cards, in `FittedProse`), justified
     rows of words, first-line indents, chapter openings on a new page, widow/orphan control.
     Page numbers are estimated from `app/assets/book_meta.json` (word counts + first-published
     year, `pipeline/make_book_meta.py`) and held steady.
   - Book parts (`components/book/`): `Cover` (genre emblem from shapes + the theme gradient, title,
     author, year), title page, running heads (title left, chapter right), page numbers in the outer
     corners, gutter shadow, `PaperGrain` (SVG), `PageTurner` (page-curl turn; slide with reduce
     motion; swipe, edge taps, arrow keys), `ScrollBook`, `ProgressBar` ("Page 34 of ≈412 · 92% left
     · ≈378 pages left", pages left in the chapter, scrubber), `ModeSwitcher`.
   - Paper colours in `lib/paper.ts` (cream; dark sepia in night mode), the genre theme is the desk;
     `check:contrast` covers paper text and cover titles.
   - Screenshots in `docs/screenshots/reader/` (small phone, large phone portrait + landscape,
     tablet, desktop; all three modes; night).
6. **Extras** (later): "Catch me up" summaries, quote cards, audio mode.
7. ✅ **Public launch**:
   - Web app on GitHub Pages: https://sanikaa29.github.io/pagefall/ via `.github/workflows/deploy-web.yml`
     (repo secrets `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_ANON_KEY`; the workflow sets
     `experiments.baseUrl` to `/pagefall` and copies `index.html` to `404.html` for deep links).
     Magic links use `window.location.origin + EXPO_BASE_URL` on the web (`redirectUrl`).
   - Icon C (open book, page turning, genre band) in `app/assets/` (`icon.svg` is the source),
     splash on `#0f4f4e`.
   - First run: `app/welcome.tsx` asks for 2-3 genres; migration `20261210120000_seed_taste.sql`
     (`seed_taste`) starts the taste vector from them; the feed then opens on For you and retries the
     seed when back online (`settings.onboarded / favoriteGenres / tasteSeeded`, device only).
   - Errors: `lib/errors.ts` (friendly sign-in errors; free-tier email + guest limits),
     `StatusBanner` on the feed (offline / sign-in limit), `SyncStatus.trouble`.
   - README rewritten (pitch, live link, architecture, stack, how the AI works, run locally).
   - Feed fixes found on the live site: ranked feeds start with the spinner as the list's empty
     state and `overflow-anchor: none` on the web (a footer on screen when the first cards arrived
     made Chrome's scroll anchoring open the feed at its end and loop on match_feed); the next page
     loads only within 6 cards of the end (`loadNearEnd`). Metrics wait for the guest sign-in.
   - Tested live on phone (390x844, touch) and desktop (1440x900): onboarding -> seeded For you,
     reader + deep-link reload, two-page spread, vibe search, magic-link redirect, no errors.

## Recommender (target design)
- Score = cosine(user_vector, passage_vector) + hook_score weight + exploration bonus.
- Signals: dwell > 4 s → positive; skip < 1.5 s → negative; save +2; continue +3.
- Update the user vector toward engaged passages and away from skipped ones after each event.

## Conventions
- Python: small single-purpose scripts, type hints, a `requirements.txt`.
- App: TypeScript, functional components, keep the prototype's look (paper cards, genre colour band,
  Literata for prose, Inter for UI).
- Update this file's roadmap checkboxes as steps are completed.
