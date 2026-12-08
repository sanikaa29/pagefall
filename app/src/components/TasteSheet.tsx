/**
 * Bottom sheet "Your taste": what your taste vector is closest to.
 *
 * Your taste is a 384-number vector in the cloud, nudged by every reading
 * event (see the migration's nudge_taste_vector). A vector isn't readable on
 * its own, so we show its similarity to each genre (the average of that
 * genre's cards) and each mood, from the database's my_taste(). Also: the
 * rules, the recent signals logged on this phone, and "Rebuild feed for me".
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchMyTaste, type TasteRow } from '@/lib/ai';
import { useTaste } from '@/lib/taste';
import { FONTS, usePalette, type Genre } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onRebuild: () => void; // switch the feed to "For you"
};

export function TasteSheet({ visible, onClose, onRebuild }: Props) {
  const c = usePalette();
  const { log, reset } = useTaste();
  // null = loading; 'offline' = couldn't reach the cloud.
  const [rows, setRows] = useState<TasteRow[] | 'offline' | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    fetchMyTaste().then((r) => !cancelled && setRows(r ?? 'offline'));
    return () => {
      cancelled = true;
      setRows(null);
    };
  }, [visible]);

  const group = (kind: TasteRow['kind']) => (Array.isArray(rows) ? rows.filter((r) => r.kind === kind) : []);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Tapping the dimmed area closes the sheet. */}
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.paper, borderColor: c.line }]}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: c.ink }]}>Your taste</Text>
          <Pill label="Close" onPress={onClose} />
        </View>

        <ScrollView style={{ flexGrow: 0 }}>
          {rows === null ? (
            <ActivityIndicator color={c.ink} style={{ marginVertical: 20 }} />
          ) : rows === 'offline' ? (
            <Text style={[styles.note, { color: c.mute }]}>Connect to the internet to see your taste.</Text>
          ) : rows.length === 0 ? (
            <Text style={[styles.note, { color: c.mute }]}>
              Your taste forms as you read: read a card for a few seconds, or heart, save or continue one.
            </Text>
          ) : (
            <>
              <Text style={[styles.section, { color: c.mute }]}>
                CLOSEST GENRES · from {rows[0].events} {rows[0].events === 1 ? 'signal' : 'signals'}
              </Text>
              {group('genre').map((r) => (
                <Bar key={r.label} label={r.label} score={r.score} color={c.genre[r.label as Genre] ?? c.ink} />
              ))}
              <Text style={[styles.section, { color: c.mute }]}>CLOSEST MOODS</Text>
              {group('mood').map((r) => (
                <Bar key={r.label} label={r.label} score={r.score} color={c.ink} />
              ))}
            </>
          )}

          <Text style={[styles.note, { color: c.mute }]}>
            Your taste is a vector built from the passages you read. It moves toward a card when you read it for over 4 s (+1),
            save it (+2), heart it (+2.5) or continue it (+3), and away when you skip (-0.5). For you ranks cards by how close
            they are, plus the AI hook score, with some surprises from other genres.
          </Text>

          <View style={styles.buttons}>
            <Pressable onPress={onRebuild} style={[styles.prim, { backgroundColor: c.ink }]} accessibilityRole="button">
              <Text style={[styles.primText, { color: c.paper }]}>Rebuild feed for me</Text>
            </Pressable>
            <Pill label="Clear log" onPress={reset} />
          </View>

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

/** One row: label, a bar (0-1, 1 = your closest), no number (it's relative). */
function Bar({ label, score, color }: { label: string; score: number; color: string }) {
  const c = usePalette();
  return (
    <View style={styles.row} accessibilityLabel={`${label}: ${Math.round(score * 100)}%`}>
      <Text style={[styles.rowLabel, { color: c.ink }]}>{label}</Text>
      <View style={[styles.bar, { backgroundColor: c.line }]}>
        <View style={{ height: '100%', width: `${Math.max(4, score * 100)}%`, backgroundColor: color }} />
      </View>
    </View>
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
  rowLabel: { width: 100, fontFamily: FONTS.ui, fontSize: 13 },
  section: { fontFamily: FONTS.uiMedium, fontSize: 12, letterSpacing: 0.8, marginTop: 6, marginBottom: 2 },
  bar: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  note: { fontFamily: FONTS.ui, fontSize: 13, marginTop: 12, lineHeight: 19 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 14 },
  prim: { borderRadius: 12, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  primText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 13 },
  logLine: { fontFamily: FONTS.ui, fontSize: 12, marginVertical: 1 },
});
