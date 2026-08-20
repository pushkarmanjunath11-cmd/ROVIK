#!/usr/bin/env tsx
import { closePool } from "../client";
import { migrate } from "../migrate";

const result = await migrate().catch((err) => {
  console.error(`\n  Migration failed: ${err.message}\n`);
  process.exit(1);
});

if (result.applied.length) {
  console.log(`  Applied ${result.applied.length} migration(s):`);
  for (const n of result.applied) console.log(`    + ${n}`);
} else {
  console.log("  Database is up to date.");
}
if (result.drifted.length) {
  console.warn("\n  WARNING — these migrations differ from what was applied:");
  for (const n of result.drifted) console.warn(`    ! ${n}`);
  console.warn("  An applied migration was edited. Add a new migration instead.\n");
  process.exitCode = 2;
}
await closePool();
