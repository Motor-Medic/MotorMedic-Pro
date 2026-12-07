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
- `VITE_TURNSTILE_SITE_KEY` — Cloudflare Turnstile site key (client-side widget only, public by design).
- `TURNSTILE_SECRET` — Cloudflare Turnstile secret key (server-side verification, private).

## Free-tier vision chain limits and paid-launch env switch

Default chain (free-tier-first): `gemini -> groq -> openrouter` (OpenRouter is last resort, used only when credits exist).

Vision model defaults:
- Gemini: `gemini-2.5-flash` (image-capable free tier)
- Groq: `meta-llama/llama-4-scout-17b-16e-instruct`

Consensus defaults: `gemini-2.5-flash` then `meta-llama/llama-4-scout-17b-16e-instruct`.

Every model id and the chain order is overridable by env so launch day is a config change, not code:
- `VISION_CHAIN` — comma-separated provider order (default: `gemini,groq,openrouter`)
- `VISION_MODEL_GEMINI` — Gemini model id (default: `gemini-2.5-flash`)
- `VISION_MODEL_GROQ` — Groq model id (default: `meta-llama/llama-4-scout-17b-16e-instruct`)
- `CONSENSUS_CHAIN` — consensus provider order (default: `gemini,groq,openrouter`)

Free-tier rate limits (approximate; verify on each provider's pricing page):
- Gemini: 15 RPM / 1,500 daily requests (free tier), image input counts toward token budget.
- Groq: 30 RPM / 14,400 daily requests (free tier, llama-4-scout), image input counts toward token budget.
- OpenRouter: credits-based; 402 when exhausted. Never promote above free-tier providers.

Paid launch env switch:
1. Set `VISION_CHAIN=openrouter,gemini,groq` (or desired paid-first order).
2. Set `VISION_MODEL_GEMINI` / `VISION_MODEL_GROQ` to paid model ids if desired.
3. Set `CONSENSUS_CHAIN=openrouter,gemini,groq` for consensus.
4. Ensure `OPENROUTER_API_KEY` is set with credits; OpenRouter moves from last-resort to active.
5. Boot health prints the active chain and model ids (names only, never keys) at startup.

Never hard-code keys; provide them via `.env` / platform environment.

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
