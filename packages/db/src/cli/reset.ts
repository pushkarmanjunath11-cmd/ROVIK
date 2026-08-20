#!/usr/bin/env tsx
/**
 * Drops and rebuilds the public schema. Refuses to run against anything that does not
 * look like a development database unless APEXLAB_ALLOW_RESET=yes-i-am-sure.
 */
import { closePool, databaseUrl, sql } from "../client";
import { migrate } from "../migrate";
import { seed } from "../seed";

const url = databaseUrl();
if (!url) {
  console.error("  DATABASE_URL is not set.");
  process.exit(1);
}
const looksLocal = /localhost|127\.0\.0\.1|@db[:/]|_dev|_test/.test(url);
if (!looksLocal && process.env.APEXLAB_ALLOW_RESET !== "yes-i-am-sure") {
  console.error("  Refusing to reset a database that does not look local.");
  console.error("  Set APEXLAB_ALLOW_RESET=yes-i-am-sure to override.");
  process.exit(1);
}

await sql("DROP SCHEMA public CASCADE");
await sql("CREATE SCHEMA public");
console.log("  Schema dropped.");
await migrate();
console.log("  Migrations applied.");
await seed();
console.log("  Reference data seeded.");
await closePool();
