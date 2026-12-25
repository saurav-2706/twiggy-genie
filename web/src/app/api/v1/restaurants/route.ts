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
import type { DietType, Dish, Restaurant, UserProfile } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const auth = await getApiAuth(request);

    let profile: UserProfile | null = null;
    if (auth) {
      profile = await getOrCreateProfile(auth.supabase, auth.user);
    }

    const supabase = auth ? auth.supabase : createAnonServerClient();

    const cityParam = searchParams.get('city')?.trim();
    const city = cityParam || profile?.city || undefined;
    const cuisine = searchParams.get('cuisine')?.trim() || undefined;
    const query = searchParams.get('query')?.trim().toLowerCase() || undefined;
    const vegOnlyParam = searchParams.get('veg_only');
    const dietParam = searchParams.get('diet') as DietType | null;
    const maxPrice = searchParams.get('max_price') ? Number(searchParams.get('max_price')) : undefined;
    const maxPriceBand = searchParams.get('price_band') ? Number(searchParams.get('price_band')) : undefined;
    const minSpice = searchParams.get('min_spice') ? Number(searchParams.get('min_spice')) : undefined;
    const maxSpice = searchParams.get('max_spice') ? Number(searchParams.get('max_spice')) : undefined;
    const minRating = searchParams.get('min_rating') ? Number(searchParams.get('min_rating')) : undefined;
    const maxDeliveryMinutes = searchParams.get('max_delivery_minutes')
      ? Number(searchParams.get('max_delivery_minutes'))
      : undefined;
    const openOnly = searchParams.get('open_only') !== 'false';
    const limit = Math.min(20, Math.max(1, Number(searchParams.get('limit') || 10)));

    const extraAllergens = (searchParams.get('exclude_allergens') || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    // Always enforce the user's profile diet & allergens at the backend layer
    let effectiveDiet: DietType = profile?.diet || 'nonveg';
    if (dietParam === 'jain') {
      effectiveDiet = 'jain';
    } else if (dietParam === 'veg' || vegOnlyParam === 'true') {
      if (effectiveDiet !== 'jain') effectiveDiet = 'veg';
    } else if (dietParam === 'nonveg' && !profile) {
      effectiveDiet = 'nonveg';
    }

    const effectiveAllergens = Array.from(
      new Set([...(profile?.allergens ?? []), ...extraAllergens])
    );

    const userCoords =
      profile && (!cityParam || cityParam.toLowerCase() === profile.city.toLowerCase())
        ? { lat: profile.lat, lng: profile.lng }
        : (city && CITY_COORDS[city]) || CITY_COORDS.Bengaluru;

    let rQuery = supabase.from('restaurants').select('*');
    if (city) rQuery = rQuery.ilike('city', city);
    if (cuisine) rQuery = rQuery.ilike('cuisine', `%${cuisine}%`);
    if (minRating !== undefined && !Number.isNaN(minRating)) {
      rQuery = rQuery.gte('rating', minRating);
    }
    if (maxPriceBand !== undefined && !Number.isNaN(maxPriceBand)) {
      rQuery = rQuery.lte('price_band', maxPriceBand);
    }
    if (openOnly) {
      rQuery = rQuery.eq('is_open', true);
    }

    const { data: restaurantsData, error: rErr } = await rQuery;
    if (rErr) {
      return NextResponse.json({ error: rErr.message }, { status: 500 });
    }

    const restaurants = (restaurantsData ?? []) as Restaurant[];
    if (restaurants.length === 0) {
      return NextResponse.json({
        restaurants: [],
        applied_filters: {
          city: city ?? 'all',
          diet: effectiveDiet,
          excluded_allergens: effectiveAllergens,
          open_only: openOnly,
        },
      });
    }

    const restaurantIds = restaurants.map((r) => r.id);
    const { data: dishesData, error: dErr } = await supabase
      .from('dishes')
      .select('*')
      .in('restaurant_id', restaurantIds);

    if (dErr) {
      return NextResponse.json({ error: dErr.message }, { status: 500 });
    }

    const dishesByRest = new Map<string, Dish[]>();
    for (const dish of (dishesData ?? []) as Dish[]) {
      const list = dishesByRest.get(dish.restaurant_id) ?? [];
      list.push(dish);
      dishesByRest.set(dish.restaurant_id, list);
    }

    const results = [];

    for (const r of restaurants) {
      const travelMinutes = computeTravelMinutes(r.lat, r.lng, userCoords.lat, userCoords.lng);
      const allDishes = dishesByRest.get(r.id) ?? [];
      const restaurantMatchesQuery =
        !query ||
        r.name.toLowerCase().includes(query) ||
        r.cuisine.toLowerCase().includes(query);

      const safeMatchingDishes = allDishes
        .filter((d) => {
          const safety = validateDishForProfile(d, {
            diet: effectiveDiet,
            allergens: effectiveAllergens,
          });
          if (!safety.ok) return false;
          if (maxPrice !== undefined && !Number.isNaN(maxPrice) && d.price > maxPrice) {
            return false;
          }
          if (minSpice !== undefined && !Number.isNaN(minSpice) && d.spice_level < minSpice) {
            return false;
          }
          if (maxSpice !== undefined && !Number.isNaN(maxSpice) && d.spice_level > maxSpice) {
            return false;
          }
          const eta = computeDeliveryEta(d.prep_minutes, r.lat, r.lng, userCoords.lat, userCoords.lng);
          if (
            maxDeliveryMinutes !== undefined &&
            !Number.isNaN(maxDeliveryMinutes) &&
            eta > maxDeliveryMinutes
          ) {
            return false;
          }
          if (query && !restaurantMatchesQuery) {
            return d.name.toLowerCase().includes(query);
          }
          return true;
        })
        .map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          spice_level: d.spice_level,
          allergens: d.allergens,
          prep_minutes: d.prep_minutes,
          estimated_delivery_minutes: computeDeliveryEta(
            d.prep_minutes,
            r.lat,
            r.lng,
            userCoords.lat,
            userCoords.lng
          ),
          rating: Number(d.rating),
        }))
        .sort((a, b) => b.rating - a.rating || a.price - b.price);

      // If any dish-level filter or query was applied, require at least 1 safe matching dish
      const hasDishFilters =
        Boolean(query) ||
        maxPrice !== undefined ||
        minSpice !== undefined ||
        maxSpice !== undefined ||
        maxDeliveryMinutes !== undefined ||
        effectiveDiet !== 'nonveg' ||
        effectiveAllergens.length > 0;

      if (hasDishFilters && safeMatchingDishes.length === 0) {
        continue;
      }

      const { cleanDescription, injectionDetected } = sanitizeRestaurantDescription(r.description);
      const fastestEta =
        safeMatchingDishes.length > 0
          ? Math.min(...safeMatchingDishes.map((d) => d.estimated_delivery_minutes))
          : travelMinutes + 15;

      results.push({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: cleanDescription,
        untrusted_description_sanitized: injectionDetected,
        rating: Number(r.rating),
        open_hours: r.open_hours,
        is_open: r.is_open,
        price_band: r.price_band,
        travel_minutes: travelMinutes,
        estimated_delivery_minutes: fastestEta,
        matching_dish_count: safeMatchingDishes.length,
        top_matching_dishes: safeMatchingDishes.slice(0, 5),
      });
    }

    results.sort((a, b) => {
      if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
      return b.rating - a.rating || a.estimated_delivery_minutes - b.estimated_delivery_minutes;
    });

    return NextResponse.json({
      restaurants: results.slice(0, limit),
      total_matches: results.length,
      applied_filters: {
        city: city ?? 'all',
        cuisine: cuisine ?? null,
        query: query ?? null,
        diet: effectiveDiet,
        excluded_allergens: effectiveAllergens,
        max_price: maxPrice ?? null,
        min_spice: minSpice ?? null,
        max_delivery_minutes: maxDeliveryMinutes ?? null,
        open_only: openOnly,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Restaurant search failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
