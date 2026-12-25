import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

/**
 * Returns a fresh, unexpired Supabase access token for the signed-in user.
 * Automatically refreshes the session if the token expires within 60 seconds.
 */
export async function getFreshAccessToken(fallbackToken?: string): Promise<string> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const session = data.session;

  if (session?.access_token) {
    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    const needsRefresh = expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000;
    if (!needsRefresh) {
      return session.access_token;
    }
  }

  const { data: refreshed } = await supabase.auth.refreshSession();
  if (refreshed.session?.access_token) {
    return refreshed.session.access_token;
  }

  return session?.access_token || fallbackToken || '';
}
