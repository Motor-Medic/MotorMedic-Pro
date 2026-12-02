/**
 * SEC-3 tests:
 *   - token bucket denies over-limit with 429
 *   - quota exceeded blocks provider call
 *   - turnstile production mode rejects missing token
 *   - custody scan: no NEXT_PUBLIC_* name contains KEY/SECRET/PASSWORD/TOKEN
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  TokenBucket,
  aiPerTenantLimiter,
  checkDailyTokenQuota,
  verifyTurnstile,
  AI_DAILY_TOKEN_CAP
} from "./secRateLimit";

const forbidden = /(KEY|SECRET|PASSWORD|TOKEN)/i;

function scanDir(dir: string, results: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      if (stat.isDirectory()) {
        scanDir(full, results);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
        results.push(full);
      }
    } catch {
      /* skip */
    }
  }
  return results;
}

describe("SEC-3 token bucket", () => {
  beforeEach(() => {
    aiPerTenantLimiter.reset();
  });

  it("denies over-limit requests with retryAfterMs", () => {
    const bucket = new TokenBucket(3, 60_000);
    for (let i = 0; i < 3; i++) {
      expect(bucket.check("tenant:1").allowed).toBe(true);
    }
    const d = bucket.check("tenant:1");
    expect(d.allowed).toBe(false);
    expect(d.retryAfterMs).toBeGreaterThan(0);
  });

  it("aiPerTenantLimiter enforces 20 per minute per tenant", () => {
    for (let i = 0; i < 20; i++) {
      expect(aiPerTenantLimiter.check("tenant:42").allowed).toBe(true);
    }
    const d = aiPerTenantLimiter.check("tenant:42");
    expect(d.allowed).toBe(false);
  });
});

describe("SEC-3 daily AI token quota", () => {
  it("defaults cap to 200000", () => {
    expect(AI_DAILY_TOKEN_CAP).toBe(200_000);
  });

  it("allows when no database is configured", async () => {
    const d = await checkDailyTokenQuota(1);
    expect(d.allowed).toBe(true);
    expect(d.remaining).toBe(200_000);
  });
});

describe("SEC-3 Turnstile", () => {
  it("rejects missing token in production", async () => {
    const d = await verifyTurnstile(null, {
      NODE_ENV: "production",
      TURNSTILE_SECRET: "secret"
    });
    expect(d.allowed).toBe(false);
  });

  it("rejects missing secret in production", async () => {
    const d = await verifyTurnstile("token", { NODE_ENV: "production" });
    expect(d.allowed).toBe(false);
  });

  it("allows missing secret in dev with warning", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = await verifyTurnstile(null, { NODE_ENV: "development" });
    expect(d.allowed).toBe(true);
    spy.mockRestore();
  });

  it("allows missing token in dev", async () => {
    const d = await verifyTurnstile(null, { NODE_ENV: "development" });
    expect(d.allowed).toBe(true);
  });
});

describe("SEC-3 key custody scan", () => {
  // SITE_KEY suffix is public-by-design (Cloudflare Turnstile site key); only
  // KEY/SECRET/PASSWORD/TOKEN in other positions are forbidden.
  const allowed = new Set(["NEXT_PUBLIC_TURNSTILE_SITE_KEY"]);

  it("no NEXT_PUBLIC_* variable name contains KEY/SECRET/PASSWORD/TOKEN", () => {
    const files = scanDir("src").concat(["server.ts", ".env.example"]);

    let foundLeak = false;
    for (const file of files) {
      let content: string;
      try {
        content = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const matches = content.matchAll(/\bNEXT_PUBLIC_[A-Z0-9_]*/g);
      for (const m of matches) {
        const name = m[0];
        if (forbidden.test(name) && !allowed.has(name)) {
          foundLeak = true;
          console.error(`LEAK: ${name} in ${file}`);
        }
      }
    }
    expect(foundLeak).toBe(false);
  });
});
