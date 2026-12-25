import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getApiAuth, getOrCreateProfile } from '@/lib/auth';
import { computeSimulatedOrderStatus, validateDishForProfile } from '@/lib/safety';
import type { CartItemDetailed, OrderRecord, OrderStatus } from '@/lib/types';

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().uuid('confirmation_id must be a valid UUID returned by preview_order'),
  high_value_confirmed: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const { data, error } = await auth.supabase
      .from('orders')
      .select('*')
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const orders = [];
    for (const row of (data ?? []) as OrderRecord[]) {
      const sim = computeSimulatedOrderStatus(row.status, row.placed_at);
      if (sim.status !== row.status) {
        await auth.supabase
          .from('orders')
          .update({ status: sim.status })
          .eq('id', row.id)
          .eq('user_id', auth.user.id);
      }
      orders.push({
        ...row,
        status: sim.status,
        progress_percent: sim.progressPercent,
        next_step_in_seconds: sim.nextStepInSeconds,
      });
    }

    return NextResponse.json({ orders });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to list orders';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = PlaceOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            'A valid confirmation_id from preview_order is required before placing an order.',
          code: 'CONFIRMATION_REQUIRED',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { confirmation_id, high_value_confirmed } = parsed.data;
    const profile = await getOrCreateProfile(auth.supabase, auth.user);

    // 1. Fetch & validate confirmation token ownership
    const { data: conf, error: confErr } = await auth.supabase
      .from('order_confirmations')
      .select('*')
      .eq('id', confirmation_id)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (confErr) {
      return NextResponse.json({ error: confErr.message }, { status: 500 });
    }
    if (!conf) {
      return NextResponse.json(
        { error: 'Invalid confirmation_id. Please run preview_order first.', code: 'INVALID_CONFIRMATION' },
        { status: 404 }
      );
    }

    // 2. Ensure single-use and unexpired
    if (conf.used) {
      return NextResponse.json(
        { error: 'This confirmation_id has already been used.', code: 'CONFIRMATION_ALREADY_USED' },
        { status: 409 }
      );
    }
    if (new Date(conf.expires_at).getTime() <= Date.now()) {
      return NextResponse.json(
        {
          error: 'This confirmation_id has expired. Please run preview_order again.',
          code: 'CONFIRMATION_EXPIRED',
        },
        { status: 410 }
      );
    }

    // 3. Enforce extra confirmation for high-value orders above ₹2,000
    if (conf.requires_extra_confirmation && !high_value_confirmed) {
      return NextResponse.json(
        {
          error: `Order total is ₹${conf.total} (above ₹2,000). Explicit high-value confirmation (high_value_confirmed: true) is required after asking the user to double-confirm.`,
          code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
          total: conf.total,
        },
        { status: 400 }
      );
    }

    const items = (conf.cart_snapshot ?? []) as CartItemDetailed[];
    if (items.length === 0) {
      return NextResponse.json({ error: 'Confirmation snapshot is empty.', code: 'EMPTY_CART' }, { status: 400 });
    }

    // 4. Re-verify every restaurant is STILL open and every dish STILL passes profile diet & allergens
    const restaurantIds = Array.from(new Set(items.map((i) => i.restaurant_id)));
    const { data: rests } = await auth.supabase
      .from('restaurants')
      .select('id, name, is_open')
      .in('id', restaurantIds);

    const restMap = new Map((rests ?? []).map((r) => [r.id, r]));
    for (const item of items) {
      const rest = restMap.get(item.restaurant_id);
      if (!rest || !rest.is_open) {
        return NextResponse.json(
          {
            error: `Cannot place order: ${item.restaurant_name} is closed.`,
            code: 'RESTAURANT_CLOSED',
          },
          { status: 400 }
        );
      }
      const safety = validateDishForProfile(
        {
          name: item.dish_name,
          veg_type: item.veg_type,
          jain_friendly: item.jain_friendly,
          allergens: item.allergens,
        },
        profile
      );
      if (!safety.ok) {
        return NextResponse.json(
          { error: `Cannot place order: ${safety.reason}`, code: safety.code },
          { status: 400 }
        );
      }
    }

    // 5. Mark confirmation used (optimistic lock on used=false)
    const { data: consumed, error: consumeErr } = await auth.supabase
      .from('order_confirmations')
      .update({ used: true })
      .eq('id', confirmation_id)
      .eq('user_id', auth.user.id)
      .eq('used', false)
      .select('id')
      .maybeSingle();

    if (consumeErr || !consumed) {
      return NextResponse.json(
        { error: 'Confirmation was already used or could not be consumed.', code: 'CONFIRMATION_ALREADY_USED' },
        { status: 409 }
      );
    }

    // 6. Insert order using user's verified profile delivery address (never untrusted text)
    const { data: order, error: orderErr } = await auth.supabase
      .from('orders')
      .insert({
        user_id: auth.user.id,
        confirmation_id,
        restaurant_id: items[0]?.restaurant_id ?? null,
        items,
        subtotal: conf.subtotal,
        delivery_fee: conf.delivery_fee,
        total: conf.total,
        eta_minutes: conf.eta_minutes,
        delivery_address: `${profile.address} (${profile.city})`,
        status: 'PLACED' as OrderStatus,
        placed_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (orderErr || !order) {
      return NextResponse.json(
        { error: orderErr?.message || 'Failed to place order' },
        { status: 500 }
      );
    }

    // 7. Clear user's cart
    await auth.supabase.from('cart_items').delete().eq('user_id', auth.user.id);

    return NextResponse.json(
      {
        order: {
          ...order,
          progress_percent: 20,
          next_step_in_seconds: 15,
        },
        message: 'Order placed successfully! Status: PLACED.',
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to place order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
