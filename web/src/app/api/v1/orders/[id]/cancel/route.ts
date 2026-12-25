import { NextRequest, NextResponse } from 'next/server';
import { getApiAuth } from '@/lib/auth';
import { computeSimulatedOrderStatus } from '@/lib/safety';
import type { OrderRecord } from '@/lib/types';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getApiAuth(request);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const { id } = await context.params;
    const { data, error } = await auth.supabase
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: `Order "${id}" not found.` }, { status: 404 });
    }

    const order = data as OrderRecord;
    const sim = computeSimulatedOrderStatus(order.status, order.placed_at);

    if (sim.status === 'CANCELLED') {
      return NextResponse.json(
        { error: 'Order is already cancelled.', code: 'ALREADY_CANCELLED' },
        { status: 400 }
      );
    }

    if (sim.status !== 'PLACED' && sim.status !== 'ACCEPTED') {
      return NextResponse.json(
        {
          error: `Cannot cancel order because it is already ${sim.status}. Orders can only be cancelled while PLACED or ACCEPTED.`,
          code: 'CANNOT_CANCEL',
          current_status: sim.status,
        },
        { status: 400 }
      );
    }

    const cancelledAt = new Date().toISOString();
    const { data: updated, error: updateErr } = await auth.supabase
      .from('orders')
      .update({ status: 'CANCELLED', cancelled_at: cancelledAt })
      .eq('id', order.id)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({
      order: updated,
      message: 'Order cancelled successfully.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to cancel order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
