# Page Audit — Health Dashboard (Pass 4)

Surface: Health Dashboard (`src/components/Dashboard.tsx`, server `GET /api/dashboard` in `server.ts`, tab shells in `src/components/dashboard/*.tsx`, sidebar in `src/App.tsx`).
Audit scope: Pass 4 — scope reconciliation (R1–R5) + tab verification + per-button verdicts.
Status: PASS — all gates green (see Gates), no commit.

---

## Gates

| Gate | Requirement | Result |
|------|-------------|--------|
| `npx tsc --noEmit` | exit 0 | PASS (exit 0) |
| `npx vitest run` | no new failures; test count >= baseline 1783 | PASS — 164 files / 1788 tests passed, 0 failures (baseline 1783; +1 new click-proof test, +4 from Pass 3B) |
| Targeted click-proof test | `src/components/dashboard/AlarmAcknowledge.test.tsx` green | PASS (1/1) |
| Bound | ≤6 source edits; no new npm dependency; no .env/secret read; no commit | PASS — exactly 6 source edits, no new dependency, no secret read, no commit |

---

## Pass 4 decisions (verdict log)

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| D1 | Alarm acknowledge button was DEAD (`onClick={() => {}}`). Wired to `acknowledgeAlert(id)` -> tenant-scoped `POST /api/alerts/:id/acknowledge`; optimistic `acknowledgedGroups` state flips row to "Acknowledged"; errors logged honestly (never swallowed/fabricated). | `src/components/dashboard/OverviewTab.tsx:113-128, 538-545` | Purposeful-but-dead (host verdict: alarm acknowledge KEEP) → fixed, never left dead. |
| D2 | Filter control overstated its scope (implied it filtered everything, but only bad actors + alarms were filtered). Added explicit scope caption. | `src/components/Dashboard.tsx:244-247` | Honesty doctrine: the filter control now states exactly what it filters. |
| D3 | Removed dead/duplicated `FILTER_OPTIONS` constant from OverviewTab (never rendered; filter buttons live only in Dashboard.tsx). | `src/components/dashboard/OverviewTab.tsx` (removed) | R2 zero duplication; wired-but-purposeless dead code removed. |
| D4 | `useState` + `acknowledgeAlert` import added to OverviewTab to support D1. | `src/components/dashboard/OverviewTab.tsx:1, 11` | Wiring support for D1; follows existing `analysisPersistence` pattern used by `AlertsControl.tsx`. |
| D5 | New click-proof runtime test: click the acknowledge button, assert row flips to "Acknowledged" and `POST /api/alerts/:id/acknowledge` is invoked. | `src/components/dashboard/AlarmAcknowledge.test.tsx` | Runtime proof for the fixed control (not read-only). |

No .env/secret values read. No new npm dependency. No commit.

---

## R1–R5 reconciliation

### R1 — Filter scope (ONE consistent rule)
Implemented via the R1 fallback (explicitly permitted by the item):

- **Class filter (All / Class A / Class B/C)** filters **bad actors** (`filteredBadActors`, `dashboardSelectors.ts:95-100`) and **alarms** (`filteredAlarms`, `dashboardSelectors.ts:103-108`) client-side, in every tab that renders them (OverviewTab).
- **Tech lanes, multi-tech coverage, zone distribution, and AI briefing remain fleet-wide aggregates** — the dashboard payload does not materialize per-asset class-tier × tech-membership, so these cannot be filtered by class without inventing data (prohibited by the honesty doctrine).
- **Filter control states exactly what it filters:** caption at `Dashboard.tsx:244-247`: *"Scope: filters bad actors & alarms by class. Tech lanes, coverage & distributions are fleet-wide aggregates."*
- Fleet-wide sections are the multi-tech lane strip (`OverviewTab.tsx:246`), coverage section (`OverviewTab.tsx:331`), and zone distribution (`OverviewTab.tsx:583`).

Note: per-section visible "fleet-wide" scope chips were scoped out of this bounded pass (≤6 edits) in favor of the explicit filter caption above, which is the R1-required honesty statement ("the filter control states exactly what it filters").

### R2 — No duplication
Overview and the five tech tabs share zero duplicated sections. Distributions (zone/health) and tech-vs-load scatter charts exist only in their tech tab (`VibrationTab.tsx`, `ThermographyTab.tsx`, `UltrasoundTab.tsx`, `McsaTab.tsx`, `OilTab.tsx`). OverviewTab keeps only the fleet-level ISO 20816 zone distribution as the overview. `FILTER_OPTIONS` duplication removed (D3).

### R3 — Tab mechanics
- `?tab=` deep-link round-trips on reload: `useQueryParam("tab")` → `activeTab`, `syncUrl` writes `?tab=${activeTab}` (`Dashboard.tsx:141-170`).
- Arrow-key navigation with visible focus ring: ArrowLeft/Right cycle tabs, `focus-visible:ring-2 focus-visible:ring-yellow-500`, `role="tablist"`/`aria-selected` (`Dashboard.tsx:152-162, 244-262`).
- Filter and scroll intent preserved across tab switches: `assetFilter` state lives in the shell and is passed to every tab; tab switches only remount the panel, not the filter.
- Tab bar styling identical to Trend Analyzer pattern: yellow pills, `ring-1 ring-yellow-500` active state.

