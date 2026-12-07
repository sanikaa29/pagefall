"""
fetch_books.py: Step 1 of the Pagefall data pipeline.

Picks about 50 popular, English, public-domain books from Project Gutenberg
(through the free Gutendex API), 7 per genre, and downloads their plain text.

How a book gets chosen for a genre:
  1. Ask Gutendex for books whose Gutenberg *subjects* or *bookshelves* match
     the genre's topic (e.g. "Horror tales", "Category: Adventure"). Results
     come back most-downloaded first, so we get the popular ones.
  2. Keep a book only if it is English, public domain, prose (not poetry or
     plays), not a duplicate edition, and full-length (at least 20,000 words).
     "Public domain" means both: Gutenberg marks it public domain in the USA,
     AND every author died more than 70 years ago, so it is also free in
     "life + 70 years" countries such as the UK and EU.
  3. If Gutendex's search times out (it is a free community service and is
     often overloaded), fill the genre from a short backup list of well-known
     Gutenberg IDs instead. Their metadata comes straight from Project
     Gutenberg's own catalog record for each book (gutenberg.org/cache/epub/<id>/pg<id>.rdf)
     and they go through the same checks.

Outputs:
    data/raw/<gutenberg_id>.txt   one plain-text file per book
    data/books.json               metadata: id, title, author, genre, URLs, subjects

Run:
    python pipeline/fetch_books.py
"""

from __future__ import annotations

import datetime
import json
import re
import time
from pathlib import Path

import xml.etree.ElementTree as ET

import requests

# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------

GUTENDEX_URL = "https://gutendex.com/books/"
BOOKS_PER_GENRE = 7
MIN_BOOK_WORDS = 20_000  # shorter texts are short stories, not books
# Authors must have died before this year (life + 70 years, plus one to be safe).
DEATH_YEAR_CUTOFF = datetime.date.today().year - 71
REQUEST_TIMEOUT = 60     # seconds

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
BOOKS_JSON = ROOT / "data" / "books.json"

# Genre -> Gutendex `topic` search term.
#
# `topic` is a case-insensitive substring search over a book's subjects (Library
# of Congress headings such as "Horror tales") and bookshelves (curated lists
# such as "Category: Adventure").
#
# ORDER MATTERS: specific genres pick first, so Dracula is claimed by Horror
# before Mystery can take it. Classic goes last and gets famous literature the
# other genres didn't claim.
GENRE_TOPICS: dict[str, str] = {
    "Horror": "horror",                   # "Horror tales", "Horror fiction"
    "Sci-fi": "science fiction",          # "Science fiction"
    "Fantasy": "fantasy fiction",         # "Fantasy fiction"
    "Mystery": "detective",               # "Detective and mystery stories"
    "Romance": "love stories",            # "Love stories"
    "Adventure": "adventure",             # "Adventure stories", "Category: Adventure"
    "Classic": "classics of literature",  # "Category: Classics of Literature"
}

# Hand corrections where Gutenberg's subject tags put a book in an odd genre.
# Applied after picking, so the genre counts can end up uneven (e.g. 6 / 8).
GENRE_OVERRIDES: dict[int, str] = {
    2554: "Classic",  # Crime and Punishment: tagged "Detective and mystery stories"
}

# Backup list: well-known Gutenberg IDs per genre, used only when the topic
# search fails. Metadata for these comes from gutenberg.org's RDF records.
SEED_IDS: dict[str, list[int]] = {
    "Horror": [84, 345, 43, 209, 10007, 8492, 2147, 2148],
    "Sci-fi": [35, 36, 5230, 159, 164, 62, 1013, 83, 72],
    "Fantasy": [11, 55, 16, 12, 2591, 289, 236, 54, 1032],
    "Mystery": [1661, 2852, 244, 155, 583, 863, 2097, 108, 834],
    "Romance": [1342, 161, 158, 1260, 768, 105, 121, 541, 2641],
    "Adventure": [120, 1184, 1257, 74, 76, 103, 521, 215, 2701],
    "Classic": [98, 1400, 2554, 1399, 135, 174, 64317, 219, 730, 2600],
}

# We want prose fiction: verse and plays don't make good ~250-word "reels".
EXCLUDE_SUBJECT_WORDS = ("poetry", "poems", "drama", "plays", "essays", "criticism")

# Project Gutenberg's main site and its official mirror (run by the Project
# Gutenberg Literary Archive Foundation). Same files, same paths; we try them
# in order because the main site sometimes answers "504 Gateway Time-out".
GUTENBERG_HOSTS = ("https://www.gutenberg.org", "https://gutenberg.pglaf.org")

SESSION = requests.Session()
SESSION.headers["User-Agent"] = "pagefall-pipeline/0.1 (educational project)"


# ---------------------------------------------------------------------------
# Talking to Gutendex
# ---------------------------------------------------------------------------

