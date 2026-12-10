/**
 * A card's passage text, sized to its box: it always ends on a full sentence
 * and never needs a "…".
 *
 * The pipeline's card_text (100-160 words) fits a big phone. On a small phone,
 * or with a larger text size, it may not. So we measure the text against its
 * box and, if it's too tall:
 *
 *   1. Shrink the font a little if the card would show fewer than TARGET_WORDS
 *      (too thin to hook anyone), never below the minimum for the reader's
 *      Text size (prose.min). First a guess from the overflow; then, if the
 *      finished card (step 2) is still under TARGET_WORDS, smaller again by
 *      however much those missing words need (area grows with size²).
 *   2. Still too tall? Drop whole sentences, as few as possible:
 *        - Normally from the start, to keep the cliffhanger ending.
 *        - For a book's opening passage from the end, to keep its (often
 *          famous) first line.
 *      We search for the smallest number of sentences to drop: a first guess
 *      from the measured overflow, then narrowing down between "dropped too
 *      few" (overflows) and "dropped enough" (fits), one measurement per try.
 *      The card must end on a finished sentence, so when trimming from the
 *      end we never stop after "…he said:".
 */
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import type { Prose } from '@/lib/layout';
import { isComplete, joinSentences, splitSentences } from '@/lib/sentences';

const TARGET_WORDS = 90; // below this, shrink the font before dropping sentences

type Props = {
  text: string;
  keepStart: boolean; // true = keep the first line, trim from the end
  prose: Prose;
  color: string;
  marginTop: number;
};

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

export function FittedProse({ text, keepStart, prose, color, marginTop }: Props) {
  // Gutenberg writes a dash as "--": show a real em dash.
  const sentences = useMemo(() => splitSentences(text.replace(/--/g, '—')), [text]);
  const [box, setBox] = useState(0); // height available for the text
  const [size, setSize] = useState(prose.size); // font size in use (may shrink)
  const [drop, setDrop] = useState(0); // how many sentences we're dropping now
  // The search: most drops known to overflow, fewest known to fit (Infinity = none yet).
  const [search, setSearch] = useState({ overflows: -1, fits: Infinity });
  // The text's measured height, and for which attempt (size + drop) it was taken.
  const [measured, setMeasured] = useState({ height: 0, attempt: '' });
  const [handled, setHandled] = useState(''); // the last attempt we acted on

  // Start over whenever the space, the text size or the font changes.
  const fitKey = `${box}|${prose.size}|${prose.font.regular}|${text.length}`;
  const [fittedFor, setFittedFor] = useState(fitKey);
  const resetting = fittedFor !== fitKey;
  if (resetting) {
    setFittedFor(fitKey);
    setSize(prose.size);
    setDrop(0);
    setSearch({ overflows: -1, fits: Infinity });
    setMeasured({ height: 0, attempt: '' });
    setHandled('');
  }

  const attempt = `${size}|${drop}`;
  const line = Math.round(size * (prose.line / prose.size)); // keep the font's line spacing
  const shown = keepStart ? sentences.slice(0, sentences.length - drop) : sentences.slice(drop);

  // When trimming from the end, round a drop count up so the card still ends
  // on a finished sentence. (Trimming from the start keeps the pipeline's
  // ending, which is always finished.)
  const validDrop = (n: number) => {
    if (!keepStart) return n;
    while (n < sentences.length - 1 && !isComplete(sentences[sentences.length - 1 - n].text)) n++;
    return n;
  };
  const restart = (newSize: number) => {
    setSize(newSize);
    setDrop(0);
    setSearch({ overflows: -1, fits: Infinity });
  };

  // Act on each new measurement exactly once. (Not while resetting:
  // `measured` still describes the old setup. Setting state during render is
  // fine here: the `handled` guard makes it run once per measurement.)
  const fresh = !resetting && box > 0 && measured.attempt === attempt && measured.height > 0 && handled !== attempt;
  if (fresh) {
    setHandled(attempt);
    const tooTall = measured.height > box + 1;
    const ratio = box / measured.height; // < 1 when too tall: how much of the text fits
    const shownWords = words(joinSentences(shown));

    if (tooTall && drop === 0 && size > prose.min && shownWords * ratio < TARGET_WORDS) {
      // Step 1: shrink. Text area grows with the square of the font size, so
      // scaling by √ratio should make all of it fit; we stop at the minimum.
      restart(Math.max(prose.min, Math.min(size - 0.5, Math.floor(size * Math.sqrt(ratio) * 2) / 2)));
    } else {
      // Step 2: record what this try showed, then pick the next try.
      const known = tooTall
        ? { ...search, overflows: Math.max(search.overflows, drop) }
        : { ...search, fits: Math.min(search.fits, drop) };
      setSearch(known);
      let next: number | null = null;
      if (known.fits === Infinity) {
        // Nothing fits yet: guess from the overflow how many characters fit,
        // and drop sentences until we're under that.
        const chars = shown.reduce((n, s) => n + s.text.length, 0);
        let left = chars;
        let n = 0;
        while (left > chars * ratio && shown.length - n > 1) {
          left -= shown[keepStart ? shown.length - 1 - n : n].text.length;
          n++;
        }
        next = n > 0 ? validDrop(drop + n) : null; // n = 0: only one sentence left; numberOfLines clamps it
      } else if (known.fits - known.overflows > 1) {
        const mid = validDrop(Math.floor((known.fits + known.overflows) / 2)); // narrow the gap
        next = mid < known.fits ? mid : known.fits;
      } else if (drop !== known.fits) {
        next = known.fits; // found it: the fewest drops that fit
      }

      if (next !== null && next !== drop) {
        setDrop(next);
      } else if (drop > 0 && size > prose.min && (tooTall || shownWords < TARGET_WORDS)) {
        // Done, but too thin: shrink by what the missing words need (at least
        // half a pixel, never below the minimum) and search again.
        const wanted = Math.floor(size * Math.sqrt(shownWords / TARGET_WORDS) * 2) / 2;
        restart(Math.max(prose.min, Math.min(size - 0.5, wanted)));
      }
    }
  }

  const onText = (e: LayoutChangeEvent) => setMeasured({ height: e.nativeEvent.layout.height, attempt });

  return (
    <View style={[styles.box, { marginTop }]} onLayout={(e) => setBox(Math.floor(e.nativeEvent.layout.height))}>
      <Text
        // A new key per attempt makes React Native measure (and call onLayout) every time.
        key={`${fitKey}-${attempt}`}
        onLayout={onText}
        // Last resort, if even one sentence is too long for the box.
        numberOfLines={shown.length <= 1 && box > 0 ? Math.max(1, Math.floor(box / line)) : undefined}
        style={{ color, fontFamily: prose.font.regular, fontSize: size, lineHeight: line }}
      >
        {joinSentences(shown)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden' },
});
