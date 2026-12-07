/**
 * A row of options where exactly one is selected (like iOS's segmented
 * control). Each option is a 44 px tall button.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FONTS, type Palette } from '@/lib/theme';

type Option<T extends string> = { value: T; label: string; fontFamily?: string };

type Props<T extends string> = {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  c: Palette;
};

export function Segmented<T extends string>({ options, value, onChange, c }: Props<T>) {
  return (
    <View style={[styles.row, { borderColor: c.line }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.option, on && { backgroundColor: c.ink }]}
          >
            <Text style={[styles.text, { color: on ? c.paper : c.ink, fontFamily: o.fontFamily ?? FONTS.ui }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 3, gap: 3 },
  option: { flex: 1, minHeight: 44, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  text: { fontSize: 14, textAlign: 'center' },
});
