#!/usr/bin/env tsx
import { closePool, isDatabaseConfigured } from "../client";
import { seed } from "../seed";

if (!isDatabaseConfigured()) {
  console.error("  DATABASE_URL is not set. Nothing to seed.");
  process.exit(1);
}

const r = await seed().catch((err) => {
  console.error(`\n  Seed failed: ${err.message}\n`);
  process.exit(1);
});

console.log(
  `  Seeded ${r.games} games · ${r.tracks} circuits · ${r.segments} corner segments · ` +
    `${r.cars} cars · ${r.plans} plans · ${r.achievements} achievements`,
);
console.log("  Prices are not seeded: add them to plan_prices with your Stripe price ids.");
await closePool();
