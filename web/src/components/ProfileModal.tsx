'use client';

import { useEffect, useState } from 'react';
import { X, Check, Copy, KeyRound, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { ALLERGENS, CITIES, type DietType, type UserProfile } from '@/lib/types';

interface ProfileModalProps {
  profile: UserProfile;
  accessToken: string;
  onClose: () => void;
  onSaved: (updated: UserProfile) => void;
}

export function ProfileModal({ profile, accessToken, onClose, onSaved }: ProfileModalProps) {
  const [fullName, setFullName] = useState(profile.full_name || '');
  const [city, setCity] = useState(profile.city || 'Bengaluru');
  const [address, setAddress] = useState(profile.address || '');
  const [diet, setDiet] = useState<DietType>(profile.diet || 'veg');
  const [allergens, setAllergens] = useState<string[]>(profile.allergens || []);
  const [budget, setBudget] = useState(String(profile.default_budget || 500));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setFullName(profile.full_name || '');
    setCity(profile.city || 'Bengaluru');
    setAddress(profile.address || '');
    setDiet(profile.diet || 'veg');
    setAllergens(Array.isArray(profile.allergens) ? [...profile.allergens] : []);
    setBudget(String(profile.default_budget || 500));
  }, [profile]);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/profile', {
        method: 'PUT',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          full_name: fullName.trim() || 'Foodie',
          city,
          address: address.trim(),
          diet,
          allergens: Array.from(new Set(allergens)),
          default_budget: Math.max(50, Number(budget) || 500),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Failed to save profile');
        return;
      }
      onSaved(json.profile);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setSaving(false);
    }
  }

  async function copyToken() {
    const supabase = createClient();
    const { data } = await supabase.auth.refreshSession();
    const freshToken = data.session?.access_token || accessToken;
    await navigator.clipboard.writeText(freshToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-stone-200 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <div>
            <h2 className="text-lg font-bold text-stone-900">Your Food Profile &amp; Safety Rules</h2>
            <p className="text-xs text-stone-500">
              Enforced automatically by the Twiggy backend on every search, cart add, and order.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">
              Delivery Address
            </label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 100 Feet Road, Indiranagar"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">
              Diet Preference (Strict Backend Filter)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'veg', label: '🥗 Vegetarian', sub: 'Veg only' },
                  { id: 'jain', label: '🌿 Jain', sub: 'Strict Jain veg' },
                  { id: 'nonveg', label: '🍗 Non-Veg', sub: 'All dishes' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={diet === opt.id}
                  onClick={() => setDiet(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    diet === opt.id
                      ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500'
                      : 'border-stone-200 hover:border-stone-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-semibold text-stone-900">{opt.label}</span>
                    {diet === opt.id && <Check className="w-4 h-4 text-orange-600 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-stone-500">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">
              Allergens to Block (Backend Rejects Any Dish With These)
            </label>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((item) => {
                const active = allergens.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleAllergen(item)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                      active
                        ? 'bg-red-600 text-white border-red-600 shadow-sm'
                        : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {active ? '✓ Blocking ' : '+ '}
                    {item.replace('_', ' ')}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">
              Default Order Budget (₹ INR)
            </label>
            <input
              type="number"
              min={50}
              max={50000}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-stone-100">
            <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-xl p-3">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-orange-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-stone-800">
                    Your Per-User MCP Bearer Token
                  </div>
                  <div className="text-[11px] text-stone-500 truncate">
                    Use in Authorization: Bearer &lt;token&gt; for external MCP clients
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={copyToken}
                className="ml-2 shrink-0 px-2.5 py-1.5 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 text-xs font-medium text-stone-700 flex items-center gap-1"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200 text-xs text-stone-700">
            <span className="font-semibold text-stone-900">Will save:</span>{' '}
            {diet === 'veg' ? '🥗 Vegetarian' : diet === 'jain' ? '🌿 Jain' : '🍗 Non-Veg'} ·{' '}
            {allergens.length > 0 ? `🚫 No ${allergens.join(', ')}` : 'No allergens blocked'} · 📍{' '}
            {city} · ₹{Math.max(50, Number(budget) || 500)}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-stone-600 hover:bg-stone-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
