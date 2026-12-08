/**
 * Top bar: the Pagefall wordmark, the streak badge, icon buttons for the
 * Bookshelf, Your taste and Settings, and a horizontal row of chips:
 * a search button (vibe search), "For you", "Mood" (opens the mood picker;
 * shows the mood once one is chosen), "All", then one per genre. Genre
 * chips filter the feed; For you and moods are ranked by the recommender.
 *
 * It sits on the genre background, so it takes its colours from the current
 * theme. In compact mode (short screens, landscape) everything goes on one row.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MOODS, moodOf, type FeedFilter } from '@/lib/ai';
import { FONTS, GENRES } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';
import { StreakBadge } from './StreakBadge';

// The chips, in order. 'Mood' opens the mood picker instead of choosing a feed.
const CHIPS = ['For you', 'Mood', 'All', ...GENRES] as const;

type Props = {
  active: FeedFilter;
  onSelect: (filter: FeedFilter) => void;
  onOpenMood: () => void;
  onOpenSearch: () => void;
  onOpenTaste: () => void;
  onOpenShelf: () => void;
  onOpenSettings: () => void;
  onStreak: () => void;
  theme: GenreTheme;
  compact: boolean;
  gutter: number;
};

export function Header(props: Props) {
  const { active, onSelect, theme, compact, gutter } = props;
  const ink = theme.screenInk;
  const faint = ink + '33'; // ~20% opacity, for outlines

  const tools = (
    <View style={styles.row}>
      <StreakBadge color={ink} onPress={props.onStreak} />
      <IconButton icon="library-outline" label="Bookshelf" color={ink} onPress={props.onOpenShelf} />
      <IconButton icon="pulse-outline" label="Your taste" color={ink} onPress={props.onOpenTaste} />
      <IconButton icon="settings-outline" label="Settings" color={ink} onPress={props.onOpenSettings} />
    </View>
  );

  const chips = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
      style={compact ? styles.chipsCompact : undefined}
    >
      <Pressable
        onPress={props.onOpenSearch}
        accessibilityRole="button"
        accessibilityLabel="Search by vibe"
        style={[styles.chip, styles.searchChip, { borderColor: faint }]}
      >
        <Ionicons name="search" size={18} color={ink} />
      </Pressable>
      {CHIPS.map((f) => {
        const mood = MOODS.find((m) => m.id === moodOf(active));
        const on = f === 'Mood' ? !!mood : f === active;
        const label = f === 'Mood' ? (mood ? mood.label : 'Mood') : f;
        return (
          <Pressable
            key={f}
            onPress={() => (f === 'Mood' ? props.onOpenMood() : onSelect(f))}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityHint={f === 'Mood' ? 'Choose a mood for the feed' : undefined}
            accessibilityLabel={f === 'Mood' && mood ? `Mood: ${mood.label}` : f}
            style={[styles.chip, styles.chipRow, { borderColor: on ? ink : faint, backgroundColor: on ? ink : 'transparent' }]}
          >
            {/* The selected chip is "inverted": screen colour on ink. */}
            {f === 'Mood' ? <Ionicons name={mood ? mood.icon : 'color-palette-outline'} size={15} color={on ? theme.screen[0] : ink} /> : null}
            <Text style={[styles.chipText, { color: on ? theme.screen[0] : ink }]}>{label}</Text>
            {f === 'Mood' ? <Ionicons name="chevron-down" size={13} color={on ? theme.screen[0] : ink} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );

  if (compact) {
    return (
      <View style={[styles.row, { paddingHorizontal: gutter, paddingVertical: 6, gap: 10 }]}>
        <Text style={[styles.brand, { color: ink }]}>Pagefall</Text>
        {chips}
        {tools}
      </View>
    );
  }

  return (
    <View style={{ paddingHorizontal: gutter, paddingTop: 8, paddingBottom: 8 }}>
      <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 6 }]}>
        <Text style={[styles.brand, { color: ink }]}>Pagefall</Text>
        {tools}
      </View>
      {chips}
    </View>
  );
}

type IconName = ComponentProps<typeof Ionicons>['name'];

/** A 44 px round icon button with a spoken label. */
function IconButton({ icon, label, color, onPress }: { icon: IconName; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.icon, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  brand: { fontFamily: FONTS.proseMedium, fontSize: 21 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8 },
  chipsCompact: { flex: 1 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 15, minHeight: 44, justifyContent: 'center' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  searchChip: { width: 44, paddingHorizontal: 0, alignItems: 'center' },
  chipText: { fontFamily: FONTS.ui, fontSize: 13 },
});
