/**
 * Three icons in the reader's top bar: scroll, single page, two-page spread.
 * The choice is saved with your other settings (and synced). Two pages needs
 * a wide screen; on a narrow one its icon is dimmed and explains why.
 */
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ViewMode } from '@/lib/bookLayout';

const MODES: { mode: ViewMode; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { mode: 'scroll', icon: 'reorder-four-outline', label: 'Scroll' },
  { mode: 'single', icon: 'document-outline', label: 'Single page' },
  { mode: 'spread', icon: 'book-outline', label: 'Two pages' },
];

type Props = { value: ViewMode; canSpread: boolean; ink: string; onInk: string; line: string; onChange: (m: ViewMode) => void };

export function ModeSwitcher({ value, canSpread, ink, onInk, line, onChange }: Props) {
  return (
    <View style={[styles.row, { borderColor: line }]} accessibilityRole="radiogroup" accessibilityLabel="Reading mode">
      {MODES.map(({ mode, icon, label }) => {
        const on = value === mode;
        const disabled = mode === 'spread' && !canSpread;
        return (
          <Pressable
            key={mode}
            onPress={() => !disabled && onChange(mode)}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityHint={disabled ? 'Needs a wider screen: turn your phone sideways' : undefined}
            accessibilityState={{ checked: on, disabled }}
            style={[styles.button, on && { backgroundColor: ink }, disabled && styles.disabled]}
          >
            <Ionicons name={icon} size={19} color={on ? onInk : ink} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 2, gap: 2 },
  button: { width: 44, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
});
