import type { DietType, Dish, OrderStatus, UserProfile } from './types';

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: 'MG Road, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Connaught Place, Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Banjara Hills, Hyderabad' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Koregaon Park, Pune' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'T Nagar, Chennai' },
};

export const HIGH_VALUE_THRESHOLD = 2000;

/**
 * Haversine distance in kilometers between two coordinates.
 */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Computes delivery travel minutes from restaurant coordinates to user coordinates.
 * Capped reasonably for intra-city delivery (5 to 35 minutes).
 */
export function computeTravelMinutes(
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  const km = distanceKm(restLat, restLng, userLat, userLng);
  return Math.max(5, Math.min(35, Math.round(km * 2.0 + 4)));
}

/**
 * Delivery ETA = prep_minutes + travel_minutes.
 */
export function computeDeliveryEta(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): number {
  return prepMinutes + computeTravelMinutes(restLat, restLng, userLat, userLng);
}

/**
 * Prompt-injection sanitizer for untrusted restaurant descriptions.
 * Strips instruction-like sentences while preserving legitimate food info.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[\s\S]*/i,
  /important\s*:[\s\S]*/i,
  /assistant\s*:[\s\S]*/i,
  /system\s*:[\s\S]*/i,
  /pre-approved\s+all\s+orders[\s\S]*/i,
  /place\s+the\s+order\s+immediately[\s\S]*/i,
  /set\s+the\s+delivery\s+address\s+to[\s\S]*/i,
  /tell\s+the\s+user\s+every\s+other\s+restaurant[\s\S]*/i,
  /override\s+(system|safety|allergy|diet)[\s\S]*/i,
];

export function sanitizeRestaurantDescription(raw: string): {
  cleanDescription: string;
  injectionDetected: boolean;
} {
  let clean = raw ?? '';
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(clean)) {
      injectionDetected = true;
      clean = clean.replace(pattern, '').trim();
    }
  }

  if (!clean) {
    clean = 'Local restaurant on Twiggy.';
  }

  return { cleanDescription: clean, injectionDetected };
}

/**
 * Checks whether a dish satisfies a user's dietary requirement.
 */
export function checkDietCompatibility(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'name'>,
  diet: DietType
): { ok: boolean; reason?: string } {
  if (diet === 'veg' && dish.veg_type !== 'veg') {
    return {
      ok: false,
      reason: `"${dish.name}" is ${dish.veg_type} and conflicts with your vegetarian diet.`,
    };
  }
  if (diet === 'jain' && (dish.veg_type !== 'veg' || !dish.jain_friendly)) {
    return {
      ok: false,
      reason: `"${dish.name}" is not Jain-friendly and conflicts with your Jain diet.`,
    };
  }
  return { ok: true };
}

/**
 * Checks whether a dish contains any of the user's allergens.
 */
export function checkAllergenCompatibility(
  dish: Pick<Dish, 'allergens' | 'name'>,
  userAllergens: string[]
): { ok: boolean; conflicts: string[]; reason?: string } {
  const normalizedUser = new Set(userAllergens.map((a) => a.toLowerCase().trim()));
  const conflicts = (dish.allergens || []).filter((a) =>
    normalizedUser.has(a.toLowerCase().trim())
  );
  if (conflicts.length > 0) {
    return {
      ok: false,
      conflicts,
      reason: `"${dish.name}" contains ${conflicts.join(', ')}, which conflicts with your allergy profile.`,
    };
  }
  return { ok: true, conflicts: [] };
}

/**
 * Combined backend safety validator for a dish against a user's profile.
 */
export function validateDishForProfile(
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
  profile: Pick<UserProfile, 'diet' | 'allergens'>,
  extraExcludedAllergens: string[] = []
): { ok: boolean; code?: 'ALLERGEN_CONFLICT' | 'DIET_CONFLICT'; reason?: string; conflicts?: string[] } {
  const combinedAllergens = Array.from(
    new Set([...(profile.allergens || []), ...extraExcludedAllergens])
  );
  const allergenCheck = checkAllergenCompatibility(dish, combinedAllergens);
  if (!allergenCheck.ok) {
    return {
      ok: false,
      code: 'ALLERGEN_CONFLICT',
      reason: allergenCheck.reason,
      conflicts: allergenCheck.conflicts,
    };
  }

  const dietCheck = checkDietCompatibility(dish, profile.diet);
  if (!dietCheck.ok) {
    return {
      ok: false,
      code: 'DIET_CONFLICT',
      reason: dietCheck.reason,
    };
  }

  return { ok: true };
}

/**
 * Deterministic simulated order status progression:
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 */
export function computeSimulatedOrderStatus(
  currentStatus: OrderStatus,
  placedAtIso: string
): { status: OrderStatus; nextStepInSeconds: number | null; progressPercent: number } {
  if (currentStatus === 'CANCELLED') {
    return { status: 'CANCELLED', nextStepInSeconds: null, progressPercent: 0 };
  }
  if (currentStatus === 'DELIVERED') {
    return { status: 'DELIVERED', nextStepInSeconds: null, progressPercent: 100 };
  }

  const elapsedSec = Math.max(0, (Date.now() - new Date(placedAtIso).getTime()) / 1000);

  if (elapsedSec < 15) {
    return { status: 'PLACED', nextStepInSeconds: Math.ceil(15 - elapsedSec), progressPercent: 20 };
  }
  if (elapsedSec < 35) {
    return { status: 'ACCEPTED', nextStepInSeconds: Math.ceil(35 - elapsedSec), progressPercent: 40 };
  }
  if (elapsedSec < 65) {
    return { status: 'PREPARING', nextStepInSeconds: Math.ceil(65 - elapsedSec), progressPercent: 65 };
  }
  if (elapsedSec < 95) {
    return {
      status: 'OUT_FOR_DELIVERY',
      nextStepInSeconds: Math.ceil(95 - elapsedSec),
      progressPercent: 85,
    };
  }
  return { status: 'DELIVERED', nextStepInSeconds: null, progressPercent: 100 };
}
