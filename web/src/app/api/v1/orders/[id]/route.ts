import { NextRequest, NextResponse } from 'next/server';
import { getApiAuth } from '@/lib/auth';
import { computeSimulatedOrderStatus } from '@/lib/safety';
import type { OrderRecord } from '@/lib/types';

const STATUS_TIMELINE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export async function GET(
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

    if (sim.status !== order.status) {
      await auth.supabase
        .from('orders')
        .update({ status: sim.status })
        .eq('id', order.id)
        .eq('user_id', auth.user.id);
    }

    const currentIndex = STATUS_TIMELINE.indexOf(
      sim.status as (typeof STATUS_TIMELINE)[number]
    );

    return NextResponse.json({
      order: {
        ...order,
        status: sim.status,
        progress_percent: sim.progressPercent,
        next_step_in_seconds: sim.nextStepInSeconds,
        can_cancel: sim.status === 'PLACED' || sim.status === 'ACCEPTED',
        timeline: STATUS_TIMELINE.map((step, idx) => ({
          step,
          completed: sim.status !== 'CANCELLED' && idx <= currentIndex,
          active: sim.status === step,
        })),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to track order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
