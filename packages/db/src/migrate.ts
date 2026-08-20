/**
 * Migration runner.
 *
 * Plain numbered SQL files applied in order inside a transaction, recorded in
 * `schema_migrations` with a checksum so an edited-after-the-fact migration is caught
 * rather than silently diverging between environments.
 */

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { getPool, isDatabaseConfigured } from "./client";

const HERE = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(HERE, "..", "migrations");

export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

export async function loadMigrations(dir = MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const entries = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const out: MigrationFile[] = [];
  for (const name of entries) {
    const sql = await readFile(join(dir, name), "utf8");
    out.push({ name, sql, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  return out;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
  drifted: string[];
}

export async function migrate(dir = MIGRATIONS_DIR): Promise<MigrateResult> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not set — nothing to migrate.");
  }
  const pool = getPool()!;
  const client = await pool.connect();
  const result: MigrateResult = { applied: [], skipped: [], drifted: [] };

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name        TEXT PRIMARY KEY,
        checksum    TEXT NOT NULL,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query<{ name: string; checksum: string }>(
      "SELECT name, checksum FROM schema_migrations",
    );
    const applied = new Map(rows.map((r) => [r.name, r.checksum]));
    const files = await loadMigrations(dir);

    for (const file of files) {
      const existing = applied.get(file.name);
      if (existing) {
        if (existing !== file.checksum) result.drifted.push(file.name);
        else result.skipped.push(file.name);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(file.sql);
        await client.query(
          "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
          [file.name, file.checksum],
        );
        await client.query("COMMIT");
        result.applied.push(file.name);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file.name} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    client.release();
  }
  return result;
}
