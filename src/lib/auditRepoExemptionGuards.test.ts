/**
 * src/lib/auditRepoExemptionGuards.test.ts — Pass 30C U1 exemption regression.
 *
 * Asserts every documented scanner exemption (30B) still holds at its cited
 * source site. If any guard below is removed, this test fails AND the scanner
 * re-flags the site HIGH (it must be fixed, not re-exempted).
 *
 * Guards under test:
 *  1. DELETE /api/routes/:id cascade — ownership gate: requestTenantId + pl.company_id = $2.
 *  2. DELETE /api/assets/:id cascade — ownership gate: requestTenantId + pl.company_id = $2.
 *  3. companies.id IS the tenant PK — PUT/DELETE companies gated by id === requestTenantId(req).
 *  4. Square webhook — signature check via SQUARE_SIGNATURE_HEADER.
 *  5. auth_sessions — bearer-token scoped (token_hash / user_id), no tenant_id column.
 *  6. Seed scripts — dev-only guard (guardTarget / !process.env.VITEST).
 *  7. Static App Router GETs — return ok:true metadata, no tenant/DB access.
 *  8. App.tsx localStorage catch — logs the failure (no silent null).
 */

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
function read(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

const server = read("server.ts");
const sessionTs = read("src/lib/auth/session.ts");
const seed = read("scripts/seedLocalDemo.ts");
const appTsx = read("src/App.tsx");

describe("auditRepo exemption guards (Pass 30C U1)", () => {
  it("U1-1 DELETE /api/routes/:id cascade is tenant-owned before the cascade DELETEs", () => {
    const start = server.indexOf('app.delete("/api/routes/:id"');
    const end = server.indexOf("DELETE FROM routes WHERE id = $1", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(-1);
    const handler = server.slice(start, end);
    expect(handler).toContain("requestTenantId(req)");
    expect(handler).toContain("pl.company_id = $2");
  });

  it("U1-2 DELETE /api/assets/:id cascade is tenant-owned before the cascade DELETEs", () => {
    const start = server.indexOf('app.delete(["/api/assets/:id"');
    const end = server.indexOf("DELETE FROM assets WHERE id = $1 AND company_id = $2", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(-1);
    const handler = server.slice(start, end);
    expect(handler).toContain("requestTenantId(req)");
    expect(handler).toContain("pl.company_id = $2");
  });

  it("U1-3 companies.id is the tenant PK — writes gated by id === requestTenantId(req)", () => {
    expect(server).toContain("id !== requestTenantId(req)");
    expect(server).toContain("UPDATE companies SET subscription_plan = $1 WHERE id = $2");
  });

  it("U1-4 Square webhook carries a signature check (SQUARE_SIGNATURE_HEADER)", () => {
    expect(server).toContain("SQUARE_SIGNATURE_HEADER");
    const idx = server.indexOf("/api/square/webhook");
    expect(idx).toBeGreaterThan(-1);
    const window = server.slice(idx, idx + 1200);
    expect(window).toMatch(/signature|SQUARE_SIGNATURE_HEADER|verifySignature/);
  });

  it("U1-5 auth_sessions is bearer-token scoped (token_hash / user_id), not tenant_id", () => {
    expect(sessionTs).toContain("WHERE token_hash = $1");
    expect(sessionTs).not.toMatch(/tenant_id/);
  });

  it("U1-6 seed scripts are dev-only (guardTarget / !process.env.VITEST)", () => {
    expect(seed).toMatch(/guardTarget|!process\.env\.VITEST/);
  });

  it("U1-7 static App Router GETs return ok:true metadata, no tenant/DB access", () => {
    const thermo = read("src/app/api/analyze-thermography/route.ts");
    const ultrasound = read("src/app/api/analyze-ultrasound/route.ts");
    for (const src of [thermo, ultrasound]) {
      const getIdx = src.indexOf("export async function GET");
      expect(getIdx).toBeGreaterThan(-1);
      const getBody = src.slice(getIdx, getIdx + 700);
      expect(getBody).toContain("ok: true");
      expect(getBody).not.toMatch(/pool\.query|tenantId|tenant_id/);
    }
  });

  it("U1-8 / U3 App.tsx localStorage catch logs the failure (no silent null)", () => {
    expect(appTsx).toContain('console.error("[App] localStorage session parse failed:", e)');
    // The catch must log before returning null (not silently swallow).
    const loggedCatch = appTsx.indexOf('catch (e) { console.error("[App] localStorage');
    expect(loggedCatch).toBeGreaterThan(-1);
    expect(appTsx.slice(loggedCatch, loggedCatch + 120)).toContain("console.error");
  });
});
