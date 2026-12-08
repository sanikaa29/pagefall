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
5. **AI layer:** local embeddings for every passage; LLM hook score + spoiler check + one-line setup
   per passage (offline batch); taste-vector recommender with ~15% exploration.
   - **AI cliffhangers:** the LLM picks each card's window and cut-off, replacing the `card_text` rule.
   - **Mood picker:** choose a mood ("cosy", "eerie", "swept away") and the feed follows it.
6. **Extras:** "Catch me up" summaries, vibe search, quote cards, audio mode.

## Recommender (target design)
- Score = cosine(user_vector, passage_vector) + hook_score weight + exploration bonus.
- Signals: dwell > 4 s → positive; skip < 1.5 s → negative; save +2; continue +3.
- Update the user vector toward engaged passages and away from skipped ones after each event.

## Conventions
- Python: small single-purpose scripts, type hints, a `requirements.txt`.
- App: TypeScript, functional components, keep the prototype's look (paper cards, genre colour band,
  Literata for prose, Inter for UI).
- Update this file's roadmap checkboxes as steps are completed.
