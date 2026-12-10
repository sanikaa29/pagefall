/**
 * Splits a book into pages that exactly fit the screen, for the reader's
 * single-page and two-page modes (and for page numbers in scroll mode).
 *
 * How it works:
 *  1. Glyph widths: the width of every common character in the prose font,
 *     measured once per font at 100 px (with a canvas on the web, with hidden
 *     <Text>s on phones: see GlyphProbe). A word's width is the sum of its
 *     letters, scaled to the text size.
 *  2. Line breaking: each paragraph is broken into lines greedily, with a
 *     small safety margin, hyphenating long words (Liang's TeX patterns, from
 *     the `hyphen` package) and breaking after em dashes. The page then draws
 *     exactly these lines, each justified by spreading its words (BookPage),
 *     so what you see always matches the pagination on every platform.
 *  3. Pages: lines are packed into pages of `geometry.lines` lines. Every
 *     chapter starts on a new page with a heading block a whole number of
 *     lines tall, so the text below it stays on the same line grid. A
 *     paragraph isn't left with a single line at the bottom of a page or the
 *     top of the next (orphans and widows), like a printed book.
 *
 * Positions are a passage id + character offset (an Anchor), never a page
 * number: switching modes or text size re-paginates and finds the page that
 * holds the same character.
 *
 * Plain TypeScript (no React Native) so it can be tested in Node.
 */

// Liang's hyphenation patterns for US English (the ones TeX uses).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { hyphenateSync } = require('hyphen/en-us') as { hyphenateSync: (text: string, options?: { hyphenChar?: string }) => string };

/** A spot in the book. offset COVER / TITLE mean the cover and title pages. */
export type Anchor = { pid: string; offset: number };
export const COVER = -2;
export const TITLE = -1;

export type ChapterTitle = { kicker: string | null; title: string | null };

/** One line of text: its words (a hyphenated word ends in "-"), and whether to justify it. */
export type Line = { words: string[]; justify: boolean };

/** A piece of one paragraph on one page. */
export type Block = {
  pid: string;
  start: number; // character offsets in the passage's text
  end: number;
  text: string; // the plain text (for screen readers and word counts)
  indent: boolean; // the paragraph starts here (first-line indent)
  continues: boolean; // the paragraph goes on to the next page
  lines: Line[];
};

export type TextPage = {
  kind: 'text';
  chapter: string; // the passage's chapter_hint
  heading: ChapterTitle | null; // set on a chapter's opening page
  headingLines: number; // lines the heading block takes
  blocks: Block[];
  first: Anchor; // first and last character on the page
  last: Anchor;
  used: number; // text lines used (a short page ends a chapter)
  words: number;
};
export type Page = { kind: 'cover' } | { kind: 'title' } | TextPage | { kind: 'end' };

/** The text area of one page. */
export type Geometry = {
  width: number; // column width, px
  lines: number; // lines per page
  size: number; // font size, px
  line: number; // line height, px
};

/** Glyph widths of one font, at 100 px. */
export type Widths = { key: string; chars: Record<string, number>; avg: number };

/** The minimal passage shape this needs (lib/data.ts Passage fits). */
export type PassageText = { id: string; position: number; chapter_hint: string; text: string };

/** Characters measured per font; anything else counts as the average letter. */
export const CHARSET =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  '‘’“”—–…éèêëàâäçôöîïûüùñæœÉÈÀÇ£§°';

const SAFETY = 0.97; // fill lines to 97% of the width: glyph sums ignore kerning and justification rounding
export const INDENT_EM = 1.5; // first-line indent, in ems
export const INDENT = '  '; // an em space + an en space = 1.5 em (spaces justification doesn't stretch)

// ---- Measuring --------------------------------------------------------------

const wordCache = new Map<string, number>(); // `${font key}|${word}` -> width at 100 px

function wordWidth(word: string, w: Widths): number {
  const key = `${w.key}|${word}`;
  let width = wordCache.get(key);
  if (width === undefined) {
    width = 0;
    for (const ch of word) width += w.chars[ch] ?? w.avg;
    wordCache.set(key, width);
  }
  return width;
}

/** Width of a piece of text at a font size. */
export function textWidth(text: string, w: Widths, size: number): number {
  let width = 0;
  for (const ch of text) width += w.chars[ch] ?? w.avg;
  return (width * size) / 100;
}

/** Glyph widths from a canvas (web only). null where there's no canvas. */
export function canvasWidths(family: string): Widths | null {
  if (typeof document === 'undefined') return null;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.font = `100px "${family}"`;
  const chars: Record<string, number> = {};
  for (const ch of CHARSET) chars[ch] = ctx.measureText(ch).width;
  return finish(family, chars);
}

