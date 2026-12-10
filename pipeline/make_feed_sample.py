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
  5. Give each hook a `card_text`: the best 100-160 word window of the
     passage, so the feed card fits one screen without a "…" (see
     card_window). The reader still shows the full passage.

Only hooks appear as cards in the feed; continuations are for the reader.

The hook score is a deliberately simple heuristic. Step 5: once
pick_feed_cards.py has written data/feed_cards.json, each book's hooks are
instead its HOOKS_PER_BOOK best AI-scored cards (with their AI card_text,
setup line and moods); the rule is only the fallback.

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
FEED_CARDS = ROOT / "data" / "feed_cards.json"  # Step 5: the AI's picks (pick_feed_cards.py)

HOOKS_PER_BOOK = 13   # feed cards per book
CONTINUATION = 2      # passages stored after each hook, for the reader
SPOILER_ZONE = 0.15   # skip the last 15% of each book
MAX_BYTES = 4_000_000

QUOTES = "\"“‘'"

CARD_MIN_WORDS = 100  # card_text window size
CARD_MAX_WORDS = 160
MIN_END_WORDS = 4  # a card never ends on a scrap like "Hi!" or "No."

# The smallest card we design for: an iPhone SE (375x667) at the app's 14 px
# minimum Medium text size. Measured in the web build: the text box is 283 px
# wide and 403 px tall; Literata at 14 px averages ~6.6 px per character and
# lines are 22 px apart: about 43 characters per line, 18 lines. We plan for
# 41 x 17, a small safety margin (real word-wrap is less tidy than our
# estimate), which also covers slightly smaller Android phones (360x640).
SE_CHARS_PER_LINE = 41
SE_LINES = 17
SE_TARGET_WORDS = 90  # a card showing fewer words than this is too thin to hook


def sentences(text: str) -> list[str]:
    """Rough sentence split on . ! ? followed by a space."""
    return [s for s in re.split(r"(?<=[.!?])[\"”’]?\s+", text) if s.strip()]


# ---- Cliffhanger card text -------------------------------------------------

# A full stop after these words doesn't end a sentence ("Mr. Holmes").
ABBREVIATIONS = {"mr", "mrs", "ms", "dr", "st", "mme", "mlle", "capt", "col", "gen", "lt",
                 "rev", "prof", "sr", "jr", "messrs", "no", "vol", "ch", "esq"}

# A sentence ends at . ! ? (plus any closing quotes or brackets), followed by
# a space and then something that can start a sentence.
SENTENCE_END = re.compile(r"[.!?][\"”’')\]]*(?=\s+[\"“‘'(\[]?[A-Z0-9])")


def split_sentences(paragraph: str) -> list[str]:
    """Split one paragraph into full sentences, skipping "Mr." and initials like "J."."""
    result, start = [], 0
    for m in SENTENCE_END.finditer(paragraph):
        last_word = re.findall(r"[A-Za-z]+", paragraph[start: m.start() + 1])
        word = last_word[-1] if last_word else ""
        if paragraph[m.start()] == "." and (word.lower() in ABBREVIATIONS or len(word) == 1):
            continue
        result.append(paragraph[start: m.end()].strip())
        start = m.end()
    tail = paragraph[start:].strip()
    if tail:
        result.append(tail)
    return result


def is_complete(sentence: str) -> bool:
    """Ends like a finished sentence: . ! ? (plus closing quotes), or a broken-off
    line of dialogue ("I thought you—”). A dash outside quotes ("he cried out--")
    introduces speech, so it doesn't count."""
    return bool(re.search(r"([.!?][\"”’')\]]*|(—|--)[\"”’]+)$", sentence))


def good_ending(sentence: str) -> bool:
    """A sentence a card can end on: complete, and not a very short line
    ("Hi!", "Yes, sir."), which reads like the card was cut off."""
    return is_complete(sentence) and len(sentence.split()) >= MIN_END_WORDS


