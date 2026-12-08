"""
score_hooks.py: a local AI reads each feed-card candidate and scores it.

Runs a small open model through Ollama (https://ollama.com), on this computer,
free. For each candidate passage the model returns JSON:
    hook_score   0-10: how much a reader who knows nothing about the book
                 wants to read on (a weighted average of four ratings:
                 tension, curiosity, standalone, prose; see SCHEMA)
    spoiler      does it give away a twist, a death, a mystery's solution?
    setup        one spoiler-free line shown above the card ("who / where /
                 what's at stake")
    moods        1-3 of: cozy, dark, thrilling, romantic, adventurous,
                 mind-bending, funny (each rated 0-9; the strong ones are tags)
    cliffhanger  the number of the sentence the card should end on
    reason       a few words on why (for us, to sanity-check the scores)

Candidates per book (~80): the 30 feed cards picked by the old rule
(make_feed_sample.pick_for_book), plus the next 50 best passages by the same
rule's hook_score, all outside the last 15% of the book. The current cards go
first, round-robin over the books, so a short run already covers every book.

Resumable: every result is appended to data/ai/hook_scores.jsonl at once, and
copied to Supabase (table passage_ai) every few passages. On restart,
passages already in either place are skipped. If Supabase can't be reached
(offline, or the Step 5 migration isn't run yet), it keeps going locally;
run with --sync later to copy everything up.

Run (leave it overnight; `caffeinate -i` keeps the Mac awake):
    ollama pull qwen3:8b
    caffeinate -i pipeline/.venv/bin/python pipeline/score_hooks.py
    pipeline/.venv/bin/python pipeline/score_hooks.py --limit 20   # just try 20
    pipeline/.venv/bin/python pipeline/score_hooks.py --sync       # only copy results to Supabase
Then: pipeline/pick_feed_cards.py picks the final cards.
"""

from __future__ import annotations

import argparse
import json
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import requests

from make_feed_sample import SPOILER_ZONE, CONTINUATION, ending_choices, hook_score, pick_for_book, sentence_units
from upload_to_supabase import ENV_FILE, Supabase, clean_title, load_env

ROOT = Path(__file__).resolve().parent.parent
PASSAGES_JSON = ROOT / "data" / "passages.json"
BOOKS_JSON = ROOT / "data" / "books.json"
RESULTS = ROOT / "data" / "ai" / "hook_scores.jsonl"

MODEL = "qwen3:8b"     # Apache-2.0, ~5 GB; runs well on a 16 GB Mac
OLLAMA = "http://localhost:11434/api/chat"
CURRENT_CARDS = 30     # feed cards per book today (upload_to_supabase.HOOKS_PER_BOOK)
EXTRA_CANDIDATES = 50  # more candidates per book, by the old rule's score
SYNC_EVERY = 10        # results per Supabase upload

MOODS = ["cozy", "dark", "thrilling", "romantic", "adventurous", "mind-bending", "funny"]

# What we ask for. Ollama forces the reply to match this JSON schema, so it
# always parses.
#
# Scores: asked for one overall score, small models give almost everything a
# 7 or 8, which is useless for ranking. So:
#   1. four separate ratings (an easier question each), and one per mood;
#   2. each rating is one digit, 0-9, and instead of taking the digit the
#      model wrote, we read its probabilities for every digit (Ollama's
#      logprobs) and take the expected value. "60% a 6, 40% a 7" becomes 6.4:
#      smooth scores that rank well.
# hook_score = (0.3 tension + 0.3 curiosity + 0.2 standalone + 0.2 prose),
# rescaled from 0-9 to 0-10.
RATINGS = {"tension": 0.3, "curiosity": 0.3, "standalone": 0.2, "prose": 0.2}
MOOD_FIELDS = {m: m.replace("-", "_") for m in MOODS}  # JSON keys can't have "-" nicely
MOOD_THRESHOLD = 4.5  # a mood rated above this (0-9) is a tag; the best one always is

digit = {"type": "integer", "minimum": 0, "maximum": 9}
SCHEMA = {
    "type": "object",
    "properties": {
        "setup": {"type": "string"},
        "cliffhanger": {"type": "integer"},
        "spoiler": {"type": "boolean"},
        "reason": {"type": "string"},
        **{k: digit for k in RATINGS},
        **{k: digit for k in MOOD_FIELDS.values()},
    },
    "required": ["setup", "cliffhanger", "spoiler", "reason", *RATINGS, *MOOD_FIELDS.values()],
}