/** Fill in the average (used for characters outside CHARSET). */
export function finish(key: string, chars: Record<string, number>): Widths {
  const letters = 'etaoinshrdlucmfwypvbgk'.split('').map((c) => chars[c] ?? 50);
  return { key, chars, avg: letters.reduce((a, b) => a + b, 0) / letters.length };
}

// ---- Line breaking ------------------------------------------------------------

/** A line: its [start, end) characters in the paragraph, and the words to draw. */
type Span = { start: number; end: number; words: string[] };

const hyphenCache = new Map<string, string[]>();
/** Where a word may be hyphenated: its pieces ("in", "vol", "un", "tar", "i", "ly"). */
function syllables(word: string): string[] {
  let parts = hyphenCache.get(word);
  if (!parts) {
    parts = /\d/.test(word) || word.length < 6 ? [word] : hyphenateSync(word, { hyphenChar: '\u0001' }).split('\u0001');
    if (hyphenCache.size > 20000) hyphenCache.clear();
    hyphenCache.set(word, parts);
  }
  return parts;
}

/**
 * Greedy line breaks for one paragraph, hyphenating where a word doesn't fit
 * (at least 2 letters before the hyphen and 3 after), and allowing a break
 * after an em dash ("ago—never" can end a line at "ago—"). A "--" is drawn as an em dash.
 */
export function breakLines(text: string, w: Widths, size: number, width: number, firstIndent = 0): Span[] {
  const scale = size / 100;
  const max = (width * SAFETY) / scale; // work in 100 px units
  const space = w.chars[' '] ?? w.avg * 0.5;
  const hyphen = w.chars['-'] ?? w.avg * 0.6;
  const lines: Span[] = [];
  let line: Span | null = null;
  let x = 0;
  const room = () => max - (lines.length === 0 ? firstIndent / scale : 0);

  // Pieces: words, split after em dashes (a piece after a dash is glued to the one before, no space).
  // Gutenberg's "--" is shown as an em dash; `len` keeps offsets in the stored text.
  const pieces: { text: string; at: number; len: number; glued: boolean }[] = [];
  for (const m of text.matchAll(/\S+/g)) {
    let at = m.index ?? 0;
    m[0].split(/(?<=—|--)(?=[^-])/).forEach((part, i) => {
      pieces.push({ text: part.replace(/--/g, '—'), at, len: part.length, glued: i > 0 });
      at += part.length;
    });
  }

  for (let k = 0; k < pieces.length; k++) {
    const piece = pieces[k];
    const ww = wordWidth(piece.text, w);
    const gap = line && !piece.glued ? space : 0;
    if (line && x + gap + ww <= room()) {
      // It fits on this line.
      if (piece.glued) line.words[line.words.length - 1] += piece.text;
      else line.words.push(piece.text);
      x += gap + ww;
      line.end = piece.at + piece.len;
      continue;
    }
    if (line) {
      // Doesn't fit: hyphenate it if the first part (with its hyphen) fits.
      const parts = syllables(piece.text);
      let head = '';
      let used = 0;
      for (let i = 0; i < parts.length - 1; i++) {
        const next = head + parts[i];
        const rest = piece.text.length - next.length;
        if (next.length >= 2 && rest >= 3 && /[a-z]$/i.test(next) && x + gap + wordWidth(next, w) + hyphen <= room()) {
          head = next;
          used = next.length;
        } else if (head) break;
      }
      if (head) {
        if (piece.glued) line.words[line.words.length - 1] += head + '-';
        else line.words.push(head + '-');
        line.end = piece.at + used;
        lines.push(line);
        // The rest of the word starts the next line.
        const tail = piece.text.slice(used);
        line = { start: piece.at + used, end: piece.at + piece.len, words: [tail] };
        x = wordWidth(tail, w);
        continue;
      }
      lines.push(line);
    }
    line = { start: piece.at, end: piece.at + piece.len, words: [piece.text] };
    x = (lines.length === 0 ? firstIndent / scale : 0) + ww;
  }
  if (line) lines.push(line);
  return lines;
}

/** A passage's paragraphs (separated by blank lines), with where each starts in the text. */
export function paragraphs(text: string): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  let at = 0;
  for (const part of text.split('\n\n')) {
    if (part.trim()) out.push({ start: at, text: part });
    at += part.length + 2;
  }
  return out;
}

// ---- Chapters -----------------------------------------------------------------

const LABEL = /^((?:chapter|book|part|volume|letter|stave|act|section)\s+[\w\d]+)[.:\s—–-]*(.*)$/i;

/**
 * "CHAPTER 1. Loomings" -> kicker "Chapter 1", title "Loomings";
 * "Book Second—The Fall: Chapter I—The Evening Of A Day" -> "Chapter I", "The Evening Of A Day";
 * "Chapter XVII" -> kicker only; "THE RED-HEADED LEAGUE" -> title only.
 */
