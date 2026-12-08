"""
upload_to_supabase.py: loads the catalogue (books + passages) into Supabase.

Reads data/books.json and data/passages.json (run fetch_books.py and
make_passages.py first), picks the feed cards and their card_text with the same
rules as make_feed_sample.py, and upserts everything through Supabase's REST
API using the service_role key from pipeline/.env.

Safe to re-run: rows are upserted on their natural keys (books on
gutenberg_id, passages on id), so running it twice changes nothing, and a
re-run after changing the pipeline updates rows in place. Columns this script
doesn't send (embedding, from embed_passages.py) are left untouched.

Step 5: once pick_feed_cards.py has written data/feed_cards.json, the feed
cards, their card_text, hook_score, setup line and moods come from that file
(the AI's picks) instead of the old rule, so a re-run doesn't undo them.

Run:
    python pipeline/upload_to_supabase.py            # upload
    python pipeline/upload_to_supabase.py --dry-run  # just show what it would send
"""

from __future__ import annotations

import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

import requests

from make_feed_sample import card_window, pick_for_book

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = Path(__file__).resolve().parent / ".env"
BOOKS_JSON = ROOT / "data" / "books.json"
PASSAGES_JSON = ROOT / "data" / "passages.json"
FEED_CARDS = ROOT / "data" / "feed_cards.json"  # Step 5: the AI's picks (pick_feed_cards.py)

HOOKS_PER_BOOK = 30  # feed cards per book in the database (the app bundle has 13)
BATCH_SIZE = 500     # rows per request
FREE_TIER_BYTES = 500 * 1024 * 1024  # Supabase free plan: 500 MB database


def load_env(path: Path) -> dict[str, str]:
    """Read KEY=value lines from a .env file (comments and blank lines ignored)."""
    if not path.exists():
        raise SystemExit(f"Missing {path}. Copy pipeline/.env.example to pipeline/.env and fill it in.")
    env = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'").strip()
    return env


class Supabase:
    """The few REST calls we need, with retries for busy servers."""

    def __init__(self, url: str, key: str) -> None:
        self.base = url.rstrip("/") + "/rest/v1"
        self.session = requests.Session()
        self.session.headers.update({"apikey": key, "Content-Type": "application/json"})
        # New-style keys (sb_secret_...) go only in the apikey header. Old-style
        # keys are JWTs and were also sent as a Bearer token.
        if not key.startswith("sb_"):
            self.session.headers["Authorization"] = f"Bearer {key}"

    def request(self, method: str, path: str, **kwargs) -> requests.Response:
        for attempt in range(5):
            response = self.session.request(method, self.base + path, timeout=120, **kwargs)
            if response.status_code < 500 and response.status_code != 429:
                if not response.ok:
                    raise SystemExit(f"{method} {path} failed ({response.status_code}): {response.text[:500]}")
                return response
            wait = 2 ** attempt
            print(f"  server busy ({response.status_code}), retrying in {wait} s")
            time.sleep(wait)
        raise SystemExit(f"{method} {path} kept failing; try again later.")

    def upsert(self, table: str, rows: list[dict], on_conflict: str, returning: bool = False) -> list[dict]:
        """Insert rows, or update the existing row when `on_conflict` matches."""
        prefer = "resolution=merge-duplicates," + ("return=representation" if returning else "return=minimal")
        response = self.request("POST", f"/{table}?on_conflict={on_conflict}", data=json.dumps(rows), headers={"Prefer": prefer})
        return response.json() if returning else []

    def rpc(self, function: str) -> list[dict]:
        return self.request("POST", f"/rpc/{function}", data="{}").json()


def clean_title(title: str) -> str:
    """Drop subtitles, as make_feed_sample.py does ("Frankenstein; Or, ..." -> "Frankenstein")."""
    return re.split(r";|:\s|\s\$b", title)[0].strip()


