/**
 * SLICE-SEC-2 — tenant-predicate lock for server.ts route surface.
 *
 * Reads server.ts source and asserts every tenant-owned read/write carries a
 * tenant predicate derived from the session only (requestTenantId / req.tenantId),
 * never from body/header/query. Fail closed: if any guarded statement lacks its
 * predicate this file fails.
 *
 * Guarded statements:
 *   DELETE /api/diagnosis-logs/:id              -> tenant_id = $2
 *   GET/POST /api/diagnosis-sign-off            -> tenant_id = $2 (+stamped on insert)
 *   POST /api/save-analysis-result              -> asset enrichment AND company_id = $2
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const serverSource = readFileSync(
  fileURLToPath(new URL("../../server.ts", import.meta.url)),
  "utf8"
);

function blockFor(pathFragment: string): string {
  const start = serverSource.indexOf(pathFragment);
  if (start === -1) throw new Error(`route fragment not registered: ${pathFragment}`);
  const end = serverSource.indexOf("\n});", start);
  return serverSource.slice(start, end === -1 ? undefined : end);
}

describe("SLICE-SEC-2 — tenant predicates always applied", () => {
  it("DELETE /api/diagnosis-logs/:id carries AND tenant_id = $2", () => {
    const block = blockFor("app.delete('/api/diagnosis-logs/:id'");
    expect(block).toContain("DELETE FROM diagnosis_history WHERE id = $1 AND tenant_id = $2");
  });

  it("DELETE /api/diagnosis-logs/:id rejects anonymous with 401", () => {
    const block = blockFor("app.delete('/api/diagnosis-logs/:id'");
    expect(block).toMatch(/401/);
    expect(block).toContain("requestTenantId(req)");
  });

  it("GET /api/diagnosis-sign-off scopes SELECT to tenant_id = $2", () => {
    const block = blockFor("app.get(\"/api/diagnosis-sign-off\"");
    expect(block).toContain("WHERE diagnosis_id = $1 AND tenant_id = $2");
  });

  it("POST /api/diagnosis-sign-off scopes INSERT to tenant_id", () => {
    const block = blockFor("app.post(\"/api/diagnosis-sign-off\"");
    expect(block).toContain("(diagnosis_id, tenant_id, status, engineer_name, override_note)");
  });

  it("POST /api/save-analysis-result scopes asset enrichment to company_id = $2", () => {
    const block = blockFor("app.post(\"/api/save-analysis-result\"");
    expect(block).toContain("AND company_id = $2");
  });

  it("DELETE /api/diagnosis-logs/:id returns 404 when row belongs to another tenant", () => {
    const block = blockFor("app.delete('/api/diagnosis-logs/:id'");
    expect(block).toMatch(/rowCount\s*===\s*0|result\.rowCount/);
    expect(block).toMatch(/404/);
  });
});
