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

Never hard-code these values; provide them via `.env` / platform environment.

## `.env` handling rule (binding)
`.env` values are **never read by agents or printed in reports**. Agents may reference variable names only (e.g. `TURNSTILE_SECRET`), never their values. Security reports, audit output, semgrep output, and ZAP reports must exclude `.env` contents and secrets. `.env` is excluded from version control.

## Documented exception (unavoidable)
Dependency `xlsx` (SheetJS) remains at one **high** severity that `npm audit fix` cannot resolve (`fixAvailable: false`; no patched version within the `^0.18.5` semver range, and an `overrides` pin to `^0.20.2` conflicts with the direct dependency, so it cannot be applied without a breaking dependency change).

- Advisory `GHSA-4r6h-8v6p-xvw6` — Prototype Pollution in sheetJS (high, range `<0.19.3`)
- Advisory `GHSA-5pgg-2g8v-p4x9` — SheetJS Regular Expression Denial of Service (ReDoS) (high, range `<0.20.2`)
- Reason: no automatable fix available; bumping `xlsx` to `0.20+` is a breaking dependency change requiring separate validation and is out of scope for this slice. All other critical/high advisories (incl. `proxy-addr` IP spoofing) are resolved to 0.
- Gate status: `npm audit --audit-level=high` reports 0 critical and this 1 documented high exception; `tsc --noEmit` exit 0; full suite 1781 total (1 failure is a DB-dependent test needing `DATABASE_URL`, unrelated to this slice).

## Gates
- `npm audit --audit-level=high`: 0 critical/high except the documented `xlsx` exception above.
- `tsc --noEmit`: exit 0.
- Full suite (`vitest run`): 1781 tests.
