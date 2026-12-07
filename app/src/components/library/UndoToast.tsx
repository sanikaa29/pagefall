/**
 * "Removed from Saved · Undo" bar. It hides itself after 4 seconds.
 */
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FONTS, type Palette } from '@/lib/theme';

export type Removed = { label: string; undo: () => void };

type Props = { removed: Removed | null; onDone: () => void; c: Palette; bottom: number };

export function UndoToast({ removed, onDone, c, bottom }: Props) {
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [removed, onDone]);

  if (!removed) return null;
  return (
    <View style={[styles.toast, { backgroundColor: c.ink, bottom }]}>
      <Text style={[styles.text, { color: c.paper }]}>{removed.label}</Text>
      <Pressable
        onPress={() => {
          removed.undo();
          onDone();
        }}
        accessibilityRole="button"
        style={styles.undo}
      >
        <Text style={[styles.undoText, { color: c.paper }]}>Undo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingLeft: 16,
    paddingRight: 4,
  },
  text: { fontFamily: FONTS.ui, fontSize: 14 },
  undo: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  undoText: { fontFamily: FONTS.uiMedium, fontSize: 14, textDecorationLine: 'underline' },
});
