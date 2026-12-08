/**
 * One section of the Bookshelf as a library bookcase: every book stands on a
 * wooden shelf, spine out, in library order (by genre, then title).
 *
 *  - Hover over a book (web) or tap it (phone) and it slides out of the row,
 *    and the panel at the bottom shows its title and the hook you kept.
 *  - To put it back: tap it again (touch screens), the panel's ×, or swipe
 *    the panel down.
 *  - From the panel: read the passage, or remove it (Saved and Liked only).
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookDetail } from '@/components/library/BookDetail';
import { packShelves, ShelfRow } from '@/components/library/ShelfRow';
import { UndoToast, type Removed } from '@/components/library/UndoToast';
import { WOOD } from '@/components/library/wood';
import { TopBar } from '@/components/TopBar';
import { useMode } from '@/lib/settings';
import { makeId } from '@/lib/data';
import { libraryOrder, SHELF_KINDS, SHELVES, useShelf, type ShelfKind } from '@/lib/shelf';
import { FONTS, usePalette } from '@/lib/theme';

const FRAME = 8; // width of the bookcase's wooden sides
const PANEL_ROOM = 320; // extra scroll space so the panel never hides the last shelf

export default function LibraryScreen() {
  const params = useLocalSearchParams<{ kind: string; book?: string }>();
  const kind: ShelfKind = (SHELF_KINDS as readonly string[]).includes(params.kind) ? (params.kind as ShelfKind) : 'saved';
  const c = usePalette();
  const mode = useMode();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const shelf = useShelf(kind);
  const { toggle } = shelf;

  const books = libraryOrder(shelf.books);
  const [width, setWidth] = useState(0); // inside width of the bookcase
  const [outId, setOutId] = useState<number | null>(params.book ? Number(params.book) : null);
  const [removed, setRemoved] = useState<Removed | null>(null);

  const active = books.find((b) => b.bookId === outId);
  const shelves = width > 0 ? packShelves(books, width) : [];
  const wood = WOOD[mode];
  const pad = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };

  // Hover (web, mouse only): pull the book out and leave it out, so you can
  // move the mouse down to the panel without it disappearing.
  const hovered = useRef<number | null>(null); // the book under the mouse, if any
  const onHover = (bookId: number | null) => {
    hovered.current = bookId;
    if (bookId !== null) setOutId(bookId);
  };
  // Tap: pull the book out, or put it back if it's already out. A mouse click
  // on the book under the pointer only keeps it out: hovering already pulled
  // it out, and toggling would push it straight back in. Touch screens never
  // hover, so for them a second tap puts the book back.
  const onPress = (bookId: number) => {
    const underMouse = hovered.current === bookId;
    setOutId((id) => (id === bookId && !underMouse ? null : bookId));
  };

  const remove = (passageId: string) => {
    if (!toggle) return;
    toggle(passageId);
    setRemoved({ label: `Removed from ${SHELVES[kind].title}`, undo: () => toggle(passageId) });
  };

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, pad]}>
        <TopBar title={SHELVES[kind].title} backLabel="Bookshelf" c={c} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.column, pad, { paddingBottom: insets.bottom + (active ? PANEL_ROOM : 40) }]}
      >
        <Text style={[styles.note, { color: c.mute }]}>
          {books.length} {books.length === 1 ? 'book' : 'books'}, by genre then title. Hover or tap a book to pull it out.
        </Text>

        {books.length === 0 ? (
          <Text style={[styles.note, { color: c.mute }]}>{SHELVES[kind].empty}</Text>
        ) : (
          // The bookcase: wooden top and sides around the shelves.
          <View style={[styles.case, { borderColor: wood.edge }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width - FRAME * 2)}>
            {shelves.map((row, i) => (
              <ShelfRow key={i} books={row} outId={outId} mode={mode} c={c} onPress={onPress} onHover={onHover} />
            ))}
          </View>
        )}
      </ScrollView>

      {active ? (
        <View style={[styles.panelWrap, { left: insets.left, right: insets.right }]} pointerEvents="box-none">
          <BookDetail
            key={active.bookId} // start at its first passage when another book is picked
            book={active}
            c={c}
            // A passage opens at that passage; a Completed book opens at its first page.
            onRead={(id) => router.push({ pathname: '/reader/[id]', params: { id: id ?? makeId(active.bookId, 0) } })}
            onRemove={toggle ? remove : undefined}
            onClose={() => setOutId(null)}
            bottomInset={insets.bottom}
          />
        </View>
      ) : null}

      <UndoToast removed={removed} onDone={() => setRemoved(null)} c={c} bottom={insets.bottom + (active ? PANEL_ROOM - 40 : 20)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  note: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19, marginVertical: 12 },
  case: { borderWidth: FRAME, borderTopWidth: FRAME + 6, borderBottomWidth: 0, borderRadius: 6, overflow: 'hidden' },
  panelWrap: { position: 'absolute', bottom: 0, alignItems: 'center' }, // the panel inside is centred, max 680 wide
});
