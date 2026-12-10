"""
make_moods.py: one vector per mood, for the mood picker.

Each mood (Cozy, Dark, Thrilling...) gets a short description written to
sound like the passages we want. We embed it with gte-small, the same model as
the passages, so "a mood" becomes a point in the same space and match_feed can
rank cards by how close they are to it.

A description alone is a rough guide (it's written like a summary, not like
19th-century prose), so once the LLM has tagged passages with moods
(score_hooks.py), the vector is blended: 40% the description, 60% the average
of the passages tagged with that mood. Re-run after scoring to refresh them.
Like the passages, everything is centred (the average passage vector
subtracted, see embed_passages.py) so moods live in the same space.

Writes the moods table in Supabase.

Run:
    pipeline/.venv/bin/python pipeline/make_moods.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from embed_passages import VECTOR_IDS, VECTORS, centre, corpus_mean, embed_texts, load_model, to_pgvector
from mood_tags import relative_moods
from upload_to_supabase import ENV_FILE, Supabase, load_env

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "data" / "ai" / "hook_scores.jsonl"

DESCRIPTION_WEIGHT = 0.4

# id, label, description (written in the style of the books themselves).
MOODS = [
    ("cozy", "Cozy",
     "A warm and comfortable scene by the fireside: tea, kind friends, gentle conversation, a snug home, "
     "small pleasures and quiet contentment on a winter evening."),
    ("dark", "Dark",
     "A gloomy, sinister scene: dread, death, madness and cruelty, shadows in a ruined house, "
     "a terrible secret, despair and the horror of the night."),
    ("thrilling", "Thrilling",
     "A breathless moment of danger: a chase, a struggle, a scream, footsteps behind, a pistol drawn, "
     "every second counts and no one knows who will survive."),
    ("romantic", "Romantic",
     "Two hearts drawn together: a longing glance, a confession of love, a dance, a proposal, "
     "jealousy and tenderness, the hope and agony of being in love."),
    ("adventurous", "Adventurous",
     "A bold journey into the unknown: sailing stormy seas, exploring wild lands and jungles, "
     "treasure, shipwreck and daring escapes far from home."),
    ("mind-bending", "Mind-bending",
     "A strange and wondrous idea: travelling through time, impossible machines, other worlds, "
     "dreams that bend reality, riddles and logic turned upside down."),
    ("funny", "Funny",
     "A comic, witty scene: absurd characters, clever banter, ridiculous misunderstandings, "
     "sharp satire and laughter at human folly."),
]


def tagged_centroids() -> dict[str, np.ndarray]:
    """Average vector of the passages tagged with each mood (relative tags from the LLM ratings)."""
    if not (RESULTS.exists() and VECTORS.exists()):
        return {}
    ids = json.loads(VECTOR_IDS.read_text())
    vectors = np.load(VECTORS)
    index = {pid: i for i, pid in enumerate(ids)}
    rows = [json.loads(line) for line in RESULTS.read_text(encoding="utf-8").splitlines() if line.strip()]
    tags = relative_moods({r["passage_id"]: r for r in rows})  # top 18% per mood, see mood_tags.py
    out = {}
    for mood_id, _, _ in MOODS:
        members = [index[pid] for pid, moods in tags.items() if mood_id in moods and pid in index]
        if len(members) >= 10:  # too few tagged passages would be noise
            out[mood_id] = centre(vectors[members], corpus_mean()).mean(axis=0)
            print(f"  {mood_id:<13} {len(members):>4} tagged passages")
    return out


def main() -> None:
    model = load_model()
    descriptions = centre(embed_texts(model, [d for _, _, d in MOODS]), corpus_mean())
    centroids = tagged_centroids()

    rows = []
    for k, (mood_id, label, description) in enumerate(MOODS):
        v = descriptions[k]
        if mood_id in centroids:
            c = centroids[mood_id] / np.linalg.norm(centroids[mood_id])
            v = DESCRIPTION_WEIGHT * v + (1 - DESCRIPTION_WEIGHT) * c
        v = v / np.linalg.norm(v)
        rows.append({"id": mood_id, "label": label, "sort": k, "description": description, "embedding": to_pgvector(v)})

    env = load_env(ENV_FILE)
    Supabase(env["SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"]).upsert("moods", rows, on_conflict="id")
    blended = "blended with tagged passages" if centroids else "from descriptions only (no LLM tags yet)"
    print(f"Saved {len(rows)} moods, {blended}.")


if __name__ == "__main__":
    main()
