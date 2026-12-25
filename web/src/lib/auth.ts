import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { createCookieServerClient, createTokenServerClient } from './supabase/server';
import { CITY_COORDS } from './safety';
import type { UserProfile } from './types';

export interface AuthContext {
  user: User;
  accessToken: string;
  supabase: SupabaseClient;
}

/**
 * Authenticates a Commerce API request via:
 * 1) `Authorization: Bearer <token>` header (MCP server, eval runner, API clients)
 * 2) Supabase browser cookies (Genie web app)
 */
export async function getApiAuth(request: NextRequest): Promise<AuthContext | null> {
  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);

  if (match && match[1]) {
    const token = match[1].trim();
    if (token && token !== 'undefined' && token !== 'null') {
      const supabase = createTokenServerClient(token);
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data.user) {
        return { user: data.user, accessToken: token, supabase };
      }
    }
  }

  // Fallback to Supabase SSR cookie session (for browser requests if Bearer was omitted or stale)
  const supabase = await createCookieServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return null;
  }
  const { data: sessionData } = await supabase.auth.getSession();
  let token = sessionData.session?.access_token ?? '';
  if (!token) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    token = refreshed.session?.access_token ?? '';
  }
  return {
    user: userData.user,
    accessToken: token,
    supabase,
  };
}

/**
 * Fetches the signed-in user's profile, automatically creating a safe default
 * profile row on first access.
 */
export async function getOrCreateProfile(
  supabase: SupabaseClient,
  user: User
): Promise<UserProfile> {
  const { data: existing, error: selectErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (selectErr) {
    throw new Error(`Failed to read profile: ${selectErr.message}`);
  }
  if (existing) {
    return existing as UserProfile;
  }

  const defaultCity = 'Bengaluru';
  const coords = CITY_COORDS[defaultCity];
  const fullName =
    (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
    user.email?.split('@')[0] ||
    'Foodie';

  const newProfile = {
    id: user.id,
    full_name: fullName,
    address: coords.defaultAddress,
    city: defaultCity,
    lat: coords.lat,
    lng: coords.lng,
    diet: 'veg' as const,
    allergens: [] as string[],
    default_budget: 500,
  };

  const { data: inserted, error: insertErr } = await supabase
    .from('profiles')
    .upsert(newProfile, { onConflict: 'id' })
    .select('*')
    .single();

  if (insertErr || !inserted) {
    throw new Error(`Failed to initialize profile: ${insertErr?.message || 'unknown error'}`);
  }

  return inserted as UserProfile;
}
