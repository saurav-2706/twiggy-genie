/**
 * Seed script for Twiggy Genie (uses Node 24 built-in fetch, zero dependencies).
 * Loads 120 restaurants and 3,000 dishes from Dataset/ into Supabase.
 *
 * Usage: node supabase/seed.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const candidates = [
    path.join(rootDir, '.env.local'),
    path.join(rootDir, 'web', '.env.local'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

loadEnv();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY || SUPABASE_URL.includes('YOUR_PROJECT_ID')) {
  console.error('❌ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

async function upsertBatch(table, rows) {
  const url = `${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${table}?on_conflict=id`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upsert into ${table} failed (${res.status}): ${text}`);
  }
}

async function main() {
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'Dataset', 'restaurants.json'), 'utf8')
  );
  const dishes = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'Dataset', 'dishes.json'), 'utf8')
  );

  console.log(`🍽️  Seeding ${restaurants.length} restaurants...`);
  await upsertBatch('restaurants', restaurants);
  console.log(`✅ Seeded ${restaurants.length} restaurants.`);

  const BATCH_SIZE = 500;
  console.log(`🍛 Seeding ${dishes.length} dishes in batches of ${BATCH_SIZE}...`);
  for (let i = 0; i < dishes.length; i += BATCH_SIZE) {
    const chunk = dishes.slice(i, i + BATCH_SIZE);
    await upsertBatch('dishes', chunk);
    console.log(`   → Uploaded ${Math.min(i + BATCH_SIZE, dishes.length)} / ${dishes.length}`);
  }
  console.log('🎉 Database seeding complete!');
}

main().catch((err) => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
