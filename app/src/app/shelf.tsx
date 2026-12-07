/**
 * The Bookshelf: your Hearted and Saved passages, grouped by book.
 *
 *  - Each book group has its genre colour, and a progress bar if you've
 *    opened it with "Continue reading" (passages read / passages in our sample).
 *  - Tap a passage to open it in the reader.
 *  - Long-press a passage to remove it (with Undo). Screen readers get a
 *    "Remove" action instead.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TopBar } from '@/components/TopBar';
import { getBook, getPassage, type Passage } from '@/lib/data';
import { useReading } from '@/lib/reading';
import { useTaste } from '@/lib/taste';
import { FONTS, usePalette, type Palette } from '@/lib/theme';

type Removed = { label: string; undo: () => void };

/** Passages grouped by book, newest first (lists are stored oldest first). */
function groupByBook(ids: string[]): { bookId: number; passages: Passage[] }[] {
  const groups = new Map<number, Passage[]>();
  for (const id of [...ids].reverse()) {
    const p = getPassage(id);
    if (!p) continue; // e.g. a passage dropped from a newer sample
    groups.set(p.book_id, [...(groups.get(p.book_id) ?? []), p]);
  }
  return [...groups].map(([bookId, passages]) => ({ bookId, passages }));
}

export default function ShelfScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { hearted, saved, toggleHeart, toggleSave } = useTaste();
  const [removed, setRemoved] = useState<Removed | null>(null);

  // The Undo message disappears after 4 s.
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 4000);
    return () => clearTimeout(t);
  }, [removed]);

  // Removing is the same toggle as the button on the card; Undo toggles back.
  const remove = (id: string, list: 'Hearted' | 'Saved') => {
    const toggle = list === 'Hearted' ? toggleHeart : toggleSave;
    toggle(id);
    setRemoved({ label: `Removed from ${list}`, undo: () => toggle(id) });
  };

  const open = (p: Passage) => router.push({ pathname: '/reader/[id]', params: { id: p.id } });
  const pad = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };
  const isEmpty = hearted.length === 0 && saved.length === 0;

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, pad]}>
        <TopBar title="Bookshelf" c={c} />
      </View>

      {isEmpty ? (
        <EmptyShelf c={c} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      ) : (
        <ScrollView contentContainerStyle={[styles.column, pad, { paddingBottom: insets.bottom + 90 }]}>
          <Text style={[styles.tip, { color: c.mute }]}>Tap a passage to read it. Long-press to remove it.</Text>
          <Section
            title="Hearted"
            icon="heart"
            empty="Nothing hearted yet. Double-tap a page you love."
            ids={hearted}
            onOpen={open}
            onRemove={(id) => remove(id, 'Hearted')}
            c={c}
          />
          <Section
            title="Saved"
            icon="bookmark"
            empty="Nothing saved yet. Tap the bookmark to keep a page for later."
            ids={saved}
            onOpen={open}
            onRemove={(id) => remove(id, 'Saved')}
            c={c}
          />
        </ScrollView>
      )}

      {removed && (
        <View style={[styles.toast, { backgroundColor: c.ink, bottom: insets.bottom + 20 }]}>
          <Text style={[styles.toastText, { color: c.paper }]}>{removed.label}</Text>
          <Pressable
            onPress={() => {
              removed.undo();
              setRemoved(null);
            }}
            accessibilityRole="button"
            style={styles.undo}
          >
            <Text style={[styles.undoText, { color: c.paper }]}>Undo</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

type SectionProps = {
  title: string;
  icon: 'heart' | 'bookmark';
  empty: string;
  ids: string[];
  onOpen: (p: Passage) => void;
  onRemove: (id: string) => void;
  c: Palette;
};

function Section({ title, icon, empty, ids, onOpen, onRemove, c }: SectionProps) {
  const groups = groupByBook(ids);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={18} color={c.ink} />
        <Text style={[styles.sectionTitle, { color: c.ink }]} accessibilityRole="header">
          {title}
        </Text>
        <Text style={[styles.count, { color: c.mute }]}>{ids.length}</Text>
      </View>
      {groups.length === 0 ? <Text style={[styles.tip, { color: c.mute }]}>{empty}</Text> : null}
      {groups.map((g) => (
        <BookGroup key={g.bookId} bookId={g.bookId} passages={g.passages} onOpen={onOpen} onRemove={onRemove} c={c} />
      ))}
    </View>
  );
}

type GroupProps = { bookId: number; passages: Passage[]; onOpen: (p: Passage) => void; onRemove: (id: string) => void; c: Palette };

/** One book: a genre-coloured edge, title, progress, then its passages. */
function BookGroup({ bookId, passages, onOpen, onRemove, c }: GroupProps) {
  const book = getBook(bookId);
  const colour = c.genre[book.genre];
  const progress = useReading().progressOf(bookId);

  return (
    <View style={[styles.group, { backgroundColor: c.paper, borderColor: c.line }]}>
      <View style={[styles.edge, { backgroundColor: colour }]} />
      <View style={styles.groupBody}>
        <Text style={[styles.bookTitle, { color: c.ink }]}>{book.title}</Text>
        <Text style={[styles.bookMeta, { color: c.mute }]}>
          {book.author} · {book.genre}
        </Text>

        {progress ? (
          <View
            style={styles.progress}
            accessible
            accessibilityLabel={`Read ${progress.read} of ${progress.total} passages`}
          >
            <View style={[styles.track, { backgroundColor: c.line }]}>
              <View style={[styles.fill, { backgroundColor: colour, width: `${(progress.read / progress.total) * 100}%` }]} />
            </View>
            <Text style={[styles.progressText, { color: c.mute }]}>
              {progress.read} of {progress.total} passages read
            </Text>
          </View>
        ) : null}

        {passages.map((p) => (
          <Pressable
            key={p.id}
            onPress={() => onOpen(p)}
            onLongPress={() => onRemove(p.id)}
            delayLongPress={450}
            accessibilityRole="button"
            accessibilityHint="Opens the passage. Long-press to remove it."
            accessibilityActions={[{ name: 'delete', label: 'Remove' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onRemove(p.id)}
            style={({ pressed }) => [styles.passage, { borderTopColor: c.line, opacity: pressed ? 0.6 : 1 }]}
          >
            {p.chapter_hint ? <Text style={[styles.chapter, { color: c.mute }]}>{p.chapter_hint}</Text> : null}
            <Text style={[styles.snippet, { color: c.ink }]} numberOfLines={2}>
              {(p.card_text ?? p.text).replace(/\n+/g, ' ')}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function EmptyShelf({ c, onBack }: { c: Palette; onBack: () => void }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="library-outline" size={56} color={c.mute} />
      <Text style={[styles.emptyTitle, { color: c.ink }]}>Your shelf is waiting</Text>
      <Text style={[styles.emptyText, { color: c.mute }]}>
        Double-tap a page you love to heart it, or tap the bookmark to save it for later. They’ll show up here, grouped by
        book.
      </Text>
      <Pressable onPress={onBack} style={[styles.emptyButton, { backgroundColor: c.ink }]} accessibilityRole="button">
        <Text style={[styles.emptyButtonText, { color: c.paper }]}>Find something to read</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  tip: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19, marginTop: 12 },
  section: { marginTop: 20 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontFamily: FONTS.proseMedium, fontSize: 20 },
  count: { fontFamily: FONTS.ui, fontSize: 14 },
  group: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, marginTop: 12, overflow: 'hidden' },
  edge: { width: 6 },
  groupBody: { flex: 1, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  bookTitle: { fontFamily: FONTS.proseMedium, fontSize: 17 },
  bookMeta: { fontFamily: FONTS.ui, fontSize: 13, marginTop: 2 },
  progress: { marginTop: 10, gap: 4 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  progressText: { fontFamily: FONTS.ui, fontSize: 12 },
  passage: { borderTopWidth: 1, marginTop: 10, paddingVertical: 10, minHeight: 44 },
  chapter: { fontFamily: FONTS.proseItalic, fontSize: 13, marginBottom: 2 },
  snippet: { fontFamily: FONTS.prose, fontSize: 15, lineHeight: 22 },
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
  toastText: { fontFamily: FONTS.ui, fontSize: 14 },
  undo: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  undoText: { fontFamily: FONTS.uiMedium, fontSize: 14, textDecorationLine: 'underline' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { fontFamily: FONTS.proseMedium, fontSize: 22, textAlign: 'center' },
  emptyText: { fontFamily: FONTS.ui, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 380 },
  emptyButton: { marginTop: 8, borderRadius: 14, minHeight: 48, paddingHorizontal: 18, justifyContent: 'center' },
  emptyButtonText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