def get_from_gutenberg(path: str) -> requests.Response | None:
    """GET a file such as '/cache/epub/84/pg84.txt' from the first Gutenberg
    host that answers. Returns None if none of them do."""
    for host in GUTENBERG_HOSTS:
        try:
            response = SESSION.get(host + path, timeout=REQUEST_TIMEOUT)
            response.raise_for_status()
            return response
        except requests.RequestException as error:
            print(f"    {host}{path} failed ({error.__class__.__name__})")
    return None


def get_json(url: str, params: dict | None = None, attempts: int = 3) -> dict | None:
    """GET a URL and parse JSON, retrying with growing pauses.
    Returns None if every attempt fails (timeouts, 5xx errors, empty bodies)."""
    for attempt in range(1, attempts + 1):
        try:
            response = SESSION.get(url, params=params, timeout=REQUEST_TIMEOUT)
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as error:
            print(f"    request failed ({error.__class__.__name__}), attempt {attempt}/{attempts}")
            if attempt < attempts:
                time.sleep(5 * attempt)
    return None


def search_topic(topic: str) -> list[dict]:
    """The first page (32 records) of Gutendex results for a topic, most
    downloaded first. Returns [] if Gutendex doesn't answer.

    We send only the `topic` filter. Extra filters make the query unusual and
    uncached on Gutendex's side, which is much slower; our own checks in
    is_suitable() handle language and copyright instead.
    """
    data = get_json(GUTENDEX_URL, {"topic": topic}, attempts=2)
    return data["results"] if data else []


# XML namespaces used in Project Gutenberg's RDF catalog records.
NS = {
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "dcterms": "http://purl.org/dc/terms/",
    "pgterms": "http://www.gutenberg.org/2009/pgterms/",
    "dcam": "http://purl.org/dc/dcam/",
}


def lookup_gutenberg_rdf(book_id: int) -> dict | None:
    """Read one book's catalog record from gutenberg.org and return it in the
    same shape as a Gutendex record, so the rest of the script can't tell the
    difference."""
    response = get_from_gutenberg(f"/cache/epub/{book_id}/pg{book_id}.rdf")
    if response is None:
        return None
    try:
        ebook = ET.fromstring(response.content).find("pgterms:ebook", NS)
    except ET.ParseError:
        print(f"    catalog record {book_id} is not valid XML")
        return None
    if ebook is None:
        return None

    def values(path: str) -> list[str]:
        return [el.text or "" for el in ebook.findall(path, NS)]

    rights = " ".join(values("dcterms:rights"))
    return {
        "id": book_id,
        "title": " ".join((ebook.findtext("dcterms:title", "", NS)).split()),
        "authors": [
            {"name": agent.findtext("pgterms:name", "", NS),
             "death_year": int(agent.findtext("pgterms:deathdate", "", NS) or 0) or None}
            for agent in ebook.findall("dcterms:creator/pgterms:agent", NS)
        ],
        "languages": values("dcterms:language/rdf:Description/rdf:value"),
        # Only Library of Congress Subject Headings, like Gutendex.
        "subjects": [
            d.findtext("rdf:value", "", NS)
            for d in ebook.findall("dcterms:subject/rdf:Description", NS)
            if d.find("dcam:memberOf", NS).get(f"{{{NS['rdf']}}}resource", "").endswith("LCSH")
        ],
        "bookshelves": values("pgterms:bookshelf/rdf:Description/rdf:value"),
        "copyright": False if "public domain" in rights.lower() else True,
        "formats": {
            f.findtext("dcterms:format/rdf:Description/rdf:value", "", NS): f.get(f"{{{NS['rdf']}}}about")
            for f in ebook.findall("dcterms:hasFormat/pgterms:file", NS)
        },
    }


def lookup_ids(ids: list[int]) -> list[dict]:
    """Catalog records for a list of Gutenberg IDs, in the same order."""
    records = (lookup_gutenberg_rdf(book_id) for book_id in ids)
    return [record for record in records if record]


# ---------------------------------------------------------------------------
# Checking a book
# ---------------------------------------------------------------------------

def plain_text_url(book: dict) -> str | None:
    """The book's plain-text download URL (preferring UTF-8), or None."""
    formats: dict[str, str] = book.get("formats", {})
    urls = [url for mime, url in formats.items()
            if mime.startswith("text/plain") and not url.endswith(".zip")]
    urls.sort(key=lambda url: "utf-8" not in url)  # UTF-8 keeps curly quotes and accents
    return urls[0] if urls else None


