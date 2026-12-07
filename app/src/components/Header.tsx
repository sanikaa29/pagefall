/**
 * Top bar: the Pagefall wordmark, a "Your taste" button, and a horizontal row
 * of chips: "For you", "All", then one per genre.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FONTS, GENRES, usePalette } from '@/lib/theme';

export const FILTERS = ['For you', 'All', ...GENRES] as const;
export type Filter = (typeof FILTERS)[number];

type Props = {
  active: Filter;
  onSelect: (filter: Filter) => void;
  onOpenTaste: () => void;
};

export function Header({ active, onSelect, onOpenTaste }: Props) {
  const c = usePalette();
  return (
    <View style={styles.wrap}>
      <View style={styles.brandRow}>
        <Text style={[styles.brand, { color: c.ink }]}>Pagefall</Text>
        <Text style={[styles.small, { color: c.mute }]}>public-domain passages</Text>
        <Pressable
          onPress={onOpenTaste}
          style={[styles.pill, { borderColor: c.line, backgroundColor: c.chip }]}
          accessibilityRole="button"
        >
          <Text style={[styles.pillText, { color: c.ink }]}>Your taste</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {FILTERS.map((f) => {
          const on = f === active;
          return (
            <Pressable
              key={f}
              onPress={() => onSelect(f)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[
                styles.chip,
                { borderColor: on ? c.ink : c.line, backgroundColor: on ? c.ink : c.chip },
              ]}
            >
              <Text style={[styles.chipText, { color: on ? c.paper : c.ink }]}>{f}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  brand: { fontFamily: FONTS.proseMedium, fontSize: 20 },
  small: { fontFamily: FONTS.ui, fontSize: 12 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 13 },
  chips: { gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' },
  chipText: { fontFamily: FONTS.ui, fontSize: 13 },
});
