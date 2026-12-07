/**
 * One button in the card's right-hand icon column (Heart, Save, Share):
 * a 48 px round touch target with an icon and a small label under it.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FONTS } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  icon: IconName;
  label: string;
  onPress: () => void;
  color: string; // icon colour
  labelColor: string;
  ringColor: string; // faint circle behind the icon
  active?: boolean; // for screen readers: is it switched on?
};

export const TOUCH = 48; // ≥ 44 px, the minimum comfortable touch size

export function RailButton({ icon, label, onPress, color, labelColor, ringColor, active }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={4}
      style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.ring, { backgroundColor: ringColor }]}>
        <Ionicons name={icon} size={25} color={color} />
      </View>
      <Text style={[styles.label, { color: labelColor }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', minWidth: TOUCH },
  ring: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: FONTS.ui, fontSize: 11, marginTop: 3 },
});
