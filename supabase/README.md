# Supabase

The database schema and the search function. Run the migrations in order in the Supabase SQL
Editor (free plan).

| Migration | What it adds |
|---|---|
| `20261207120000_initial_schema.sql` | `books`, `passages`, `library_items`, `reading_events`, `user_profile`, with Row Level Security (anyone reads the catalogue; users see only their own rows) |
| `20261207130000_service_role_grants.sql` | Table access for the pipeline's `service_role` key |
| `20261208120000_ai_layer.sql` | pgvector embeddings + HNSW index, moods, taste vector and its trigger, `match_feed`, `search_passages`, `my_taste`, `feed_metrics` |
| `20261209120000_reader_modes.sql` | Reader mode and per-book reading positions on `user_profile` |
| `20261210120000_seed_taste.sql` | `seed_taste`: starts a new reader's taste vector from the genres picked on first run |

## Edge Function

`functions/vibe-search/` embeds a search query with Supabase's built-in gte-small model and returns
the closest passages. `embedding_mean.json` is written by `pipeline/embed_passages.py`.

```bash
npx supabase login
npx supabase functions deploy vibe-search --remote=<project-ref> --yes
```

`config.toml` turns off JWT verification for the function; it checks the caller's session itself.
