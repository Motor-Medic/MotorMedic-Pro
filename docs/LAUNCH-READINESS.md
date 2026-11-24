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

## MCA follow-up tickets (2026-11-24)

Five tickets from the Nov 23-24 MCA review. Each is a separate small slice with its own tests.
None may edit masterVisionPrompt.ts, the vision extractors' gates, or routing.

### MCA-4 — six-zone matrix from winding

- **Symptom:** winding-only MCA records show the honest empty-state ("phase values stored, no
  grouped-bar report") because McaSixFaultZoneMatrix renders only from a barChart record.
- **Evidence:** local analysis_results rows f8a8a4f7… / b4d3564b… have peaks[0].winding populated
  and no bar_chart; McaResultsDashboard.tsx MCA-3 fallback covers cards/zone-status/badge only.
- **Scope boundary:** render zones 1-3 (Z, L, phase-angle) from winding triplets using existing
  percentUnbalance / windingBalanceCalculator; zones 4-6 stay honestly absent; NEVER fabricate
  a barChart object from triplets; provenance label "stored phase values".
- **Acceptance criteria:** winding-only fixture renders three populated zones + three absent;
  grouped-bar path unchanged; tests green.

### MCA-4b — phaseR zero-sentinel (doctrine violation)

- **Symptom:** unmeasured resistance is stored as [0,0,0] via MCA_WINDING_EMPTY
  (mcaPersistence.ts), indistinguishable from a printed 0.
- **Evidence:** row f8a8a4f7… winding.phaseR = [0,0,0] while the source report has no
  resistance column.
- **Scope boundary:** absent metrics persist as null triplets; readers treat null as absent and
  all-zero as absent for imbalance; decide explicitly how existing rows are handled (no silent
  history rewrite).
- **Acceptance criteria:** new saves store null for absent metrics; UI shows "not recorded",
  never 0%; regression test.

### phaseR zero-sentinel note — see MCA-4b

### ratedHp provenance

- **Symptom:** saved record carries ratedHp: 100 while the results header says "motor HP not
  recorded for this asset".
- **Evidence:** row f8a8a4f7… winding.ratedHp = 100.
- **Scope boundary:** locate the source of the 100 (seed/default vs asset nameplate);
  financial/BOM cards must consume only verified nameplate HP; remove invented defaults.
- **Acceptance criteria:** HP absent ⇒ cards withhold with "input not captured"; HP present ⇒
  traceable to nameplate field; test.

### Withheld-input wording

- **Symptom:** Financial Impact / Resistive Imbalance Cost / BOM / Winding Contamination say
  "not recorded for this asset", conflating missing inputs with an asset having no data.
- **Evidence:** the four cards share the same "not recorded for this asset" string for a missing
  input and for an asset with no stored data.
- **Scope boundary:** wording only + entry path: "input not captured — enter nameplate
  (kV / HP / frame)" linking to the field that supplies it; values stay withheld.
- **Acceptance criteria:** copy distinguishes the two states; no computation added; render test.

### Bar-chart provenance lost on refresh

- **Symptom:** after a hard refresh the client cache restores scalar form values only; Run then
  saves a winding-only record, dropping mca_bar_chart and its axis-read tolerance disclosure.
- **Evidence:** Nov 23 live-session rows carry bar_chart=true; Nov 24 post-refresh rows carry
  bar_chart=false with identical images.
- **Scope boundary:** persist the barChart object with the form cache or re-attach it from the
  extraction result at save time; grouped-bar provenance must survive refresh.
- **Acceptance criteria:** upload → refresh → Run still stores bar_chart + tolerance disclosure;
  regression test; no change to the locked masterVisionPrompt.