SYSTEM = """You are a demanding fiction editor picking excerpts from classic books for a reading app.
Readers swipe through short excerpts (about 120 words) like social media reels, knowing nothing
about the book. Most passages of any book are NOT good excerpts; your job is to find the few that are.

Reply with JSON:
- setup: ONE short sentence (max 18 words) shown above the excerpt, giving just enough context to
  follow it: who, where, what is at stake. Use only what this passage (or the book's opening)
  makes clear. Never reveal anything that happens later. Don't start with "In this passage" or
  "This excerpt"; write it like a teaser, in the present tense.
- cliffhanger: the number of the sentence (only from the allowed endings) that makes the most
  gripping last line for the card: an open question, a moment of danger, a surprise, a striking line.
- spoiler: true only if the passage gives away a major twist, a mystery's solution, a main
  character's death or the book's ending.
- reason: at most 14 words: its biggest weakness as an excerpt, then its biggest strength.
- ratings, each a single digit 0 to 9. Use the whole scale; a typical passage is 3 to 5.
    tension: conflict, danger, suspense or emotional stakes (0 = none, 9 = a life hangs on it).
    curiosity: does it raise a question you need answered? (0 = none, 9 = burning mystery).
    standalone: does it make sense and grip with no context? (0 = baffling, 9 = perfectly clear).
    prose: vivid, witty or striking writing (0 = flat, dated filler, 9 = unforgettable lines).
- moods, each a single digit 0 to 9 for how strongly the passage has it (most are 0 to 2 for
  most passages; only one or two moods are ever high):
    cozy: warm, safe, gentle, homely comfort.   dark: death, dread, cruelty, despair, horror.
    thrilling: danger or suspense happening right now.   romantic: love, attraction, courtship.
    adventurous: journeys, exploration, the sea, wild or far-off places.
    mind_bending: strange science, the impossible, time, other worlds, puzzles of the mind.
    funny: humour, wit, satire, absurd or comic scenes."""


def expected_digits(logprobs: list[dict], fields: list[str]) -> dict[str, float]:
    """Each field's expected value, from the probabilities of the digit the model wrote.

    We rebuild the reply token by token; the token right after `"field":` (and
    any space) is the digit, and its top_logprobs hold the alternatives.
    """
    import math

    out, text = {}, ""
    for token in logprobs:
        stripped = text.rstrip()
        for f in fields:
            if f not in out and stripped.endswith(f'"{f}":') and token["token"].strip().isdigit():
                options = [(int(t["token"].strip()), math.exp(t["logprob"]))
                           for t in token.get("top_logprobs", []) if t["token"].strip().isdigit()
                           and len(t["token"].strip()) == 1]
                total = sum(p for _, p in options)
                if total > 0:
                    out[f] = sum(d * p for d, p in options) / total
        text += token["token"]
    return out


def candidates() -> list[dict]:
    """Every candidate passage, current cards first, round-robin over books."""
    passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))
    books = {b["book_id"]: b for b in json.loads(BOOKS_JSON.read_text(encoding="utf-8"))}
    by_book: dict[int, list[dict]] = defaultdict(list)
    for p in passages:
        by_book[p["book_id"]].append(p)

    first, second = [], []  # lists of per-book lists
    for gid, mine in by_book.items():
        mine.sort(key=lambda p: p["position"])
        _, card_ids = pick_for_book(mine, CURRENT_CARDS)
        usable = mine[: int(len(mine) * (1 - SPOILER_ZONE))][:-CONTINUATION]
        extra = sorted((p for p in usable if p["id"] not in card_ids), key=lambda p: -hook_score(p["text"]))
        book = books[gid]
        for p in mine:
            p["book"] = {"title": clean_title(book["title"]), "author": book["author"], "genre": book["genre"]}
            p["share"] = p["position"] / len(mine)
        first.append([p for p in mine if p["id"] in card_ids])
        second.append(extra[:EXTRA_CANDIDATES])

    def round_robin(lists: list[list[dict]]) -> list[dict]:
        out = []
        for i in range(max(map(len, lists), default=0)):
            out += [lst[i] for lst in lists if i < len(lst)]
        return out

    return round_robin(first) + round_robin(second)


def prompt(p: dict) -> tuple[str, list[str], list[int]]:
    """The user message: book details and the passage with numbered sentences."""
    _, units = sentence_units(p["text"])
    sentences = [s for _, s in units]
    opening = p["position"] == 0
    endings = ending_choices(p["text"], opening) or [len(sentences) - 1]
    numbered, prev = [], None
    for i, (para, s) in enumerate(units):
        if prev is not None and para != prev:
            numbered.append("")  # keep paragraph breaks
        numbered.append(f"[{i + 1}] {s}")
        prev = para
    b = p["book"]
    text = (
        f"Book: {b['title']} by {b['author']} ({b['genre']}). This passage is {p['share']:.0%} of the way in"
        f"{' (the very beginning)' if opening else ''}.\n\n"
        + "\n".join(numbered)
        + f"\n\nAllowed endings for the card: sentences {', '.join(str(e + 1) for e in endings)}."
    )
    return text, sentences, endings


