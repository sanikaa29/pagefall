/**
 * The Bookshelf overview. Four sections, in this order:
 *   Completed (whole books) · Read (passages) · Saved · Liked
 * Each shows its 4 most recent books as compact rows. "Open shelf" (or
 * tapping a row) opens that section as a library bookcase (shelf/[kind].tsx).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookRow } from '@/components/library/BookRow';
import { SaveLibraryBanner } from '@/components/SaveLibraryBanner';
import { TopBar } from '@/components/TopBar';
import { SHELF_KINDS, SHELVES, useShelf, type ShelfKind } from '@/lib/shelf';
import { FONTS, usePalette, type Palette } from '@/lib/theme';

const PREVIEW_ROWS = 4;

export default function ShelfScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const counts = {
    completed: useShelf('completed').books.length,
    read: useShelf('read').books.length,
    saved: useShelf('saved').books.length,
    liked: useShelf('liked').books.length,
  };
  const pad = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };
  const isEmpty = counts.completed + counts.read + counts.saved + counts.liked === 0;

  // Open a section as a bookcase, optionally with one book pulled out.
  const openShelf = (kind: ShelfKind, bookId?: number) =>
    router.push({ pathname: '/shelf/[kind]', params: bookId ? { kind, book: String(bookId) } : { kind } });

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, pad]}>
        <TopBar title="Bookshelf" c={c} />
        <SaveLibraryBanner c={c} />
      </View>

      {isEmpty ? (
        <EmptyShelf c={c} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      ) : (
        <ScrollView contentContainerStyle={[styles.column, pad, { paddingBottom: insets.bottom + 40 }]}>
          {SHELF_KINDS.map((kind) => (
            <Section key={kind} kind={kind} c={c} onOpen={(bookId) => openShelf(kind, bookId)} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Section({ kind, c, onOpen }: { kind: ShelfKind; c: Palette; onOpen: (bookId?: number) => void }) {
  const shelf = SHELVES[kind];
  const { books } = useShelf(kind);
  const more = books.length - PREVIEW_ROWS;

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Ionicons name={shelf.icon} size={18} color={c.ink} />
        <Text style={[styles.title, { color: c.ink }]} accessibilityRole="header">
          {shelf.title}
        </Text>
        <Text style={[styles.count, { color: c.mute }]}>{books.length}</Text>
        {books.length > 0 ? (
          <Pressable onPress={() => onOpen()} accessibilityRole="button" style={[styles.open, { borderColor: c.line }]}>
            <Text style={[styles.openText, { color: c.ink }]}>{more > 0 ? `Open shelf · +${more}` : 'Open shelf'} ›</Text>
          </Pressable>
        ) : null}
      </View>
      {books.length === 0 ? <Text style={[styles.empty, { color: c.mute }]}>{shelf.empty}</Text> : null}
      {books.slice(0, PREVIEW_ROWS).map((b) => (
        <BookRow key={b.bookId} book={b} c={c} onPress={() => onOpen(b.bookId)} />
      ))}
    </View>
  );
}

function EmptyShelf({ c, onBack }: { c: Palette; onBack: () => void }) {
  return (
    <View style={styles.emptyAll}>
      <Ionicons name="library-outline" size={56} color={c.mute} />
      <Text style={[styles.emptyTitle, { color: c.ink }]}>Your shelf is waiting</Text>
      <Text style={[styles.emptyText, { color: c.mute }]}>
        Double-tap a page you love, tap the bookmark to save it, or read a passage to the end. Your books will line up here.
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
  section: { marginTop: 22 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontFamily: FONTS.proseMedium, fontSize: 20 },
  count: { flex: 1, fontFamily: FONTS.ui, fontSize: 14 },
  open: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  openText: { fontFamily: FONTS.uiMedium, fontSize: 13 },
  empty: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19, marginTop: 8 },
  emptyAll: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { fontFamily: FONTS.proseMedium, fontSize: 22, textAlign: 'center' },
  emptyText: { fontFamily: FONTS.ui, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 380 },
  emptyButton: { marginTop: 8, borderRadius: 14, minHeight: 48, paddingHorizontal: 18, justifyContent: 'center' },
  emptyButtonText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
});