export function parseChapter(hint: string): ChapterTitle {
  const last = hint.split(': ').at(-1)!.trim();
  const m = last.match(LABEL);
  const tidy = (s: string) => (s && s === s.toUpperCase() ? titleCase(s) : s);
  if (!m) return { kicker: null, title: tidy(last) || null };
  // The label's number stays as written ("Chapter XVII", "Letter 4").
  const [word, ...num] = m[1].split(/\s+/);
  return { kicker: `${titleCase(word)} ${num.join(' ')}`, title: tidy(m[2].trim()) || null };
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s—–-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

/** The running head and progress label for a chapter. */
export function chapterLabel(hint: string): string {
  const c = parseChapter(hint);
  return c.title ?? c.kicker ?? '';
}

/** How a chapter heading is drawn (the page component uses the same numbers). */
export function headingMetrics(g: Geometry) {
  const titleSize = Math.round(g.size * 1.32);
  return {
    topLines: g.lines >= 18 ? 3 : 1, // space above the heading
    kickerSize: Math.max(11, Math.round(g.size * 0.72)),
    titleSize,
    titleLine: Math.round(titleSize * 1.3),
    titleWidth: g.width * 0.86,
  };
}

/** Lines a chapter heading takes: blank space, kicker, title, ornament, gap. */
export function headingLines(c: ChapterTitle, g: Geometry, w: Widths): number {
  const m = headingMetrics(g);
  // Italic and medium faces run a little wider than the regular one we measured.
  const titleLines = c.title ? breakLines(c.title, w, m.titleSize * 1.08, m.titleWidth).length : 0;
  const px = (m.topLines + (c.kicker ? 1 : 0) + 2) * g.line + titleLines * m.titleLine;
  return Math.min(Math.ceil(px / g.line), Math.floor(g.lines * 0.6));
}

// ---- Pages --------------------------------------------------------------------

/** Passages split into chapters: a new chapter where chapter_hint changes ('' stays with the one before). */
export function chapters<P extends PassageText>(run: P[]): P[][] {
  const out: P[][] = [];
  for (const p of run) {
    const current = out.at(-1);
    if (current && (p.chapter_hint === '' || p.chapter_hint === current[0].chapter_hint)) current.push(p);
    else out.push([p]);
  }
  return out;
}

/** One chapter's pages. `opening`: it really starts here (not a run that begins mid-chapter). */
export function paginateChapter(group: PassageText[], opening: boolean, g: Geometry, w: Widths): TextPage[] {
  const chapter = group[0].chapter_hint;
  const heading = opening && chapter ? parseChapter(chapter) : null;
  const pages: TextPage[] = [];
  const indentPx = g.size * INDENT_EM;

  let page = newPage(chapter, heading, heading ? headingLines(heading, g, w) : 0);
  let used = page.headingLines;
  const flush = () => {
    if (page.blocks.length) pages.push(close(page, used));
    page = newPage(chapter, null, 0);
    used = 0;
  };

  let firstParagraph = true;
  for (const p of group) {
    for (const para of paragraphs(p.text)) {
      // A chapter's first paragraph isn't indented (printed-book style).
      const indent = !(firstParagraph && opening);
      firstParagraph = false;
      const lines = breakLines(para.text, w, g.size, g.width, indent ? indentPx : 0);
      let i = 0;
      while (i < lines.length) {
        const room = g.lines - used;
        const left = lines.length - i;
        if (room <= 0) {
          flush();
          continue;
        }
        // Orphan: don't start a 3+ line paragraph on the last line of a page.
        if (i === 0 && room === 1 && left >= 3 && used > 0) {
          flush();
          continue;
        }
        let take = Math.min(room, left);
        // Widow: don't carry a paragraph's single last line over to the next page.
        if (left - take === 1 && take >= 3) take -= 1;
        const first = lines[i];
        const last = lines[i + take - 1];
        page.blocks.push({
          pid: p.id,
          start: para.start + first.start,
          end: para.start + last.end,
          text: para.text.slice(first.start, last.end).replace(/\s+/g, ' '),
          indent: indent && i === 0,
          continues: i + take < lines.length,
          // Every line is justified except a paragraph's last.
          lines: lines.slice(i, i + take).map((l, j) => ({ words: l.words, justify: i + j < lines.length - 1 })),
        });
        used += take;
        i += take;
        if (i < lines.length) flush();
      }
    }
  }
  if (page.blocks.length || page.heading) pages.push(close(page, used));
  return pages;
}

function newPage(chapter: string, heading: ChapterTitle | null, lines: number): TextPage {
  const nowhere = { pid: '', offset: 0 };
  return { kind: 'text', chapter, heading, headingLines: lines, blocks: [], first: nowhere, last: nowhere, used: 0, words: 0 };
}

function close(page: TextPage, used: number): TextPage {
  const a = page.blocks[0];
  const b = page.blocks.at(-1);
  return {
    ...page,
    first: a ? { pid: a.pid, offset: a.start } : page.first,
    last: b ? { pid: b.pid, offset: b.end } : page.first,
    used,
    words: page.blocks.reduce((n, bl) => n + bl.text.split(' ').length, 0),
  };
}

export type Run<P extends PassageText> = {
  passages: P[]; // consecutive passages of one book
  startsBook: boolean; // the first is the book's first passage: add the cover and title page
  startsChapter: boolean; // the first starts a chapter (we've seen the passage before it)
  endsBook: boolean; // the last is the book's last passage: add "The End"
};

// Chapters already paginated, by their passages and the page geometry. Loading
// another chapter or turning a page doesn't redo the others.
const chapterCache = new Map<string, TextPage[]>();

/** The run's pages: cover and title page if it starts the book, each chapter, "The End". */
export function paginate<P extends PassageText>(run: Run<P>, g: Geometry, w: Widths): Page[] {
  const pages: Page[] = run.startsBook ? [{ kind: 'cover' }, { kind: 'title' }] : [];
  const geo = `${g.width.toFixed(1)}x${g.lines}@${g.size}/${g.line}:${w.key}`;
  chapters(run.passages).forEach((group, i) => {
    const opening = i > 0 || run.startsBook || run.startsChapter;
    const key = `${group[0].id}..${group.at(-1)!.id}#${group.length}|${opening}|${geo}`;
    let result = chapterCache.get(key);
    if (!result) {
      result = paginateChapter(group, opening, g, w);
      if (chapterCache.size > 400) chapterCache.clear();
      chapterCache.set(key, result);
    }
    pages.push(...result);
  });
  if (run.endsBook) pages.push({ kind: 'end' });
  return pages;
}

// ---- Finding things -----------------------------------------------------------

const positionOf = (pid: string) => Number(pid.split('-')[1]);

/** -1, 0 or 1: is spot a before, at or after spot b? */
export function compare(a: Anchor, b: Anchor): number {
  const d = positionOf(a.pid) - positionOf(b.pid);
  return d !== 0 ? Math.sign(d) : Math.sign(a.offset - b.offset);
}

/** The page showing this spot. */
export function pageOf(pages: Page[], anchor: Anchor): number {
  if (anchor.offset === COVER || anchor.offset === TITLE) {
    const i = pages.findIndex((p) => p.kind === (anchor.offset === COVER ? 'cover' : 'title'));
    if (i >= 0) return i;
  }
  let found = pages.findIndex((p) => p.kind === 'text');
  if (found < 0) return 0;
  pages.forEach((p, i) => {
    if (p.kind === 'text' && p.blocks.length && compare(p.first, anchor) <= 0) found = i;
  });
  return found;
}

/** The spot a page stands for (its first character; the cover and title page have their own). */
export function anchorOf(pages: Page[], index: number, firstPid: string): Anchor {
  const p = pages[index];
  if (!p) return { pid: firstPid, offset: 0 };
  if (p.kind === 'cover') return { pid: firstPid, offset: COVER };
  if (p.kind === 'title') return { pid: firstPid, offset: TITLE };
  if (p.kind === 'text') return p.first;
  // "The End": the last character of the page before.
  for (let i = index - 1; i >= 0; i--) {
    const q = pages[i];
    if (q.kind === 'text') return q.last;
  }
  return { pid: firstPid, offset: 0 };
}

// ---- Estimates ----------------------------------------------------------------

/**
 * Words on a full page: measured from pages already made (full pages only),
 * or, before there are enough, worked out from the line width and an average
 * English word.
 */
export function wordsPerPage(pages: Page[], g: Geometry, w: Widths): number {
  const full = pages.filter((p): p is TextPage => p.kind === 'text' && !p.heading && p.used >= g.lines - 1);
  if (full.length >= 4) return full.reduce((n, p) => n + p.words, 0) / full.length;
  const sample = 'it was the best of times and the worst of times, she said, as they walked along the river ';
  const perWord = textWidth(sample, w, g.size) / sample.trim().split(' ').length;
  return Math.max(20, (g.width * SAFETY) / perWord) * g.lines * 0.9; // ~10% lost to paragraph ends
}

/**
 * Whether the screen suits two pages side by side: landscape screens (a
 * tablet or phone on its side, most computers) or very wide ones. A tablet
 * in portrait gets one big page instead of two short, squat ones.
 */
export function canSpread(width: number, height: number): boolean {
  return width >= 1100 || (width >= 600 && width > height * 1.15);
}
