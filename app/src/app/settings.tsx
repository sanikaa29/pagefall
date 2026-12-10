/**
 * Settings: text size, prose font, night reading, the reader's mode (scroll,
 * single page, two pages) and the daily page goal.
 * Changes apply immediately (to the feed cards and the reader) and are saved
 * on the phone and in the cloud. A preview card shows the current text
 * settings. "Your library" leads to the email sign-in, and Metrics shows how
 * well the recommender works (components/MetricsPanel.tsx).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MetricsPanel } from '@/components/MetricsPanel';
import { Segmented } from '@/components/Segmented';
import { TopBar } from '@/components/TopBar';
import { useProse } from '@/lib/layout';
import { useReading } from '@/lib/reading';
import { useSyncStatus } from '@/lib/sync';
import { useMode, useSettings, type NightSetting, type ProseFont, type ReaderMode, type TextSize } from '@/lib/settings';
import { FONTS, PROSE_FONTS, usePalette, type Palette } from '@/lib/theme';
import { getTheme } from '@/lib/themes';

const SIZE_OPTIONS: { value: TextSize; label: string }[] = [
  { value: 'S', label: 'Small' },
  { value: 'M', label: 'Medium' },
  { value: 'L', label: 'Large' },
  { value: 'XL', label: 'X-Large' },
];

const FONT_NOTES: Record<ProseFont, string> = {
  literata: 'A book typeface made for long reading on screens. The default.',
  atkinson: 'Designed so letters like b/d and I/l/1 are hard to mix up. Many readers with dyslexia find it easier.',
  sans: 'Inter, a clean sans-serif, the same as the buttons.',
};

const NIGHT_OPTIONS: { value: NightSetting; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
  { value: 'auto', label: 'After 9 pm' },
];

const READER_OPTIONS: { value: ReaderMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'scroll', label: 'Scroll' },
  { value: 'single', label: 'Page' },
  { value: 'spread', label: 'Two pages' },
];

const MIN_GOAL = 1;
const MAX_GOAL = 50;

export default function SettingsScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const { todayPages, streak } = useReading();
  const router = useRouter();
  const { email } = useSyncStatus();

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 }]}>
        <TopBar title="Settings" c={c} />
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.column,
          { paddingLeft: insets.left + 18, paddingRight: insets.right + 18, paddingBottom: insets.bottom + 40 },
        ]}
      >
        <Preview />

        <Section title="Text size" c={c}>
          <Segmented options={SIZE_OPTIONS} value={settings.textSize} onChange={(textSize) => settings.update({ textSize })} c={c} />
        </Section>

        <Section title="Font" c={c}>
          {(Object.keys(PROSE_FONTS) as ProseFont[]).map((f) => (
            <Choice
              key={f}
              label={PROSE_FONTS[f].label}
              note={FONT_NOTES[f]}
              fontFamily={PROSE_FONTS[f].regular}
              selected={settings.font === f}
              onPress={() => settings.update({ font: f })}
              c={c}
            />
          ))}
        </Section>

        <Section title="Night reading" c={c}>
          <Segmented options={NIGHT_OPTIONS} value={settings.night} onChange={(night) => settings.update({ night })} c={c} />
          <Text style={[styles.note, { color: c.mute }]}>
            Warm, low-blue colours for reading in the dark, separate from your phone’s dark mode. Every genre gets a softer, warm
            version of its theme. “After 9 pm” switches it on from 9 pm to 6 am.
          </Text>
        </Section>

        <Section title="Reading mode" c={c}>
          <Segmented options={READER_OPTIONS} value={settings.readerMode} onChange={(readerMode) => settings.update({ readerMode })} c={c} />
          <Text style={[styles.note, { color: c.mute }]}>
            How “Continue reading” shows the whole book: one long scroll, one page at a time, or an open book with two pages side by
            side. Two pages needs a wide screen (a computer, or a tablet or phone turned sideways); elsewhere it shows one page.
            Auto picks one page on phones and two on wide screens.
          </Text>
        </Section>

        <Section title="Daily goal" c={c}>
          <View style={styles.stepper}>
            <RoundButton
              icon="remove"
              label="Fewer pages"
              disabled={settings.dailyGoal <= MIN_GOAL}
              onPress={() => settings.update({ dailyGoal: Math.max(MIN_GOAL, settings.dailyGoal - 1) })}
              c={c}
            />
            <Text style={[styles.goal, { color: c.ink }]}>
              {settings.dailyGoal} {settings.dailyGoal === 1 ? 'page' : 'pages'} a day
            </Text>
            <RoundButton
              icon="add"
              label="More pages"
              disabled={settings.dailyGoal >= MAX_GOAL}
              onPress={() => settings.update({ dailyGoal: Math.min(MAX_GOAL, settings.dailyGoal + 1) })}
              c={c}
            />
          </View>
          <Text style={[styles.note, { color: c.mute }]}>
            A page counts when a card stays on screen for more than 4 seconds, or when you read a passage in the reader. Today:{' '}
            {todayPages} of {settings.dailyGoal}. Streak: {streak} {streak === 1 ? 'day' : 'days'}.
          </Text>
        </Section>

        <Section title="Your library" c={c}>
          <Pressable
            onPress={() => router.push('/account')}
            accessibilityRole="button"
            style={[styles.choice, { borderColor: c.line, backgroundColor: c.paper }]}
          >
            <Ionicons name={email ? 'cloud-done-outline' : 'cloud-upload-outline'} size={22} color={c.ink} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.choiceLabel, { color: c.ink, fontFamily: FONTS.uiMedium }]}>
                {email ? 'Saved to your email' : 'Save your library'}
              </Text>
              <Text style={[styles.choiceNote, { color: c.mute }]}>
                {email ?? 'Keep your shelves, streak and taste if you reinstall or switch phones.'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={c.ink} />
          </Pressable>
        </Section>

        <Section title="Metrics" c={c}>
          <MetricsPanel c={c} />
        </Section>
      </ScrollView>
    </View>
  );
}

/** A sample card in the current mode, font and text size. */
function Preview() {
  const t = getTheme('Classic', useMode());
  const prose = useProse(17);
  return (
    <View style={[styles.preview, { borderColor: t.line }]}>
      <LinearGradient colors={t.card} style={StyleSheet.absoluteFill} />
      <Text style={[styles.previewMeta, { color: t.mute }]}>Preview</Text>
      <Text style={{ color: t.ink, fontFamily: prose.font.regular, fontSize: prose.size, lineHeight: prose.line }}>
        It was a dark and stormy night; the rain fell in torrents, except at occasional intervals.
      </Text>
    </View>
  );
}

