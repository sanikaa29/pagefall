"""
make_passages.py: Step 2 of the Pagefall data pipeline.

Turns each raw Gutenberg book into a list of ~250-word passages ("reels").

For every book in data/books.json it:
  1. strips the Project Gutenberg license header and footer,
  2. splits the text into paragraphs (unwrapping Gutenberg's hard line breaks),
  3. skips front matter (title page, table of contents, preface, ...) by
     finding the first real chapter heading that is followed by prose,
  4. cuts end matter ("THE END", footnotes, transcriber's notes),
  5. packs paragraphs into ~250-word passages without crossing chapters and
     never cutting a sentence in half.

Output: data/passages.json, a list of
    {id, book_id, title, author, genre, position, chapter_hint, word_count, text}

Run:
    python pipeline/make_passages.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
BOOKS_JSON = ROOT / "data" / "books.json"
PASSAGES_JSON = ROOT / "data" / "passages.json"

# Passage sizes, in words.
TARGET_WORDS = 250  # close a passage once it reaches this size...
MIN_WORDS = 150     # ...but never close one smaller than this (except at a chapter end)
MAX_WORDS = 350     # ...and avoid growing one past this

# ---------------------------------------------------------------------------
# Regular expressions
# ---------------------------------------------------------------------------

# Gutenberg wraps every book in license text between lines like:
#   *** START OF THE PROJECT GUTENBERG EBOOK DRACULA ***
#   *** END OF THE PROJECT GUTENBERG EBOOK DRACULA ***
START_MARKER = re.compile(r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG E-?BOOK.*?\*\*\*", re.I | re.S)
END_MARKER = re.compile(r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG E-?BOOK", re.I)

# Chapter-style headings: "CHAPTER IV.", "Chapter 12", "BOOK ONE", "Letter 1",
# "STAVE I", "PART THE FIRST", "ADVENTURE I. A SCANDAL IN BOHEMIA", or a
# Roman numeral with an optional title ("XII." / "I The Old Sea-dog").
NUMBER = r"([IVXLC]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|the first|first|the second|second)"
CHAPTER_WORD = re.compile(rf"^(chapter|book|part|stave|letter|volume|adventure|section)\s+{NUMBER}\b", re.I)
ROMAN_HEADING = re.compile(r"^([IVXLC]+)\.?(\s+[A-Z].*)?$")  # case-sensitive on purpose
FIRST = {"1", "i", "one", "first", "the first"}
SECOND = {"2", "ii", "two", "second", "the second"}


def chapter_number(paragraph: str) -> str | None:
    """The number token of a chapter heading, lower-cased ('iv', '12', 'one'),
    or None if the paragraph isn't a chapter heading."""
    if word_count(paragraph) > 12:
        return None
    match = CHAPTER_WORD.match(paragraph)
    if match:
        return match.group(2).lower()
    match = ROMAN_HEADING.match(paragraph)
    if match and not paragraph.endswith(("!", "?")):
        return match.group(1).lower()
    return None


def is_chapter_heading(paragraph: str) -> bool:
    """True for short lines like 'CHAPTER IV.' or 'XII. THE TRIAL'."""
    return chapter_number(paragraph) is not None

# Headings that introduce front matter rather than the story itself.
FRONT_MATTER = re.compile(
    r"^(the\s+)?(preface|introduction|contents|table of contents|foreword|dedication|"
    r"translator|editor|note|illustrations|list of|prefatory|etymology|extracts|"
    r"biographical|acknowledg|transcriber|original transcriber|author['’]?s note)",
    re.I,
)

# Things that mark the end of the story proper.
END_MATTER = re.compile(r"^(the end\.?|finis\.?|footnotes:?|notes:?|transcriber['’]?s notes?:?|appendix)$", re.I)

# Inline clutter to remove from the prose.
ILLUSTRATION = re.compile(r"\[(illustration|sidenote|footnote)[^\]]*\]", re.I | re.S)
SEPARATOR = re.compile(r"^[\s*.\-_=~]+$")  # lines like "* * * * *"
FOOTNOTE_NUMBER = re.compile(r"(?<=[a-z][.,;:])\d{1,3}(?=\s|$)")  # "moutardes.59" -> "moutardes."

# A sentence ends with . ! or ? optionally followed by a closing quote or bracket,
# then whitespace, then the next sentence. Used only to split very long paragraphs.
SENTENCE_END = re.compile(r"(?<=[.!?])\s+|(?<=[.!?][\"'”’)])\s+")
ABBREVIATIONS = ("Mr.", "Mrs.", "Dr.", "St.", "Mt.", "Capt.", "Col.", "Gen.", "Lt.", "Rev.", "Prof.", "Sr.", "Jr.", "vs.", "i.e.", "e.g.")


# ---------------------------------------------------------------------------
# Cleaning
# ---------------------------------------------------------------------------

def strip_gutenberg_boilerplate(text: str) -> str:
    """Keep only what lies between the START and END license markers."""
    start = START_MARKER.search(text)
    if start:
        text = text[start.end():]
    end = END_MARKER.search(text)
    if end:
        text = text[:end.start()]
    return text