def suspense(sentence: str, is_dialogue: bool) -> float:
    """How much a closing sentence makes you want to read on.

    A simple rule for now: questions, exclamations and broken-off lines ("—")
    score highest, a line of dialogue a little less, plain statements zero.
    In Step 5 the AI hook score replaces this rule.
    """
    end = sentence.rstrip("\"”’')] ")
    if end.endswith(("?", "!", "—", "--")):
        return 1.0
    return 0.6 if is_dialogue else 0.0


def lines_needed(paragraph: str) -> int:
    """How many lines a paragraph takes on the SE card (greedy word wrap).

    This is where short dialogue lines cost space: "Hark!" alone still takes
    a whole line.
    """
    lines, used = 1, 0
    for word in paragraph.split():
        if used and used + 1 + len(word) > SE_CHARS_PER_LINE:
            lines, used = lines + 1, len(word)
        else:
            used += (1 if used else 0) + len(word)
    return lines


def se_words(units: list[tuple[int, str]], opening: bool) -> int:
    """How many words of this window an iPhone SE card would show at 14 px.

    Mirrors the app's FittedProse: if the window needs more than SE_LINES
    lines, whole sentences are dropped (from the start, or from the end for an
    opening passage) until it fits. One very long sentence is expensive here:
    it can only be kept or dropped whole.
    """
    window = list(units)
    while window:
        paragraphs: dict[int, str] = {}
        for p_index, sentence in window:
            paragraphs[p_index] = (paragraphs[p_index] + " " + sentence) if p_index in paragraphs else sentence
        if sum(lines_needed(p) for p in paragraphs.values()) <= SE_LINES:
            return sum(len(sentence.split()) for _, sentence in window)
        window = window[:-1] if opening else window[1:]
    return 0


def sentence_units(text: str) -> tuple[list[str], list[tuple[int, str]]]:
    """The passage's paragraphs, and every sentence with the paragraph it belongs to."""
    paragraphs = [p for p in text.split("\n\n") if p.strip()]
    units: list[tuple[int, str]] = []
    for p_index, para in enumerate(paragraphs):
        units += [(p_index, s) for s in split_sentences(para)]
    return paragraphs, units


def ending_choices(text: str, opening: bool) -> list[int]:
    """Sentences a card can end on: a CARD_MIN_WORDS+ window of full sentences fits
    before them (for a book's opening passage, the window must start at the top)."""
    _, units = sentence_units(text)
    total, choices = 0, []
    for j, (_, sentence) in enumerate(units):
        total += len(sentence.split())
        if total >= CARD_MIN_WORDS and good_ending(sentence) and (not opening or total <= CARD_MAX_WORDS):
            choices.append(j)
    return choices


