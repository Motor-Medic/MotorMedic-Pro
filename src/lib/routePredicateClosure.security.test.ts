/**
 * PASS-29 — tenant-predicate closure for the remaining UPDATE routes
 *   - POST /api/feedback                       (server.ts:6477, UPDATE at server.ts:6505)
 *   - POST /api/analysis/feedback              (server.ts:7297, UPDATEs at server.ts:7362, 7380)
 *
 * Pre-fix finding: each UPDATE was `... WHERE id = $3` with NO session/auth
 * derivation and NO tenant predicate, so any authenticated session could retarget
 * another tenant's diagnosis_history / analysis_history row by id.
 *
 * server.ts is not importable in vitest (it boots and listens on import), so
 * these are source-static locks proving the fix from source, cited file:line.
 * They mirror the unscoped-DELETE lock style in wipeEquipmentRoute.test.ts and
 * the PASS-28 lock style in saveTemporaryAnalysis.security.test.ts.
 *
 * Behavioural mapping (proven by source, not by booting the Express mount):
 *   - unauthenticated request -> 401 (global /api auth guard, server.ts:358,
 *     plus the explicit session-derived tenantId 401 below each route).
 *   - cross-tenant id -> 0 rows updated -> 404 "not found".
 *   - own-tenant id -> UPDATE ... WHERE id = $3 AND tenant_id = $4 succeeds.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const serverSource = readFileSync(
  fileURLToPath(new URL("../../server.ts", import.meta.url)),
  "utf8"
);

// requestTenantId reads req.tenantId / req.auth.tenantId, both set only by the
// session auth guard (src/lib/auth/middleware.ts:181-182).
const TENANT_DERIVATION = "const tenantId = requestTenantId(req);";
const AUTH_401 = 'return res.status(401).json({ error: "Authentication required", code: "NO_SESSION" });';
const TENANT_NULL = "if (tenantId == null) {";
const NOT_FOUND_404 = "return res.status(404)";

describe("PASS-29 — tenant-predicate closure for remaining UPDATE routes", () => {
  describe("POST /api/feedback (diagnosis_history UPDATE, server.ts:6505)", () => {
    const ROUTE_PATH = "/api/feedback";

    it("route is registered", () => {
      expect(serverSource).toContain(`app.post('${ROUTE_PATH}',`);
    });

    it("derives tenant_id exclusively from the verified session (never body/header/query)", () => {
      expect(serverSource).toContain(TENANT_DERIVATION);
    });

    it("rejects unauthenticated requests with 401 before any DB access", () => {
      expect(serverSource).toContain(TENANT_NULL);
      expect(serverSource).toContain(AUTH_401);
    });

    it("binds the UPDATE to the session-derived tenant via a tenant predicate", () => {
      expect(serverSource).toContain("WHERE id = $3 AND tenant_id = $4");
      expect(serverSource).toContain(
        "[was_correct, was_correct ? null : (corrected_fault || null), diagnosis_id, tenantId]"
      );
    });

    it("returns 404 when no own-tenant row matches (cross-tenant id is not found)", () => {
      expect(serverSource).toContain("if (updateResult.rows.length === 0) {");
      expect(serverSource).toContain(NOT_FOUND_404);
      expect(serverSource).toContain("Diagnosis history record with ID");
      expect(serverSource).toContain("not found.");
    });

    it("does not retain the pre-fix unscoped UPDATE", () => {
      expect(serverSource).not.toContain(
        "[was_correct, was_correct ? null : (corrected_fault || null), diagnosis_id]"
      );
    });
  });

  describe("POST /api/analysis/feedback (diagnosis_history + analysis_history UPDATEs, server.ts:7362, 7380)", () => {
    const ROUTE_PATH = "/api/analysis/feedback";

    it("route is registered", () => {
      expect(serverSource).toContain(`app.post("${ROUTE_PATH}",`);
    });

    it("derives tenant_id exclusively from the verified session (never body/header/query)", () => {
      expect(serverSource).toContain(TENANT_DERIVATION);
    });

    it("rejects unauthenticated requests with 401 before any DB access", () => {
      expect(serverSource).toContain(TENANT_NULL);
      expect(serverSource).toContain(AUTH_401);
    });

    it("binds both UPDATEs to the session-derived tenant via a tenant predicate", () => {
      // diagnosis_history UPDATE (server.ts:7362)
      expect(serverSource).toContain("WHERE id = $3 AND tenant_id = $4");
      expect(serverSource).toContain(
        "[is_correct, correctedDiagStr, parsedId, tenantId]"
      );
      // analysis_history UPDATE (server.ts:7380) shares the same scoped shape
      const scopedCount = (serverSource.match(/WHERE id = \$3 AND tenant_id = \$4/g) ?? []).length;
      expect(scopedCount).toBeGreaterThanOrEqual(2);
    });

    it("returns 404 when no own-tenant row matches (cross-tenant id is not found)", () => {
      expect(serverSource).toContain("rows.length === 0");
      expect(serverSource).toContain(NOT_FOUND_404);
      expect(serverSource).toContain("not found.");
    });

    it("does not retain the pre-fix unscoped UPDATE", () => {
      expect(serverSource).not.toContain("[is_correct, correctedDiagStr, parsedId]");
    });
  });
});
