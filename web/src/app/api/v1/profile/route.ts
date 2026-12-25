import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getApiAuth, getOrCreateProfile } from '@/lib/auth';
import { CITY_COORDS } from '@/lib/safety';
import { ALLERGENS, CITIES } from '@/lib/types';

export const dynamic = 'force-dynamic';

const UpdateProfileSchema = z.object({
  full_name: z.string().trim().min(1).max(100).optional(),
  address: z.string().trim().min(3).max(250).optional(),
  city: z.enum(CITIES).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(['veg', 'nonveg', 'jain']).optional(),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  default_budget: z.number().int().min(50).max(50000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }
    const profile = await getOrCreateProfile(auth.supabase, auth.user);
    return NextResponse.json({
      profile,
      email: auth.user.email,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid profile fields', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const current = await getOrCreateProfile(auth.supabase, auth.user);
    const updates = { ...parsed.data };

    let lat = updates.lat ?? current.lat;
    let lng = updates.lng ?? current.lng;
    let address = updates.address ?? current.address;

    if (updates.city && updates.city !== current.city) {
      const coords = CITY_COORDS[updates.city];
      if (coords) {
        if (updates.lat === undefined) lat = coords.lat;
        if (updates.lng === undefined) lng = coords.lng;
        if (updates.address === undefined) address = coords.defaultAddress;
      }
    }

    const { data, error } = await auth.supabase
      .from('profiles')
      .update({
        full_name: updates.full_name ?? current.full_name,
        address,
        city: updates.city ?? current.city,
        lat,
        lng,
        diet: updates.diet ?? current.diet,
        allergens: updates.allergens ?? current.allergens,
        default_budget: updates.default_budget ?? current.default_budget,
        updated_at: new Date().toISOString(),
      })
      .eq('id', auth.user.id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ profile: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
