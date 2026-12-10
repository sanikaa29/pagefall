<p align="center"><img src="app/assets/icon.png" width="96" alt="Pagefall icon"></p>

<h1 align="center">Pagefall</h1>

<p align="center"><b>Scroll classic books like Reels. When a passage hooks you, keep reading the whole book.</b></p>

<p align="center"><a href="https://sanikaa29.github.io/pagefall/"><b>Try the live app →</b></a></p>

<p align="center">
  <img src="docs/images/feed-card.jpg" width="200" alt="A feed card">
  <img src="docs/images/mood-picker.jpg" width="200" alt="The mood picker">
  <img src="docs/images/vibe-search.jpg" width="200" alt="Vibe search">
  <img src="docs/images/onboarding.jpg" width="200" alt="Picking genres on first run">
</p>

## Why I built this

I built Pagefall because I kept reaching for short-video apps when I meant to read. The swipe
itself isn't the problem: it's a great way to sample things. So I wondered what would happen if
the thing you swiped through were the best moments of great books, each one ending on a
cliffhanger, with the whole book one tap away.

It was also a chance to build a real recommender end to end with only free, open tools: local
embeddings, a local LLM for judging what makes a passage gripping, and Postgres doing the vector
search.

## Features

- **A swipe feed of cliffhangers.** 1,470 passages from 49 public-domain classics, each cut to end
  on the line that makes you want more, with a one-line setup for context.
- **For you, moods and vibe search.** A taste vector learns from what you read, skip, save and
  love. You can also pick a mood ("cozy", "dark", "mind-bending") or search for a vibe like "a
  storm at sea".
- **A reader that feels like a book.** Continue reading opens the full book at that exact spot:
  a cover, chapter openings, page numbers and page turns, as a scroll, a single page or a two-page
  spread.
- **A bookshelf, streaks and goals.** Saved, liked, read and completed books on a wooden shelf, a
  daily page goal and a streak.
- **Works offline, syncs everywhere.** Everything is kept on the device first and synced to your
  account. You start as a guest and can add an email later.
- **Comfortable to read.** Light, dark and a warm night mode, text sizes, and a dyslexia-friendly
  font, all checked for WCAG AA contrast.

<p align="center">
  <img src="docs/images/reader-spread.jpg" width="820" alt="The two-page reader on desktop">
</p>
<p align="center">
  <img src="docs/images/reader-cover.jpg" width="200" alt="A book cover drawn in code">
  <img src="docs/images/reader-night.jpg" width="200" alt="Night mode in the reader">
  <img src="docs/images/dark-card.jpg" width="200" alt="A card in dark mode">
  <img src="docs/images/bookshelf.jpg" width="200" alt="The bookshelf">
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Offline["Offline pipeline (Python, on a laptop)"]
    G[Gutendex / Project Gutenberg] --> P[fetch_books + make_passages<br/>~250-word passages]
    P --> E[embed_passages<br/>gte-small, 384-d vectors]
    P --> L[score_hooks<br/>Qwen3 8B via Ollama]
    L --> C[pick_feed_cards<br/>+ fix_setups fact-check]
    E --> U[upload_to_supabase]
    C --> U
  end

  subgraph Cloud["Supabase (free tier)"]
    DB[(Postgres + pgvector<br/>books, passages, embeddings)]
    RPC[match_feed · search_passages<br/>seed_taste · feed_metrics]
    T[trigger: nudge_taste_vector]
    EF[Edge Function vibe-search<br/>gte-small built in]
    A[Auth: guest + magic link]
  end

  subgraph App["Expo app (iOS · Android · web on GitHub Pages)"]
    F[Swipe feed] --> R[Book reader]
    F -->|reading events| T
    F -->|next page| RPC
    S[Vibe search] --> EF
    ST[(On-device store<br/>offline copy + outbox)]
  end

  U --> DB
  RPC --> DB
  T --> DB
  EF --> DB
  App <--> A
  App <--> ST
