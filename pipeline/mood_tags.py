"""
Turn the LLM's 0-9 mood ratings into tags, relative to each mood.

A passage gets a mood if it is in the top 18% of scored passages for it (ties
broken by hook_score) and rated at least 3/9; at most 3 moods. A fixed cut-off
put "thrilling" on 99% of cards and "cozy" on 2%.
"""

from __future__ import annotations

TOP_SHARE = 0.18  # share of scored passages that can carry each mood
MIN_RATING = 3.0  # and the rating it needs, out of 9
MAX_TAGS = 3


def relative_moods(results: dict[str, dict]) -> dict[str, list[str]]:
    """passage_id -> its moods, strongest first (by how far up that mood's ranking it is)."""
    rated = [r for r in results.values() if r.get("mood_ratings")]
    if not rated:
        return {}
    moods = list(rated[0]["mood_ratings"])
    cut = int(len(rated) * TOP_SHARE)
    place: dict[str, dict[str, int]] = {}  # passage -> mood -> rank within that mood (0 = top)
    for m in moods:
        ranking = sorted(rated, key=lambda r: (-r["mood_ratings"][m], -r["hook_score"]))
        for rank, r in enumerate(ranking[:cut]):
            if r["mood_ratings"][m] >= MIN_RATING:
                place.setdefault(r["passage_id"], {})[m] = rank
    return {pid: sorted(ranks, key=ranks.get)[:MAX_TAGS] for pid, ranks in place.items()}
