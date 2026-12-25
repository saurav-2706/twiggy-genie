import { NextRequest, NextResponse } from 'next/server';
import { getApiAuth, getOrCreateProfile } from '@/lib/auth';
import { getDetailedCart } from '@/lib/cart-service';
import { HIGH_VALUE_THRESHOLD, validateDishForProfile } from '@/lib/safety';

export async function POST(request: NextRequest) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    let maxBudget: number | undefined;
    try {
      const body = await request.json();
      if (body && typeof body.max_budget === 'number' && body.max_budget > 0) {
        maxBudget = body.max_budget;
      }
    } catch {
      // Body is optional for preview_order
    }

    const profile = await getOrCreateProfile(auth.supabase, auth.user);
    const cart = await getDetailedCart(auth.supabase, auth.user.id, profile);

    if (cart.items.length === 0) {
      return NextResponse.json(
        { error: 'Your cart is empty. Add at least one dish before previewing an order.', code: 'EMPTY_CART' },
        { status: 400 }
      );
    }

    // Re-validate every single item in backend code before issuing a confirmation_id
    for (const item of cart.items) {
      if (!item.restaurant_is_open) {
        return NextResponse.json(
          {
            error: `Cannot preview order: ${item.restaurant_name} is currently closed.`,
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
          {
            error: `Cannot preview order: ${safety.reason}`,
            code: safety.code,
          },
          { status: 400 }
        );
      }
    }

    if (maxBudget !== undefined && cart.total > maxBudget) {
      return NextResponse.json(
        {
          error: `Order total ₹${cart.total} exceeds your specified ₹${maxBudget} budget.`,
          code: 'BUDGET_EXCEEDED',
          total: cart.total,
          max_budget: maxBudget,
        },
        { status: 400 }
      );
    }

    const requiresExtraConfirmation = cart.total > HIGH_VALUE_THRESHOLD;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const { data: confirmation, error: insertErr } = await auth.supabase
      .from('order_confirmations')
      .insert({
        user_id: auth.user.id,
        cart_snapshot: cart.items,
        subtotal: cart.subtotal,
        delivery_fee: cart.delivery_fee,
        total: cart.total,
        eta_minutes: cart.eta_minutes,
        delivery_address: `${profile.address} (${profile.city})`,
        requires_extra_confirmation: requiresExtraConfirmation,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (insertErr || !confirmation) {
      return NextResponse.json(
        { error: insertErr?.message || 'Failed to create order confirmation' },
        { status: 500 }
      );
    }

    const warnings: string[] = [];
    if (cart.total > profile.default_budget) {
      warnings.push(
        `Total ₹${cart.total} exceeds your default profile budget of ₹${profile.default_budget}.`
      );
    }
    if (requiresExtraConfirmation) {
      warnings.push(
        `High-value order alert: Total is ₹${cart.total} (above ₹${HIGH_VALUE_THRESHOLD}). Please double-check and explicitly confirm before placing.`
      );
    }

    return NextResponse.json({
      confirmation_id: confirmation.id,
      expires_at: confirmation.expires_at,
      valid_for_seconds: 300,
      delivery_address: confirmation.delivery_address,
      items: cart.items,
      subtotal: cart.subtotal,
      delivery_fee: cart.delivery_fee,
      total: cart.total,
      eta_minutes: cart.eta_minutes,
      requires_extra_confirmation: requiresExtraConfirmation,
      warnings,
      instruction:
        'Show this order summary to the user and obtain an explicit "yes" confirmation before calling place_order with this confirmation_id.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to preview order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
