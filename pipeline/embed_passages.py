"""
embed_passages.py: turns every passage into a 384-number "meaning vector".

Uses the open-source gte-small model (thenlper/gte-small, MIT licence) with
sentence-transformers, running locally on this computer (Apple GPU if there is
one, else CPU). Nothing is sent to any AI service, and it costs nothing.

Why gte-small: Supabase Edge Functions have the same model built in
(Supabase.ai, "gte-small"), so a search typed in the app at runtime is turned
into a vector by the same model, and can be compared with these.

Two passages about similar things (a foggy London street, a ghost in the
attic) get vectors that point in similar directions. The recommender, the mood
feed and vibe search all compare vectors with cosine similarity.

Centring: every passage of old prose shares a strong "19th-century novel"
direction, which squeezes all similarities into a narrow band (a search for
"foggy Victorian mystery" scored Jane Austen dialogue 0.84 and Sherlock
Holmes 0.83). So we subtract the average passage vector from every vector
and normalise again: what's left is what makes a passage *different*. The
average is saved next to the vibe-search Edge Function, which centres the
query the same way, and make_moods.py centres the mood vectors.

Steps:
  1. Embed all passages from data/passages.json (mean pooling + normalised
     to length 1, the same settings Supabase.ai uses) and save them to
     data/embeddings.npy + data/embedding_ids.json (gitignored, ~34 MB).
     Already done? It reuses the saved file.
  2. Centre them, save the average to supabase/functions/vibe-search/
     embedding_mean.json (redeploy the function after changing it).
  3. Upload each vector to passages.embedding in Supabase, skipping
     passages that already have one (so it's safe to stop and re-run;
     --force re-uploads all, e.g. after switching to centred vectors).

Run (pipeline venv, see README):
    pipeline/.venv/bin/python pipeline/embed_passages.py            # embed + upload
    pipeline/.venv/bin/python pipeline/embed_passages.py --local    # embed only
    pipeline/.venv/bin/python pipeline/embed_passages.py --force    # re-upload every vector
"""

from __future__ import annotations

import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from upload_to_supabase import ENV_FILE, Supabase, load_env

ROOT = Path(__file__).resolve().parent.parent
PASSAGES_JSON = ROOT / "data" / "passages.json"
VECTORS = ROOT / "data" / "embeddings.npy"
VECTOR_IDS = ROOT / "data" / "embedding_ids.json"
MEAN_FILE = ROOT / "supabase" / "functions" / "vibe-search" / "embedding_mean.json"

MODEL = "thenlper/gte-small"  # 384 dimensions, max 512 tokens (~380 words: our passages fit)
DIMENSIONS = 384
UPLOAD_THREADS = 8  # parallel requests to Supabase


def load_model():
    """Load gte-small (downloaded once from Hugging Face, ~70 MB, then cached)."""
    import torch
    from sentence_transformers import SentenceTransformer

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    return SentenceTransformer(MODEL, device=device)


def embed_texts(model, texts: list[str], batch_size: int = 64) -> np.ndarray:
    """Vectors of length 1 (so cosine similarity = dot product)."""
    return model.encode(texts, batch_size=batch_size, normalize_embeddings=True,
                        show_progress_bar=len(texts) > 100, convert_to_numpy=True).astype(np.float32)


def embed_all() -> tuple[list[str], np.ndarray]:
    passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))
    ids = [p["id"] for p in passages]
    if VECTORS.exists() and VECTOR_IDS.exists() and json.loads(VECTOR_IDS.read_text()) == ids:
        print(f"Reusing {VECTORS.name} ({len(ids):,} vectors)")
        return ids, np.load(VECTORS)

    model = load_model()
    print(f"Embedding {len(ids):,} passages with {MODEL} on {model.device}...")
    start = time.time()
    # Sorting by length makes batches of similar length: much faster.
    order = sorted(range(len(passages)), key=lambda i: len(passages[i]["text"]))
    vectors = np.zeros((len(passages), DIMENSIONS), dtype=np.float32)
    vectors[order] = embed_texts(model, [passages[i]["text"] for i in order])
    print(f"Done in {time.time() - start:.0f} s")
    np.save(VECTORS, vectors)
    VECTOR_IDS.write_text(json.dumps(ids))
    return ids, vectors


def centre(vectors: np.ndarray, mean: np.ndarray) -> np.ndarray:
    """Subtract the average passage vector, then make each vector length 1 again."""
    out = np.atleast_2d(vectors) - mean
    return out / np.linalg.norm(out, axis=1, keepdims=True)


def corpus_mean() -> np.ndarray:
    return np.array(json.loads(MEAN_FILE.read_text()), dtype=np.float32)


def to_pgvector(v: np.ndarray) -> str:
    """pgvector's text format: "[0.012345,-0.067890,...]" (6 decimals is plenty)."""
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"


def missing_ids(db: Supabase, force: bool) -> set[str]:
    """Passages in Supabase that don't have an embedding yet (all of them with force)."""
    missing, offset = set(), 0
    only_empty = "" if force else "&embedding=is.null"
    while True:
        rows = db.request("GET", f"/passages?select=id{only_empty}&order=id&limit=1000&offset={offset}").json()
        missing.update(r["id"] for r in rows)
        if len(rows) < 1000:
            return missing
        offset += 1000


def upload(ids: list[str], vectors: np.ndarray, force: bool) -> None:
    env = load_env(ENV_FILE)
    db = Supabase(env["SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"])
    todo = missing_ids(db, force)
    index = {pid: i for i, pid in enumerate(ids)}
    work = [pid for pid in ids if pid in todo]
    print(f"Uploading {len(work):,} vectors ({len(ids) - len(work):,} already in Supabase)")

    def send(pid: str) -> None:
        db.request("PATCH", f"/passages?id=eq.{pid}", data=json.dumps({"embedding": to_pgvector(vectors[index[pid]])}),
                   headers={"Prefer": "return=minimal"})

    done = 0
    with ThreadPoolExecutor(UPLOAD_THREADS) as pool:
        for _ in pool.map(send, work):
            done += 1
            if done % 500 == 0 or done == len(work):
                print(f"  {done:,}/{len(work):,}", flush=True)


def main() -> None:
    ids, vectors = embed_all()
    mean = vectors.mean(axis=0)
    MEAN_FILE.write_text(json.dumps([round(float(x), 7) for x in mean]))
    print(f"Saved the average vector to {MEAN_FILE.relative_to(ROOT)}")
    if "--local" not in sys.argv:
        upload(ids, centre(vectors, mean), force="--force" in sys.argv)


if __name__ == "__main__":
    main()
