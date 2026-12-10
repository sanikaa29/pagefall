"""
mood_tags.py: turns the LLM's raw 0-9 mood ratings into mood tags.

score_hooks.py saves, for every scored passage, a 0-9 rating per mood
("mood_ratings"). Its first tagging rule (rating > 4.5) didn't work: the model
rates almost every hook as thrilling (median 7.8), so "thrilling" ended up on
99% of feed cards, and cozy ratings are so low it was on 2.

So tags are RELATIVE to each mood's own spread: a passage gets a mood if it's
in the top 18% of all scored passages for that mood (ties, e.g. the many
thrilling 9s, broken by hook_score) AND its rating is at least 3 out of 9, so a
mood the model rarely sees (cozy) isn't handed to passages rated 1. A passage
keeps at most 3 moods and may have none. No rescoring needed: re-run
pick_feed_cards.py and make_moods.py, which both use this.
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
