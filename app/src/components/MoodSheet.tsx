/**
 * The mood picker: a bottom sheet with the seven moods. Picking one switches
 * the feed to it ("mood:cozy"): match_feed ranks the cards by how close they
 * are to that mood's vector (made offline from a description and the cards
 * the AI tagged with the mood), plus the hook score.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MOODS, moodOf, type FeedFilter } from '@/lib/ai';
import { FONTS, usePalette } from '@/lib/theme';

type Props = {
  visible: boolean;
  active: FeedFilter;
  onClose: () => void;
  onPick: (filter: FeedFilter) => void;
};

export function MoodSheet({ visible, active, onClose, onPick }: Props) {
  const c = usePalette();
  const current = moodOf(active);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.paper, borderColor: c.line }]}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: c.ink }]}>What are you in the mood for?</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
            <Ionicons name="close" size={22} color={c.ink} />
          </Pressable>
        </View>
        <View style={styles.grid}>
          {MOODS.map((m) => {
            const on = m.id === current;
            return (
              <Pressable
                key={m.id}
                onPress={() => onPick(`mood:${m.id}`)}
                accessibilityRole="button"
                accessibilityLabel={m.label}
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [
                  styles.mood,
                  { borderColor: on ? c.ink : c.line, backgroundColor: on ? c.ink : 'transparent', opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Ionicons name={m.icon} size={20} color={on ? c.paper : c.ink} />
                <Text style={[styles.moodText, { color: on ? c.paper : c.ink }]}>{m.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.note, { color: c.mute }]}>
          The feed follows the mood: cards are ranked by how close they feel to it, using the AI&apos;s reading of every passage.
        </Text>
        {current ? (
          <Pressable onPress={() => onPick('For you')} accessibilityRole="button" style={[styles.clear, { borderColor: c.line }]}>
            <Text style={[styles.moodText, { color: c.ink }]}>Back to For you</Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#0008' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    padding: 20,
    paddingBottom: 34,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 20, flex: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  mood: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, minHeight: 48 },
  moodText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  note: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19, marginTop: 16 },
  clear: { borderWidth: 1, borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
});
