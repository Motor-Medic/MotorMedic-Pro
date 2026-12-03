# Security Operations

## Cadence
- **Per PR:** `npm run security:audit` (`npm audit --audit-level=high`) and `npm run security:semgrep`
  (`npx --yes semgrep scan --config p/owasp-top-ten --config p/typescript --error --metrics=off`) run on every pull request.
- **Weekly:** `npm run security:zap` ZAP baseline scan.
- **Pre-release:** ZAP baseline scan (`npm run security:zap`) immediately before any release cut.

## Scripts
- `security:audit`: `npm audit --audit-level=high`
- `security:semgrep`: `npx --yes semgrep scan --config p/owasp-top-ten --config p/typescript --error --metrics=off`
- `security:zap`: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/security-zap.ps1` (Windows-compatible;
  runs `docker ghcr.io/zaproxy/zaproxy:stable zap-baseline.py` against the local server on `http://localhost:3000`,
  writing `zap-report.html`/`zap-report.json`; target overridable via `ZAP_TARGET`).

## Key-rotation procedure
1. Generate the new credential/key version.
2. Add it to `.env` (never committed) alongside the current value, keyed by a version suffix if the format allows.
3. Deploy the new value to the runtime environment (secret manager / platform env) before removing the old one.
4. Verify the service authenticates/verifies with the new key.
5. Revoke/remove the old value from `..env` and the runtime environment.
6. Rotate on a fixed schedule (recommended: every 90 days) and immediately on any suspected compromise.

## Quota / rate-limit environment variables
- `AI_DAILY_TOKEN_CAP` — daily token budget for AI/LLM calls; enforced server-side to cap cost and abuse.
- `TURNSTILE_SECRET` — Cloudflare Turnstile secret key (server-side verification).
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` — Cloudflare Turnstile site key (client-side widget only).

## Render proxy configuration (TRUSTED_PROXY_IPS)

When the service sits behind Render's managed proxy, set `TRUSTED_PROXY_IPS=platform` in the production environment. This trusts the immediate platform hop (one hop) so the client IP for rate-limit buckets is derived from `X-Forwarded-For` only after validating the immediate peer against the trusted list. Untrusted peers fall back to the socket IP; `X-Forwarded-For` is ignored for them, so a client cannot rotate the header to mint a fresh rate-limit bucket.

Render setup:
1. In the Render dashboard, add an environment variable `TRUSTED_PROXY_IPS=platform` to the service.
2. Do not combine `platform` with IP/CIDR entries (it must be used alone).
3. The service logs a startup warning when `TRUSTED_PROXY_IPS` is unset in production; rate limiting degrades to socket-IP buckets until it is set.

Never hand an IP allowlist to Express `trust proxy`; `resolveClientIp` enforces the allowlist explicitly.

Never hard-code these values; provide them via `.env` / platform environment.

## `.env` handling rule (binding)
`.env` values are **never read by agents or printed in reports**. Agents may reference variable names only (e.g. `TURNSTILE_SECRET`), never their values. Security reports, audit output, semgrep output, and ZAP reports must exclude `.env` contents and secrets. `.env` is excluded from version control.

## Documented exception (unavoidable)
Dependency `xlsx` (SheetJS) was removed in SEC-7 and replaced with `exceljs` (maintained, no known high advisories); no xlsx exception remains.

- Gate status: `npm audit --audit-level=high` reports 0 critical and 0 high with no documented exceptions; `tsc --noEmit` exit 0; full suite green.

## Gates
- `npm audit --audit-level=high`: 0 critical/high, no exceptions.
- `tsc --noEmit`: exit 0.
- Full suite (`vitest run`): green with reasoned skips only.
