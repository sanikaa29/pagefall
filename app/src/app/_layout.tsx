/**
 * Root layout: loads the fonts (keeping the splash screen up until they're
 * ready), provides the shared state to every screen (settings, taste profile,
 * reading progress), and stacks the screens:
 *   /             the feed       (src/app/index.tsx)
 *   /reader/[id]  the reader     (src/app/reader/[id].tsx)
 *   /shelf        the Bookshelf  (src/app/shelf/)
 *   /settings     Settings       (src/app/settings.tsx)
 *   /account      Save your library (src/app/account.tsx)
 *
 * It also starts the cloud sync (sign in as a guest, upload, download), and
 * on a phone, catches the magic link that brings the reader back signed in.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AtkinsonHyperlegible_400Regular,
  AtkinsonHyperlegible_400Regular_Italic,
  AtkinsonHyperlegible_700Bold,
} from '@expo-google-fonts/atkinson-hyperlegible';
import { Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { Literata_400Regular, Literata_400Regular_Italic, Literata_500Medium } from '@expo-google-fonts/literata';
import { useFonts } from 'expo-font';
import * as Linking from 'expo-linking';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { ReadingProvider } from '@/lib/reading';
import { SettingsProvider, useMode } from '@/lib/settings';
import { signInFromLink } from '@/lib/supabase';
import { startSync } from '@/lib/sync';
import { TasteProvider } from '@/lib/taste';
import { usePalette } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Literata_400Regular,
    Literata_400Regular_Italic,
    Literata_500Medium,
    Inter_400Regular,
    Inter_500Medium,
    AtkinsonHyperlegible_400Regular, // the dyslexia-friendly font option
    AtkinsonHyperlegible_400Regular_Italic,
    AtkinsonHyperlegible_700Bold,
    ...Ionicons.font, // icon font, loaded up front so icons don't pop in late
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  // Sign in (as a guest the first time) and start syncing with the cloud.
  useEffect(() => startSync(), []);

  // Phones: a magic link opens the app with the login in the link. (The web
  // version reads it from the address bar by itself.)
  const link = Linking.useLinkingURL();
  useEffect(() => {
    if (link && Platform.OS !== 'web') signInFromLink(link);
  }, [link]);

  // If a font fails to load we still render (with system fonts) rather than hang.
  if (!loaded && !error) return null;

  // Settings come first: the other two read the daily goal and the colour mode.
  return (
    <SettingsProvider>
      <TasteProvider>
        <ReadingProvider>
          <Screens />
        </ReadingProvider>
      </TasteProvider>
    </SettingsProvider>
  );
}

/** The screen stack, coloured for the current mode (light, dark or night). */
function Screens() {
  const c = usePalette();
  const mode = useMode();
  return (
    <>
      <StatusBar style={mode === 'light' ? 'dark' : 'light'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
    </>
  );
}
