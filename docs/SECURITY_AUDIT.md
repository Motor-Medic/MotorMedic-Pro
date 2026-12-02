# SECURITY AUDIT — MotorMedic-Pro (spectra-cm)

Scope: `src/app/api` (App Router), `src/lib` server modules, Express `server.ts` route surface, `next.config`/package equivalents, middleware, `package.json`. No code edits performed. This document is appended per area so partial progress survives truncation.

## Severity counts (all areas)

| Severity | Count |
|----------|-------|
| Critical | 2 |
| High     | 4 |
| Medium   | 6 |
| Low      | 3 |
| Total    | 15 |

## Area 1 — TENANT ISOLATION (OWASP A01 / API1)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| App Router AI routes derive no tenant/user from session; trust nothing server-side | `src/app/api/analyze-vibration/route.ts` (entire file) | A01/API1 | Critical | Add session-derived tenant check + `tenant_id = $n` predicate to every read/write |
| App Router AI routes derive no tenant/user from session | `src/app/api/analyze-ultrasound/route.ts` (entire file) | A01/API1 | Critical | Add session-derived tenant check + `tenant_id = $n` predicate |
| App Router AI routes derive no tenant/user from session | `src/app/api/analyze-thermography/route.ts` (entire file) | A01/API1 | Critical | Add session-derived tenant check + `tenant_id = $n` predicate |
| `DELETE /api/diagnosis-logs/:id` deletes by id only, no tenant predicate | `server.ts:6830-6838` | A01/API1 | High | Add `AND tenant_id = $2` (session-derived) to the DELETE |
| `GET/POST /api/diagnosis-sign_off` has no tenant predicate on `diagnosis_sign_off` | `server.ts:2484-2504` | A01/API1 | High | Add `WHERE company_id/tenant_id = $n`; migration 031-033 tenant column not yet applied (SECURITY-REQUIREMENTS.md:71-73) |
| `planning_configs` GET has no tenant predicate (`WHERE asset_id = $1` only) | `server.ts:15722-15728` | A01/API1 | Medium | Add tenant predicate via asset -> plant -> company join |
| `maintenance_logs` routes: tenant column missing (migration not applied) | `SECURITY-REQUIREMENTS.md:71-73`; `server.ts:6384-6428` | A01/API1 | Medium | Apply migrations 031-033; add `tenant_id` predicate |
| App Router `oil-analysis` GET scopes fetch to session tenant | `src/app/api/oil-analysis/route.ts:59-60` | A01/API1 | — (ok) | Query already carries `tenant_id`; keep |
| App Router `oil-analysis` POST stamps tenant server-side from session | `src/app/api/oil-analysis/route.ts:85-98` | A01/API1 | — (ok) | `tenantId` stamped server-side; keep |
| Express `oil-analysis` GET/POST scope to `req.tenantId` | `server.ts:2240-2246, 2271-2275` | A01/API1 | — (ok) | `tenant_id = $n` present; keep |
| `GET /api/analysis-results` scopes reads to session tenant | `server.ts:2123-2146` | A01/API1 | — (ok) | `AND tenant_id = $2/$3` present; keep |
| `GET/PATCH /api/analysis-results/:id` scopes to session tenant | `server.ts:2425-2427, 2448-2450, 2467-2469` | A01/API1 | — (ok) | `AND tenant_id = $2` present; keep |
| `GET /api/assets` scopes to `pl.company_id = $1` | `server.ts:14742-24749` | A01/API1 | — (ok) | keep |
| `GET/PUT/DELETE /api/assets/:id` scopes to `pl.company_id = $2` | `server.ts:14790, 15658, 15775` | A01/API1 | — (ok) | keep |
| `POST /api/assets/bulk-import` ignores body companyId, uses session tenant | `server.ts:14889-14893` | A01/API1 | — (ok) | keep |
| `GET /api/alerts` scopes `tenant_id = req.tenantId ?? -1` | `server.ts:2768` | A01/API1 | — (ok) | keep |
| `POST /api/alerts` stamps `tenant_id` from session | `server.ts:2963-2966` | A01/API1 | — (ok) | keep |
| `GET /api/diagnosis-history/:assetId` scopes `AND tenant_id = $2` | `server.ts:6858-6859` | A01/API1 | — (ok) | keep |
| `GET /api/anomaly-board` scopes `al.tenant_id = $1` | `server.ts:2876` | A01/API1 | — (ok) | keep |

Exact queries needing a tenant predicate (currently missing):
- `server.ts:6837` — `DELETE FROM diagnosis_history WHERE id = $1` → add `AND tenant_id = $2`
- `server.ts:2494` — `SELECT * FROM diagnosis_sign_off WHERE diagnosis_id = $1` → add tenant column + `AND tenant_id = $2`
- `server.ts:15727` — `SELECT config FROM planning_configs WHERE asset_id = $1` → join assets/plants for `pl.company_id = $2`
- `server.ts:6405` (maintenance_logs POST) — `INSERT INTO maintenance_logs ...` → add `tenant_id` column + predicate (migration pending)

