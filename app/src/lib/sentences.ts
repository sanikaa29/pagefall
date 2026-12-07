/**
 * Splits passage text into sentences, so a card can drop whole sentences when
 * it runs out of room (never cutting one in half). Same rules as
 * split_sentences() in pipeline/make_feed_sample.py.
 */

export type Sentence = { text: string; para: number }; // para = which paragraph it's in

// A full stop after these words doesn't end a sentence ("Mr. Holmes").
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'mme', 'mlle', 'capt', 'col', 'gen', 'lt', 'rev', 'prof', 'sr', 'jr', 'messrs', 'no', 'vol', 'ch', 'esq']);

// . ! or ? plus closing quotes/brackets, then a space and a sentence start.
const SENTENCE_END = /[.!?]["”’')\]]*(?=\s+["“‘'([]?[A-Z0-9])/g;

export function splitSentences(text: string): Sentence[] {
  const result: Sentence[] = [];
  text
    .split('\n\n')
    .filter((p) => p.trim())
    .forEach((paragraph, para) => {
      let start = 0;
      for (const m of paragraph.matchAll(SENTENCE_END)) {
        const end = m.index + m[0].length;
        const words = paragraph.slice(start, m.index + 1).match(/[A-Za-z]+/g);
        const word = words ? words[words.length - 1] : '';
        if (paragraph[m.index] === '.' && (ABBREVIATIONS.has(word.toLowerCase()) || word.length === 1)) continue;
        result.push({ text: paragraph.slice(start, end).trim(), para });
        start = end;
      }
      const tail = paragraph.slice(start).trim();
      if (tail) result.push({ text: tail, para });
    });
  return result;
}

/** Sentences back to text: spaces within a paragraph, a line break between paragraphs. */
export function joinSentences(sentences: Sentence[]): string {
  return sentences.map((s, i) => (i === 0 ? '' : s.para === sentences[i - 1].para ? ' ' : '\n') + s.text).join('');
}

/**
 * Ends like a finished sentence: . ! ? (plus closing quotes), or a broken-off
 * line of dialogue ("I thought you—”). Not "he said:", "Dear Sir," or
 * "he cried out--" (a dash outside quotes introduces speech).
 * Same rule as is_complete() in pipeline/make_feed_sample.py.
 */
export function isComplete(sentence: string): boolean {
  return /([.!?]["”’')\]]*|(—|--)["”’]+)$/.test(sentence.trim());
}