def is_suitable(book: dict) -> bool:
    """English, public domain worldwide, prose fiction, and available as plain text."""
    if book.get("copyright") is not False:  # True or unknown: skip, to be safe
        return False
    if "en" not in book.get("languages", []):
        return False
    if plain_text_url(book) is None:
        return False
    # Worldwide public domain: every author must have died long enough ago.
    for author in book.get("authors", []):
        death_year = author.get("death_year")
        if death_year is None or death_year > DEATH_YEAR_CUTOFF:
            return False
    subjects = " ".join(book.get("subjects", [])).lower()
    return not any(word in subjects for word in EXCLUDE_SUBJECT_WORDS)


def normalise_title(title: str) -> str:
    """'Frankenstein; or, The Modern Prometheus' -> 'frankenstein'.
    Used to skip duplicate editions of the same book."""
    title = re.split(r"[;:]", title)[0]
    return re.sub(r"[^a-z0-9 ]", "", title.lower()).strip()


def author_name(book: dict) -> str:
    """Gutenberg stores 'Shelley, Mary Wollstonecraft'; we want 'Mary Wollstonecraft Shelley'."""
    authors = book.get("authors") or []
    if not authors:
        return "Unknown"
    name = authors[0]["name"]
    if ", " in name:
        last, first = name.split(", ", 1)
        name = f"{first} {last}"
    return name


def download_text(book: dict) -> Path | None:
    """Download a book's plain text to data/raw/<id>.txt (reuses an earlier download)."""
    path = RAW_DIR / f"{book['id']}.txt"
    if path.exists():
        return path
    # Gutenberg's static UTF-8 copy lives at the same path on every host.
    response = get_from_gutenberg(f"/cache/epub/{book['id']}/pg{book['id']}.txt")
    if response is None:
        return None
    response.encoding = "utf-8"  # Gutenberg text files are UTF-8 (or plain ASCII)
    path.write_text(response.text, encoding="utf-8")
    time.sleep(1)  # be polite to gutenberg.org
    return path


# ---------------------------------------------------------------------------
# Choosing books
# ---------------------------------------------------------------------------

def pick_books() -> list[dict]:
    """Go genre by genre and pick up to BOOKS_PER_GENRE suitable books each."""
    chosen: list[dict] = []
    seen_ids: set[int] = set()
    seen_titles: set[str] = set()

    def take(candidates: list[dict], genre: str, source: str, quota: int) -> int:
        """Accept up to `quota` new, suitable, full-length books from `candidates`."""
        picked = 0
        for book in candidates:
            if picked >= quota:
                break
            title_key = normalise_title(book["title"])
            if book["id"] in seen_ids or title_key in seen_titles or not is_suitable(book):
                continue
            path = download_text(book)
            if path is None:
                continue
            words = len(path.read_text(encoding="utf-8").split())
            if words < MIN_BOOK_WORDS:
                print(f"  - {book['id']:>6}  too short ({words:,} words): {book['title'][:50]}")
                path.unlink()  # keep data/raw in step with books.json
                seen_ids.add(book["id"])
                continue
            chosen.append({
                "book_id": book["id"],
                "title": book["title"],
                "author": author_name(book),
                "author_death_year": (book.get("authors") or [{}])[0].get("death_year"),
                "genre": genre,
                "source": source,  # "topic" search or "seed" backup list
                "word_count": words,
                "text_url": plain_text_url(book),
                "gutenberg_url": f"https://www.gutenberg.org/ebooks/{book['id']}",
                "subjects": book.get("subjects", []),
                "bookshelves": book.get("bookshelves", []),
            })
            seen_ids.add(book["id"])
            seen_titles.add(title_key)
            picked += 1
            print(f"  + {book['id']:>6}  [{source}]  {book['title'][:60]}")
        return picked

    for genre, topic in GENRE_TOPICS.items():
        print(f"\n[{genre}] searching topic '{topic}'")
        picked = take(search_topic(topic), genre, "topic", BOOKS_PER_GENRE)
        if picked < BOOKS_PER_GENRE:
            print(f"  topic search gave {picked}; filling up from the backup list")
            take(lookup_ids(SEED_IDS[genre]), genre, "seed", BOOKS_PER_GENRE - picked)

    return chosen


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    books = pick_books()
    for book in books:
        book["genre"] = GENRE_OVERRIDES.get(book["book_id"], book["genre"])

    # Warn about genres that came up short (usually a temporary outage).
    short = [g for g in GENRE_TOPICS if sum(b["genre"] == g for b in books) < BOOKS_PER_GENRE]
    if short:
        print(f"\n! Not enough books for: {', '.join(short)}. Run the script again later;")
        print("  existing downloads are kept and reused.")
    else:
        # Every genre is full: delete raw files from earlier runs that are no longer chosen.
        keep = {f"{book['book_id']}.txt" for book in books}
        for path in RAW_DIR.glob("*.txt"):
            if path.name not in keep:
                path.unlink()

    BOOKS_JSON.write_text(json.dumps(books, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {len(books)} books to {BOOKS_JSON.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
