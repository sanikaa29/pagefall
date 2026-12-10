"""
fix_setups.py: rewrites and fact-checks the setup line of every feed card.

The setup line is the one-sentence "what's going on" shown above a card. The
first lines came from score_hooks.py, where the model wrote them alongside its
scores and sometimes used its own (wrong) memory of the book: "Dorian
confesses his secret love to Basil" over a passage where Dorian tells Lord
Henry about Sibyl Vane, or Stubb called the captain of the Pequod.

For each card in data/feed_cards.json (from pick_feed_cards.py), using the
card's own text (what the reader sees):
  1. WRITE a new line with a strict prompt: only names, relationships and
     events in the text; no outside knowledge of the book; unknown people are
     described generically ("a young man"); at most 15 words (asks for 12); no spoilers.
     A line that runs long is sent back to be shortened first (up to twice).
  2. CHECK it: a second call gets the text and the line and answers
     {"consistent": true/false, "reason": ...}. A line still over 15 words fails.
  3. If it fails, WRITE again (told why the first failed) and CHECK again.
     If that fails as well, the card gets no setup line: none is better
     than a wrong one.

Results go to data/ai/setups.jsonl (committed), one line per card:
status "passed" | "regenerated" | "hidden", and setup (null when hidden).
Resumable: cards already in the file are skipped. pick_feed_cards.py reads
the file and uses these lines in place of the scorer's.

Run (Ollama running, `ollama pull qwen3:8b` done):
    pipeline/.venv/bin/python -u pipeline/fix_setups.py | tee -a data/ai/fix_setups.log
    pipeline/.venv/bin/python pipeline/fix_setups.py --limit 20   # a quick test
    pipeline/.venv/bin/python pipeline/fix_setups.py --report     # counts + 20 random cards
"""

from __future__ import annotations

import argparse
import json
import random
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
PASSAGES_JSON = ROOT / "data" / "passages.json"
CARDS_JSON = ROOT / "data" / "feed_cards.json"
RESULTS = ROOT / "data" / "ai" / "setups.jsonl"

MODEL = "qwen3:8b"
OLLAMA = "http://localhost:11434/api/chat"
MAX_WORDS = 15  # the limit; the prompt asks for 12 because the model tends to run over

WRITE_SYSTEM = """You write the one-line setup shown above a short excerpt from a classic novel, so a reader \
who has never read the book knows what is going on.

Strict rules:
- Use ONLY names, relationships and events that appear in the excerpt itself. Do not use anything you \
remember about the book: no names, roles, places or events from outside the excerpt.
- If the excerpt does not say who someone is, describe them generically ("a young man", "an old sailor", \
"the narrator", "a woman") or use only the name the excerpt gives them. Never guess a relationship \
(brother, wife, captain...) the excerpt doesn't state.
- Describe the situation, not how the excerpt ends: don't give away its last line or a twist.
- One short sentence, present tense, 12 words or fewer, no quotation marks."""

CHECK_SYSTEM = """You fact-check a one-line setup written for a short excerpt from a classic novel.

The line is CONSISTENT only if everything in it is supported by the excerpt: every name, who is speaking \
or acting, every relationship or role (brother, captain, wife...), every place and event. A line that \
adds facts the excerpt doesn't contain (even if they are true of the book), swaps who does what, or gets \
a relationship wrong is NOT consistent. Generic descriptions ("a young man") are fine. Vague is fine; wrong \
is not.

First give a short reason, then the verdict."""

WRITE_SCHEMA = {"type": "object", "properties": {"setup": {"type": "string"}}, "required": ["setup"]}
CHECK_SCHEMA = {
    "type": "object",
    "properties": {"reason": {"type": "string"}, "consistent": {"type": "boolean"}},
    "required": ["reason", "consistent"],
}


def chat(system: str, user: str, schema: dict, temperature: float = 0) -> dict:
    response = requests.post(OLLAMA, timeout=600, json={
        "model": MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "format": schema,
        "stream": False,
        "think": False,
        "keep_alive": "30m",
        "options": {"temperature": temperature, "num_ctx": 4096},
    })
    response.raise_for_status()
    return json.loads(response.json()["message"]["content"])