def card_window(text: str, opening: bool, end_at: int | None = None) -> str:
    """The best CARD_MIN_WORDS-CARD_MAX_WORDS window of full sentences.

    Every run of whole sentences in that size range is a candidate. Each one is
    scored on:
      - Small screens: how many words an iPhone SE card would still show
        (se_words). Windows that keep SE_TARGET_WORDS or more get a bonus big
        enough to beat any window that doesn't, so they always win when one
        exists; among the rest, more visible words is better. This is what
        penalises runs of short dialogue lines and very long sentences.
      - The cliffhanger: how suspenseful the last sentence is (the SE card
        keeps the ending, so this still shows on small phones).
      - Small bonuses for starting at the beginning of a paragraph (cleaner
        to read cold) and for being longer (big phones show it all).
    A book's opening passage always starts at its first sentence, because
    first lines are famous hooks.
    `end_at` (Step 5): the index of the sentence the AI picked as the
    cliffhanger; only windows ending there are considered, and the rule
    above just picks where the window starts.
    Paragraph breaks inside the window are kept.
    """
    paragraphs, units = sentence_units(text)
    words = [len(s.split()) for _, s in units]

    best, best_score = None, -1.0
    for i in range(len(units)):
        if opening and i > 0:
            break
        total = 0
        for j in range(i, len(units)):
            total += words[j]
            if total > CARD_MAX_WORDS:
                break
            p_index, last = units[j]
            if total < CARD_MIN_WORDS or not good_ending(last):
                continue
            if end_at is not None and j != end_at:
                continue  # Step 5: the AI chose the sentence the card ends on
            paragraph_start = i == 0 or units[i - 1][0] != units[i][0]
            # Dialogue: the sentence has a quote mark, or its paragraph opens with one.
            dialogue = paragraphs[p_index].lstrip()[:1] in QUOTES or any(q in last for q in "\"“”")
            on_se = se_words(units[i: j + 1], opening)
            score = (
                3.0 * (on_se >= SE_TARGET_WORDS)              # fits a small phone well: always preferred
                + 1.0 * min(on_se, SE_TARGET_WORDS) / SE_TARGET_WORDS  # otherwise, the closer the better
                + 2.0 * suspense(last, dialogue)              # cliffhanger ending
                + 0.5 * paragraph_start
                + 0.5 * total / CARD_MAX_WORDS
            )
            if score > best_score:
                best, best_score = (i, j), score
    if best is None and end_at is not None:
        return card_window(text, opening)  # no window ends there: use the rule instead
    if best is None and opening:
        return card_window(text, opening=False)  # the first lines are too long: use any window
    if best is None:
        # No window fits (very long sentences, or a short passage): the whole
        # passage, cut back to its last good ending if it ends on a scrap.
        ends = [j for j, (_, s) in enumerate(units) if good_ending(s) and sum(words[: j + 1]) >= CARD_MIN_WORDS // 2]
        if not ends or ends[-1] == len(units) - 1:
            return text
        best = (0, ends[-1])

    # Rebuild the text, joining sentences of the same paragraph with spaces.
    out, prev_para = "", None
    for p_index, sentence in units[best[0]: best[1] + 1]:
        out += ("" if prev_para is None else " " if p_index == prev_para else "\n\n") + sentence
        prev_para = p_index
    return out


def card_se_words(card_text: str, full_text: str, position: int) -> int:
    """Words of a finished card an iPhone SE shows at 14 px (as the app's FittedProse decides)."""
    paras = [x for x in card_text.split("\n\n") if x.strip()]
    keeps_start = position == 0 and full_text.startswith(card_text[:40])
    return se_words([(k, s) for k, para in enumerate(paras) for s in split_sentences(para)], keeps_start)


def ai_card_window(text: str, position: int, end_at: int | None) -> str:
    """The card ending on the AI's cliffhanger, unless that can't fit a small
    phone (only long sentences lead up to it): then the rule's window, if it
    fits better. If the AI picked a very short line ("Hi!"), the card ends on
    the last good sentence before it instead."""
    opening = position == 0
    if end_at is not None:
        _, units = sentence_units(text)
        while end_at > 0 and end_at < len(units) and not good_ending(units[end_at][1]):
            end_at -= 1
    ai = card_window(text, opening, end_at=end_at)
    ai_fit = card_se_words(ai, text, position)
    if ai_fit >= SE_TARGET_WORDS:
        return ai
    rule = card_window(text, opening)
    return rule if card_se_words(rule, text, position) > ai_fit else ai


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


def pick_for_book(passages: list[dict], hooks_per_book: int = HOOKS_PER_BOOK) -> tuple[list[dict], set[str]]:
    """Return (all passages to store for this book, ids of the hook passages).

    upload_to_supabase.py calls this with more hooks per book: the database
    has no app-size limit.
    """
    passages = sorted(passages, key=lambda p: p["position"])
    usable = passages[: int(len(passages) * (1 - SPOILER_ZONE))]
    # Leave room after each hook for its continuation.
    candidates = usable[: len(usable) - CONTINUATION]
    if not candidates:
        return [], set()

    segment = len(candidates) / hooks_per_book
    hooks = []
    for i in range(hooks_per_book):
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


def ai_hooks(passages: list[dict], ai_cards: dict[str, dict]) -> tuple[list[dict], set[str]]:
    """Like pick_for_book, but the hooks are the book's best AI-scored cards."""
    passages = sorted(passages, key=lambda p: p["position"])
    mine = [p for p in passages if p["id"] in ai_cards and ai_cards[p["id"]]["hook_score"] is not None]
    mine.sort(key=lambda p: -ai_cards[p["id"]]["hook_score"])
    hooks = mine[:HOOKS_PER_BOOK]
    if len(hooks) < HOOKS_PER_BOOK:  # not all scored yet: top up with the rule's picks
        _, rule_ids = pick_for_book(passages)
        chosen = {h["id"] for h in hooks}
        hooks += [p for p in passages if p["id"] in rule_ids and p["id"] not in chosen][: HOOKS_PER_BOOK - len(hooks)]
    keep: dict[int, dict] = {}
    for hook in hooks:
        for p in passages[hook["position"]: hook["position"] + 1 + CONTINUATION]:
            keep[p["position"]] = p
    return [keep[k] for k in sorted(keep)], {h["id"] for h in hooks}


def main() -> None:
    ai_cards = json.loads(FEED_CARDS.read_text(encoding="utf-8")) if FEED_CARDS.exists() else {}
    all_passages = json.loads(PASSAGES_JSON.read_text(encoding="utf-8"))
    books = json.loads(BOOKS_JSON.read_text(encoding="utf-8"))

    by_book: dict[int, list[dict]] = defaultdict(list)
    for p in all_passages:
        by_book[p["book_id"]].append(p)

    out_books = {}
    out_passages = []
    for book in books:
        stored, hook_ids = ai_hooks(by_book[book["book_id"]], ai_cards) if ai_cards else pick_for_book(by_book[book["book_id"]])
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
            is_hook = p["id"] in hook_ids
            out_passages.append({
                "id": p["id"],
                "book_id": p["book_id"],
                "position": p["position"],
                "chapter_hint": p["chapter_hint"],
                "word_count": p["word_count"],
                "hook": is_hook,  # True = show as a feed card
                "hook_score": hook_score(p["text"]),
                "text": p["text"],
            })
            if is_hook and p["id"] in ai_cards:  # Step 5: the AI's card, setup line and moods
                ai = ai_cards[p["id"]]
                out_passages[-1].update(card_text=ai["card_text"], hook_score=ai["hook_score"],
                                        setup=ai["setup"], moods=ai["moods"])
            elif is_hook:  # only feed cards need a card window
                out_passages[-1]["card_text"] = card_window(p["text"], opening=p["position"] == 0)

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps({"books": out_books, "passages": out_passages}, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_text(data, encoding="utf-8")

    size = len(data.encode("utf-8"))
    hooks = sum(p["hook"] for p in out_passages)
    print(f"{len(out_books)} books, {len(out_passages)} passages ({hooks} feed cards), {size / 1e6:.2f} MB")
    cards = [p for p in out_passages if p["hook"]]
    fitted = [p for p in cards if p["card_text"] != p["text"]]
    cliff = [p for p in fitted if re.search(r"[?!—\"”]|--", p["card_text"].rstrip()[-3:])]
    lengths = sorted(len(p["card_text"].split()) for p in fitted)
    print(f"card_text: {len(fitted)}/{len(cards)} cards fitted to {CARD_MIN_WORDS}-{CARD_MAX_WORDS} words "
          f"(median {lengths[len(lengths) // 2]}), {len(cliff)} end on a suspenseful line")
    # Predicted words on an iPhone SE card at 14 px, using the same model as the scoring.
    se = sorted(card_se_words(p["card_text"], p["text"], p["position"]) for p in cards)
    print(f"predicted on iPhone SE at 14 px: median {se[len(se) // 2]} words, lowest {se[0]}, "
          f"{sum(w >= SE_TARGET_WORDS for w in se)}/{len(se)} cards at {SE_TARGET_WORDS}+")
    if size > MAX_BYTES:
        raise SystemExit(f"Too big: {size:,} bytes (limit {MAX_BYTES:,}). Lower HOOKS_PER_BOOK.")


if __name__ == "__main__":
    main()
