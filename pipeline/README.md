# Pipeline

Python scripts that turn Project Gutenberg books into Pagefall's feed. Run them from the repo root,
in this order. Each script's docstring has its options.

| # | Script | What it does |
|---|---|---|
| 1 | `fetch_books.py` | Downloads ~50 public-domain books (7 per genre) → `data/raw/`, `data/books.json` |
| 2 | `make_passages.py` | Splits each book into ~250-word passages → `data/passages.json` |
| 3 | `upload_to_supabase.py` | Upserts books and passages into Supabase |
| 4 | `embed_passages.py` | gte-small vectors for every passage (mean-centred) → `passages.embedding` |
| 5 | `score_hooks.py` | Qwen3 8B (Ollama) rates ~80 candidates per book → `data/ai/hook_scores.jsonl` |
| 6 | `pick_feed_cards.py` | Picks 30 cards per book, cliffhanger endings, moods → `data/feed_cards.json` + Supabase |
| 7 | `fix_setups.py` | Rewrites and fact-checks each card's setup line → `data/ai/setups.jsonl` |
| 8 | `pick_feed_cards.py` | Again, to use the checked setup lines |
| 9 | `make_moods.py` | One vector per mood → `moods` table |
| 10 | `make_feed_sample.py` | The offline sample bundled in the app → `app/assets/feed_sample.json` |
| – | `make_book_meta.py` | First-published year and word count per book → `app/assets/book_meta.json` |

Helper modules: `mood_tags.py` (relative mood tags) and `setup_names.py` (the name check that hides
setup lines mentioning someone not in the card).

## Setup

```bash
python3 -m venv pipeline/.venv
pipeline/.venv/bin/pip install -r pipeline/requirements-ai.txt   # includes requirements.txt
cp pipeline/.env.example pipeline/.env                            # Supabase URL + secret key
ollama pull qwen3:8b                                              # for steps 5 and 7
```

Steps 1–3 only need `requirements.txt` (requests). Steps 5 and 7 take hours and can be stopped and
resumed; their results are committed in `data/ai/`, so you can skip them.
