"""
Embed every passage with gte-small (384-d, run locally) and upload the vectors.

Vectors are mean-centred: all old prose shares one direction, which squeezed
similarities into a narrow band. The mean is saved next to the vibe-search Edge
Function so queries are centred the same way (redeploy it after a change).
Vectors are cached in data/embeddings.npy; uploads skip passages that have one.

    pipeline/.venv/bin/python pipeline/embed_passages.py            # embed + upload
    pipeline/.venv/bin/python pipeline/embed_passages.py --local    # embed only
    pipeline/.venv/bin/python pipeline/embed_passages.py --force    # re-upload all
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
