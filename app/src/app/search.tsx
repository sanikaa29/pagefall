/**
 * Vibe search: type a feeling, a setting or a scene ("foggy Victorian
 * mystery", "a storm at sea") and get the passages closest to it.
 *
 * The words go to the vibe-search Edge Function, which turns them into a
 * vector with gte-small (the same model that embedded every passage) and asks
 * the database for the nearest passages. This isn't keyword search: "foggy
 * Victorian mystery" finds gaslit London streets even when no passage says
 * "Victorian".
 *
 * Tapping a result opens it in the reader. Results skip the last 15% of each
 * book (no endings) and show at most 2 passages per book.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TopBar } from '@/components/TopBar';
import { vibeSearch, type SearchResult } from '@/lib/ai';
import { fetchPassages, getBook, getPassage } from '@/lib/data';
import { useReading } from '@/lib/reading';
import { logEvent } from '@/lib/sync';
import { FONTS, usePalette, type Palette } from '@/lib/theme';

const EXAMPLES = ['foggy Victorian mystery', 'a storm at sea', 'a ghost in an old house', 'falling in love at a ball', 'lost in a strange land'];

/** The first ~40 words of a passage, for the result row. */
const snippet = (text: string) => {
  const words = text.replace(/--/g, '—').replace(/\s+/g, ' ').trim().split(' ');
  return words.slice(0, 40).join(' ') + (words.length > 40 ? '…' : '');
};

export default function SearchScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { openBook } = useReading();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(''); // the query the results are for
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const pad = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };

  const search = async (q: string) => {
    const text = q.trim();
    if (text.length < 2) return;
    setQuery(text);
    setState('loading');
    const found = await vibeSearch(text);
    // The rows need their passages' text (downloaded once, then kept).
    if (!found || !(await fetchPassages(found.map((r) => r.id)))) {
      setState('error');
      return;
    }
    setSearched(text);
    setResults(found);
    setState('idle');
  };

  const open = (id: string) => {
    const p = getPassage(id);
    if (!p) return;
    logEvent(id, 'continue', null, 'search');
    openBook(p.book_id);
    router.push({ pathname: '/reader/[id]', params: { id } });
  };

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, pad]}>
        <TopBar title="Vibe search" c={c} />
        <View style={[styles.box, { borderColor: c.line, backgroundColor: c.paper }]}>
          <Ionicons name="search" size={20} color={c.mute} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => search(query)}
            placeholder="Describe a vibe: foggy Victorian mystery…"
            placeholderTextColor={c.mute}
            returnKeyType="search"
            autoFocus
            maxLength={200}
            style={[styles.input, { color: c.ink }]}
            accessibilityLabel="Describe what you want to read"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear" style={styles.icon}>
              <Ionicons name="close-circle" size={20} color={c.mute} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {state === 'loading' ? (
        <ActivityIndicator color={c.ink} style={{ marginTop: 30 }} />
      ) : state === 'error' ? (
        <Text style={[styles.note, pad, styles.column, { color: c.mute }]}>
          Search didn’t work. It needs the internet, and the first search after a quiet spell can be slow: try again.
        </Text>
      ) : results === null ? (
        <View style={[styles.column, pad]}>
          <Text style={[styles.label, { color: c.mute }]}>TRY</Text>
          <View style={styles.examples}>
            {EXAMPLES.map((e) => (
              <Pressable key={e} onPress={() => search(e)} accessibilityRole="button" style={[styles.example, { borderColor: c.line }]}>
                <Text style={[styles.exampleText, { color: c.ink }]}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[styles.note, { color: c.mute }]}>
            Search by feeling, place or scene, not just words: an AI model compares the meaning of what you type with every
            passage.
          </Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(r) => r.id}
          contentContainerStyle={[styles.column, pad, { paddingBottom: insets.bottom + 30 }]}
          ListHeaderComponent={
            <Text style={[styles.label, { color: c.mute }]}>
              {results.length ? `CLOSEST TO “${searched.toUpperCase()}”` : 'NOTHING FOUND'}
            </Text>
          }
          renderItem={({ item }) => <ResultRow result={item} c={c} onPress={() => open(item.id)} />}
        />
      )}
    </View>
  );
}

function ResultRow({ result, c, onPress }: { result: SearchResult; c: Palette; onPress: () => void }) {
  const p = getPassage(result.id);
  if (!p) return null;
  const book = getBook(p.book_id);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint="Opens the reader here"
      style={({ pressed }) => [styles.row, { borderColor: c.line, backgroundColor: c.paper, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.band, { backgroundColor: c.genre[book.genre] }]} />
      <View style={{ flex: 1, padding: 12, gap: 4 }}>
        <Text style={[styles.meta, { color: c.mute }]} numberOfLines={1}>
          <Text style={{ color: c.ink, fontFamily: FONTS.uiMedium }}>{book.title}</Text> · {book.author} · {book.genre}
        </Text>
        {p.setup ? (
          <Text style={[styles.setup, { color: c.ink }]} numberOfLines={2}>
            {p.setup}
          </Text>
        ) : null}
        <Text style={[styles.snippet, { color: c.ink }]} numberOfLines={4}>
          {snippet(p.card_text ?? p.text)}
        </Text>
        {/* No "% match": similarities are only meaningful relative to each other. */}
        <Text style={[styles.meta, { color: c.mute }]}>Read from here ›</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingLeft: 12, marginTop: 14, minHeight: 50 },
  input: { flex: 1, fontFamily: FONTS.ui, fontSize: 16, minHeight: 48 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: FONTS.uiMedium, fontSize: 12, letterSpacing: 0.8, marginTop: 20, marginBottom: 10 },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  example: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  exampleText: { fontFamily: FONTS.ui, fontSize: 14 },
  note: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19, marginTop: 16 },
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, overflow: 'hidden', marginBottom: 10 },
  band: { width: 6 },
  meta: { fontFamily: FONTS.ui, fontSize: 12 },
  setup: { fontFamily: FONTS.proseItalic, fontSize: 14, lineHeight: 20 },
  snippet: { fontFamily: FONTS.prose, fontSize: 15, lineHeight: 23 },
});
