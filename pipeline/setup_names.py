"""Deterministic name check for setup lines.

Every capitalized name in a card's setup line must appear in that card's own
text, or the line is hidden: the LLM fact-checker sometimes lets a name from
outside the card through (e.g. "Mr. Collins proposes..." on a card where Mr.
Bennet speaks). Titles count as part of the name: "Mr. Collins" needs
"Mr. Collins" (or "Mr Collins") in the card, not just "Collins".
"""

from __future__ import annotations

import re

TITLES = {
    "Mr", "Mrs", "Ms", "Miss", "Dr", "Sir", "Lady", "Lord", "Captain", "Colonel", "Major",
    "Professor", "St", "Count", "Countess", "Father", "Mother", "Queen", "King", "Prince",
    "Princess", "Duke", "Duchess", "Madame", "Monsieur", "Mademoiselle", "Uncle", "Aunt",
    "General", "Inspector", "Judge", "Doctor", "Master", "Brother", "Sister", "Reverend",
}
# Ordinary words that start a line with a capital letter.
STARTERS = {
    "A", "An", "The", "One", "Two", "Three", "Four", "Five", "Several", "Some", "Many", "Each",
    "Both", "Another", "His", "Her", "Their", "Its", "Our", "My", "After", "As", "When", "While",
    "In", "On", "At", "During", "Despite", "With", "Without", "Amid", "Before", "Upon", "From",
    "Young", "Old", "Alone", "Lost", "Inside", "Outside", "Under", "Over", "Through", "Back",
}
WORD = re.compile(r"[A-Za-zÀ-ÿ][\w'’À-ÿ-]*\.?")


def _clean(token: str) -> str:
    token = token.rstrip(".")
    return re.sub(r"['’]s?$", "", token)


def _in_text(phrase: str, text: str) -> bool:
    parts = [re.escape(p) for p in phrase.split()]
    pattern = r"\.?\s+".join(parts)
    # A plural or possessive in the card counts ("Martian" / "Martians", "Holmes" / "Holmes's").
    return re.search(rf"(?<![\w]){pattern}(?:e?s)?(?![\w])", text, re.IGNORECASE) is not None


def missing_names(setup: str, card_text: str) -> list[str]:
    """Names in the setup line that the card text doesn't contain."""
    text = card_text.replace("’", "'")
    tokens = [m.group(0) for m in WORD.finditer(setup.replace("’", "'"))]
    missing: list[str] = []
    sentence_start = True
    i = 0
    while i < len(tokens):
        raw = tokens[i]
        word = _clean(raw)
        start, sentence_start = sentence_start, raw.endswith(".") and _clean(raw) not in TITLES
        i += 1
        if not word[:1].isupper():
            continue
        if word in TITLES and i < len(tokens) and tokens[i][:1].isupper():
            name = f"{word} {_clean(tokens[i])}"
            i += 1
            if not _in_text(name, text):
                missing.append(name)
            continue
        if start and word in STARTERS:
            continue
        # Hyphenated names ("Rikki-tikki") and plain names: the whole word must be in the card.
        if not _in_text(word, text):
            missing.append(word)
    return missing
