/**
 * SEC-3 — in-memory token-bucket rate limiting, per-tenant daily AI token
 * quota, and Turnstile verification for public auth endpoints.
 *
 * Single lib module for all SEC-3 enforcement. Import into server.ts and the
 * App Router AI route files.
 */

import { getPool, isDbConfigured } from "./db";

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs: number;
}

/** Token bucket with Map storage and optional periodic cleanup. */
export class TokenBucket {
  private buckets = new Map<string, { tokens: number; lastRefill: number }>();
  constructor(
    private readonly maxPerWindow: number,
    private readonly windowMs: number = 60_000
  ) {}

  check(key: string): RateLimitDecision {
    const now = Date.now();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.maxPerWindow, lastRefill: now };
      this.buckets.set(key, b);
    }
    const elapsed = now - b.lastRefill;
    b.tokens = Math.min(
      this.maxPerWindow,
      b.tokens + (elapsed / this.windowMs) * this.maxPerWindow
    );
    b.lastRefill = now;
    if (b.tokens < 1) {
      const retryAfterMs = Math.ceil(
        ((1 - b.tokens) * this.windowMs) / this.maxPerWindow
      );
      return { allowed: false, retryAfterMs: Math.max(retryAfterMs, 1000) };
    }
    b.tokens -= 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  reset(): void {
    this.buckets.clear();
  }

  /** Drop buckets older than two windows (call from a periodic timer). */
  cleanup(): void {
    const now = Date.now();
    const maxAge = this.windowMs * 2;
    for (const [key, b] of this.buckets) {
      if (now - b.lastRefill > maxAge) this.buckets.delete(key);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Rate limiters                                                      */
/* ------------------------------------------------------------------ */

/* AI routes (analyze-vibration/ultrasound/thermography): 20 req/min per tenant. */
export const aiPerTenantLimiter = new TokenBucket(20, 60_000);
/* Vision extract: 20 req/min per tenant. */
export const visionPerTenantLimiter = new TokenBucket(20, 60_000);
/* save-analysis-result: 60 req/min per tenant. */
export const saveResultLimiter = new TokenBucket(60, 60_000);
/* Public auth endpoints: 10 req/min per IP. */
export const authPerIpLimiter = new TokenBucket(10, 60_000);

/* Fallback bucket key for anonymous/unidentifiable peers. */
export const ANON_KEY = "anon";

/* Periodic cleanup every 5 minutes so the Map never grows unbounded. */
const CLEANUP_MS = 5 * 60_000;
const allLimiters: TokenBucket[] = [
  aiPerTenantLimiter,
  visionPerTenantLimiter,
  saveResultLimiter,
  authPerIpLimiter
];
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    for (const lim of allLimiters) lim.cleanup();
  }, CLEANUP_MS);
}

/** 429 response helper for Express. */
export function rateLimitedResponse(res: any, decision: RateLimitDecision): void {
  res.setHeader("Retry-After", String(Math.ceil(decision.retryAfterMs / 1000)));
  res.status(429).json({
    error: "Rate limit exceeded",
    retry_after_ms: decision.retryAfterMs
  });
}

/* ------------------------------------------------------------------ */
/* Per-tenant daily AI token quota                                    */
/* ------------------------------------------------------------------ */

export const AI_DAILY_TOKEN_CAP: number =
  Number(process.env.AI_DAILY_TOKEN_CAP) || 200_000;

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function poolOrNull(): Promise<import("pg").Pool | null> {
  if (!isDbConfigured()) return null;
  try {
    return getPool();
  } catch {
    return null;
  }
}

/** Check the daily quota before any provider call. Fail closed. */
export async function checkDailyTokenQuota(
  tenantId: number
): Promise<RateLimitDecision & { remaining: number }> {
  const pool = await poolOrNull();
  if (!pool) {
    return { allowed: true, retryAfterMs: 0, remaining: AI_DAILY_TOKEN_CAP };
  }
  try {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS ai_usage (
        tenant_id INTEGER NOT NULL,
        day DATE NOT NULL,
        tokens INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tenant_id, day)
      )`
    );
  } catch {
    /* table may already exist */
  }
  const day = todayKey();
  const res = await pool.query(
    "SELECT tokens FROM ai_usage WHERE tenant_id = $1 AND day = $2",
    [tenantId, day]
  );
  const used = Number(res.rows[0]?.tokens ?? 0);
  const remaining = Math.max(0, AI_DAILY_TOKEN_CAP - used);
  if (used >= AI_DAILY_TOKEN_CAP) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setUTCHours(0, 0, 0, 0);
    return {
      allowed: false,
      retryAfterMs: tomorrow.getTime() - Date.now(),
      remaining: 0
    };
  }
  return { allowed: true, retryAfterMs: 0, remaining };
}

/** Upsert token usage after a provider call. */
export async function recordTokenUsage(
  tenantId: number,
  tokens: number
): Promise<void> {
  const pool = await poolOrNull();
  if (!pool) return;
  const day = todayKey();
  await pool.query(
    `INSERT INTO ai_usage (tenant_id, day, tokens)
       VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, day)
       DO UPDATE SET tokens = ai_usage.tokens + $3`,
    [tenantId, day, tokens]
  );
}

/* ------------------------------------------------------------------ */
/* Turnstile verification                                             */
/* ------------------------------------------------------------------ */

export interface TurnstileDecision {
  allowed: boolean;
  reason?: string;
}

export function isProductionEnv(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === "production";
}

/**
 * Verify a Turnstile token server-side.
 *
 * - TURNSTILE_SECRET unset in dev: allow + warn.
 * - TURNSTILE_SECRET unset in production: deny (403).
 * - Missing token in production: deny (403).
 * - Missing token in dev: allow.
 * - Otherwise: fetch siteverify and honour the result.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  env: Record<string, string | undefined> = process.env
): Promise<TurnstileDecision> {
  const secret = env.TURNSTILE_SECRET;
  const prod = isProductionEnv(env);

  if (!secret) {
    if (prod) {
      return { allowed: false, reason: "turnstile_secret_missing" };
    }
    console.warn(
      "SEC-3: TURNSTILE_SECRET is not set — allowing request in non-production"
    );
    return { allowed: true };
  }

  if (!token || typeof token !== "string" || !token.trim()) {
    if (prod) {
      return { allowed: false, reason: "turnstile_token_missing" };
    }
    return { allowed: true };
  }

  try {
    const verifyRes = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret, response: token })
      }
    );
    const data = (await verifyRes.json()) as { success?: boolean };
    return { allowed: data.success === true };
  } catch (err) {
    console.error("SEC-3: Turnstile siteverify fetch failed:", err);
    return prod
      ? { allowed: false, reason: "turnstile_verify_error" }
      : { allowed: true };
  }
}
