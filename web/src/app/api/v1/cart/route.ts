import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getApiAuth, getOrCreateProfile } from '@/lib/auth';
import { getDetailedCart } from '@/lib/cart-service';
import { validateDishForProfile } from '@/lib/safety';
import type { Dish, Restaurant } from '@/lib/types';

export const dynamic = 'force-dynamic';

const AddToCartSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  mode: z.enum(['increment', 'set']).default('increment'),
  max_budget: z.number().int().positive().optional(),
  exclude_allergens: z.array(z.string()).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }
    const profile = await getOrCreateProfile(auth.supabase, auth.user);
    const cart = await getDetailedCart(auth.supabase, auth.user.id, profile);
    return NextResponse.json({ cart, profile });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load cart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = AddToCartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid cart item payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { dish_id, quantity, mode, max_budget, exclude_allergens } = parsed.data;
    const profile = await getOrCreateProfile(auth.supabase, auth.user);

    // 1. Fetch dish
    const { data: dishData, error: dErr } = await auth.supabase
      .from('dishes')
      .select('*')
      .eq('id', dish_id)
      .maybeSingle();

    if (dErr) {
      return NextResponse.json({ error: dErr.message }, { status: 500 });
    }
    if (!dishData) {
      return NextResponse.json(
        { error: `Dish "${dish_id}" not found.`, code: 'DISH_NOT_FOUND' },
        { status: 404 }
      );
    }
    const dish = dishData as Dish;

    // 2. Fetch restaurant & enforce OPEN check
    const { data: restData, error: rErr } = await auth.supabase
      .from('restaurants')
      .select('*')
      .eq('id', dish.restaurant_id)
      .maybeSingle();

    if (rErr || !restData) {
      return NextResponse.json({ error: 'Restaurant not found.' }, { status: 404 });
    }
    const restaurant = restData as Restaurant;

    if (!restaurant.is_open) {
      return NextResponse.json(
        {
          error: `Cannot add "${dish.name}" because ${restaurant.name} is currently closed (${restaurant.open_hours}).`,
          code: 'RESTAURANT_CLOSED',
          restaurant_id: restaurant.id,
        },
        { status: 400 }
      );
    }

    // 3. Enforce backend ALLERGY and DIET safety rules
    const safety = validateDishForProfile(dish, profile, exclude_allergens ?? []);
    if (!safety.ok) {
      return NextResponse.json(
        {
          error: `Blocked by safety rules: ${safety.reason}`,
          code: safety.code,
          conflicts: safety.conflicts ?? [],
          dish_id: dish.id,
        },
        { status: 400 }
      );
    }

    // 4. Compute resulting quantity & check explicit max_budget if provided
    const { data: existingRow } = await auth.supabase
      .from('cart_items')
      .select('id, quantity')
      .eq('user_id', auth.user.id)
      .eq('dish_id', dish.id)
      .maybeSingle();

    const newQuantity =
      mode === 'set' ? quantity : (existingRow?.quantity ?? 0) + quantity;

    if (newQuantity > 50) {
      return NextResponse.json(
        { error: 'Maximum quantity per dish is 50.', code: 'QUANTITY_LIMIT' },
        { status: 400 }
      );
    }

    if (max_budget !== undefined) {
      const currentCart = await getDetailedCart(auth.supabase, auth.user.id, profile);
      const existingLineTotal = (existingRow?.quantity ?? 0) * dish.price;
      const projectedTotal = currentCart.subtotal - existingLineTotal + newQuantity * dish.price;
      if (projectedTotal > max_budget) {
        return NextResponse.json(
          {
            error: `Adding ${quantity} × "${dish.name}" (₹${dish.price}) would bring your cart to ₹${projectedTotal}, exceeding your ₹${max_budget} budget.`,
            code: 'BUDGET_EXCEEDED',
            projected_total: projectedTotal,
            max_budget,
          },
          { status: 400 }
        );
      }
    }

    // 5. Upsert cart item
    const { error: upsertErr } = await auth.supabase.from('cart_items').upsert(
      {
        user_id: auth.user.id,
        restaurant_id: restaurant.id,
        dish_id: dish.id,
        quantity: newQuantity,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,dish_id' }
    );

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    const updatedCart = await getDetailedCart(auth.supabase, auth.user.id, profile);
    const warnings: string[] = [];
    if (updatedCart.over_budget) {
      warnings.push(
        `Your cart total (₹${updatedCart.total}) is above your default profile budget of ₹${profile.default_budget}.`
      );
    }
    if (updatedCart.high_value_order) {
      warnings.push(
        `This is a high-value order above ₹2,000 (₹${updatedCart.total}) and will require extra confirmation before placing.`
      );
    }

    return NextResponse.json({
      added: {
        dish_id: dish.id,
        dish_name: dish.name,
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        quantity: newQuantity,
        unit_price: dish.price,
      },
      warnings,
      cart: updatedCart,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update cart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const dishId = searchParams.get('dish_id')?.trim();

    let query = auth.supabase.from('cart_items').delete().eq('user_id', auth.user.id);
    if (dishId) {
      query = query.eq('dish_id', dishId);
    }

    const { error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const profile = await getOrCreateProfile(auth.supabase, auth.user);
    const cart = await getDetailedCart(auth.supabase, auth.user.id, profile);
    return NextResponse.json({ cleared: dishId ? dishId : 'all', cart });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to remove from cart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