```

The heavy AI work happens once, offline: embeddings and LLM ratings are computed on a laptop and
stored in Postgres. At runtime the app only calls cheap SQL functions (vector similarity with an
HNSW index) and one small Edge Function for search, so it fits comfortably in free tiers.

## Tech stack

| Layer | Choice |
|---|---|
| App | [Expo](https://expo.dev) SDK 58 + React Native, TypeScript, Expo Router; one codebase for iOS, Android and the web |
| Book reader | Own pagination engine: measured glyph widths, Liang hyphenation, justified lines, chapter openings, page-turn animation |
| Backend | [Supabase](https://supabase.com) free tier: Postgres, [pgvector](https://github.com/pgvector/pgvector) (HNSW), Row Level Security, anonymous + magic-link auth, Edge Functions |
| Offline | Everything is kept on the device first; an outbox syncs to the cloud when online |
| Embeddings | [gte-small](https://huggingface.co/thenlper/gte-small) (MIT) via `sentence-transformers`, run locally; the same model in Supabase Edge Functions for search queries |
| LLM | [Qwen3 8B](https://ollama.com/library/qwen3) (Apache 2.0) via [Ollama](https://ollama.com), run locally as a batch |
| Data pipeline | Python 3 scripts in `pipeline/` |
| Hosting | GitHub Pages (built by GitHub Actions on every push) |
| Books | Project Gutenberg via the [Gutendex API](https://gutendex.com); only books public domain in the US **and** whose authors died 70+ years ago |

## How the AI works

**1. Embeddings: what each passage is about.** Every passage gets a 384-number vector from
gte-small. Old prose all leans the same way, which squeezed every similarity into 0.83–0.84, so
vectors are **mean-centred** (the average passage vector is subtracted, then re-normalised). The
same correction is applied to moods and search queries, which made short searches like "pirates"
work.

**2. Calibrated hook scoring: which passages make you want more.** Asking an LLM for "a score out
of 10" gives almost everything a 7 or 8. Instead, Qwen3 rates tension, curiosity, standalone
clarity and prose (and each mood) from 0 to 9 with a JSON schema, and the score is the **expected
value from the model's token probabilities**, not the single most likely digit. That spreads the
scores out. About 80 candidates per book are rated (3,919 passages); the best 30 per book become
feed cards, spoilers are dropped, and each card is cut to end on the sentence the model picked as
the cliffhanger. Mood tags are relative: a card gets "cozy" if it's in the top 18% for cozy.

**3. Fact-checked setup lines: context without making things up.** Each card has a one-line setup
("Holmes reveals the murderer's traits to Lestrade, who remains skeptical"). Small models like to
fill in names from what they "know" about the book, so the line is:
1. written from the card text alone, with a strict prompt;
2. checked by a second LLM call (`{consistent, reason}`), rewritten once if it fails, hidden if it
   fails again;
3. then a deterministic check: every capitalised name in the line must appear in that card's text,
   or the line is hidden.

No line is better than a wrong one: 1,094 of 1,470 cards show a line.

**4. Taste vector + `match_feed`: the recommender.** Each reader has one taste vector in Postgres.
It starts from the 2–3 genres picked on first run (`seed_taste`), and a trigger nudges it with
every reading event: toward a passage you read for 4+ s (+1), save (+2), heart (+2.5) or continue
(+3), away from a quick skip (−0.5). `match_feed()` ranks feed cards by

> 0.7 × similarity to your taste (rescaled) + 0.3 × hook score

with at most 2 cards per book per page, ~15% exploration from genres outside your top two, and no
repeats of cards seen in the last week. Moods rank by the mood's vector instead of yours. Settings
› Metrics compares For you with the random "All" feed (continue rate, dwell time, skip rate).

## Run it locally

```bash
git clone https://github.com/sanikaa29/pagefall.git
cd pagefall/app && npm install && npx expo start   # press w for the web
```

This runs on a bundled sample of cards. To use your own backend, set up a free Supabase project
([supabase/README.md](supabase/README.md)), fill in `app/.env` and `pipeline/.env` from the
`.example` files, and run the data pipeline ([pipeline/README.md](pipeline/README.md)).

## About me

I'm **Sanika Ajgaonkar**. I built Pagefall from the data pipeline to the app, and I'd love to hear
what you think.

- LinkedIn: [your LinkedIn](https://www.linkedin.com/in/your-profile)
- Portfolio: [your portfolio](https://your-portfolio.example)

## License

The code is [MIT](LICENSE). The book texts are public domain, from
[Project Gutenberg](https://www.gutenberg.org).
