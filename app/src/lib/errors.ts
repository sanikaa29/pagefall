/**
 * Friendly words for what can go wrong with the cloud. Supabase's free tier
 * has limits worth explaining rather than showing raw errors:
 *   - its built-in email service sends only a few sign-in emails an hour;
 *   - new guest (anonymous) accounts are limited per network per hour.
 * Nothing is lost in either case: everything stays on the device and syncs
 * later (lib/sync.ts).
 */
type AuthLikeError = { status?: number; code?: string; message?: string } | null | undefined;

export type Trouble = 'offline' | 'limit' | null;

/** What kind of problem this is. */
export function troubleOf(error: AuthLikeError): Trouble {
  if (!error) return null;
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (error.status === 429 || /rate.?limit|too many|over_.*_limit/.test(text)) return 'limit';
  if (/fetch|network|offline|timed? ?out|load failed/.test(text) || error.status === 0) return 'offline';
  return null;
}

/** A sentence for the Save your library screen. */
export function friendlySignInError(error: AuthLikeError): string {
  const kind = troubleOf(error);
  if (kind === 'limit')
    return 'Too many sign-in emails for now: the free email service only sends a few an hour. Your library is safe on this device. Please try again in about an hour.';
  if (kind === 'offline') return 'You seem to be offline. Your library is safe on this device; try again when you’re connected.';
  const text = (error?.message ?? '').toLowerCase();
  if (/invalid|valid email/.test(text)) return 'That email address doesn’t look right. Check it and try again.';
  return 'Something went wrong sending the link. Please try again in a minute.';
}
