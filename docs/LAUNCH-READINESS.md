\# Launch Readiness Bar — the pilot gate



This replaces "a version I feel is ready" with a finite, verifiable bar.

Each line is yes/no with evidence. When every line is yes, the pilot starts -

not before, and not "a bit more polish" after.



\## Security (P0) - all must be yes

1\. Migrations 031-033 applied on a Neon branch, verified, then main - OR the

&#x20;  sign-off / planning / maintenance features consciously deferred and hidden.

2\. Least-privilege DB role: app role cannot DROP / TRUNCATE / ALTER; migrations

&#x20;  run as a separate admin role.

3\. TRUSTED\_PROXY\_IPS set in the production environment and production boots.

4\. Client cache namespaced by tenant (SEC-11) + legacy bare-key cleanup and

&#x20;  tenant-switch re-key (SEC-13).

5\. Full suite green and tsc 0 on the exact commit being deployed.



\## Product (pilot-facing flows only)

6\. Core flow on a REAL lab report: upload PDF -> vision extract -> values

&#x20;  populate -> diagnosis -> report export. Repeat with a photo/image.

7\. Manual entry path works for plants without digital reports.

8\. No dead buttons/links on: upload, assets/hierarchy, analysis, reports,

&#x20;  alerts, work orders. Scoped list - not every tab in the app.

9\. Signup -> login -> password reset works unattended (the 2AM test).

10\. Alerts reach a human (email at minimum). "Notifies you when maintenance is

&#x20;   due" is the marketing line; delivery must actually exist.

11\. Tenant can export their own data (CSV / report).

12\. Two-tenant demo proves isolation visually (also the demo-video trust beat).

13\. Demo and video run in DB mode - reports return 503 in memory mode.



\## Operability

14\. Errors are visible to you (log capture) so a pilot failure at 2AM is

&#x20;   debuggable, not invisible.

15\. Backup/restore written down: Neon PITR window set + a protected branch that

&#x20;   is never deployed against.



\## Legal (before any real customer data enters)

16\. Pilot agreement signed: limited liability, data handled as processor,

&#x20;   feedback obligations, no warranty of fitness, data-deletion-on-exit.

17\. One-page privacy policy: where data lives (Neon + region), who can access

&#x20;   it, and retention period.

## PARKED — production deploy/auth (no feature deploys until cleared)
DONE 2026-11-22: 034 applied to branch + production; role attributes/grants/denials certified; door-test ALL PASS;
prod app-role password in Downloads\mm_app_prod_pw.txt; encoded URL in Downloads\mm_prod_url.txt;
Render DATABASE_URL set to least-privilege URL (UNVERIFIED).
1. Render login fails (demo/demo123): capture Render Logs during a sign-in attempt; deployed build is 25d old
   (6c47f65) — compare its auth path/pepper against current server.ts.
2. Once login works: confirm motormedic_app via pg_stat_statements (role-swap verification).
3. Vercel: delete the manual DATABASE_URL we added; decommission the project (cannot serve the Express app).
4. Delete helper scripts: set-role-password.mjs, door-test.mjs, make-url.mjs, set-demo-password.mjs.
5. Branch cleanup: delete migration-rehearsal branch; reset local main to origin/main when security track closes.

