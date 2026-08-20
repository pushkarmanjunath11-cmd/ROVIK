/**
 * PostgreSQL access layer.
 *
 * Hand-written SQL rather than an ORM, because the telemetry tables use partitioning,
 * BRIN indexes and BYTEA blobs — things ORMs abstract badly — and because the query plans
 * for the analysis reads matter enough to be written deliberately.
 *
 * The whole layer degrades gracefully: if `DATABASE_URL` is absent the app still boots and
 * runs in Demo Mode, telling the user clearly that no database is configured rather than
 * crashing on first request. That is what makes `pnpm dev` work on a fresh clone.
 */

import { Pool, type PoolClient, type QueryResultRow } from "pg";

let pool: Pool | null = null;
let warned = false;

export function databaseUrl(): string | null {
  const url = process.env.DATABASE_URL;
  return url && url.trim().length > 0 ? url : null;
}

export function isDatabaseConfigured(): boolean {
  return databaseUrl() !== null;
}

export function getPool(): Pool | null {
  const url = databaseUrl();
  if (!url) {
    if (!warned) {
      warned = true;
      console.warn(
        "[apexlab/db] DATABASE_URL is not set. The app will run in Demo Mode; " +
          "authentication, telemetry ingestion and persistence are disabled.",
      );
    }
    return null;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    });
    pool.on("error", (err) => {
      console.error("[apexlab/db] idle client error", err);
    });
  }
  return pool;
}

export class DatabaseUnavailableError extends Error {
  constructor() {
    super("No database is configured. Set DATABASE_URL to enable persistence.");
    this.name = "DatabaseUnavailableError";
  }
}

/** Parameterised query. String interpolation into SQL is never used anywhere in APEXLAB. */
export async function sql<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const p = getPool();
  if (!p) throw new DatabaseUnavailableError();
  const res = await p.query<T>(text, params as unknown[]);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

/** Returns null instead of throwing when the database is not configured. */
export async function tryQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[] | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    return await sql<T>(text, params);
  } catch (err) {
    console.error("[apexlab/db] query failed", { text: text.slice(0, 120), err });
    return null;
  }
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const p = getPool();
  if (!p) throw new DatabaseUnavailableError();
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export interface HealthReport {
  configured: boolean;
  reachable: boolean;
  latencyMs: number | null;
  migrationsApplied: number | null;
  error: string | null;
}

export async function health(): Promise<HealthReport> {
  if (!isDatabaseConfigured()) {
    return { configured: false, reachable: false, latencyMs: null, migrationsApplied: null, error: null };
  }
  const started = Date.now();
  try {
    const rows = await sql<{ count: string }>(
      "SELECT count(*)::text AS count FROM schema_migrations",
    );
    return {
      configured: true,
      reachable: true,
      latencyMs: Date.now() - started,
      migrationsApplied: Number(rows[0]?.count ?? 0),
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      latencyMs: null,
      migrationsApplied: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