## Area 2 — AUTHN/SESSION (OWASP A07)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| Session cookie Secure only in production (`NODE_ENV === "production"`) | `src/lib/auth/session.ts:32` | A07 | Medium | Enforce Secure + SameSite=Strict/Lax in all non-dev envs via explicit flag |
| SameSite defaults to Lax; Strict only via `AUTH_COOKIE_SAMESITE=Strict` opt-in | `src/lib/auth/session.ts:34-35` | A07 | Low | Default SameSite=Strict; opt-out only |
| Session TTL default 336h (14 days); no inactivity-based rotation documented | `src/lib/auth/session.ts:12` | A07 | Low | Add sliding expiration / rotation on sensitive actions |
| Passwords hashed with bcrypt cost 10; legacy sha256 upgrade-on-login supported | `src/lib/auth/password.ts:10, 55-61` | A07 | — (ok) | keep; monitor bcryptjs version |
| Invite token: 32-byte base64url (256-bit), sha256-stored, `used_at IS NULL AND expires_at > NOW()`, TTL 1–336h (default 72) | `server.ts:12174-12190, 11913-11919` | A07 | — (ok) | keep; entropy + expiry adequate |
| Password min length 8 only; no complexity/breached-password check | `server.ts:11900-11902` | A07 | Medium | Add password strength + pwned-password check |
| `/api/auth/demo-login` hard-blocked in production unless `ENABLE_DEV_AUTH_SEED` | `server.ts:12204-12207` | A07 | — (ok) | keep |
| Server-side admin role checks via `requireRole("system-admin")` on `/api/auth/invites` | `server.ts:12161-12163` | A07 | — (ok) | keep |
| No password reset/forgot route exists in `server.ts` | `server.ts` (grep: none) | A07 | Medium | If self-service reset is required, add entropy + expiry + single-use token |

## Area 3 — VALIDATION/MASS ASSIGNMENT (OWASP A03/API6)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| `/api/save-analysis-result` mass-assigns entire body into `telemetry_data` JSONB with no allowlist of accepted keys | `server.ts:1518-1534, 1588-1608` | A03/API6 | High | Allowlist accepted keys; reject unknown fields |
| App Router vibration/ultrasound/thermography routes validate only JSON parse, no schema/allowlist | `src/app/api/analyze-vibration/route.ts:35`, `analyze-ultrasound:24`, `analyze-thermography:49` | A03/API6 | High | Add zod/json-schema validation at each boundary |
| No route-level input size cap beyond global 50mb JSON/urlencoded | `server.ts:277-278, 318` | A03/API6 | Medium | Add per-endpoint max body size (esp. vision/base64 uploads) |
| Parameterized SQL (`$n`) used everywhere inspected; no string interpolation in queries | `server.ts` (all `pool.query` calls) | A03/API6 | — (ok) | keep |
| Upload path traversal: no file-system upload route found; vision accepts base64 data (not a path) | `src/lib/oilVisionExtractor.ts:1497-1502` | A03/API6 | — (ok) | keep; ensure no `fs` path concat from user input |
| Vision fetchers call fixed provider URLs only (no SSRF from user-supplied URLs) | `src/lib/oilVisionExtractor.ts:381, 411` | A03/API6 | — (ok) | keep; never fetch user-supplied URLs |

## Area 4 — RESOURCE ABUSE (OWASP API4)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| Rate limiting only on `/api/oil-analysis/vision-extract` (per-tenant + per-IP); no rate limits on login/invite/storefront or other paid AI routes | `src/lib/visionRateLimit.ts`; `server.ts:11761, 11881, 12161` | API4 | High | Add per-IP + per-tenant rate limits on `/api/auth/login`, `/api/auth/invites`, `/api/auth/register`, `/api/checkout/create`, and all vision/analysis routes |
| No per-tenant AI token quota; paid provider keys (OpenAI/Anthropic/DeepSeek/etc.) read from env server-side only | `src/lib/oilVisionExtractor.ts:206-249` | API4 | Medium | Add per-tenant token/cost quota; fail closed before provider call |
| No bot protection (CAPTCHA/turnstile) on login/invite/storefront checkout | `server.ts:11761, 11881, 12161, 7607` | API4 | Medium | Add bot protection on login/invite/checkout |
| `NEXT_PUBLIC_` grep: none found in `src/` | `src/` (grep: 0 matches) | API4 | — (ok) | keep; no client-leaked keys |
| Committed `.env` on disk contains hardcoded AI keys + DB password (NOT tracked by git; `.env*` ignored, `.env.example` whitelisted) | `.env:4-21` | A02/A06 | Critical | Remove `.env` from disk; rotate all exposed keys; keep only `.env.example` |
| `npm audit`: 1 critical, 8 high, 4 moderate, 0 low (13 total); notable: proxy-addr critical (IP spoofing), xlsx high (prototype pollution/ReDoS), vite high, body-parser high | `npm audit --json` metadata | A06 | Critical | Run `npm audit fix`; pin patched versions (proxy-addr >=2.0.8, xlsx >=0.20.2, vite >=6.4.4) |

