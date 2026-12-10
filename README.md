# Pagefall

A Reels-style reading app: every vertical swipe shows a ~250-word passage from a different
public-domain book. If a passage hooks you, tap **Continue reading** to open the full book at that
spot. A recommender learns your taste from how you read (dwell time, skips, saves, continues).

All books come from [Project Gutenberg](https://www.gutenberg.org) through the free
[Gutendex API](https://gutendex.com). Everything in the stack is free and open.

## Repo layout

| Folder | What's inside |
|---|---|
| `prototype/` | Clickable HTML prototype of the swipe feed (UI reference) |
| `pipeline/` | Python scripts that build the passage dataset |
| `data/` | `books.json` (book metadata) and `passages.json` (the feed's content) |
| `app/` | Expo + React Native app (TypeScript, Expo Router) |
| `supabase/migrations/` | Database schema (tables, Row Level Security, indexes, recommender functions) |
| `supabase/functions/` | Edge Function `vibe-search` (embeds a search query with the built-in gte-small) |

## Build the dataset

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

python pipeline/fetch_books.py     # ~50 books -> data/raw/*.txt + data/books.json
python pipeline/make_passages.py   # -> data/passages.json
python pipeline/make_feed_sample.py  # -> app/assets/feed_sample.json (bundled in the app)
```

## Set up the database (Supabase free tier)

1. Create a project at [supabase.com](https://supabase.com) (free plan). Under Authentication, turn on
   **Anonymous** and **Email** sign-ins, and add your app's address (e.g. `http://localhost:8081`)
   to the redirect URLs.
2. In the SQL Editor, run the files in `supabase/migrations/` in order.
3. Copy `app/.env.example` to `app/.env` (Project URL + publishable key) and
   `pipeline/.env.example` to `pipeline/.env` (Project URL + secret key). Both are gitignored.
   The secret key bypasses Row Level Security: it's only for the pipeline, never the app.
4. Upload the books and passages (safe to re-run):

```bash
python pipeline/upload_to_supabase.py   # 49 books, ~22k passages; prints the database size
```

Without `app/.env` the app still runs, on the bundled sample, with everything kept on the device.

## The AI layer (Step 5): all local and free

Nothing here calls a paid AI service. Two open models run on your own computer, and a third
(the same embedding model) runs inside Supabase's free Edge Functions.

| What | Model | Where |
|---|---|---|
| A 384-number "meaning vector" for every passage | [gte-small](https://huggingface.co/thenlper/gte-small) (MIT) via `sentence-transformers` | your computer (~2 min on an Apple M-series GPU) |
| Hook score, spoiler check, setup line, moods, cliffhanger sentence | [Qwen3 8B](https://ollama.com/library/qwen3) (Apache 2.0) via [Ollama](https://ollama.com) | your computer (overnight batch) |
| The vector for a typed vibe search | gte-small, built into Supabase Edge Functions | Supabase free plan |

**Python version.** The AI scripts need PyTorch. They were tested on Python 3.14 (torch 2.15,
sentence-transformers 6.3), so one venv works for everything. If a future Python breaks the ML
packages, make a separate venv just for them with an older Python (e.g. `brew install python@3.12`,
then `python3.12 -m venv pipeline/.venv`); the other scripts only need `requests`.

```bash
python3 -m venv pipeline/.venv
pipeline/.venv/bin/pip install -r pipeline/requirements-ai.txt

# 1. Run supabase/migrations/20261208120000_ai_layer.sql in the SQL Editor first.

# 2. Embeddings: every passage -> passages.embedding (re-runs skip what's done)
pipeline/.venv/bin/python pipeline/embed_passages.py

# 3. Hook scores with a local LLM (~3,900 passages; hours, so leave it overnight; resumable)
ollama pull qwen3:8b
caffeinate -ims pipeline/.venv/bin/python pipeline/score_hooks.py   # plugged in, lid open

# 4. Pick 30 cards per book by hook score (no spoilers), rebuild card_text on the AI's cliffhanger
pipeline/.venv/bin/python pipeline/pick_feed_cards.py
pipeline/.venv/bin/python pipeline/fix_setups.py        # rewrite + fact-check each card's setup line (~2-3 h)
pipeline/.venv/bin/python pipeline/pick_feed_cards.py   # again, to use the checked lines
pipeline/.venv/bin/python pipeline/make_moods.py        # mood vectors (description + tagged passages)
python3 pipeline/make_feed_sample.py                     # refresh the app's bundled sample

# 5. Vibe search: deploy the Edge Function (once; `npx supabase login` first)
npx supabase functions deploy vibe-search --remote=<your-project-ref> --yes
```

How the recommender works:

- **Taste vector.** Each reader has one vector (`user_profile.taste_vector`). A database trigger
  moves it with every reading event: toward a passage you read for 4+ s (+1), save (+2), heart (+2.5)
  or continue (+3), and away from a skip (-0.5).
- **`match_feed()`** (Postgres) ranks feed cards by 0.7 × similarity to your taste vector + 0.3 ×
  hook score, at most 2 cards per book per page, with ~15% exploration from genres outside your top
  two, and never repeats cards you've seen in the last 7 days. Genre chips filter it; a mood ranks
  by the mood's vector instead of yours.
- **Metrics** (Settings): continue rate, average dwell and skip rate per feed, so For you can be
  compared with the random "All" feed.

## Run the app

```bash
cd app
npm install
npx expo start        # scan the QR code with Expo Go, or press w for the web
npm run check:contrast   # WCAG AA check for every genre theme
```

<p>
  <img src="docs/screenshots/horror-large-phone.png" width="240" alt="Horror theme">
  <img src="docs/screenshots/sci-fi-large-phone.png" width="240" alt="Sci-fi theme">
  <img src="docs/screenshots/romance-large-phone.png" width="240" alt="Romance theme">
</p>

### The reader

Continue reading opens the whole book. Pick **Scroll**, **Page** or **Two pages** (wide screens) in
the top bar or in Settings; the choice and your spot sync to your account. Swipe, tap the page
edges or use the arrow keys to turn pages. Run `supabase/migrations/20261209120000_reader_modes.sql`
to sync the reading mode and positions (the app works without it).

<p>
  <img src="docs/screenshots/reader/01-cover-small-phone.jpg" width="200" alt="Cover">
  <img src="docs/screenshots/reader/03-chapter-opening-small-phone.jpg" width="200" alt="Chapter opening">
  <img src="docs/screenshots/reader/20-night-single-phone.jpg" width="200" alt="Night mode">
</p>
<img src="docs/screenshots/reader/17-spread-desktop.jpg" width="620" alt="Two-page spread">

## Roadmap

1. HTML prototype ✅
2. Data pipeline (Gutendex → passages) ✅
3. Expo app ✅ (+ genre themes, Heart, adaptive layout)
3.5 Reader features ✅ (settings, night mode, bookshelf, streaks, cliffhanger cards)
4. Supabase ✅ (guest + email sign-in, cloud library and streaks, offline sync, whole books)
5. AI layer ✅ (local embeddings, LLM hook scores + setup lines, taste-vector recommender, moods,
   vibe search, metrics)
5.5 Book-like reader ✅ (scroll / page / two-page spread, covers, page numbers, synced position)
6. Extras (later: catch-me-up summaries, quote cards, audio)
