/**
 * PASS-28 — /api/save-temporary-analysis auth + tenant scoping (server.ts:7405).
 *
 * Pre-fix finding: `UPDATE diagnosis_history SET component_id = $1,
 * is_temporary = false WHERE id = $2` (server.ts:7423) had NO session/auth
 * derivation and NO tenant predicate, so any authenticated session could retarget
 * another tenant's diagnosis_history row by id.
 *
 * server.ts is not importable in vitest (it boots and listens on import), so
 * these are source-static locks proving the fix from source, cited file:line.
 * They mirror the unscoped-DELETE lock style in wipeEquipmentRoute.test.ts.
 *
 * Behavioural mapping (proven by source, not by booting the Express mount):
 *   - unauthenticated request -> 401 (global /api auth guard, server.ts:358,
 *     plus the explicit session-derived tenantId 401 below the route).
 *   - cross-tenant id -> 0 rows updated -> 404 "not found" (same shape as the
 *     sibling /api/diagnosis-logs delete, server.ts:7081).
 *   - own-tenant id -> UPDATE ... WHERE id = $2 AND tenant_id = $3 succeeds.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const serverSource = readFileSync(
  fileURLToPath(new URL("../../server.ts", import.meta.url)),
  "utf8"
);

const ROUTE_PATH = "/api/save-temporary-analysis";

describe("PASS-28 — /api/save-temporary-analysis auth + tenant scoping", () => {
  it("route is registered", () => {
    expect(serverSource).toContain(`app.post("${ROUTE_PATH}",`);
  });

  it("derives tenant_id exclusively from the verified session (never body/header/query)", () => {
    // requestTenantId reads req.tenantId / req.auth.tenantId, both set only by
    // the session auth guard (src/lib/auth/middleware.ts:181-182).
    expect(serverSource).toContain("const tenantId = requestTenantId(req);");
  });

  it("rejects unauthenticated requests with 401 before any DB access", () => {
    expect(serverSource).toContain("if (tenantId == null) {");
    expect(serverSource).toContain(`return res.status(401).json({ error: "Authentication required", code: "NO_SESSION" });`);
  });

  it("binds the UPDATE to the session-derived tenant via a tenant predicate", () => {
    expect(serverSource).toContain(
      "WHERE id = $2 AND tenant_id = $3 RETURNING *"
    );
    expect(serverSource).toContain("[compId, id, tenantId]");
  });

  it("returns 404 when no own-tenant row matches (cross-tenant id is not found)", () => {
    expect(serverSource).toContain("if (updateResult.rows.length === 0) {");
    expect(serverSource).toContain(`return res.status(404)`);
    expect(serverSource).toContain("Temporary analysis record with ID");
    expect(serverSource).toContain("not found.");
  });

  it("does not retain the pre-fix unscoped UPDATE", () => {
    expect(serverSource).not.toContain(
      "WHERE id = $2 RETURNING *"
    );
  });
});