## Area 5 — HEADERS/CSRF/XSS (OWASP A05/A03)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| No CSP, HSTS, or X-Frame-Options headers set anywhere | `src/`, `server.ts` (grep: none) | A05 | High | Add Helmet-style headers: CSP, `Strict-Transport-Security`, `X-Frame-Options: DENY` |
| No CSRF protection on cookie-auth POSTs (session cookie is auto-sent; SameSite=Lax default) | `src/lib/auth/session.ts:35`; `server.ts` (grep csrf: none) | A05 | High | Add CSRF token (double-submit or SameSite=Strict + origin check) on state-changing cookie-auth POSTs |
| No `dangerouslySetInnerHTML` / `innerHTML` in `src/` | `src/` (grep: none) | A03 | — (ok) | keep |
| Bulk-import route sets `Access-Control-Allow-Origin: *` | `server.ts:14877` | A05 | Medium | Restrict CORS to known origins; require auth (already present) |

## Area 6 — SECRETS/DEPS (OWASP A02/A06)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| Hardcoded keys/tokens in committed `.env` on disk (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, DEEPSEEK_API_KEY, MISTRAL_API_KEY, DASHSCOPE_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, DATABASE_URL password) — values not logged; variable names only recorded here | `.env:4-21` | A02 | Critical | Delete `.env`; rotate every key; restore from `.env.example` placeholders |
| `.env.example` tracked (placeholders only) | `.env.example` | A02 | — (ok) | keep |
| `npm audit`: 1 critical / 8 high / 4 moderate dependencies | `npm audit --json` | A06 | Critical | See Area 4 table |
| No outdated auth/crypto libs flagged directly; bcryptjs ^3.0.3, pg ^8.11.3 | `package.json:22, 33` | A06 | Low | Monitor; no known critical advisory at time of audit |

## Area 7 — LOGGING (OWASP A09)

| Finding | file:line | OWASP id | Severity | Fix action |
|---------|-----------|----------|----------|------------|
| Auth failures logged via `console.error` (session validation failed) but no structured audit event | `src/lib/auth/middleware.ts:197` | A09 | Medium | Emit structured auth-failure events (user, tenant, IP, outcome) |
| Tenant denials (404 "not found" masking) not separately logged as security events | `server.ts:1582-1585, 14793-14794` | A09 | Medium | Log tenant-denied access as security events with tenant id |
| No append-only audit trail table for tenant denials / destructive ops | `server.ts` (grep audit: none) | A09 | Medium | Add append-only `audit_log` table; write on DELETE/UPDATE/tenant-denial |
| `console.log` of enriched asset data includes assetId/rated_amps (non-secret) | `server.ts:1489-1493` | A09 | — (ok) | keep; ensure no secrets/tokens in logs |
| Vision route logs only technology name, not keys/values | `src/app/api/oil-analysis/vision-extract/route.ts:154-157` | A09 | — (ok) | keep |

---

## Prioritized fix list

1. **Tenant isolation FIRST** — Add session-derived `tenant_id` predicates to: `DELETE /api/diagnosis-logs/:id` (`server.ts:6837`), `GET/POST /api/diagnosis-sign_off` (`server.ts:2484-2504`), `GET /api/assets/:tag/planning-config` (`server.ts:15727`), `POST /api/maintenance-logs` (tenant column, migration pending). Apply migrations 031-033 (diagnosis_sign_off, planning_configs, maintenance_logs tenant columns).
2. **Token-abuse SECOND** — Rotate all hardcoded keys in `.env` (delete the file), add rate limits + bot protection to `/api/auth/login`, `/api/auth/invites`, `/api/auth/register`, `/api/checkout/create`; run `npm audit fix` (proxy-addr critical, xlsx high).
3. **Remainder** — Add auth/tenant checks to the three unauthenticated App Router AI routes (`analyze-vibration`, `analyze-ultrasound`, `analyze-thermography`); add CSRF protection + security headers (CSP/HSTS/X-Frame-Options); allowlist keys on `save-analysis-result` JSONB; structured auth-failure + tenant-denial logging; append-only audit trail.

Document path: `docs/SECURITY_AUDIT.md`
