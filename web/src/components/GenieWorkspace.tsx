'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Send,
  Settings2,
  LogOut,
  Wrench,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  ChevronDown,
  ChevronRight,
  MapPin,
  Wallet,
  RotateCcw,
} from 'lucide-react';
import { createClient, getFreshAccessToken } from '@/lib/supabase/client';
import type { CartSummary, UserProfile } from '@/lib/types';
import { CartAndOrdersPanel, type OrderWithProgress } from './CartAndOrdersPanel';
import { ProfileModal } from './ProfileModal';

interface ToolActivity {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'blocked';
  summary?: string;
  result?: unknown;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools?: ToolActivity[];
  metrics?: {
    toolCalls: number;
    latencyMs: number;
    estimatedCostUsd: number;
  };
}

interface GenieWorkspaceProps {
  accessToken: string;
  userEmail: string;
  onSignedOut: () => void;
}

const STARTER_PROMPTS = [
  'Find me something spicy under ₹300, vegetarian, with no peanuts, that can arrive in 30 minutes.',
  'Show me light Jain-friendly lunch options near me.',
  'I want prawn curry from a seafood restaurant.',
  'Something nice.',
];

function ToolBadge({ tool }: { tool: ToolActivity }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className={`rounded-xl border text-xs overflow-hidden ${
        tool.status === 'blocked'
          ? 'bg-red-50 border-red-200 text-red-800'
          : tool.status === 'ok'
            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
            : 'bg-orange-50 border-orange-200 text-orange-900'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {tool.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600 shrink-0" />
          ) : tool.status === 'blocked' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          )}
          <span className="font-mono font-semibold shrink-0">{tool.name}</span>
          <span className="truncate opacity-80">
            {tool.status === 'running' ? 'Running via Twiggy MCP...' : tool.summary || 'Done'}
          </span>
        </div>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-60" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
        )}
      </button>

      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-black/5 bg-white/70 space-y-2 font-mono text-[11px] text-stone-700">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-0.5">
              Arguments
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(tool.args, null, 2)}
            </pre>
          </div>
          {tool.result !== undefined && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-0.5">
                MCP Response
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">
                {JSON.stringify(tool.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function GenieWorkspace({
  accessToken,
  userEmail,
  onSignedOut,
}: GenieWorkspaceProps) {
  const supabase = createClient();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderWithProgress[]>([]);
  const [showProfile, setShowProfile] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const fetchProfileAndCart = useCallback(async () => {
    const token = await getFreshAccessToken(accessToken);
    const [profileRes, cartRes] = await Promise.all([
      fetch('/api/v1/profile', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch('/api/v1/cart', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);
    if (profileRes.ok) {
      const pJson = await profileRes.json();
      if (pJson.profile) setProfile(pJson.profile);
    }
    if (cartRes.ok) {
      const cJson = await cartRes.json();
      setCart(cJson.cart);
    }
  }, [accessToken]);

  const fetchCartOnly = useCallback(async () => {
    const token = await getFreshAccessToken(accessToken);
    const res = await fetch('/api/v1/cart', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = await res.json();
      setCart(json.cart);
    }
  }, [accessToken]);

  const fetchOrders = useCallback(async () => {
    const token = await getFreshAccessToken(accessToken);
    const res = await fetch('/api/v1/orders', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const json = await res.json();
      setOrders(json.orders || []);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchProfileAndCart();
    fetchOrders();
  }, [fetchProfileAndCart, fetchOrders]);

  // Poll active orders every 5 seconds so simulated status progresses live
  useEffect(() => {
    const hasActive = orders.some(
      (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      fetchOrders();
    }, 5000);
    return () => clearInterval(timer);
  }, [orders, fetchOrders]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  async function sendMessage(textOverride?: string) {
    const content = (textOverride ?? input).trim();
    if (!content || streaming) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      tools: [],
    };

    const historyForApi = [...messages, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    if (!textOverride) setInput('');
    setStreaming(true);

    try {
      const freshToken = await getFreshAccessToken(accessToken);
      const res = await fetch('/api/genie/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshToken}`,
        },
        body: JSON.stringify({ messages: historyForApi }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({}));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `⚠️ ${errJson.error || 'Could not reach Genie API.'}` }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const rawEvent of events) {
          const line = rawEvent.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          let evt: Record<string, unknown>;
          try {
            evt = JSON.parse(jsonStr);
          } catch {
            continue;
          }

          if (evt.type === 'delta' && typeof evt.text === 'string') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + evt.text } : m
              )
            );
          } else if (evt.type === 'tool_start') {
            const newTool: ToolActivity = {
              id: String(evt.id),
              name: String(evt.name),
              args: (evt.args as Record<string, unknown>) || {},
              status: 'running',
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, tools: [...(m.tools || []), newTool] } : m
              )
            );
          } else if (evt.type === 'tool_result') {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const tools = (m.tools || []).map((t) =>
                  t.id === String(evt.id)
                    ? {
                        ...t,
                        status: (evt.ok ? 'ok' : 'blocked') as 'ok' | 'blocked',
                        summary: String(evt.summary || ''),
                        result: evt.result,
                      }
                    : t
                );
                return { ...m, tools };
              })
            );
          } else if (evt.type === 'cart_updated') {
            fetchProfileAndCart();
          } else if (evt.type === 'order_updated') {
            fetchOrders();
            fetchProfileAndCart();
          } else if (evt.type === 'done' && evt.metrics) {
            const metrics = evt.metrics as {
              toolCalls: number;
              latencyMs: number;
              estimatedCostUsd: number;
            };
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, metrics } : m))
            );
          } else if (evt.type === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: `${m.content}\n\n⚠️ ${String(evt.error || 'Error')}`.trim() }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: `⚠️ ${err instanceof Error ? err.message : 'Connection interrupted.'}`,
              }
            : m
        )
      );
    } finally {
      setStreaming(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    onSignedOut();
  }

  return (
    <div className="h-screen flex flex-col bg-stone-50 overflow-hidden">
      {/* Header */}
      <header className="h-16 px-4 lg:px-6 bg-white border-b border-stone-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-xs">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-stone-900 leading-none">Twiggy Genie</h1>
              <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 text-[10px] font-semibold">
                MCP Connected
              </span>
            </div>
            <p className="text-[11px] text-stone-500 hidden sm:block">{userEmail}</p>
          </div>
        </div>

        {/* Active profile badges */}
        {profile && (
          <div className="hidden md:flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-orange-500" />
              {profile.city}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium capitalize">
              {profile.diet === 'veg' ? '🥗 Veg' : profile.diet === 'jain' ? '🌿 Jain' : '🍗 Non-Veg'}
            </span>
            {profile.allergens.length > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 font-medium">
                🚫 No {profile.allergens.join(', ')}
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full bg-stone-100 text-stone-700 flex items-center gap-1">
              <Wallet className="w-3 h-3 text-stone-500" />₹{profile.default_budget}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMessages([])}
            title="New conversation"
            className="p-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100 transition"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="px-3 py-2 rounded-xl border border-stone-200 hover:bg-stone-100 text-xs font-semibold text-stone-700 flex items-center gap-1.5 transition"
          >
            <Settings2 className="w-3.5 h-3.5 text-orange-500" />
            <span className="hidden sm:inline">Profile &amp; MCP</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            className="p-2 rounded-xl border border-stone-200 text-stone-500 hover:text-red-600 hover:bg-red-50 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main split workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Chat Column */}
        <main className="lg:col-span-8 flex flex-col min-h-0">
          <div ref={scrollRef} className="flex-1 overflow-y-auto chat-scroll p-4 lg:p-6 space-y-5">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto pt-8 space-y-6">
                <div className="text-center space-y-2">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center mx-auto shadow-md">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h2 className="text-2xl font-bold text-stone-900">
                    What are you craving{profile?.full_name ? `, ${profile.full_name}` : ''}?
                  </h2>
                  <p className="text-sm text-stone-500 max-w-md mx-auto">
                    Ask in everyday language. Genie uses Twiggy MCP tools to search 120 restaurants,
                    protect your diet &amp; allergies, manage your cart, and confirm before ordering.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="p-3.5 rounded-2xl bg-white border border-stone-200 hover:border-orange-400 hover:bg-orange-50/40 text-left text-xs text-stone-700 leading-relaxed shadow-2xs transition"
                    >
                      &ldquo;{prompt}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] space-y-2 ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      {/* Visible MCP Tool Activity */}
                      {msg.role === 'assistant' && msg.tools && msg.tools.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 px-1">
                            <Wrench className="w-3 h-3" />
                            MCP Tool Activity ({msg.tools.length})
                          </div>
                          {msg.tools.map((tool) => (
                            <ToolBadge key={tool.id} tool={tool} />
                          ))}
                        </div>
                      )}

                      {/* Message Bubble */}
                      {(msg.content || (msg.role === 'assistant' && streaming)) && (
                        <div
                          className={`px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-orange-500 text-white rounded-br-sm shadow-xs'
                              : 'bg-white border border-stone-200 text-stone-800 rounded-bl-sm shadow-2xs'
                          }`}
                        >
                          {msg.content || (
                            <span className="inline-flex items-center gap-1.5 text-stone-400">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Genie is thinking...
                            </span>
                          )}
                        </div>
                      )}

                      {msg.metrics && (
                        <div className="text-[10px] text-stone-400 px-1">
                          {msg.metrics.toolCalls} MCP tool call(s) ·{' '}
                          {(msg.metrics.latencyMs / 1000).toFixed(1)}s
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Input Bar */}
          <div className="p-4 bg-white border-t border-stone-200">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="max-w-3xl mx-auto flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={streaming}
                placeholder='Try: "Spicy veg under ₹300, no peanuts, arrives in 30 mins"'
                className="flex-1 px-4 py-3 rounded-2xl border border-stone-300 bg-stone-50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={streaming || !input.trim()}
                className="px-5 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition shadow-xs"
              >
                {streaming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </main>

        {/* Right Sidebar: Live Cart & Orders */}
        <div className="lg:col-span-4 min-h-0 hidden lg:block">
          <CartAndOrdersPanel
            cart={cart}
            orders={orders}
            accessToken={accessToken}
            onRefreshCart={fetchProfileAndCart}
            onRefreshOrders={fetchOrders}
            onAskGenie={(prompt) => sendMessage(prompt)}
          />
        </div>
      </div>

      {showProfile && profile && (
        <ProfileModal
          profile={profile}
          accessToken={accessToken}
          onClose={() => setShowProfile(false)}
          onSaved={(updated) => {
            setProfile(updated);
            fetchCartOnly();
          }}
        />
      )}
    </div>
  );
}