def to_paragraphs(text: str) -> list[str]:
    """Split on blank lines and join each paragraph's hard-wrapped lines."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = ILLUSTRATION.sub("", text)
    paragraphs = []
    for block in re.split(r"\n\s*\n", text):
        lines = [line.strip() for line in block.split("\n")]
        lines = [line for line in lines if line and not SEPARATOR.match(line)]
        if not lines:
            continue
        paragraph = " ".join(lines)
        paragraph = paragraph.replace("_", "")       # _italics_ markers
        paragraph = FOOTNOTE_NUMBER.sub("", paragraph)
        paragraph = re.sub(r"\s+", " ", paragraph).strip()
        if paragraph:
            paragraphs.append(paragraph)
    return paragraphs


def word_count(text: str) -> int:
    return len(text.split())


def is_heading(paragraph: str) -> bool:
    """A short line that looks like a chapter heading, or a short ALL-CAPS title
    (story titles in short-story collections are usually written in caps)."""
    if word_count(paragraph) > 12:
        return False
    if is_chapter_heading(paragraph):
        return True
    # Shouted dialogue ("“TOM!”") or signs ("“NINE MILES TO THE EMERALD CITY.”")
    # are in capitals too, but real headings have no quote marks and don't end
    # in ! or ?.
    if any(q in paragraph for q in "\"“”") or paragraph.endswith(("!", "?")):
        return False
    letters = [c for c in paragraph if c.isalpha()]
    return len(letters) >= 3 and all(c.isupper() for c in letters)


def is_prose(paragraph: str) -> bool:
    """A real paragraph of story text: long enough, written in sentences,
    and not a table of contents squashed into one paragraph."""
    return (
        word_count(paragraph) >= 30
        and paragraph.rstrip("\"'”’)").endswith((".", "!", "?", ":", ";", ",", "—", "-"))
        and len(re.findall(r"\bchapter\b", paragraph, re.I)) < 2
        and sum(c.islower() for c in paragraph) > 0.5 * sum(c.isalpha() for c in paragraph)
    )


def find_story_start(paragraphs: list[str]) -> int:
    """Index of the paragraph where the story begins.

    The idea: tables of contents contain chapter headings too, but in a TOC
    each heading is followed by another heading, not by prose. So the story
    starts at the first heading that has a prose paragraph soon after it
    (within 8 paragraphs, since chapters can open with short lines such as
    "Tom!" / "No answer.") and isn't front matter like "PREFACE".

    We look for, in order of preference:
      1. a heading numbered one: "CHAPTER I", "Letter 1", "PART ONE", ...
      2. any chapter heading
      3. any short ALL-CAPS heading (short-story collections)
      4. failing all that, the first prose paragraph after the last
         front-matter heading (e.g. after "LIST OF CHAPTERS").
    """
    def first_heading_followed_by_prose(heading_test) -> int | None:
        for i, paragraph in enumerate(paragraphs):
            if not heading_test(paragraph) or FRONT_MATTER.match(paragraph):
                continue
            for following in paragraphs[i + 1:i + 9]:
                if is_prose(following):
                    return i
                if is_chapter_heading(following) or FRONT_MATTER.match(following):
                    break  # another heading came first: this was a TOC line
        return None

    tests = (
        lambda p: chapter_number(p) in FIRST,
        is_chapter_heading,
        is_heading,
    )
    for test in tests:
        index = first_heading_followed_by_prose(test)
        # Ignore a "start" found very late: it probably means we missed the real one.
        if index is not None and index < 0.3 * len(paragraphs):
            if chapter_number(paragraphs[index]) in SECOND:
                index = walk_back_to_untitled_chapter_one(paragraphs, index)
            return index

    early = int(0.3 * len(paragraphs))
    front = [i for i, p in enumerate(paragraphs[:early]) if word_count(p) <= 12 and FRONT_MATTER.match(p)]
    after = front[-1] + 1 if front else 0
    return next((i for i in range(after, len(paragraphs)) if is_prose(paragraphs[i])), 0)


def walk_back_to_untitled_chapter_one(paragraphs: list[str], index: int) -> int:
    """If the first heading we found is Chapter 2, Chapter 1 had no text
    heading (in some editions it is only an illustration). Step backwards over
    the story paragraphs to where they begin: we stop at a heading, front
    matter, or a TOC line ending in a page number (like 'The End 476')."""
    while index > 0:
        previous = paragraphs[index - 1]
        if is_heading(previous) or FRONT_MATTER.match(previous) or re.search(r"\d+$", previous):
            break
        index -= 1
    return index


def find_story_end(paragraphs: list[str]) -> int:
    """Index just past the story: cut at 'THE END', 'FOOTNOTES', etc., but only
    if that marker sits in the last 20% of the book."""
    cutoff = int(0.8 * len(paragraphs))
    for i in range(cutoff, len(paragraphs)):
        if END_MATTER.match(paragraphs[i]):
            return i
    return len(paragraphs)


# ---------------------------------------------------------------------------
# Splitting into passages
# ---------------------------------------------------------------------------

def split_sentences(paragraph: str) -> list[str]:
    """Split a long paragraph into sentences, re-joining false splits after
    abbreviations like 'Mr.' so we never cut mid-sentence."""
    pieces = SENTENCE_END.split(paragraph)
    sentences: list[str] = []
    for piece in pieces:
        if sentences and sentences[-1].endswith(ABBREVIATIONS):
            sentences[-1] += " " + piece
        else:
            sentences.append(piece)
    return sentences


def chunk_chapter(paragraphs: list[str]) -> list[list[str]]:
    """Greedily pack one chapter's paragraphs into passages of ~TARGET_WORDS.

    Each passage is a list of paragraphs. A paragraph longer than MAX_WORDS is
    broken into sentence groups first, so passages still end on a full stop.
    """
    # Break oversized paragraphs into sentence-sized pieces.
    units: list[str] = []
    for paragraph in paragraphs:
        if word_count(paragraph) <= MAX_WORDS:
            units.append(paragraph)
            continue
        group = ""
        for sentence in split_sentences(paragraph):
            if group and word_count(group) + word_count(sentence) > TARGET_WORDS:
                units.append(group)
                group = sentence
            else:
                group = f"{group} {sentence}".strip()
        if group:
            units.append(group)

    passages: list[list[str]] = []
    current: list[str] = []
    current_words = 0
    for unit in units:
        words = word_count(unit)
        # Close the passage early if this unit would make it too long.
        if current and current_words >= MIN_WORDS and current_words + words > MAX_WORDS:
            passages.append(current)
            current, current_words = [], 0
        current.append(unit)
        current_words += words
        if current_words >= TARGET_WORDS:
            passages.append(current)
            current, current_words = [], 0

    # A short leftover at the end of a chapter is merged into the previous
    # passage (if that keeps it a reasonable size) rather than becoming a tiny
    # reel of its own. Leftovers under 60 words with nowhere to go are dropped.
    if current:
        previous_words = word_count(" ".join(passages[-1])) if passages else 0
        if passages and current_words < MIN_WORDS and previous_words + current_words <= MAX_WORDS + 100:
            passages[-1].extend(current)
        elif current_words >= 60:
            passages.append(current)
    return passages


def book_to_passages(book: dict, raw_text: str) -> list[dict]:
    """Full pipeline for one book: clean, find the story, split into passages."""
    paragraphs = to_paragraphs(strip_gutenberg_boilerplate(raw_text))
    start, end = find_story_start(paragraphs), find_story_end(paragraphs)
    story = paragraphs[start:end]

    # Group paragraphs into chapters. Headings become the chapter_hint and are
    # not included in passage text.
    chapters: list[tuple[str, list[str]]] = []
    hint, body = "", []
    for paragraph in story:
        if is_heading(paragraph):
            if body:
                chapters.append((hint, body))
                hint, body = "", []
            # Join a heading with its subtitle: "CHAPTER I" + "JONATHAN HARKER'S JOURNAL"
            hint = f"{hint}: {paragraph}" if hint else paragraph
        else:
            body.append(paragraph)
    if body:
        chapters.append((hint, body))

    passages = []
    for hint, chapter_paragraphs in chapters:
        for chunk in chunk_chapter(chapter_paragraphs):
            text = "\n\n".join(chunk)
            position = len(passages)
            passages.append({
                "id": f"{book['book_id']}-{position:04d}",
                "book_id": book["book_id"],
                "title": book["title"],
                "author": book["author"],
                "genre": book["genre"],
                "position": position,  # order within the book, so "Continue reading" can resume here
                "chapter_hint": tidy_hint(hint),
                "word_count": word_count(text),
                "text": text,
            })
    return passages


def tidy_hint(hint: str) -> str:
    """'CHAPTER IV. THE BLACK SPOT' -> 'Chapter IV. The Black Spot' (max 80 chars)."""
    hint = hint.strip(" .:")[:80]
    if hint.isupper():
        # Title-case words but keep Roman numerals like IV in capitals.
        # Title-case each word but keep Roman numerals like XXXVIII in capitals.
        hint = re.sub(r"[A-Za-z'’]+", lambda m: m[0] if re.fullmatch(r"[IVXLC]+", m[0]) else m[0].capitalize(), hint)
    return hint


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    books = json.loads(BOOKS_JSON.read_text(encoding="utf-8"))
    all_passages: list[dict] = []

    for book in books:
        path = RAW_DIR / f"{book['book_id']}.txt"
        if not path.exists():
            print(f"  ! missing {path.name}, run fetch_books.py first")
            continue
        passages = book_to_passages(book, path.read_text(encoding="utf-8"))
        all_passages.extend(passages)
        first_words = passages[0]["text"][:60].replace("\n", " ") if passages else "(none)"
        print(f"{book['genre']:<9} {len(passages):>5} passages  {book['title'][:40]:<40}  starts: {first_words}")

    # Compact JSON (no indentation): the file is large enough already.
    PASSAGES_JSON.write_text(json.dumps(all_passages, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {len(all_passages)} passages to {PASSAGES_JSON.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
