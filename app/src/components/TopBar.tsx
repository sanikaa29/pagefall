/**
 * Top bar for the Settings and Bookshelf screens: a back button and a title.
 */
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FONTS, type Palette } from '@/lib/theme';

export function TopBar({ title, c }: { title: string; c: Palette }) {
  const router = useRouter();
  // A web link opened directly has no history, so go to the feed instead.
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View style={[styles.bar, { borderBottomColor: c.line }]}>
      <Pressable onPress={back} style={[styles.pill, { borderColor: c.line }]} accessibilityRole="button">
        <Text style={[styles.pillText, { color: c.ink }]}>‹ Feed</Text>
      </Pressable>
      <Text style={[styles.title, { color: c.ink }]} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  pillText: { fontFamily: FONTS.ui, fontSize: 14 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 22 },
});
