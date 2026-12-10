/**
 * The Supabase client, and signing in.
 *
 * The URL and the publishable key come from app/.env (EXPO_PUBLIC_* variables
 * are built into the app). The publishable key is meant to be public: Row
 * Level Security in the database decides what each signed-in reader may see.
 *
 * Everyone is signed in from the first launch:
 *   - first, anonymously: a real account with no email, so the library can be
 *     saved in the cloud straight away;
 *   - later, optionally, with an email magic link ("Save your library"),
 *     which keeps the same account and makes it reachable from a new phone.
 *
 * The login session is kept in AsyncStorage, so it survives app restarts.
 */
import 'react-native-url-polyfill/auto'; // supabase-js needs the URL class, which React Native lacks
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { friendlySignInError, troubleOf, type Trouble } from './errors';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

/** False when app/.env is missing: the app then runs on the bundled sample, phone only. */
export const cloudEnabled = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // On the web, a magic link brings you back with the login in the URL.
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'implicit',
  },
});

/** The current session, kept up to date. null = not signed in (yet). */
export function useSession(): Session | null {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    if (!cloudEnabled) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

/** Why the last guest sign-in failed: 'limit' (too many new guests from this network) or 'offline'. */
export let lastSignInTrouble: Trouble = null;

/** Wait (up to `ms`) for the sign-in that startSync begins; true once there's a session. */
export async function waitForSession(ms = 10000): Promise<boolean> {
  if (!cloudEnabled) return false;
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const { data } = await supabase.auth.getSession();
    if (data.session) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

/**
 * Make sure we're signed in: reuse the saved session, or create an anonymous
 * account. Returns the user id, or null when offline (we try again later).
 */
export async function ensureSignedIn(): Promise<string | null> {
  if (!cloudEnabled) return null;
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user.id;
  const { data: created, error } = await supabase.auth.signInAnonymously();
  lastSignInTrouble = error ? (troubleOf(error) ?? 'offline') : null;
  if (error) return null;
  return created.user?.id ?? null;
}

/** Where a magic link should bring the reader back to (this app, or this website). */
export const redirectUrl = () =>
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? // The website may live under a sub-path (GitHub Pages: /pagefall/), which createURL leaves out.
      `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/`
    : Linking.createURL('/');

/**
 * On a phone, the magic link reopens the app with the login tokens in the
 * link's "#..." part. (On the web, supabase-js reads them itself.)
 */
export async function signInFromLink(link: string): Promise<boolean> {
  const fragment = link.split('#')[1];
  if (!fragment) return false;
  const params = new URLSearchParams(fragment);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (!access_token || !refresh_token) return false;
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  return !error;
}

export type LinkResult = 'linked' | 'signin-sent' | 'error';

/**
 * "Save your library": send a magic link to `email`.
 *
 *   - Guest (anonymous) account: we attach the email to it. Clicking the link
 *     confirms it; the account and everything in it stay the same.
 *   - The email already has a library (you signed up on another phone): we
 *     send a sign-in link to that account instead. When you come back, what
 *     you did on this phone is merged into it.
 */
export async function sendMagicLink(email: string): Promise<{ result: LinkResult; message?: string }> {
  const emailRedirectTo = redirectUrl();
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;

  if (user?.is_anonymous) {
    const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo });
    if (!error) return { result: 'linked' };
    const taken = error.code === 'email_exists' || /already/i.test(error.message);
    if (!taken) return { result: 'error', message: friendlySignInError(error) };
  }
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo, shouldCreateUser: true } });
  return error ? { result: 'error', message: friendlySignInError(error) } : { result: 'signin-sent' };
}