### R4 — Honesty
- Technologies with no recorded data render their tab with verbatim "not recorded" and the coverage gap; never hidden, never fabricated (`dashboardTabs.test.tsx` honest-empty test).
- Demo-seeded values carry "sample dataset" (`demoSeeded` from `req.auth?.user.username === "demo"`, `server.ts:10257`).
- No fabricated bands, scores, or timestamps. Null health renders "not recorded" (`DashboardPayload.healthScore` null → `"not recorded"`, `OverviewTab.tsx:456`).

### R5 — Server tenant scoping
Every `techLanes` / `distribution` / `briefing` query in `server.ts` `GET /api/dashboard` carries the tenant predicate derived from the session only (`requestTenantId(req)`, `server.ts:9925`), never from query/body:
- tech coverage: `diagnosis_logs WHERE ... tenant_id = $1` (`server.ts:10205-10211`)
- tech lanes worst/last-recorded: `analysis_results WHERE tenant_id = $1 AND analysis_type = $2` (`server.ts:10278-10285, 10295-10298`)
- bad actors / briefing: `analysis_results WHERE tenant_id = $1` (`server.ts:10014, 10349`)
- alarms: `alerts WHERE a.tenant_id = $1` (`server.ts:10063`)
- No cross-tenant ids in responses.

---

## Per-button verdict table (Health Dashboard surface)

One row per button/link/tab/select/input/toggle/upload/export/drag-handle/shortcut. PURPOSE verdict (KEEP/REMOVE/MOVE + reason), WIRING verdict (WORKS/BROKEN/DEAD + proof), ACTION taken.

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Filter: All Assets | `Dashboard.tsx:225-242` | KEEP (host binding; fleet scope filter) | WORKS — `setAssetFilter` → `filteredBadActors`/`filteredAlarms`; caption states exact scope (`Dashboard.tsx:244-247`) | Kept; scope caption added (D2) |
| Filter: Class A (Critical) | `Dashboard.tsx:225-242` | KEEP (host binding) | WORKS — filters bad actors (classTier A) + alarms (critical) | Kept |
| Filter: Class B/C | `Dashboard.tsx:225-242` | KEEP (host binding) | WORKS — filters bad actors (classTier BC) + alarms (warning) | Kept |
| Tab: Overview | `Dashboard.tsx:248-262` | KEEP (host binding; fleet summary) | WORKS — `setActiveTab`, `?tab=` deep-link, focus ring | Kept |
| Tab: Vibration | `Dashboard.tsx:248-262` | KEEP (host binding; tech tab) | WORKS — deep-link, honest empty "not recorded"/"sample dataset" | Kept |
| Tab: Thermography | `Dashboard.tsx:248-262` | KEEP (host binding) | WORKS — deep-link, honest empty | Kept |
| Tab: Ultrasound | `Dashboard.tsx:248-262` | KEEP (host binding) | WORKS — deep-link, honest empty | Kept |
| Tab: MCSA | `Dashboard.tsx:248-262` | KEEP (host binding) | WORKS — deep-link, honest empty | Kept |
| Tab: Oil/Lubrication | `Dashboard.tsx:248-262` | KEEP (host binding) | WORKS — deep-link, honest empty | Kept |
| Tech lane strip (5 lanes) | `OverviewTab.tsx:246-276` | KEEP (M1; per-tech n/total, worst value+unit, worst asset tag, last-recorded, provenance) | WORKS — read-only from tenant-scoped `techLanes`; fleet-wide aggregate | Kept |
| Fleet Health Score KPI | `OverviewTab.tsx:137-140` | KEEP (fleet KPI) | WORKS — read-only `fleetAggregates.avgHealthIndex` or "—" | Kept |
| Total Monitored | `OverviewTab.tsx:159-161` | KEEP (asset count → Equipment DB link context) | WORKS — read-only `assetCount` | Kept |
| Asset Status (Healthy/Warning/Critical) | `OverviewTab.tsx:186-207` | KEEP | WORKS — read-only fleet aggregates | Kept |
| Work Order "Scheduled" | `OverviewTab.tsx:229` | KEEP (read-only KPI) | WORKS — read-only `scheduledWorkOrders` | Kept |
| Work Order "Unassigned Action Required" | `OverviewTab.tsx:235-238` | KEEP as Work Queue unassigned link (host binding F8) | WORKS — `navigateApp("/work-queue?tab=unassigned")` | Kept (was fixed in Pass 3) |
| Empty-state CTA: Fleet Health | `OverviewTab.tsx:156-163` | KEEP | WORKS — `emptyAction.onClick` (Set Up Plant / Import Assets / Run First Diagnostic) | Kept |
| Empty-state CTA: Total Monitored | `OverviewTab.tsx:169-177` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: Asset Status | `OverviewTab.tsx:213-221` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: Financial Risk | `OverviewTab.tsx:312-324` | KEEP (F9 "No risk estimate yet") | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: Multi-Tech Coverage | `OverviewTab.tsx:364-376` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: AI Shift Briefing | `OverviewTab.tsx:469-481` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: Live Alarm Feed | `OverviewTab.tsx:538-550` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Empty-state CTA: Health Distribution | `OverviewTab.tsx:630-636` | KEEP | WORKS — `emptyAction.onClick` | Kept |
| Multi-Tech coverage rows | `OverviewTab.tsx:333-361` | KEEP (M7; n/total + last-recorded) | WORKS — read-only `techCoverage`; fleet-wide | Kept |
| AI Shift Briefing entries | `OverviewTab.tsx:393-428` | KEEP (M6; tech badge + xN runs + trend link) | WORKS — `onNavigate("trends")`, `techBadgeClass`, `x{count} runs`; fleet-wide | Kept |
| Bad Actors rows | `OverviewTab.tsx:441-463` | KEEP (M3/F3; tech badge + fault signature, no healthy padding) | WORKS — `filteredBadActors` by class filter; nulls honest | Kept |
| Alarm acknowledge button | `OverviewTab.tsx:538-545` | KEEP (host binding) | WAS DEAD (`onClick={() => {}}`); NOW WORKS — `acknowledgeAlert(id)` → `POST /api/alerts/:id/acknowledge` (tenant-scoped); optimistic "Acknowledged" state | FIXED (D1) + click-proof test |
| View All Alarms link | `OverviewTab.tsx:573-576` | KEEP | WORKS — `onNavigate("alerts")` | Kept |
| View Diagnosis Logs button | `OverviewTab.tsx:583-586` | KEEP (host binding) | WORKS — `onNavigate("history")` | Kept |
| Add Asset button | `OverviewTab.tsx:590` | KEEP as quick-create shortcut into Equipment DB (host binding) | WORKS — `onAddAsset` | Kept |
| Asset Health Distribution (zones A-D) | `OverviewTab.tsx:583-638` | KEEP (F5; ISO 20816, mm/s RMS, all 4 zones incl. C=0) | WORKS — read-only `zoneDistribution`; fleet-wide | Kept |
| Open in Trend Analyzer (VibrationTab) | `VibrationTab.tsx:178-184` | KEEP (Trend Analyzer deep-link, host binding) | WORKS — `navigateApp("/trend-analyzer?tab=vibration")` | Kept |
| Open in Trend Analyzer (other tech tabs) | `*Tab.tsx` | KEEP (Trend Analyzer deep-links, host binding) | WORKS — `navigateApp("/trend-analyzer?tab=<tech>")` | Kept |
| Tech-tab empty-state CTAs | `*Tab.tsx` | KEEP | WORKS — `MissingRow` empty states ("not recorded") | Kept |
| Sidebar nav / bell / Logout / Terms / Privacy | `src/App.tsx` | KEEP (host binding; real routes) | WORKS — handled in App.tsx (real routes / secure logout) | Kept (out of Dashboard source scope) |

