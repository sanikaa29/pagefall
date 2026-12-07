/**
 * One shelf of the bookcase: books standing side by side on a wooden plank,
 * against the wall of the case. There's empty space above the tallest book so
 * a book can slide up out of the row.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import type { Mode } from '@/lib/settings';
import type { ShelfBook } from '@/lib/shelf';
import type { Palette } from '@/lib/theme';
import { BookSpine, SLIDE } from './BookSpine';
import { spineSize, WOOD } from './wood';

export const SPINE_GAP = 3;
export const ROW_PAD = 14; // space at each end of the shelf

type Props = {
  books: ShelfBook[];
  outId: number | null; // the book that's slid out, if any
  mode: Mode;
  c: Palette;
  onPress: (bookId: number) => void;
  onHover: (bookId: number | null) => void;
};

export function ShelfRow({ books, outId, mode, c, onPress, onHover }: Props) {
  const wood = WOOD[mode];
  const tallest = Math.max(...books.map((b) => spineSize(b.bookId).height));
  return (
    <View>
      <LinearGradient colors={wood.wall} style={[styles.wall, { height: tallest + SLIDE + 10 }]}>
        <View style={[styles.books, { gap: SPINE_GAP, paddingHorizontal: ROW_PAD }]}>
          {books.map((b) => (
            <BookSpine
              key={b.bookId}
              bookId={b.bookId}
              out={outId === b.bookId}
              c={c}
              onPress={() => onPress(b.bookId)}
              onHoverIn={() => onHover(b.bookId)}
              onHoverOut={() => onHover(null)}
            />
          ))}
        </View>
      </LinearGradient>
      {/* The plank: a lit top surface and a darker front edge. */}
      <LinearGradient colors={wood.plank} style={styles.plank} />
      <View style={[styles.edge, { backgroundColor: wood.edge }]} />
    </View>
  );
}

/**
 * Split books into shelves that fit `width`, keeping their order: fill a
 * shelf until the next book wouldn't fit, then start a new one.
 */
export function packShelves(books: ShelfBook[], width: number): ShelfBook[][] {
  const shelves: ShelfBook[][] = [];
  let row: ShelfBook[] = [];
  let used = ROW_PAD * 2;
  for (const b of books) {
    const w = spineSize(b.bookId).width + SPINE_GAP;
    if (row.length > 0 && used + w > width) {
      shelves.push(row);
      row = [];
      used = ROW_PAD * 2;
    }
    row.push(b);
    used += w;
  }
  if (row.length) shelves.push(row);
  return shelves;
}

const styles = StyleSheet.create({
  wall: { justifyContent: 'flex-end' },
  books: { flexDirection: 'row', alignItems: 'flex-end' },
  plank: { height: 12 },
  edge: { height: 5, marginBottom: 22, boxShadow: '0 6px 8px rgba(0,0,0,0.25)' },
});
