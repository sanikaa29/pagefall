/**
 * Shown after the last card of the current filter.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FONTS } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';

export function EndCard({ height, theme, onRestart }: { height: number; theme: GenreTheme; onRestart: () => void }) {
  return (
    <View style={[styles.end, { height }]}>
      <Text style={[styles.title, { color: theme.screenInk }]}>You’ve reached the end of this shelf</Text>
      <Text style={[styles.text, { color: theme.screenInk }]}>Pick another genre, or start over.</Text>
      <Pressable onPress={onRestart} style={[styles.button, { backgroundColor: theme.screenInk }]} accessibilityRole="button">
        <Text style={[styles.buttonText, { color: theme.screen[0] }]}>Start over</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  end: { alignItems: 'center', justifyContent: 'center', padding: 30 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 22, textAlign: 'center', marginBottom: 8 },
  text: { fontFamily: FONTS.ui, fontSize: 15 },
  button: { marginTop: 14, borderRadius: 12, minHeight: 48, paddingHorizontal: 18, justifyContent: 'center' },
  buttonText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