def ask(p: dict) -> dict:
    text, sentences, endings = prompt(p)
    response = requests.post(OLLAMA, timeout=600, json={
        "model": MODEL,
        "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}],
        "format": SCHEMA,
        "stream": False,
        "think": False,  # qwen3 can "think" first; we don't need it (much faster)
        "logprobs": True,
        "top_logprobs": 10,  # enough to see every likely digit
        "keep_alive": "30m",
        "options": {"temperature": 0, "num_ctx": 4096},
    })
    response.raise_for_status()
    body = response.json()
    answer = json.loads(body["message"]["content"])
    fields = [*RATINGS, *MOOD_FIELDS.values()]
    # Expected values where we have probabilities; the written digit otherwise.
    value = {f: float(answer[f]) for f in fields} | expected_digits(body.get("logprobs") or [], fields)

    # Keep the ending to one we can build a card on.
    chosen = answer["cliffhanger"] - 1
    if chosen not in endings:
        chosen = min(endings, key=lambda e: abs(e - chosen))
    mood_values = {m: value[f] for m, f in MOOD_FIELDS.items()}
    ranked = sorted(MOODS, key=lambda m: -mood_values[m])
    moods = [m for m in ranked[:3] if mood_values[m] > MOOD_THRESHOLD] or ranked[:1]
    return {
        "passage_id": p["id"],
        "model": MODEL,
        "hook_score": round(sum(w * value[k] for k, w in RATINGS.items()) * 10 / 9, 2),
        "spoiler": bool(answer["spoiler"]),
        "setup": answer["setup"].strip(),
        "moods": moods,
        "cliffhanger": sentences[chosen],
        "cliffhanger_index": chosen,
        "reason": answer["reason"].strip(),
        "ratings": {k: round(value[k], 2) for k in RATINGS},
        "mood_ratings": {m: round(v, 2) for m, v in mood_values.items()},
        "scored_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def load_results() -> dict[str, dict]:
    if not RESULTS.exists():
        return {}
    rows = [json.loads(line) for line in RESULTS.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {r["passage_id"]: r for r in rows}


class Cloud:
    """Copies results to Supabase's passage_ai table; quietly off if unreachable."""

    COLUMNS = ["passage_id", "model", "hook_score", "spoiler", "setup", "moods", "cliffhanger", "reason", "scored_at"]

    def __init__(self) -> None:
        self.db, self.pending = None, []
        try:
            env = load_env(ENV_FILE)
            self.db = Supabase(env["SUPABASE_URL"], env["SUPABASE_SERVICE_ROLE_KEY"])
            self.done = self.scored_ids()
        except (SystemExit, requests.RequestException, KeyError) as error:
            print(f"Supabase not available ({str(error)[:120]}); saving locally only.")
            self.db, self.done = None, set()

    def scored_ids(self) -> set[str]:
        ids, offset = set(), 0
        while True:
            rows = self.db.request("GET", f"/passage_ai?select=passage_id&order=passage_id&limit=1000&offset={offset}").json()
            ids.update(r["passage_id"] for r in rows)
            if len(rows) < 1000:
                return ids
            offset += 1000

    def add(self, row: dict, force: bool = False) -> None:
        if self.db is None:
            return
        if row:
            self.pending.append({k: row[k] for k in self.COLUMNS})
        if self.pending and (force or len(self.pending) >= SYNC_EVERY):
            try:
                self.db.upsert("passage_ai", self.pending, on_conflict="passage_id")
                self.pending = []
            except (SystemExit, requests.RequestException) as error:
                print(f"  (Supabase upload failed, will retry: {str(error)[:100]})")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="score at most this many passages")
    parser.add_argument("--sync", action="store_true", help="only copy local results to Supabase")
    args = parser.parse_args()

    local = load_results()
    cloud = Cloud()

    if args.sync:
        if cloud.db is None:
            raise SystemExit("Supabase isn't reachable.")
        missing = [r for pid, r in local.items() if pid not in cloud.done]
        for i in range(0, len(missing), 200):
            cloud.pending = [{k: r[k] for k in Cloud.COLUMNS} for r in missing[i: i + 200]]
            cloud.add({}, force=True)
        print(f"Copied {len(missing)} results to Supabase ({len(local)} scored in total).")
        return

    # Results Supabase has but this computer doesn't (e.g. scored elsewhere) still count as done.
    todo = [p for p in candidates() if p["id"] not in local and p["id"] not in cloud.done]
    total = len(todo) if not args.limit else min(args.limit, len(todo))
    print(f"{len(local)} already scored; {total} to go with {MODEL}.")
    RESULTS.parent.mkdir(parents=True, exist_ok=True)

    started = time.time()
    with RESULTS.open("a", encoding="utf-8") as out:
        for n, p in enumerate(todo[:total], 1):
            t = time.time()
            try:
                row = ask(p)
            except (requests.RequestException, json.JSONDecodeError, KeyError) as error:
                print(f"[{n}/{total}] {p['id']} failed ({str(error)[:80]}); skipping for now")
                time.sleep(5)
                continue
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            out.flush()
            cloud.add(row)
            per = (time.time() - started) / n
            eta = per * (total - n)
            print(f"[{n}/{total}] {p['id']:<11} {p['book']['title'][:28]:<28} hook {row['hook_score']:>4}"
                  f"{' SPOILER' if row['spoiler'] else ''}  {time.time() - t:4.1f} s  "
                  f"ETA {int(eta // 3600)}h{int(eta % 3600 // 60):02d}m  | {row['setup'][:70]}", flush=True)
    cloud.add({}, force=True)
    print(f"Done: {len(load_results())} passages scored.")


if __name__ == "__main__":
    main()
