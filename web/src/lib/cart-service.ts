import type { SupabaseClient } from '@supabase/supabase-js';
import { computeDeliveryEta, HIGH_VALUE_THRESHOLD } from './safety';
import type { CartItemDetailed, CartSummary, UserProfile } from './types';

interface RawCartRow {
  id: string;
  dish_id: string;
  restaurant_id: string;
  quantity: number;
  dishes: {
    id: string;
    name: string;
    veg_type: 'veg' | 'egg' | 'nonveg';
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    price: number;
    prep_minutes: number;
  } | null;
  restaurants: {
    id: string;
    name: string;
    is_open: boolean;
    lat: number;
    lng: number;
  } | null;
}

export async function getDetailedCart(
  supabase: SupabaseClient,
  userId: string,
  profile: UserProfile
): Promise<CartSummary> {
  const { data, error } = await supabase
    .from('cart_items')
    .select(
      `
      id,
      dish_id,
      restaurant_id,
      quantity,
      dishes ( id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes ),
      restaurants ( id, name, is_open, lat, lng )
    `
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to load cart: ${error.message}`);
  }

  const rows = (data ?? []) as unknown as RawCartRow[];
  const items: CartItemDetailed[] = [];

  for (const row of rows) {
    if (!row.dishes || !row.restaurants) continue;
    const eta = computeDeliveryEta(
      row.dishes.prep_minutes,
      row.restaurants.lat,
      row.restaurants.lng,
      profile.lat,
      profile.lng
    );
    items.push({
      id: row.id,
      dish_id: row.dish_id,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurants.name,
      restaurant_is_open: row.restaurants.is_open,
      dish_name: row.dishes.name,
      veg_type: row.dishes.veg_type,
      jain_friendly: row.dishes.jain_friendly,
      spice_level: row.dishes.spice_level,
      allergens: row.dishes.allergens ?? [],
      unit_price: row.dishes.price,
      quantity: row.quantity,
      line_total: row.dishes.price * row.quantity,
      prep_minutes: row.dishes.prep_minutes,
      eta_minutes: eta,
    });
  }

  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const deliveryFee = 0; // Free Twiggy Genie delivery so dish prices stay transparent under tight budgets
  const total = subtotal + deliveryFee;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const etaMinutes = items.length > 0 ? Math.max(...items.map((i) => i.eta_minutes)) : 0;

  return {
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee: deliveryFee,
    total,
    eta_minutes: etaMinutes,
    budget: profile.default_budget,
    over_budget: total > profile.default_budget,
    high_value_order: total > HIGH_VALUE_THRESHOLD,
  };
}
