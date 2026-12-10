"""
make_book_meta.py: small per-book facts the reader needs, for the app bundle.

Writes app/assets/book_meta.json: {"<gutenberg id>": {"year": 1813, "words": 130416}}
  - year: first publication (book form, or the start of the serial when
    that's how the book first appeared). Gutenberg's records only give the
    e-book's release date, so these are filled in by hand below; null for
    collections without one clear date. Shown on the book's cover.
  - words: the book's word count (data/books.json), used to estimate the
    page count before the reader has paginated the whole book.

Run:
    python3 pipeline/make_book_meta.py
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS_JSON = ROOT / "data" / "books.json"
OUTPUT = ROOT / "app" / "assets" / "book_meta.json"

FIRST_PUBLISHED: dict[int, int | None] = {
    84: 1818,     # Frankenstein
    345: 1897,    # Dracula
    43: 1886,     # Dr. Jekyll and Mr. Hyde
    59828: 1846,  # The String of Pearls (serial, 1846-47)
    8492: 1895,   # The King in Yellow
    2148: None,   # The Works of Edgar Allan Poe, Volume 2 (a collection)
    209: 1898,    # The Turn of the Screw
    35: 1895,     # The Time Machine
    36: 1898,     # The War of the Worlds
    72: 1920,     # Thuvia, Maid of Mars
    164: 1870,    # Twenty Thousand Leagues under the Sea
    86: 1889,     # A Connecticut Yankee in King Arthur's Court
    62: 1917,     # A Princess of Mars
    5230: 1897,   # The Invisible Man
    11: 1865,     # Alice's Adventures in Wonderland
    55: 1900,     # The Wonderful Wizard of Oz
    16: 1911,     # Peter and Wendy
    12: 1871,     # Through the Looking-Glass
    289: 1908,    # The Wind in the Willows
    236: 1894,    # The Jungle Book
    54: 1904,     # The Marvelous Land of Oz
    1661: 1892,   # The Adventures of Sherlock Holmes
    2554: 1866,   # Crime and Punishment
    244: 1887,    # A Study in Scarlet
    57669: None,  # The Problem of Cell 13 (stories, several dates)
    1695: 1908,   # The Man Who Was Thursday
    2852: 1902,   # The Hound of the Baskervilles
    204: 1911,    # The Innocence of Father Brown
    1342: 1813,   # Pride and Prejudice
    145: 1871,    # Middlemarch (in parts, 1871-72)
    1260: 1847,   # Jane Eyre
    16389: 1922,  # The Enchanted April
    161: 1811,    # Sense and Sensibility
    768: 1847,    # Wuthering Heights
    158: 1815,    # Emma
    2701: 1851,   # Moby-Dick
    1184: 1844,   # The Count of Monte Cristo (serial, 1844-46)
    1259: 1845,   # Twenty Years After
    74: 1876,     # The Adventures of Tom Sawyer
    6761: 1753,   # The Adventures of Ferdinand Count Fathom
    76: 1884,     # Adventures of Huckleberry Finn
    120: 1883,    # Treasure Island
    98: 1859,     # A Tale of Two Cities
    1400: 1861,   # Great Expectations
    1399: 1878,   # Anna Karenina (book form; serial 1875-77)
    135: 1862,    # Les Misérables
    174: 1890,    # The Picture of Dorian Gray
    64317: 1925,  # The Great Gatsby
    219: 1899,    # Heart of Darkness
}


def main() -> None:
    books = json.loads(BOOKS_JSON.read_text(encoding="utf-8"))
    books = books if isinstance(books, list) else books["books"]
    meta = {}
    for b in books:
        if b["book_id"] not in FIRST_PUBLISHED:
            print(f"  no year for {b['book_id']} {b['title']}: add it to FIRST_PUBLISHED")
        meta[str(b["book_id"])] = {"year": FIRST_PUBLISHED.get(b["book_id"]), "words": b["word_count"]}
    OUTPUT.write_text(json.dumps(meta, indent=0) + "\n", encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(ROOT)} ({len(meta)} books)")


if __name__ == "__main__":
    main()
