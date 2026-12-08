/**
 * "Save your library": the optional email sign-in.
 *
 * Everyone starts on a guest (anonymous) account, already saved in the cloud,
 * but only this phone can reach it. Entering an email sends a magic link:
 *   - on this phone, it adds the email to the guest account (same account,
 *     nothing moves);
 *   - on a new phone (or after reinstalling), the same email signs you back
 *     in, and your shelves, streak, taste and settings come back. Anything
 *     you did on the new phone first is merged in.
 *
 * Also shows whether everything has reached the cloud, or is waiting
 * offline.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TopBar } from '@/components/TopBar';
import { cloudEnabled, sendMagicLink } from '@/lib/supabase';
import { signOut, syncNow, useSyncStatus } from '@/lib/sync';
import { FONTS, usePalette, type Palette } from '@/lib/theme';

const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

export default function AccountScreen() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const status = useSyncStatus();
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null); // message after sending
  const [error, setError] = useState<string | null>(null);
  const pad = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };

  const send = async () => {
    setSending(true);
    setError(null);
    const { result, message } = await sendMagicLink(email.trim());
    setSending(false);
    if (result === 'error') setError(message ?? 'Something went wrong. Check your connection and try again.');
    else
      setSent(
        result === 'linked'
          ? `We sent a link to ${email.trim()}. Open it on this device to confirm your email; your library stays exactly as it is.`
          : `That email already has a library. We sent a sign-in link to ${email.trim()}: open it on this device, and what you’ve read here is added to it.`,
      );
  };

  return (
    <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.column, pad]}>
        <TopBar title="Save your library" c={c} />
      </View>
      <ScrollView contentContainerStyle={[styles.column, pad, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        {!cloudEnabled ? (
          <Text style={[styles.text, { color: c.mute, marginTop: 20 }]}>
            Cloud saving is off in this build (no Supabase keys in app/.env). Everything is kept on this device only.
          </Text>
        ) : (
          <>
            <AccountCard c={c} email={status.email} />
            <SyncLine c={c} />

            {status.email ? null : (
              <View style={styles.section}>
                <Text style={[styles.label, { color: c.mute }]}>YOUR EMAIL</Text>
                <TextInput
                  value={email}
                  onChangeText={(t) => {
                    setEmail(t);
                    setSent(null);
                  }}
                  placeholder="you@example.com"
                  placeholderTextColor={c.mute}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  inputMode="email"
                  onSubmitEditing={() => looksLikeEmail(email) && send()}
                  style={[styles.input, { color: c.ink, borderColor: c.line, backgroundColor: c.paper }]}
                  accessibilityLabel="Email address"
                />
                <Pressable
                  onPress={send}
                  disabled={!looksLikeEmail(email) || sending}
                  accessibilityRole="button"
                  style={[styles.button, { backgroundColor: c.ink, opacity: looksLikeEmail(email) && !sending ? 1 : 0.4 }]}
                >
                  {sending ? <ActivityIndicator color={c.paper} /> : <Text style={[styles.buttonText, { color: c.paper }]}>Email me a sign-in link</Text>}
                </Pressable>
                {sent ? <Message c={c} icon="mail-outline" text={sent} /> : null}
                {error ? <Message c={c} icon="alert-circle-outline" text={error} /> : null}
                <Text style={[styles.text, { color: c.mute }]}>
                  No password: we email you a link. Use the same email on a new phone to get your library back.
                </Text>
              </View>
            )}

            {status.email ? (
              <View style={styles.section}>
                <Pressable onPress={signOut} accessibilityRole="button" style={[styles.outline, { borderColor: c.line }]}>
                  <Text style={[styles.buttonText, { color: c.ink }]}>Sign out of this device</Text>
                </Pressable>
                <Text style={[styles.text, { color: c.mute }]}>
                  Your library stays in your account. This device is cleared and starts again as a guest.
                </Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function AccountCard({ c, email }: { c: Palette; email: string | null }) {
  return (
    <View style={[styles.card, { borderColor: c.line, backgroundColor: c.paper }]}>
      <Ionicons name={email ? 'cloud-done-outline' : 'person-outline'} size={26} color={c.ink} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.cardTitle, { color: c.ink }]}>{email ? 'Your library is saved' : 'Reading as a guest'}</Text>
        <Text style={[styles.text, { color: c.mute }]}>
          {email
            ? `Signed in as ${email}. Your shelves, streak, taste and settings follow you to any device where you sign in with this email.`
            : 'Your shelves, streak, taste and settings are saved in the cloud, but only this device can reach them. Add your email to keep them if you reinstall the app or switch phones.'}
        </Text>
      </View>
    </View>
  );
}

/** "All changes saved" or "3 changes waiting (offline)". */
function SyncLine({ c }: { c: Palette }) {
  const { pending, online, lastSynced } = useSyncStatus();
  const text =
    online === false
      ? `Offline${pending ? ` · ${pending} ${pending === 1 ? 'change' : 'changes'} waiting` : ''}. They’ll sync when you’re back online.`
      : pending
        ? `Syncing ${pending} ${pending === 1 ? 'change' : 'changes'}…`
        : lastSynced
          ? `All changes saved to the cloud · ${new Date(lastSynced).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : 'Connecting…';
  return (
    <Pressable onPress={() => syncNow()} accessibilityRole="button" accessibilityHint="Sync now" style={styles.syncLine}>
      <Ionicons name={online === false ? 'cloud-offline-outline' : 'sync-outline'} size={16} color={c.mute} />
      <Text style={[styles.small, { color: c.mute }]}>{text}</Text>
    </Pressable>
  );
}

function Message({ c, icon, text }: { c: Palette; icon: 'mail-outline' | 'alert-circle-outline'; text: string }) {
  return (
    <View style={[styles.message, { borderColor: c.line }]} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={20} color={c.ink} />
      <Text style={[styles.text, { color: c.ink, flex: 1 }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  card: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: 14, padding: 14, marginTop: 18 },
  cardTitle: { fontFamily: FONTS.proseMedium, fontSize: 18, marginBottom: 4 },
  syncLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  section: { marginTop: 14, gap: 10 },
  label: { fontFamily: FONTS.uiMedium, fontSize: 12, letterSpacing: 0.8 },
  input: { borderWidth: 1, borderRadius: 12, minHeight: 48, paddingHorizontal: 14, fontFamily: FONTS.ui, fontSize: 16 },
  button: { borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  outline: { borderWidth: 1, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontFamily: FONTS.uiMedium, fontSize: 15 },
  message: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
  text: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: FONTS.ui, fontSize: 13 },
});
