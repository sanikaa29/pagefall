"""
make_feed_sample.py: builds the small dataset the Expo app bundles.

The full data/passages.json (~22,000 passages, ~38 MB) is too big to ship
inside a phone app. This script picks about 40 passages per book (~2,000
total, under 4 MB) and writes app/assets/feed_sample.json.

How passages are picked, per book:
  1. Ignore the last 15% of the book, so the feed never gives away endings.
  2. Split the rest into HOOKS_PER_BOOK equal segments, so picks are spread
     through the whole book instead of clumping in one exciting chapter.
  3. In each segment, pick the passage with the best "hook score" (below).
     The book's opening passage always counts as a hook: famous first lines
     are some of the best hooks there are.
  4. Store each hook plus the CONTINUATION passages right after it, so the
     app's reader can show what happens next.

Only hooks appear as cards in the feed; continuations are for the reader.

The hook score is a deliberately simple heuristic. In Step 5 it will be
replaced by an LLM-generated hook score.

Run (after make_passages.py):
    python pipeline/make_feed_sample.py
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PASSAGES_JSON = ROOT / "data" / "passages.json"
BOOKS_JSON = ROOT / "data" / "books.json"
OUTPUT = ROOT / "app" / "assets" / "feed_sample.json"

HOOKS_PER_BOOK = 13   # feed cards per book
CONTINUATION = 2      # passages stored after each hook, for the reader
SPOILER_ZONE = 0.15   # skip the last 15% of each book
MAX_BYTES = 4_000_000

QUOTES = "\"“‘'"


def sentences(text: str) -> list[str]:
    """Rough sentence split on . ! ? followed by a space."""
    return [s for s in re.split(r"(?<=[.!?])[\"”’]?\s+", text) if s.strip()]


def hook_score(text: str) -> float:
    """How likely a passage is to grab a reader who knows nothing about the book.

    Three signals, each worth up to about 1 point:
      - Dialogue: people talking is livelier than narration. We reward
        passages where some paragraphs are speech, but not ones that are only
        speech (pure back-and-forth is confusing without context).
      - Tension: questions and exclamations suggest conflict, surprise or
        mystery. Up to 4 of them count.
      - Pace: short sentences read faster. Average sentence length under
        ~18 words scores well; long descriptive sentences (35+) score zero.
    """
    paragraphs = [p for p in text.split("\n\n") if p.strip()]
    speech = sum(p.lstrip()[0] in QUOTES for p in paragraphs) / len(paragraphs)
    # Peaks at 1.0 when 30-70% of paragraphs are speech.
    dialogue = 1.0 if 0.3 <= speech <= 0.7 else (0.6 if speech > 0 else 0.0)

    tension = min(text.count("?") + text.count("!"), 4) / 4

    words_per_sentence = len(text.split()) / max(len(sentences(text)), 1)
    pace = max(0.0, min(1.0, (35 - words_per_sentence) / 17))

    return round(dialogue + tension + pace, 3)


def pick_for_book(passages: list[dict]) -> tuple[list[dict], set[str]]:
    """Return (all passages to store for this book, ids of the hook passages)."""
    passages = sorted(passages, key=lambda p: p["position"])
    usable = passages[: int(len(passages) * (1 - SPOILER_ZONE))]
    # Leave room after each hook for its continuation.
    candidates = usable[: len(usable) - CONTINUATION]
    if not candidates:
        return [], set()

    segment = len(candidates) / HOOKS_PER_BOOK
    hooks = []
    for i in range(HOOKS_PER_BOOK):
        chunk = candidates[int(i * segment): int((i + 1) * segment)]
        if not chunk:
            continue
        # The opening passage gets a bonus so it's always picked in segment 0.
        best = max(chunk, key=lambda p: hook_score(p["text"]) + (10 if p["position"] == 0 else 0))
        hooks.append(best)

    keep: dict[int, dict] = {}
    for hook in hooks:
        for p in passages[hook["position"]: hook["position"] + 1 + CONTINUATION]:
            keep[p["position"]] = p
    return [keep[k] for k in sorted(keep)], {h["id"] for h in hooks}


def main() -> None:
    all_passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))
    books = json.loads(BOOKS_JSON.read_text(encoding="utf-8"))

    by_book: dict[int, list[dict]] = defaultdict(list)
    for p in all_passages:
        by_book[p["book_id"]].append(p)

    out_books = {}
    out_passages = []
    for book in books:
        stored, hook_ids = pick_for_book(by_book[book["book_id"]])
        if not stored:
            continue
        # Book details are stored once per book, not on every passage, to save space.
        out_books[book["book_id"]] = {
            "title": re.split(r";|:\s|\s\$b", book["title"])[0].strip(),  # drop subtitles
            "author": book["author"],
            "genre": book["genre"],
            "url": book["gutenberg_url"],
        }
        for p in stored:
            out_passages.append({
                "id": p["id"],
                "book_id": p["book_id"],
                "position": p["position"],
                "chapter_hint": p["chapter_hint"],
                "word_count": p["word_count"],
                "hook": p["id"] in hook_ids,  # True = show as a feed card
                "hook_score": hook_score(p["text"]),
                "text": p["text"],
            })

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps({"books": out_books, "passages": out_passages}, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_text(data, encoding="utf-8")

    size = len(data.encode("utf-8"))
    hooks = sum(p["hook"] for p in out_passages)
    print(f"{len(out_books)} books, {len(out_passages)} passages ({hooks} feed cards), {size / 1e6:.2f} MB")
    if size > MAX_BYTES:
        raise SystemExit(f"Too big: {size:,} bytes (limit {MAX_BYTES:,}). Lower HOOKS_PER_BOOK.")


if __name__ == "__main__":
    main()
