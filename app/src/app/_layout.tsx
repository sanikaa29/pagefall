/**
 * Root layout: loads the fonts (keeping the splash screen up until they're
 * ready), provides the taste profile to every screen, and stacks the screens:
 *   /             the feed      (src/app/index.tsx)
 *   /reader/[id]  the reader    (src/app/reader/[id].tsx)
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { Literata_400Regular, Literata_400Regular_Italic, Literata_500Medium } from '@expo-google-fonts/literata';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { TasteProvider } from '@/lib/taste';
import { usePalette } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const c = usePalette();
  const [loaded, error] = useFonts({
    Literata_400Regular,
    Literata_400Regular_Italic,
    Literata_500Medium,
    Inter_400Regular,
    Inter_500Medium,
    ...Ionicons.font, // icon font, loaded up front so icons don't pop in late
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  // If a font fails to load we still render (with system fonts) rather than hang.
  if (!loaded && !error) return null;

  return (
    <TasteProvider>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
    </TasteProvider>
  );
}