def write(excerpt: str, title: str, feedback: str | None = None) -> str:
    user = f"Book: {title}\n\nExcerpt:\n{excerpt}"
    if feedback:
        user += f"\n\nA previous setup line was rejected: {feedback}\nWrite a new one that fixes this."
    line = tidy(chat(WRITE_SYSTEM, user, WRITE_SCHEMA, temperature=0.3 if feedback else 0)["setup"])
    # The model often runs a few words over. That isn't a factual problem, so
    # it's fixed here (up to two "shorten it" requests) and doesn't use up the
    # one regeneration that a failed fact check gets.
    for _ in range(2):
        if len(line.split()) <= MAX_WORDS:
            break
        line = tidy(chat(WRITE_SYSTEM, f"{user}\n\nShorten this setup line to 12 words or fewer, "
                         f"keeping only facts from the excerpt: {line}", WRITE_SCHEMA)["setup"])
    return line


def tidy(line: str) -> str:
    return " ".join(line.split()).strip("\"“”' ")


def check(excerpt: str, line: str) -> tuple[bool, str]:
    if not line:
        return False, "empty line"
    if len(line.split()) > MAX_WORDS:
        return False, f"too long ({len(line.split())} words; must be 12 or fewer)"
    answer = chat(CHECK_SYSTEM, f"Excerpt:\n{excerpt}\n\nSetup line: {line}", CHECK_SCHEMA)
    return bool(answer["consistent"]), answer["reason"].strip()


def fix(card_id: str, excerpt: str, title: str) -> dict:
    first = write(excerpt, title)
    ok, why = check(excerpt, first)
    row = {"passage_id": card_id, "first": first, "first_ok": ok, "first_reason": why}
    if ok:
        return row | {"status": "passed", "setup": first}
    second = write(excerpt, title, feedback=f'"{first}". Problem: {why}')
    ok2, why2 = check(excerpt, second)
    row |= {"second": second, "second_ok": ok2, "second_reason": why2}
    return row | ({"status": "regenerated", "setup": second} if ok2 else {"status": "hidden", "setup": None})


def load_results() -> dict[str, dict]:
    if not RESULTS.exists():
        return {}
    rows = [json.loads(line) for line in RESULTS.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {r["passage_id"]: r for r in rows}


def report(cards: dict[str, dict], passages: dict[str, dict]) -> None:
    done = load_results()
    counts = {s: sum(r["status"] == s for r in done.values()) for s in ("passed", "regenerated", "hidden")}
    print(f"{len(done)}/{len(cards)} cards checked: " + ", ".join(f"{n} {s}" for s, n in counts.items()))
    print("\n20 random cards (card start / setup line):\n")
    for pid in random.Random(7).sample(sorted(set(done) & set(cards)), min(20, len(done))):
        r, p = done[pid], passages[pid]
        start = " ".join(cards[pid]["card_text"].split()[:28])
        print(f"{pid}  {p['title'][:40]}  [{r['status']}]")
        print(f"  card:  {start}…")
        print(f"  setup: {r['setup'] or '(hidden)'}" + ("" if r["status"] == "passed" else f"   (first try: {r['first']})"))
        print()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="only do this many cards (a test)")
    parser.add_argument("--report", action="store_true", help="print counts and 20 random cards")
    args = parser.parse_args()

    cards = json.loads(CARDS_JSON.read_text(encoding="utf-8"))
    passages = {p["id"]: p for p in json.loads(PASSAGES_JSON.read_text(encoding="utf-8")) if p["id"] in cards}
    if args.report:
        return report(cards, passages)

    done = load_results()
    todo = [pid for pid in sorted(cards) if pid not in done]
    total = min(args.limit, len(todo)) if args.limit else len(todo)
    print(f"{len(done)} cards already checked; {total} to go with {MODEL}.")
    RESULTS.parent.mkdir(parents=True, exist_ok=True)
    started = time.time()
    with RESULTS.open("a", encoding="utf-8") as out:
        for n, pid in enumerate(todo[:total], 1):
            t0 = time.time()
            row = fix(pid, cards[pid]["card_text"], passages[pid]["title"])
            row["checked_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            out.flush()
            left = (time.time() - started) / n * (total - n)
            print(f"[{n}/{total}] {pid:<10} {passages[pid]['title'][:26]:<26} {row['status']:<11} "
                  f"{time.time() - t0:4.1f} s  ETA {int(left // 3600)}h{int(left % 3600 // 60):02d}m  | "
                  f"{(row['setup'] or '(hidden)')[:70]}", flush=True)
    print(f"Done: {len(load_results())} cards checked.")


if __name__ == "__main__":
    main()