def build_rows() -> tuple[list[dict], dict[int, list[dict]]]:
    """Book rows, and passage rows per Gutenberg id (book_id filled in after upload)."""
    books = json.loads(BOOKS_JSON.read_text(encoding="utf-8"))
    passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))

    by_book: dict[int, list[dict]] = defaultdict(list)
    for p in passages:
        by_book[p["book_id"]].append(p)

    ai_cards = json.loads(FEED_CARDS.read_text(encoding="utf-8")) if FEED_CARDS.exists() else None
    if ai_cards:
        print(f"Using the AI's feed cards from {FEED_CARDS.name}")

    book_rows, passage_rows = [], {}
    for book in books:
        gid = book["book_id"]
        mine = sorted(by_book[gid], key=lambda p: p["position"])
        if ai_cards is None:
            _, hook_ids = pick_for_book(mine, HOOKS_PER_BOOK)
            cards = {pid: {"card_text": None, "hook_score": None, "setup": None, "moods": []} for pid in hook_ids}
        else:
            cards = {p["id"]: ai_cards[p["id"]] for p in mine if p["id"] in ai_cards}
        book_rows.append({
            "gutenberg_id": gid,
            "title": clean_title(book["title"]),
            "author": book["author"],
            "genre": book["genre"],
            "word_count": book["word_count"],
            "passage_count": len(mine),
            "gutenberg_url": book["gutenberg_url"],
        })
        passage_rows[gid] = [{
            "id": p["id"],
            "position": p["position"],
            "chapter_hint": p["chapter_hint"],
            "word_count": p["word_count"],
            "text": p["text"],
            # Feed cards get their cliffhanger window; every other passage gets
            # null, which also clears a card that's no longer picked.
            "card_text": (cards[p["id"]]["card_text"] or card_window(p["text"], opening=p["position"] == 0))
            if p["id"] in cards else None,
            "hook_score": cards[p["id"]]["hook_score"] if p["id"] in cards else None,
            "setup": cards[p["id"]]["setup"] if p["id"] in cards else None,
            "moods": cards[p["id"]]["moods"] if p["id"] in cards else [],
        } for p in mine]
    return book_rows, passage_rows


def main() -> None:
    dry_run = "--dry-run" in sys.argv
    print("Preparing rows (picking feed cards and their card text)...")
    book_rows, passage_rows = build_rows()
    total = sum(len(rows) for rows in passage_rows.values())
    cards = sum(r["card_text"] is not None for rows in passage_rows.values() for r in rows)
    payload = sum(len(json.dumps(r, ensure_ascii=False).encode()) for rows in passage_rows.values() for r in rows)
    print(f"{len(book_rows)} books, {total:,} passages ({cards:,} feed cards), {payload / 1e6:.1f} MB of passage data")
    if dry_run:
        print("Dry run: nothing sent.")
        return

    env = load_env(ENV_FILE)
    url, key = env.get("SUPABASE_URL"), env.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise SystemExit("Fill in SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in pipeline/.env first.")
    db = Supabase(url, key)

    # Books first: the upsert returns each book's database id for its passages.
    saved = db.upsert("books", book_rows, on_conflict="gutenberg_id", returning=True)
    book_ids = {row["gutenberg_id"]: row["id"] for row in saved}
    print(f"Books: {len(saved)} upserted")

    rows = [{**r, "book_id": book_ids[gid]} for gid, rs in passage_rows.items() for r in rs]
    for start in range(0, len(rows), BATCH_SIZE):
        db.upsert("passages", rows[start: start + BATCH_SIZE], on_conflict="id")
        done = min(start + BATCH_SIZE, len(rows))
        print(f"\rPassages: {done:,}/{len(rows):,}", end="", flush=True)
    print()

    # How much of the free database we're using.
    usage = {row["name"]: row["bytes"] for row in db.rpc("db_usage")}
    used = usage.pop("database (total)")
    print(f"\nDatabase size: {used / 1e6:.1f} MB of the free tier's 500 MB ({used / FREE_TIER_BYTES:.1%})")
    for name, size in sorted(usage.items(), key=lambda kv: -kv[1]):
        print(f"  {name:<16} {size / 1e6:8.2f} MB")


if __name__ == "__main__":
    main()
