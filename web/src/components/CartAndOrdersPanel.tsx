'use client';

import { useState } from 'react';
import {
  ShoppingBag,
  Clock,
  Trash2,
  Plus,
  Minus,
  AlertTriangle,
  Package,
  RefreshCw,
  XCircle,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import type { CartSummary, OrderRecord } from '@/lib/types';
import { getFreshAccessToken } from '@/lib/supabase/client';

export interface OrderWithProgress extends OrderRecord {
  progress_percent?: number;
  next_step_in_seconds?: number | null;
}

interface CartAndOrdersPanelProps {
  cart: CartSummary | null;
  orders: OrderWithProgress[];
  accessToken: string;
  onRefreshCart: () => Promise<void>;
  onRefreshOrders: () => Promise<void>;
  onAskGenie: (prompt: string) => void;
}

const ORDER_STEPS = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
] as const;

export function CartAndOrdersPanel({
  cart,
  orders,
  accessToken,
  onRefreshCart,
  onRefreshOrders,
  onAskGenie,
}: CartAndOrdersPanelProps) {
  const [tab, setTab] = useState<'cart' | 'orders'>('cart');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function updateQty(dishId: string, newQty: number) {
    setBusyId(dishId);
    setActionError(null);
    try {
      const token = await getFreshAccessToken(accessToken);
      if (newQty <= 0) {
        await fetch(`/api/v1/cart?dish_id=${encodeURIComponent(dishId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        const res = await fetch('/api/v1/cart', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dish_id: dishId, quantity: newQty, mode: 'set' }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          setActionError(json.error || 'Could not update cart');
        }
      }
      await onRefreshCart();
    } finally {
      setBusyId(null);
    }
  }

  async function clearCart() {
    setBusyId('clear');
    setActionError(null);
    try {
      const token = await getFreshAccessToken(accessToken);
      await fetch('/api/v1/cart', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      await onRefreshCart();
    } finally {
      setBusyId(null);
    }
  }

  async function cancelOrder(orderId: string) {
    setBusyId(orderId);
    setActionError(null);
    try {
      const token = await getFreshAccessToken(accessToken);
      const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || 'Unable to cancel order');
      }
      await onRefreshOrders();
    } finally {
      setBusyId(null);
    }
  }

  const activeOrderCount = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  ).length;

  return (
    <aside className="flex flex-col h-full bg-white border-l border-stone-200">
      {/* Tabs */}
      <div className="p-3 border-b border-stone-100">
        <div className="grid grid-cols-2 gap-1 p-1 bg-stone-100 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('cart')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'cart'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 text-orange-500" />
            Live Cart
            {cart && cart.item_count > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px]">
                {cart.item_count}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'orders'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-emerald-600" />
            Orders
            {activeOrderCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px]">
                {activeOrderCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {actionError && (
        <div className="mx-3 mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {tab === 'cart' ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto chat-scroll p-4 space-y-3">
            {!cart || cart.items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
                <div className="w-12 h-12 rounded-2xl bg-orange-50 flex items-center justify-center mb-3">
                  <ShoppingBag className="w-6 h-6 text-orange-400" />
                </div>
                <p className="text-sm font-semibold text-stone-700">Your cart is empty</p>
                <p className="text-xs text-stone-400 mt-1">
                  Tell Genie what you want to eat and watch dishes appear here live!
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                    Items ({cart.item_count})
                  </span>
                  <button
                    type="button"
                    disabled={busyId === 'clear'}
                    onClick={clearCart}
                    className="text-xs text-stone-400 hover:text-red-600 flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Clear
                  </button>
                </div>

                {cart.items.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-stone-200 bg-stone-50/70 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-xs border shrink-0 ${
                              item.veg_type === 'veg'
                                ? 'border-emerald-600 bg-emerald-500'
                                : 'border-red-600 bg-red-500'
                            }`}
                          />
                          <span className="text-sm font-semibold text-stone-900 truncate">
                            {item.dish_name}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-500 truncate mt-0.5">
                          {item.restaurant_name} · ~{item.eta_minutes} min
                          {item.jain_friendly ? ' · Jain' : ''}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-stone-900 shrink-0">
                        ₹{item.line_total}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-stone-400">
                        ₹{item.unit_price} each · Spice {item.spice_level}/5
                      </span>
                      <div className="flex items-center gap-1 bg-white border border-stone-200 rounded-lg p-0.5">
                        <button
                          type="button"
                          disabled={busyId === item.dish_id}
                          onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                          className="p-1 text-stone-600 hover:text-orange-600 disabled:opacity-40"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-semibold w-5 text-center">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === item.dish_id}
                          onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                          className="p-1 text-stone-600 hover:text-orange-600 disabled:opacity-40"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {cart && cart.items.length > 0 && (
            <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-3">
              {cart.high_value_order && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    High-value order above ₹2,000. Genie will require extra confirmation before
                    placing.
                  </span>
                </div>
              )}
              {!cart.high_value_order && cart.over_budget && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Above your default ₹{cart.budget} budget.</span>
                </div>
              )}

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span>₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Delivery fee</span>
                  <span className="text-emerald-600 font-medium">
                    {cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Est. delivery
                  </span>
                  <span>{cart.eta_minutes} mins</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-stone-900 pt-1.5 border-t border-stone-200">
                  <span>Total</span>
                  <span>₹{cart.total}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onAskGenie('Please preview my current order so I can review and confirm.')}
                className="w-full py-2.5 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask Genie to Preview Order
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto chat-scroll p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Recent Orders ({orders.length})
            </span>
            <button
              type="button"
              onClick={onRefreshOrders}
              className="text-xs text-stone-500 hover:text-orange-600 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="w-12 h-12 rounded-2xl bg-stone-100 flex items-center justify-center mx-auto mb-3">
                <Package className="w-6 h-6 text-stone-400" />
              </div>
              <p className="text-sm font-semibold text-stone-700">No orders yet</p>
              <p className="text-xs text-stone-400 mt-1">
                Once you confirm an order with Genie, live status updates appear here.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const stepIdx = ORDER_STEPS.findIndex((s) => s.key === order.status);
              const canCancel = order.status === 'PLACED' || order.status === 'ACCEPTED';
              return (
                <div
                  key={order.id}
                  className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/70 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-stone-400">
                        #{order.id.slice(0, 8)}
                      </div>
                      <div className="text-sm font-bold text-stone-900">
                        ₹{order.total} · {order.items.length} dish(es)
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        order.status === 'DELIVERED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : order.status === 'CANCELLED'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-orange-100 text-orange-800'
                      }`}
                    >
                      {order.status.replaceAll('_', ' ')}
                    </span>
                  </div>

                  {order.status !== 'CANCELLED' && (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-5 gap-1">
                        {ORDER_STEPS.map((s, i) => (
                          <div key={s.key} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-all ${
                                i <= stepIdx ? 'bg-orange-500' : 'bg-stone-200'
                              }`}
                            />
                            <div className="text-[9px] text-stone-500 truncate text-center">
                              {s.label}
                            </div>
                          </div>
                        ))}
                      </div>
                      {order.status === 'DELIVERED' && (
                        <div className="flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Enjoy your meal!
                        </div>
                      )}
                    </div>
                  )}

                  <div className="text-[11px] text-stone-600 space-y-0.5">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span className="truncate">
                          {item.quantity} × {item.dish_name}
                        </span>
                        <span className="shrink-0 ml-2">₹{item.line_total}</span>
                      </div>
                    ))}
                  </div>

                  <div className="text-[11px] text-stone-400 truncate">
                    📍 {order.delivery_address}
                  </div>

                  {canCancel && (
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => cancelOrder(order.id)}
                      className="w-full py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-medium flex items-center justify-center gap-1 transition"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel Order
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
}
