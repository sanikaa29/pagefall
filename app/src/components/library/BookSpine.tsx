/**
 * One book standing on the shelf, seen from the spine: genre-coloured, with
 * the title running up it, two gilt bands and a little library label with the
 * author's name.
 *
 * When `out` is true (hovered on the web, or tapped) it slides up out of the
 * row, like pulling a book halfway off the shelf.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { getBook } from '@/lib/data';
import { FONTS, type Palette } from '@/lib/theme';
import { spineColours, spineSize } from './wood';

export const SLIDE = 18; // how far a book slides out, in px

type Props = {
  bookId: number;
  out: boolean;
  c: Palette;
  onPress: () => void;
  onHoverIn: () => void;
  onHoverOut: () => void;
};

export function BookSpine({ bookId, out, c, onPress, onHoverIn, onHoverOut }: Props) {
  const book = getBook(bookId);
  const { width, height } = spineSize(bookId);
  const { spine, text } = spineColours(c.genre[book.genre], bookId);
  const [slide] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(slide, { toValue: out ? 1 : 0, friction: 7, tension: 90, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [out, slide]);

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [0, -SLIDE] });
  const lastName = book.author.split(/[ ,]+/).filter(Boolean).pop() ?? '';

  return (
    <Pressable
      onPress={onPress}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      accessibilityRole="button"
      accessibilityLabel={`${book.title} by ${book.author}, ${book.genre}`}
      accessibilityState={{ selected: out }}
      accessibilityHint="Shows the book's details and the passage you kept."
    >
      <Animated.View
        style={[
          styles.spine,
          { width, height, backgroundColor: spine, transform: [{ translateY }] },
          out && styles.lifted,
        ]}
      >
        {/* Gilt bands near the top and bottom. */}
        <View style={[styles.band, { top: 10, backgroundColor: text }]} />
        <View style={[styles.band, { top: 15, backgroundColor: text }]} />
        <View style={[styles.band, { bottom: 34, backgroundColor: text }]} />

        {/* The title, running bottom-to-top. A box as long as the spine is
            rotated -90°, centred on the spine. */}
        <View style={[styles.titleBox, { width: height - 64, height: width, left: (width - (height - 64)) / 2, top: (height - width) / 2 - 8 }]}>
          {/* Up to two lines: spines are at least 44 px wide, room for 2 × 14 px. */}
          <Text numberOfLines={2} style={[styles.title, { color: text }]}>
            {book.title}
          </Text>
        </View>

        {/* Library label with the author's last name. */}
        <View style={[styles.label, { backgroundColor: '#f6efdf' }]}>
          <Text numberOfLines={1} style={styles.labelText}>
            {lastName.slice(0, 3).toUpperCase()}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  spine: {
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    overflow: 'hidden',
    boxShadow: 'inset -3px 0 4px rgba(0,0,0,0.25), inset 2px 0 2px rgba(255,255,255,0.18)',
  },
  lifted: { boxShadow: '0 6px 10px rgba(0,0,0,0.35), inset -3px 0 4px rgba(0,0,0,0.25)' },
  band: { position: 'absolute', left: 3, right: 3, height: 1.5, opacity: 0.45 },
  titleBox: { position: 'absolute', transform: [{ rotate: '-90deg' }], justifyContent: 'center' },
  title: { fontFamily: FONTS.proseMedium, fontSize: 11.5, lineHeight: 14, textAlign: 'center', paddingHorizontal: 4 },
  label: { position: 'absolute', bottom: 10, left: 4, right: 4, height: 16, borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
  labelText: { fontFamily: FONTS.uiMedium, fontSize: 8, color: '#3a2c1c', letterSpacing: 0.5 },
});