function Section({ title, c, children }: { title: string; c: Palette; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: c.mute }]} accessibilityRole="header">
        {title.toUpperCase()}
      </Text>
      {children}
    </View>
  );
}

type ChoiceProps = { label: string; note: string; fontFamily: string; selected: boolean; onPress: () => void; c: Palette };

/** One font option: its name shown in that font, a note, and a radio mark. */
function Choice({ label, note, fontFamily, selected, onPress, c }: ChoiceProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={[styles.choice, { borderColor: selected ? c.ink : c.line, backgroundColor: c.paper }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.choiceLabel, { color: c.ink, fontFamily }]}>{label}</Text>
        <Text style={[styles.choiceNote, { color: c.mute }]}>{note}</Text>
      </View>
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={c.ink} />
    </Pressable>
  );
}

type RoundProps = { icon: 'add' | 'remove'; label: string; disabled: boolean; onPress: () => void; c: Palette };

function RoundButton({ icon, label, disabled, onPress, c }: RoundProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.round, { borderColor: c.line, backgroundColor: c.paper, opacity: disabled ? 0.4 : 1 }]}
    >
      <Ionicons name={icon} size={22} color={c.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  preview: { borderWidth: 1, borderRadius: 16, padding: 16, marginTop: 16, overflow: 'hidden' },
  previewMeta: { fontFamily: FONTS.ui, fontSize: 12, marginBottom: 6 },
  section: { marginTop: 24, gap: 10 },
  sectionTitle: { fontFamily: FONTS.uiMedium, fontSize: 12, letterSpacing: 0.8 },
  note: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 44 },
  choiceLabel: { fontSize: 17 },
  choiceNote: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 18, marginTop: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  goal: { fontFamily: FONTS.uiMedium, fontSize: 17, flex: 1, textAlign: 'center' },
});
