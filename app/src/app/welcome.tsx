/**
 * First run: "Pick 2 or 3 genres you love".
 *
 * The feed sends new readers here once (settings.onboarded). The genres you
 * pick start your cloud taste vector (seed_taste: the average of those genres'
 * cards), so For you is about you from the first card; reading then takes
 * over. If the cloud can't be reached yet, the feed retries later
 * (settings.tasteSeeded). "Skip for now" opens the random feed.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { seedTaste } from '@/lib/ai';
import { MAX_COLUMN } from '@/lib/layout';
import { useMode, useSettings } from '@/lib/settings';
import { waitForSession } from '@/lib/supabase';
import { FONTS, GENRES, usePalette, type Genre } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const MAX_PICKS = 3;
const MIN_PICKS = 2;

/** A taste of each shelf. */
const EXAMPLES: Record<Genre, string> = {
  Mystery: 'Sherlock Holmes, Father Brown',
  Horror: 'Dracula, Frankenstein, Poe',
  Romance: 'Pride and Prejudice, Jane Eyre',
  Adventure: 'Moby Dick, Monte Cristo',
  'Sci-fi': 'The Time Machine, Mars',
  Fantasy: 'Alice, Oz, The Jungle Book',
  Classic: 'Dorian Gray, Great Expectations',
};

export default function WelcomeScreen() {
  const router = useRouter();
  const c = usePalette();
  const mode = useMode();
  const insets = useSafeAreaInsets();
  const { update } = useSettings();
  const [picked, setPicked] = useState<Genre[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const toggle = (g: Genre) => {
    setNote(null);
    setPicked((p) => {
      if (p.includes(g)) return p.filter((x) => x !== g);
      if (p.length >= MAX_PICKS) {
        setNote(`Up to ${MAX_PICKS}: tap one to swap it out.`);
        return p;
      }
      return [...p, g];
    });
  };

  const start = async () => {
    setStarting(true);
    // The guest sign-in starts with the app; give it a moment, then seed the taste.
    const seeded = (await waitForSession(8000)) && (await seedTaste(picked));
    update({ onboarded: true, favoriteGenres: picked, tasteSeeded: seeded });
    router.replace({ pathname: '/', params: { feed: 'foryou' } });
  };

  const skip = () => {
    update({ onboarded: true });
    router.replace('/');
  };

  const ready = picked.length >= MIN_PICKS;
  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.column, { paddingLeft: insets.left + 22, paddingRight: insets.right + 22, paddingBottom: 24 }]}>
        <Text style={[styles.brand, { color: c.mute }]}>PAGEFALL</Text>
        <Text style={[styles.title, { color: c.ink }]} accessibilityRole="header">
          What do you like to read?
        </Text>
        <Text style={[styles.lead, { color: c.mute }]}>
          Pick {MIN_PICKS} or {MAX_PICKS} genres. Your For you feed starts there, then learns from what you read.
        </Text>

        <View style={styles.grid}>
          {GENRES.map((g) => {
            const t = getTheme(g, mode);
            const on = picked.includes(g);
            return (
              <Pressable
                key={g}
                onPress={() => toggle(g)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${g}: ${EXAMPLES[g]}`}
                style={({ pressed }) => [
                  styles.tile,
                  { backgroundColor: on ? t.accent : c.paper, borderColor: on ? t.accent : c.line, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={[styles.band, { backgroundColor: on ? t.onAccent : t.accent, opacity: on ? 0.35 : 1 }]} />
                <View style={styles.tileRow}>
                  <Text style={[styles.genre, { color: on ? t.onAccent : c.ink }]}>{g}</Text>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? t.onAccent : c.mute} />
                </View>
                <Text style={[styles.example, { color: on ? t.onAccent : c.mute }]} numberOfLines={2}>
                  {EXAMPLES[g]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.note, { color: c.mute }]} accessibilityLiveRegion="polite">
          {note ?? (picked.length ? `${picked.length} of ${MAX_PICKS} picked` : ' ')}
        </Text>
      </ScrollView>

      <View style={[styles.column, styles.footer, { paddingLeft: insets.left + 22, paddingRight: insets.right + 22, paddingBottom: insets.bottom + 16 }]}>
        <Pressable
          onPress={start}
          disabled={!ready || starting}
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready || starting }}
          style={[styles.primary, { backgroundColor: c.ink, opacity: ready ? 1 : 0.35 }]}
        >
          {starting ? <ActivityIndicator color={c.bg} /> : <Text style={[styles.primaryText, { color: c.bg }]}>Start reading</Text>}
        </Pressable>
        <Pressable onPress={skip} accessibilityRole="button" style={styles.secondary} disabled={starting}>
          <Text style={[styles.secondaryText, { color: c.mute }]}>Skip for now</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: MAX_COLUMN, alignSelf: 'center' },
  brand: { fontFamily: FONTS.uiMedium, fontSize: 13, letterSpacing: 2.5, marginTop: 28 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 30, lineHeight: 38, marginTop: 10 },
  lead: { fontFamily: FONTS.ui, fontSize: 16, lineHeight: 23, marginTop: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 24 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 96, borderWidth: 1, borderRadius: 16, overflow: 'hidden', paddingHorizontal: 14, paddingBottom: 12 },
  band: { height: 6, marginHorizontal: -14, marginBottom: 10 },
  tileRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  genre: { fontFamily: FONTS.proseMedium, fontSize: 19 },
  example: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 18, marginTop: 6 },
  note: { fontFamily: FONTS.ui, fontSize: 14, textAlign: 'center', marginTop: 14, minHeight: 20 },
  footer: { paddingTop: 10, gap: 4 },
  primary: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: FONTS.uiMedium, fontSize: 17 },
  secondary: { height: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: FONTS.ui, fontSize: 15 },
});
