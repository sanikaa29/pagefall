/**
 * Bottom sheet showing the live taste profile: a bar per genre, the scoring
 * rules, recent events, and buttons to rebuild the feed or reset.
 */
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTaste } from '@/lib/taste';
import { FONTS, GENRES, usePalette } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onRebuild: () => void; // switch the feed to "For you"
};

export function TasteSheet({ visible, onClose, onRebuild }: Props) {
  const c = usePalette();
  const { scores, log, reset } = useTaste();
  const max = Math.max(3, ...GENRES.map((g) => Math.abs(scores[g])));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Tapping the dimmed area closes the sheet. */}
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.paper, borderColor: c.line }]}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: c.ink }]}>Your taste, live</Text>
          <Pill label="Close" onPress={onClose} />
        </View>

        {GENRES.map((g) => (
          <View key={g} style={styles.row}>
            <Text style={[styles.rowLabel, { color: c.ink }]}>{g}</Text>
            <View style={[styles.bar, { backgroundColor: c.line }]}>
              <View
                style={{ height: '100%', width: `${(Math.max(0, scores[g]) / max) * 100}%`, backgroundColor: c.genre[g] }}
              />
            </View>
            <Text style={[styles.rowValue, { color: c.mute }]}>{scores[g]}</Text>
          </View>
        ))}

        <Text style={[styles.note, { color: c.mute }]}>
          Reading over 4 s adds +1, a skip under 1.5 s subtracts 0.5, Save adds 2, a heart adds 2.5, Continue adds 3. This toy
          version becomes an embedding-based taste vector in Step 5.
        </Text>

        <View style={styles.buttons}>
          <Pressable onPress={onRebuild} style={[styles.prim, { backgroundColor: c.ink }]} accessibilityRole="button">
            <Text style={[styles.primText, { color: c.paper }]}>Rebuild feed for me</Text>
          </Pressable>
          <Pill label="Reset" onPress={reset} />
        </View>

        <ScrollView style={styles.log}>
          {log.map((line, i) => (
            <Text key={i} style={[styles.logLine, { color: c.mute }]}>
              {line}
            </Text>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  const c = usePalette();
  return (
    <Pressable onPress={onPress} style={[styles.pill, { borderColor: c.line }]} accessibilityRole="button">
      <Text style={[styles.pillText, { color: c.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#0008' },
  sheet: {
    maxHeight: '88%',
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    padding: 20,
    paddingBottom: 34,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 },
  rowLabel: { width: 84, fontFamily: FONTS.ui, fontSize: 13 },
  bar: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  rowValue: { width: 34, textAlign: 'right', fontFamily: FONTS.ui, fontSize: 13 },
  note: { fontFamily: FONTS.ui, fontSize: 13, marginTop: 12, lineHeight: 19 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 14 },
  prim: { borderRadius: 12, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  primText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 13 },
  log: { marginTop: 10, maxHeight: 120 },
  logLine: { fontFamily: FONTS.ui, fontSize: 12, marginVertical: 1 },
});