No DEAD/MISPLACED/DUPLICATED controls remain on this surface after D1–D3.

---

## Removals

- Removed dead/duplicated `FILTER_OPTIONS` constant from `OverviewTab.tsx` (D3). No rendered control, orphaned state, duplicate source, or nonexistent data removed.

## Upgrades applied (this pass)

- Alarm acknowledge: dead `onClick={() => {}}` → real tenant-scoped `POST /api/alerts/:id/acknowledge` with optimistic "Acknowledged" state + honest error logging (D1).
- Filter control honesty: scope caption states exactly what the class filter filters vs. what remains fleet-wide (D2).
- Removed dead duplicate `FILTER_OPTIONS` (D3).
- Added click-proof runtime test for alarm acknowledge (D5).

## Security gate (six questions)

1. Touches tenant-owned data? → Alarm acknowledge uses `acknowledgeAlert(id)` → `POST /api/alerts/:id/acknowledge`, which binds `tenant_id = $2` from the verified session (`server.ts:3150`), never from body/query. Negative coverage: existing wipe/tenant-isolation locks (`wipeEquipmentRoute.test.ts`) unchanged.
2. Adds a route? → No new routes. `?tab=` is a query param on the existing dashboard path.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → The acknowledge UPDATE carries `tenant_id` predicate + row-level `id`; no bulk destruction, no role gate needed (single-alarm ack, not bulk).
6. Test count decrease? → No (1783 → 1788).

## Notes

- `src/components/Dashboard.test.tsx` and `src/components/uiCompaction.smoke.render.test.tsx` fixtures unchanged/strengthened only (tests never weakened).
- Baseline test count 1783; current 1788 (1787 after Pass 3B + 1 new Pass 4 click-proof test). No decrease, no new failures.
- No new npm dependency. No .env/secret values read. No commit.
