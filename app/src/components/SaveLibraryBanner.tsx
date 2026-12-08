/**
 * A small banner on the Bookshelf for readers still on a guest account:
 * "Save your library" opens the email screen (app/account.tsx).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSyncStatus } from '@/lib/sync';
import { FONTS, type Palette } from '@/lib/theme';

export function SaveLibraryBanner({ c }: { c: Palette }) {
  const router = useRouter();
  const { userId, email } = useSyncStatus();
  if (!userId || email) return null; // not signed in yet (offline), or already saved

  return (
    <Pressable
      onPress={() => router.push('/account')}
      accessibilityRole="button"
      style={({ pressed }) => [styles.banner, { borderColor: c.line, backgroundColor: c.paper, opacity: pressed ? 0.7 : 1 }]}
    >
      <Ionicons name="cloud-upload-outline" size={22} color={c.ink} />
      <View style={styles.body}>
        <Text style={[styles.title, { color: c.ink }]}>Save your library</Text>
        <Text style={[styles.text, { color: c.mute }]}>Add your email to keep these books if you reinstall or switch phones.</Text>
      </View>
      <Text style={[styles.title, { color: c.ink }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 14, minHeight: 44 },
  body: { flex: 1 },
  title: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  text: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 18, marginTop: 2 },
});
