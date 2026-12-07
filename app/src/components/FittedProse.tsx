/**
 * A card's passage text, sized to its box: it always ends on a full sentence
 * and never needs a "…".
 *
 * The pipeline's card_text (100-160 words) fits a big phone. On a small phone,
 * or with a larger text size, it may not. So we measure: if the text is taller
 * than its box, we drop whole sentences and measure again.
 *   - Normally we drop from the start, to keep the cliffhanger ending.
 *   - For a book's opening passage we drop from the end instead, to keep its
 *     (often famous) first line.
 */
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import type { Prose } from '@/lib/layout';
import { joinSentences, splitSentences } from '@/lib/sentences';

type Props = {
  text: string;
  keepStart: boolean; // true = keep the first line, trim from the end
  prose: Prose;
  color: string;
  marginTop: number;
};

export function FittedProse({ text, keepStart, prose, color, marginTop }: Props) {
  const sentences = useMemo(() => splitSentences(text), [text]);
  const [box, setBox] = useState(0); // height available for the text
  const [drop, setDrop] = useState(0); // how many sentences we've dropped
  const [measured, setMeasured] = useState({ height: 0, drop: -1 }); // the text's height, and for which `drop`

  // Start over whenever the space, the text size or the font changes.
  const fitKey = `${box}|${prose.size}|${prose.font.regular}|${text.length}`;
  const [fittedFor, setFittedFor] = useState(fitKey);
  const resetting = fittedFor !== fitKey;
  if (resetting) {
    setFittedFor(fitKey);
    setDrop(0);
    setMeasured({ height: 0, drop: -1 });
  }

  const shown = keepStart ? sentences.slice(0, sentences.length - drop) : sentences.slice(drop);

  // Too tall? Estimate how many characters fit (box height / text height of
  // what we have), drop sentences until we're under that, then re-measure.
  // Not while resetting: `measured` still describes the old size or font.
  // (Setting state during render is fine here: it's guarded so it runs once
  // per measurement.)
  if (!resetting && box > 0 && measured.drop === drop && measured.height > box + 1 && shown.length > 1) {
    const chars = shown.reduce((n, s) => n + s.text.length, 0);
    const budget = chars * (box / measured.height);
    let left = chars;
    let n = 0;
    while (left > budget && shown.length - n > 1) {
      left -= shown[keepStart ? shown.length - 1 - n : n].text.length;
      n++;
    }
    setDrop(drop + Math.max(1, n));
  }

  const onText = (e: LayoutChangeEvent) => setMeasured({ height: e.nativeEvent.layout.height, drop });

  return (
    <View style={[styles.box, { marginTop }]} onLayout={(e) => setBox(Math.floor(e.nativeEvent.layout.height))}>
      <Text
        // A new key per attempt makes React Native measure (and call onLayout) every time.
        key={`${fitKey}-${drop}`}
        onLayout={onText}
        // Last resort, if even one sentence is too long for the box.
        numberOfLines={shown.length <= 1 && box > 0 ? Math.max(1, Math.floor(box / prose.line)) : undefined}
        style={{ color, fontFamily: prose.font.regular, fontSize: prose.size, lineHeight: prose.line }}
      >
        {joinSentences(shown)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, overflow: 'hidden' },
});
