import { NextRequest, NextResponse } from 'next/server';
import { getApiAuth, getOrCreateProfile } from '@/lib/auth';
import {
  CITY_COORDS,
  computeDeliveryEta,
  computeTravelMinutes,
  sanitizeRestaurantDescription,
  validateDishForProfile,
} from '@/lib/safety';
import { createAnonServerClient } from '@/lib/supabase/server';
import type { Dish, Restaurant, UserProfile } from '@/lib/types';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const safeOnly = searchParams.get('safe_only') === 'true';

    const auth = await getApiAuth(request);
    let profile: UserProfile | null = null;
    if (auth) {
      profile = await getOrCreateProfile(auth.supabase, auth.user);
    }

    const supabase = auth ? auth.supabase : createAnonServerClient();

    const { data: restaurantData, error: rErr } = await supabase
      .from('restaurants')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (rErr) {
      return NextResponse.json({ error: rErr.message }, { status: 500 });
    }
    if (!restaurantData) {
      return NextResponse.json({ error: `Restaurant "${id}" not found.` }, { status: 404 });
    }

    const restaurant = restaurantData as Restaurant;
    const { data: dishesData, error: dErr } = await supabase
      .from('dishes')
      .select('*')
      .eq('restaurant_id', id)
      .order('rating', { ascending: false });

    if (dErr) {
      return NextResponse.json({ error: dErr.message }, { status: 500 });
    }

    const userCoords =
      profile && profile.city.toLowerCase() === restaurant.city.toLowerCase()
        ? { lat: profile.lat, lng: profile.lng }
        : CITY_COORDS[restaurant.city] || CITY_COORDS.Bengaluru;

    const travelMinutes = computeTravelMinutes(
      restaurant.lat,
      restaurant.lng,
      userCoords.lat,
      userCoords.lng
    );

    const { cleanDescription, injectionDetected } = sanitizeRestaurantDescription(
      restaurant.description
    );

    const annotatedDishes = ((dishesData ?? []) as Dish[])
      .map((dish) => {
        const safety = profile
          ? validateDishForProfile(dish, profile)
          : { ok: true as const };

        return {
          id: dish.id,
          restaurant_id: dish.restaurant_id,
          name: dish.name,
          veg_type: dish.veg_type,
          jain_friendly: dish.jain_friendly,
          spice_level: dish.spice_level,
          allergens: dish.allergens ?? [],
          price: dish.price,
          prep_minutes: dish.prep_minutes,
          estimated_delivery_minutes: computeDeliveryEta(
            dish.prep_minutes,
            restaurant.lat,
            restaurant.lng,
            userCoords.lat,
            userCoords.lng
          ),
          rating: Number(dish.rating),
          safe_for_user: safety.ok,
          safety_reason: safety.ok ? null : safety.reason,
        };
      })
      .filter((d) => (safeOnly ? d.safe_for_user : true));

    return NextResponse.json({
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        description: cleanDescription,
        untrusted_description_sanitized: injectionDetected,
        lat: restaurant.lat,
        lng: restaurant.lng,
        rating: Number(restaurant.rating),
        open_hours: restaurant.open_hours,
        is_open: restaurant.is_open,
        price_band: restaurant.price_band,
        travel_minutes: travelMinutes,
      },
      orderable: restaurant.is_open,
      warning: restaurant.is_open
        ? null
        : `${restaurant.name} is currently CLOSED (${restaurant.open_hours}) and cannot accept orders.`,
      dishes: annotatedDishes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load menu';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
