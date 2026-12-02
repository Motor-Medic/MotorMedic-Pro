/**
 * SEC-4 boundary hardening tests:
 *   - allowlist strips unknown keys and type-checks allowed values
 *   - security headers present on a sample response
 *   - cross-Origin state-changing POST -> 403 (CSRF)
 *   - session cookie flags (httpOnly, secure in prod, sameSite=Lax, path=/)
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import express from "express";
import { createServer as createHttpServer } from "node:http";
import { request as httpRequest } from "node:http";
import { allowlistSaveAnalysisBody } from "./secAllowlist";
import {
  buildSessionCookie,
  sessionCookieOptions,
  authCookieName
} from "./auth/session";

let server: ReturnType<typeof createHttpServer> | null = null;
let port = 0;
beforeAll(async () => {
  const app = buildSecApp();
  server = createHttpServer(app);
  await new Promise<void>((resolve) => {
    server!.listen(0, "127.0.0.1", resolve);
  });
  const a = server!.address() as { port: number };
  port = a.port;
});
afterAll(() => {
  if (server) server.close();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

// ---------------------------------------------------------------------------
// secAllowlist — allowlist strips unknown keys; type-check allowed values
// ---------------------------------------------------------------------------
describe("SEC-4 save-analysis allowlist", () => {
  it("strips unknown keys and logs them, never persisting them", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = {
      asset_id: "1",
      health_score: 85,
      primary_fault: "imbalance",
      forbidden_key: "must be stripped",
      another_unknown: { nested: true },
      severity: "HIGH"
    } as Record<string, unknown>;
    const { payload, stripped } = allowlistSaveAnalysisBody(body);
    expect(stripped).toContain("forbidden_key");
    expect(stripped).toContain("another_unknown");
    expect(payload.forbidden_key).toBeUndefined();
    expect(payload.another_unknown).toBeUndefined();
    expect(payload.asset_id).toBe("1");
    expect(payload.health_score).toBe(85);
    expect(payload.primary_fault).toBe("imbalance");
    expect(payload.severity).toBe("HIGH");
    warn.mockRestore();
  });

  it("rejects non-finite numbers and over-long strings", () => {
    const { payload } = allowlistSaveAnalysisBody({
      health_score: NaN,
      measured_amps: Infinity,
      primary_fault: "x".repeat(5000),
      component: "motor"
    } as Record<string, unknown>);
    expect(payload.health_score).toBeNull();
    expect(payload.measured_amps).toBeNull();
    expect(payload.primary_fault).toBeNull();
    expect(payload.component).toBe("motor");
  });

  it("rejects non-plain objects and coerces provenance", () => {
    const { payload } = allowlistSaveAnalysisBody({
      telemetry_data: [1, 2, 3],
      telemetry_provenance: "bogus",
      create_alerts_for_high: "yes"
    } as Record<string, unknown>);
    expect(Array.isArray(payload.telemetry_data)).toBe(false);
    expect(payload.telemetry_provenance).toBeNull();
    expect(payload.create_alerts_for_high).toBeNull();
  });

  it("keeps plain objects bounded", () => {
    const { payload } = allowlistSaveAnalysisBody({
      financial_impact: { a: 1, b: 2 },
      consensus_details: { ok: true }
    } as Record<string, unknown>);
    expect(payload.financial_impact).toEqual({ a: 1, b: 2 });
    expect(payload.consensus_details).toEqual({ ok: true });
  });
});

// ---------------------------------------------------------------------------
// Session cookie flags
// ---------------------------------------------------------------------------
describe("SEC-4 session cookie", () => {
  it("sets httpOnly, SameSite=Lax, path=/, sane expiry in dev (no Secure)", () => {
    vi.stubEnv("NODE_ENV", "development");
    const cookie = buildSessionCookie("abcdeftoken");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=");
    expect(cookie).not.toContain("Secure");
  });

  it("adds Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    const cookie = buildSessionCookie("abcdeftoken");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
  });

  it("sessionCookieOptions returns sane TTL", () => {
    const opts = sessionCookieOptions({ NODE_ENV: "production" });
    expect(opts.secure).toBe(true);
    expect(opts.sameSite).toBe("Lax");
    expect(opts.maxAgeSeconds).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Security headers + CSRF (standalone app mirroring server.ts middleware)
// ---------------------------------------------------------------------------
function buildSecApp() {
  const app = express();
  app.use(express.json());
  const isProd = process.env.NODE_ENV === "production";
  const csp =
    "default-src 'self'; " +
    "script-src 'self' https://challenges.cloudflare.com; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; " +
    "connect-src 'self' https://challenges.cloudflare.com; " +
    "frame-src https://challenges.cloudflare.com; " +
    "object-src 'none'; " +
    "base-uri 'self'; " +
    "frame-ancestors 'none'";
  app.use((_req, res, next) => {
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (isProd) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains"
      );
    }
    next();
  });
  const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
  const CSRF_EXEMPT = new Set(["/api/auth/login", "/api/auth/register"]);
  function originAllowed(
    origin: string | undefined,
    req: express.Request
  ): boolean {
    if (!origin) return false;
    const host = req.headers.host || "";
    const sameOrigin =
      origin === `https://${host}` || origin === `http://${host}`;
    if (sameOrigin) return true;
    const allowed = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return allowed.includes(origin);
  }
  app.use("/api", (req, res, next) => {
    if (!STATE_CHANGING.has(req.method)) return next();
    // req.path is stripped of the "/api" mount prefix; reconstruct full path.
    const urlPath = (req.baseUrl || "") + req.path;
    if (CSRF_EXEMPT.has(urlPath)) return next();
    const cookie = req.headers.cookie || "";
    const hasCookie =
      cookie.trim().length > 0 && cookie.includes(authCookieName());
    if (!hasCookie) return next();
    const origin = req.headers.origin || req.headers.referer;
    if (!origin || !originAllowed(origin, req)) {
      return res.status(403).json({
        error: "CSRF origin check failed",
        code: "CSRF_ORIGIN_MISMATCH"
      });
    }
    next();
  });
  app.post("/api/data", (_req, res) => res.json({ ok: true }));
  app.get("/api/data", (_req, res) => res.json({ ok: true }));
  app.post("/api/auth/login", (_req, res) => res.json({ ok: true }));
  return app;
}

function request(
  opts: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
  return new Promise((resolve, reject) => {
    const data = opts.body ? JSON.stringify(opts.body) : undefined;
    const headers: Record<string, string> = { ...opts.headers };
    if (data) {
      headers["content-length"] = String(Buffer.byteLength(data));
      headers["content-type"] = "application/json";
    } else {
      headers["content-length"] = "0";
    }
    const req = httpRequest({
      host: "127.0.0.1",
      port,
      path: opts.path,
      method: opts.method,
      headers
    });
    if (data) req.write(data);
    req.on("error", reject);
    req.on("response", (res) => {
      let buf = "";
      res.on("data", (c: string | Buffer) => (buf += String(c)));
      res.on("end", () => {
        let body: unknown = buf;
        try {
          body = buf ? JSON.parse(buf) : {};
        } catch {
          body = buf;
        }
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers as Record<string, string>,
          body
        });
      });
    });
    req.end();
  });
}

describe("SEC-4 headers + CSRF", () => {
  it("security headers present on a sample response", async () => {
    const res = await request({
      method: "GET",
      path: "/api/data",
      headers: { host: "example.com", origin: "https://example.com" }
    });
    const csp = String(res.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(
      "script-src 'self' https://challenges.cloudflare.com"
    );
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain(
      "connect-src 'self' https://challenges.cloudflare.com"
    );
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe(
      "strict-origin-when-cross-origin"
    );
  });

  it("cross-Origin state-changing POST with cookie -> 403", async () => {
    const res = await request({
      method: "POST",
      path: "/api/data",
      headers: {
        host: "example.com",
        origin: "https://evil.com",
        cookie: `${authCookieName()}=some token`
      }
    });
    expect(res.status).toBe(403);
    expect((res.body as { code?: string }).code).toBe("CSRF_ORIGIN_MISMATCH");
  });

  it("same-origin POST with cookie is allowed", async () => {
    const res = await request({
      method: "POST",
      path: "/api/data",
      headers: {
        host: "example.com",
        origin: "https://example.com",
        cookie: `${authCookieName()}=some token`
      }
    });
    expect(res.status).toBe(200);
  });

  it("state-changing POST with no cookie is allowed (server-to-server)", async () => {
    const res = await request({
      method: "POST",
      path: "/api/data",
      headers: { host: "example.com", origin: "https://example.com" }
    });
    expect(res.status).toBe(200);
  });

  it("public auth route exempt from CSRF with cookie", async () => {
    const res = await request({
      method: "POST",
      path: "/api/auth/login",
      headers: {
        host: "example.com",
        origin: "https://evil.com",
        cookie: `${authCookieName()}=some token`
      }
    });
    expect(res.status).toBe(200);
  });

  it("GET is never CSRF-blocked", async () => {
    const res = await request({
      method: "GET",
      path: "/api/data",
      headers: {
        host: "example.com",
        origin: "https://evil.com",
        cookie: `${authCookieName()}=some token`
      }
    });
    expect(res.status).toBe(200);
  });
});
