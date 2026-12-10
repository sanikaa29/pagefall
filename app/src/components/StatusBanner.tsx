/**
 * A small pill at the top of the feed when the cloud can't be reached:
 *   offline  "You're offline: showing passages saved on this device"
 *   limit    the free tier's guest sign-in limit was hit (too many new guests
 *            from this network in an hour)
 * Reading goes on either way; everything syncs later. Tap × to hide it.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Trouble } from '@/lib/errors';
import { useSyncStatus } from '@/lib/sync';
import { FONTS } from '@/lib/theme';

/** The browser's own online/offline state (always "online" on phones, where sync finds out). */
function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(() => Platform.OS !== 'web' || typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const MESSAGES: Record<Exclude<Trouble, null>, string> = {
  offline: 'You’re offline: showing passages saved on this device. Your reading syncs when you’re back.',
  limit: 'Cloud sign-in is busy (free-tier limit). Keep reading: it’s saved here and syncs in a while.',
};

export function StatusBanner({ feedOffline }: { feedOffline: boolean }) {
  const status = useSyncStatus();
  const browserOnline = useBrowserOnline();
  const kind: Trouble = !browserOnline
    ? 'offline'
    : status.online === false
      ? status.trouble
      : feedOffline && status.online !== true // a feed that failed, until the cloud answers again
        ? 'offline'
        : null;
  const [hidden, setHidden] = useState<Trouble>(null); // the kind the reader dismissed
  if (!kind || hidden === kind) return null;
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.pill} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Ionicons name={kind === 'offline' ? 'cloud-offline-outline' : 'hourglass-outline'} size={18} color="#fff" />
        <Text style={styles.text}>{MESSAGES[kind]}</Text>
        <Pressable onPress={() => setHidden(kind)} accessibilityRole="button" accessibilityLabel="Hide this message" hitSlop={10} style={styles.close}>
          <Ionicons name="close" size={18} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 8, left: 12, right: 12, alignItems: 'center', zIndex: 10 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 480,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 18,
    backgroundColor: 'rgba(20,18,14,0.92)',
  },
  text: { flexShrink: 1, color: '#fff', fontFamily: FONTS.ui, fontSize: 13, lineHeight: 18, paddingVertical: 6 },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
