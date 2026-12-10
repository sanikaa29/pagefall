<p align="center"><img src="app/assets/icon.png" width="96" alt="Pagefall icon"></p>

<h1 align="center">Pagefall</h1>

<p align="center"><b>Scroll stories like Reels: swipe through passages from classic books, and when one hooks you, keep reading the whole book.</b></p>

<p align="center"><a href="https://sanikaa29.github.io/pagefall/"><b>Open the live app →</b></a></p>

Every swipe shows a 100–160-word passage from a different public-domain book, cut to end on a
cliffhanger. Tap **Continue reading** and the full book opens at that exact spot, in a reader that
feels like a real book (scroll, single page or two-page spread). The more you read, the better the
**For you** feed gets: a taste vector learns from how long you stay, what you skip, save, heart and
continue. You can also pick a mood ("cozy", "dark", "mind-bending") or search by vibe ("a foggy
Victorian mystery").

49 books, 22,223 passages and 1,470 hand-picked-by-AI feed cards, all from
[Project Gutenberg](https://www.gutenberg.org). Everything in the stack is free: open models run
locally, the backend is Supabase's free tier and the site is GitHub Pages.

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

1. **Embeddings.** Every passage gets a 384-d vector from gte-small, run locally. Vectors are
   mean-centred, because old prose all points the same way and similarities were squeezed together.
2. **Hook scores.** Qwen3 8B rates each candidate passage 0–9 for tension, curiosity, clarity and
   prose. The score is the expected value from the model's token probabilities, which avoids
   "everything is a 7". The top 30 per book become feed cards, each ending on a cliffhanger.
3. **Setup lines.** Each card's one-line context is written from the card text only. A second LLM
   call checks it, and a name check hides any line that mentions someone not in the card.
4. **Recommender.** Your taste vector starts from the genres you pick and moves with every read,
   skip, save, heart and continue. `match_feed` ranks cards by 0.7 × similarity + 0.3 × hook score,
   with ~15% exploration and no repeats.

## Run it locally

```bash
git clone https://github.com/sanikaa29/pagefall.git
cd pagefall/app && npm install && npx expo start   # press w for the web
```

This runs on a bundled sample of cards. To use your own backend, run `supabase/migrations/` in a
free Supabase project, fill in `app/.env` and `pipeline/.env` from the `.example` files, then run
the scripts in `pipeline/`.
