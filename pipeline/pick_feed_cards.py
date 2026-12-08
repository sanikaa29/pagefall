"""
pick_feed_cards.py: picks each book's 30 feed cards from the AI scores.

Reads the LLM results (data/ai/hook_scores.jsonl from score_hooks.py, plus
anything in Supabase's passage_ai), and for every book:
  1. drops passages the model marked as spoilers,
  2. keeps the 30 with the highest hook_score (ties: the old rule's score),
  3. rebuilds each card's card_text so it ENDS on the sentence the model chose
     as the cliffhanger (make_feed_sample.card_window(end_at=...) picks where
     it starts, with the same small-phone rules as before),
  4. tops up with the old rule's picks if a book has fewer than 30 scored.

Writes data/feed_cards.json (committed: upload_to_supabase.py and
make_feed_sample.py use it), then updates Supabase: the chosen passages get
card_text, hook_score, setup and moods; cards that are no longer picked are
cleared (card_text = null).

Run:
    pipeline/.venv/bin/python pipeline/pick_feed_cards.py
    pipeline/.venv/bin/python pipeline/pick_feed_cards.py --local   # just write the file
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from make_feed_sample import ai_card_window, card_se_words, card_window, hook_score, pick_for_book, sentence_units
from score_hooks import load_results
from upload_to_supabase import ENV_FILE, Supabase, load_env

ROOT = Path(__file__).resolve().parent.parent
PASSAGES_JSON = ROOT / "data" / "passages.json"
OUTPUT = ROOT / "data" / "feed_cards.json"

CARDS_PER_BOOK = 30


def cloud_results(db: Supabase | None) -> dict[str, dict]:
    if db is None:
        return {}
    rows, offset = [], 0
    while True:
        page = db.request("GET", f"/passage_ai?select=*&order=passage_id&limit=1000&offset={offset}").json()
        rows += page
        if len(page) < 1000:
            return {r["passage_id"]: r for r in rows}
        offset += 1000


def ending_index(text: str, result: dict) -> int | None:
    """Which sentence the model chose, found by its text (robust to re-splitting)."""
    _, units = sentence_units(text)
    sentences = [s for _, s in units]
    if result.get("cliffhanger") in sentences:
        return sentences.index(result["cliffhanger"])
    return result.get("cliffhanger_index")


def pick(passages: list[dict], results: dict[str, dict]) -> dict[str, dict]:
    by_book: dict[int, list[dict]] = defaultdict(list)
    for p in passages:
        by_book[p["book_id"]].append(p)

    by_id = {p["id"]: p for p in passages}
    cards: dict[str, dict] = {}
    stats = {"ai": 0, "rule": 0, "spoilers": 0}
    for gid, mine in sorted(by_book.items()):
        mine.sort(key=lambda p: p["position"])
        scored = [p for p in mine if p["id"] in results]
        stats["spoilers"] += sum(results[p["id"]]["spoiler"] for p in scored)
        good = [p for p in scored if not results[p["id"]]["spoiler"]]
        good.sort(key=lambda p: (-results[p["id"]]["hook_score"], -hook_score(p["text"])))
        chosen = good[:CARDS_PER_BOOK]

        for p in chosen:
            r = results[p["id"]]
            cards[p["id"]] = {
                # Ends on the AI's cliffhanger (unless that can't fit a small phone).
                "card_text": ai_card_window(p["text"], p["position"], ending_index(p["text"], r)),
                "hook_score": r["hook_score"],
                "setup": r["setup"],
                "moods": r["moods"],
            }
        stats["ai"] += len(chosen)

        # Not enough scored yet (e.g. a partial run): the old rule fills the gap.
        if len(chosen) < CARDS_PER_BOOK:
            _, rule_ids = pick_for_book(mine, CARDS_PER_BOOK)
            spoilers = {p["id"] for p in scored if results[p["id"]]["spoiler"]}
            for p in mine:
                if len(chosen) >= CARDS_PER_BOOK:
                    break
                if p["id"] in rule_ids and p["id"] not in cards and p["id"] not in spoilers:
                    cards[p["id"]] = {"card_text": card_window(p["text"], p["position"] == 0),
                                      "hook_score": None, "setup": None, "moods": []}
                    chosen.append(p)
                    stats["rule"] += 1
    on_ai_end = sum(1 for pid, c in cards.items() if pid in results and c["card_text"].endswith(results[pid]["cliffhanger"]))
    small = sorted(card_se_words(c["card_text"], by_id[pid]["text"], by_id[pid]["position"]) for pid, c in cards.items())
    print(f"{on_ai_end}/{stats['ai']} AI cards end on the AI's cliffhanger; iPhone SE: lowest {small[0]} words, "
          f"{sum(w >= 90 for w in small)}/{len(small)} cards at 90+")
    print(f"{len(cards)} cards: {stats['ai']} picked by AI score, {stats['rule']} by the old rule "
          f"({stats['spoilers']} spoilers dropped)")
    return cards


def push(db: Supabase, cards: dict[str, dict]) -> None:
    current, offset = set(), 0
    while True:
        page = db.request("GET", f"/passages?select=id&card_text=not.is.null&order=id&limit=1000&offset={offset}").json()
        current.update(r["id"] for r in page)
        if len(page) < 1000:
            break
        offset += 1000
    clear = sorted(current - set(cards))
    print(f"Updating {len(cards)} cards, clearing {len(clear)} that are no longer picked...")

    def patch(item: tuple[str, dict]) -> None:
        pid, values = item
        db.request("PATCH", f"/passages?id=eq.{pid}", data=json.dumps(values), headers={"Prefer": "return=minimal"})

    empty = {"card_text": None, "hook_score": None, "setup": None, "moods": []}
    work = list(cards.items()) + [(pid, empty) for pid in clear]
    with ThreadPoolExecutor(8) as pool:
        for n, _ in enumerate(pool.map(patch, work), 1):
            if n % 250 == 0 or n == len(work):
                print(f"  {n}/{len(work)}", flush=True)


def main() -> None:
    db = None
    if "--local" not in sys.argv:
        env = load_env(ENV_FILE)
        db = Supabase(env["SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"])
    results = {**cloud_results(db), **load_results()}
    print(f"{len(results)} AI-scored passages")
    passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))
    cards = pick(passages, results)
    OUTPUT.write_text(json.dumps(dict(sorted(cards.items())), ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(ROOT)}")
    if db:
        push(db, cards)


if __name__ == "__main__":
    main()
