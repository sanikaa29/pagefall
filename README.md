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
| `supabase/migrations/` | Database schema (tables, Row Level Security, indexes) |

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

## Roadmap

1. HTML prototype ✅
2. Data pipeline (Gutendex → passages) ✅
3. Expo app ✅ (+ genre themes, Heart, adaptive layout)
3.5 Reader features ✅ (settings, night mode, bookshelf, streaks, cliffhanger cards)
4. Supabase ✅ (guest + email sign-in, cloud library and streaks, offline sync, whole books)
5. AI layer (local embeddings, hook scores, recommender)
6. Extras (summaries, vibe search, quote cards, audio)
