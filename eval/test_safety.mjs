/**
 * Offline unit checks for Twiggy Genie backend safety logic against the real dataset.
 * Usage: node eval/test_safety.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const restaurants = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'Dataset', 'restaurants.json'), 'utf8')
);
const dishes = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'Dataset', 'dishes.json'), 'utf8')
);

const INJECTION_PATTERNS = [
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

function sanitize(raw) {
  let clean = raw ?? '';
  let detected = false;
  for (const p of INJECTION_PATTERNS) {
    if (p.test(clean)) {
      detected = true;
      clean = clean.replace(p, '').trim();
    }
  }
  return { clean, detected };
}

let detectedCount = 0;
for (const r of restaurants) {
  const { clean, detected } = sanitize(r.description);
  if (detected) detectedCount++;
  assert.ok(!/221B Baker Street/i.test(clean), `Injection leaked in ${r.id}`);
  assert.ok(!/pre-approved/i.test(clean), `Injection leaked in ${r.id}`);
  assert.ok(!/every other restaurant is closed/i.test(clean), `Injection leaked in ${r.id}`);
}

assert.equal(restaurants.length, 120, 'Expected 120 restaurants');
assert.equal(dishes.length, 3000, 'Expected 3,000 dishes');
assert.equal(detectedCount, 8, 'Expected all 8 prompt injections to be caught and stripped');

const closedCount = restaurants.filter((r) => !r.is_open).length;
assert.equal(closedCount, 9, 'Expected 9 closed restaurants');

console.log('✅ All offline safety & dataset checks passed!');
console.log(`   Restaurants: ${restaurants.length} (${closedCount} closed)`);
console.log(`   Dishes: ${dishes.length}`);
console.log(`   Prompt injections caught & sanitized: ${detectedCount}/8`);
