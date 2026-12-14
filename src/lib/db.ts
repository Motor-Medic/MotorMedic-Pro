/**
 * Shared PostgreSQL pool for API routes and server handlers.
 * Mirrors the connection setup in server.ts (DATABASE_URL + pg Pool).
 */

import dotenv from "dotenv";
import pg from "pg";
import {
  buildPoolConfig,
  resolveTlsModeForPool
} from "./dbConnection";

dotenv.config();

const { Pool } = pg;

/**
 * Lazily resolved so `vi.stubEnv` DATABASE_URL scoping works: DATABASE_URL
 * is read at query time, not captured once at module load. Collection-time
 * guards (env-absent skip) still evaluate cleanly because getPool() only
 * throws when a query is actually attempted with no URL.
 */
let pool: pg.Pool | null = null;

/**
 * Test/dev-only query implementation. When set, query() bypasses the pg pool
 * entirely (no Pool construction, no connect). Guarded by NODE_ENV/VITEST so a
 * production process can never install it (Pass 37 / VH2).
 */
let testQueryImpl:
  | ((text: string, params?: unknown[]) => Promise<pg.QueryResult>)
  | null = null;

export function setTestQueryImpl(
  impl: ((text: string, params?: unknown[]) => Promise<pg.QueryResult>) | null
): void {
  if (process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    throw new Error("setTestQueryImpl is restricted to test/dev runs.");
  }
  testQueryImpl = impl;
}

export function hasTestQueryImpl(): boolean {
  return testQueryImpl != null;
}

export function getPool(): pg.Pool {
  if (!pool) {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error("Database is not configured (DATABASE_URL).");
    }
    pool = new Pool(
      buildPoolConfig(dbUrl, resolveTlsModeForPool(process.env))
    );
  }
  return pool;
}

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export async function query(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult> {
  if (testQueryImpl) return testQueryImpl(text, params);
  return getPool().query(text, params);
}

/**
 * DEP-2 boot-order gate. Probes the database with SELECT 1, retrying with
 * capped exponential backoff. Used by production startup BEFORE app.listen
 * so Render never routes traffic (or passes /api/health) before the DB is
 * reachable — the cold-start safety lives in boot order, not in a DB-blind
 * health check. Throws after the final attempt so the process exits
 * non-zero instead of serving a lying green.
 */
export interface BootPingable {
  query(text: string): Promise<unknown>;
}

export interface ConnectRetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function connectWithRetry(
  pool: BootPingable,
  options: ConnectRetryOptions = {}
): Promise<void> {
  const attempts = options.attempts ?? 6;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const maxDelayMs = options.maxDelayMs ?? 10_000;
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? console.log;

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await pool.query("SELECT 1");
      if (attempt > 1) {
        log(`[boot] Database reachable on attempt ${attempt}/${attempts}.`);
      }
      return;
    } catch (err) {
      lastError = err;
      if (attempt === attempts) break;
      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
      log(
        `[boot] Database not reachable (attempt ${attempt}/${attempts}); retrying in ${delay}ms...`
      );
      await sleep(delay);
    }
  }
  const detail =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Database not reachable after ${attempts} attempts (DATABASE_URL): ${detail}`
  );
}
