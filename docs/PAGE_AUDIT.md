# Page Audit — Health Dashboard (Pass 6)

Surface: Health Dashboard (`src/components/Dashboard.tsx`, server `GET /api/dashboard` in `server.ts`, tab shells in `src/components/dashboard/*.tsx`, sidebar in `src/App.tsx`).
Audit scope: Pass 5 — tab visual language (V1–V2) + coverage regression (V3–V4). Pass 6 — tab pill color language + layout correction (L1–L3) + coverage counts honesty (L4).
Status: PASS — all gates green (see Gates), no commit.

---

## Gates

| Gate | Requirement | Result |
|------|-------------|--------|
| `npx tsc --noEmit` | exit 0 | PASS (exit 0) |
| `npx vitest run` | no new failures; test count >= baseline 1783 | PASS — 164 files / 1790 tests passed, 0 failures (baseline 1783; +1 Pass 4 click-proof, +1 Pass 5 coverage test, +4 from Pass 3B, +1 Pass 6 coverage-honesty test) |
| Targeted click-proof test | `src/components/dashboard/AlarmAcknowledge.test.tsx` green | PASS (1/1) |
| Bound | ≤6 source edits; no new npm dependency; no .env/secret read; no commit | PASS — 3 source edits (Dashboard.tsx, OverviewTab.tsx, dashboardTabs.test.tsx), no new dependency, no secret read, no commit |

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
- Baseline test count 1783; current 1790 (1787 after Pass 3B + 1 new Pass 4 click-proof test + 1 new Pass 5 coverage test + 1 new Pass 6 coverage-honesty test). No decrease, no new failures.
- No new npm dependency. No .env/secret values read. No commit.

---

## Pass 5 decisions (verdict log)

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| P1 | Dashboard tab pills restyled to Trend Analyzer pattern: icon + label per pill, py-1.5 (~32px), text-xs/14px icons, single row gap-2, inactive = slate surface + muted text + subtle border, active = tinted yellow border + tinted background + bright text, arrow-key navigation + focus ring preserved. | `src/components/Dashboard.tsx:3, 103-111, 237-267` | V1 — match Trend Analyzer tab visual language, shorter than Trend Analyzer. |
| P2 | Class filter pills (All Assets / Class A / Class B/C) + scope caption moved to their own row above the technology tab bar; no mixing of filters and tabs in one strip. | `src/components/Dashboard.tsx:223-253` | V2 — row separation of filters vs tabs. |
| P3 | Coverage rows show clamped <=100% pct PLUS "n / total assets" on every row. Client-side defense-in-depth clamp added alongside existing server clamp (`server.ts:10236`). Overview and tech lanes use the same clamped feed. | `src/components/dashboard/OverviewTab.tsx:330-348`; `server.ts:10228-10238` | V3 — coverage regression fix; no raw counts missing; no value exceeds 100. |
| P4 | KPIs, lanes, alarms, briefing, bad actors, empty states, deep-links, and filter behavior untouched. No functional changes beyond styling + coverage display. | `src/components/Dashboard.tsx`; `src/components/dashboard/*.tsx` | V4 — nothing else changes. |
| P5 | New test asserting no coverage value exceeds 100 and counts render (n / total assets). | `src/components/dashboard/dashboardTabs.test.tsx:150-176` | V3 — click-proof coverage regression lock. |

### Disposition (Pass 5)

- **REMOVE needs replacement or justified absence:** None — no sections removed.
- **UPGRADE real copy/live state:** Tab pills upgraded to icon+label pattern (P1); coverage rows upgraded to clamped pct + n/total (P3).
- **Purposeful-but-dead:** None found on this surface.
- **Wired-but-purposeless:** None found.
- **Duplicated:** None — filter pills and tab bar remain single-sourced.
- **Misplaced:** None — row separation (P2) fixes the prior mixing of filters and tabs in one strip.

### Per-button verdict additions (changed controls)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Tab: Overview (pill) | `Dashboard.tsx:104, 240-246` | KEEP (host binding; fleet summary) | WORKS — restyled with LayoutDashboard icon + label; active = tinted yellow; arrow nav + focus ring preserved | Restyled (P1) |
| Tab: Vibration (pill) | `Dashboard.tsx:105, 240-246` | KEEP (host binding; tech tab) | WORKS — restyled with Activity icon + label | Restyled (P1) |
| Tab: Thermography (pill) | `Dashboard.tsx:106, 240-246` | KEEP (host binding) | WORKS — restyled with Thermometer icon + label | Restyled (P1) |
| Tab: Ultrasound (pill) | `Dashboard.tsx:107, 240-246` | KEEP (host binding) | WORKS — restyled with Waves icon + label | Restyled (P1) |
| Tab: MCSA (pill) | `Dashboard.tsx:108, 240-246` | KEEP (host binding) | WORKS — restyled with Zap icon + label | Restyled (P1) |
| Tab: Oil/Lubrication (pill) | `Dashboard.tsx:109, 240-246` | KEEP (host binding) | WORKS — restyled with Droplet icon + label | Restyled (P1) |
| Multi-Tech coverage rows | `OverviewTab.tsx:330-348` | KEEP (M7; clamped pct + n/total assets) | WORKS — client-side clamp + server clamp; raw counts on every row | Restyled (P3) + test |

## Pass 6 decisions (verdict log)

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| X1 | Header restructured as two stacked rows (filter row, then technology tab bar) in a `flex flex-col gap-2` container; never parallel columns; no items-stretch/h-full/flex-1 on pills. | `src/components/Dashboard.tsx:222-280` | L1 — header structure. |
| X2 | Filter row restyled: `flex items-center gap-2`, three inline pills `h-7 px-3 rounded-md text-[11px] font-semibold`, active yellow border+tint+text, inactive slate surface + muted text; scope caption below as its own full-width `text-[11px]` muted line. Yellow remains reserved for filter pills. | `src/components/Dashboard.tsx:230-252, 254-257` | L2 — filter row. |
| X3 | Technology tab pills restyled to `inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[11px] font-semibold`, 14px icons. Borders white, letters white: inactive `border-white/35 text-white/85 bg-slate-800/40` (hover `border-white/70 text-white`); active `border-white bg-white/10 text-white font-bold`; focus ring `focus-visible:ring-white`. Icon colors match Trend Analyzer card tech colors in both states: Overview cyan-300, Vibration amber-400, Thermography rose-400, Ultrasound cyan-400, MCSA amber-400, Oil teal-400. Arrow-key nav and `?tab=` deep-links unchanged. | `src/components/Dashboard.tsx:112-117, 260-280` | L3 — tab pill color language. |
| X4 | Coverage rows compute real pct from tenant-scoped `techLanes` (`n / total`) and render `pct% · n / total assets`; where counts cannot be computed, render verbatim "not recorded" and withhold percent ("—"), never a clamped 100% with dash counts. Client-side defense-in-depth clamp removed in favor of honest real counts. | `src/components/dashboard/OverviewTab.tsx:348-375` | L4 — coverage counts honesty. |
| X5 | Extended coverage test to assert "not recorded" + withheld percent when counts cannot be computed, and no clamped 100% / no manufactured counts. | `src/components/dashboard/dashboardTabs.test.tsx:183-196` | L4 — coverage honesty test. |

### Disposition (Pass 6)

- **Purposeful-but-dead:** None found on this surface.
- **Wired-but-purposeless:** None found.
- **Duplicated:** None — filter pills and tab bar remain single-sourced.
- **Misplaced:** None — row separation keeps filter row and tab bar as stacked rows.
- **Nothing else changes (L5):** KPIs, lanes, alarms, briefing, bad actors, empty states, filter behavior, deep-links untouched.

### Per-button verdict additions (changed controls, Pass 6)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Tab pill: Overview | `Dashboard.tsx:102, 263-276` | KEEP (host binding; fleet summary) | WORKS — icon text-cyan-300; active = border-white bg-white/10 text-white font-bold; inactive = border-white/35 text-white/85 bg-slate-800/40; focus ring white | Restyled (X3) |
| Tab pill: Vibration | `Dashboard.tsx:103, 263-276` | KEEP (host binding; tech tab) | WORKS — icon text-amber-400; same active/inactive semantics | Restyled (X3) |
| Tab pill: Thermography | `Dashboard.tsx:104, 263-276` | KEEP (host binding) | WORKS — icon text-rose-400; same active/inactive semantics | Restyled (X3) |
| Tab pill: Ultrasound | `Dashboard.tsx:105, 263-276` | KEEP (host binding) | WORKS — icon text-cyan-400; same active/inactive semantics | Restyled (X3) |
| Tab pill: MCSA | `Dashboard.tsx:106, 263-276` | KEEP (host binding) | WORKS — icon text-amber-400; same active/inactive semantics | Restyled (X3) |
| Tab pill: Oil/Lubrication | `Dashboard.tsx:107, 263-276` | KEEP (host binding) | WORKS — icon text-teal-400; same active/inactive semantics | Restyled (X3) |
| Filter pills (All / Class A / Class B/C) | `Dashboard.tsx:230-246` | KEEP (host binding; fleet scope filter) | WORKS — h-7 px-3 rounded-md text-[11px]; active yellow, inactive slate; scope caption below | Restyled (X2) |
| Multi-Tech coverage rows | `OverviewTab.tsx:348-375` | KEEP (M7; real pct + n/total, or "not recorded" + withheld percent) | WORKS — real pct from tenant-scoped techLanes; never clamps to manufacture certainty | Restyled (X4) + test (X5) |

## Security gate (six questions) — Pass 6

1. Touches tenant-owned data? → No new data access. Coverage data already tenant-scoped at `server.ts:10205-10211` (`diagnosis_logs WHERE ... tenant_id = $1`). Test count change does not affect tenancy.
2. Adds a route? → No new routes.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → None.
6. Test count decrease? → No (1789 → 1790).

---

## Pass 7A decisions (verdict log) — class-filter disposition + vibration-tab honesty

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| 7A-1 | Added tenant-scoped class-filter selectors: `assetClassTier`, `healthScoreToZone`, `filteredAssetsByClass`, `zoneDistributionByClass`, `scoredComponentCountByClass`. Class is an asset attribute derived from the stored health score (server rule `health_score < 50 => Class A`, `server.ts:10338`). Every selector operates on the tenant-scoped `data` prop only; the server binds each dashboard query to `tenant_id` from the session. | `src/lib/dashboardSelectors.ts:110-159` | H1 — class filter must filter each tech tab's worst-assets table, zone distribution & scored-component counts. |
| 7A-2 | Added per-tab `FILTER_SCOPE` honesty caption stating exactly what the class filter affects on that tab; tech lanes/coverage/fleet KPIs stay fleet-wide. | `src/components/Dashboard.tsx:116-125` | H1 scope caption; honesty doctrine (filter states exact scope). |
| 7A-3 | Header Row 0: plant name + verbatim "sample dataset" chip (`demoSeeded`) visible on every tab without scrolling. Row 1 filter pills hidden on tech tabs when no scored assets (`showFilterRow`) so dead pills aren't rendered; focus ring added to filter pills. | `src/components/Dashboard.tsx:242-300` | H6 sample chip; H1 hide-dead-filter-row; H7 focus ring. |
| 7A-4 | VibrationTab: class-filtered zone distribution (`zoneDistributionByClass`), scored-component count, and worst-assets table (filtered by class tier). Replaced tall blank `h-64` axis canvas with compact `EmptyStatusCard` carrying verbatim "not recorded"/"withheld", missing-paired-telemetry sentence, and two working links (Automated Data Migration → `/ai-data-migration`, Open in Trend Analyzer → `/trend-analyzer?tab=vibration`). Zone bar segments + zone cards carry verbatim "score-derived" / class badges; threshold/action mapping withheld verbatim until machine group + support stiffness recorded (both read "not recorded"). | `src/components/dashboard/VibrationTab.tsx:83-300` | H1/H3/H4/H5/H7. |
| 7A-5 | H2 verified: no settings gear renders in the top header (only Logout + user/role). The Settings gear exists only in the sidebar as "Tenant Settings" (`App.tsx:1405`, `App.tsx:1983`), already correctly placed → record "not rendered" for top header, no move needed. | `src/App.tsx:962-1152` | H2 — absent in top header. |
| 7A-6 | Added click-proof tests: class switching on `?tab=vibration` changes distribution counts (zone labels A 1/B 1/D 2) and worst-assets rows; empty load chart links navigate to `/ai-data-migration` and `/trend-analyzer?tab=vibration`. | `src/components/dashboard/dashboardTabs.test.tsx:194-330` | H1 + H3 click-proof runtime proof. |

### Disposition (Pass 7A)
- **Purposeful-but-dead:** Filter pills on tech tabs with no scored assets → now HIDDEN (never left dead). H3 tall blank axis canvas → REMOVED, replaced with compact status card + links.
- **Wired-but-purposeless:** None.
- **Duplicated:** None.
- **Misplaced:** None (H2 gear already in Tenant Settings sidebar).

### Per-button verdict additions (Pass 7A)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Filter pills (All/Class A/Class B/C) on tech tabs | `Dashboard.tsx:263-287` | KEEP (host binding) | WORKS — now class-filters worst-assets table, zone distribution & scored-component count; hidden when no scored assets (dead-pill prevention) | Rewired to class selectors (7A-1, 7A-4) |
| Filter scope caption | `Dashboard.tsx:288-294` | KEEP (honesty) | WORKS — per-tab `FILTER_SCOPE` states exact scope | Added (7A-2) |
| Plant name + "sample dataset" chip | `Dashboard.tsx:251-262` | KEEP (H6) | WORKS — `demoSeeded` from payload, renders beside plant name every tab | Added (7A-3) |
| Vibration vs Load chart canvas | `VibrationTab.tsx` (was `h-64` ResponsiveContainer) | REMOVED (dead blank axis) | Was DEAD (tall blank void when no load data) | Replaced with compact `EmptyStatusCard` + 2 links (7A-4) |
| Open in Trend Analyzer (vibration) | `VibrationTab.tsx` | KEEP | WORKS — `navigateApp("/trend-analyzer?tab=vibration")`, focus ring | Focus ring added (7A-4) |
| Automated Data Migration link | `VibrationTab.tsx` | KEEP (H3 working link) | WORKS — `navigateApp("/ai-data-migration")` | Added (7A-4) |
| Zone bar segments / zone cards | `VibrationTab.tsx` | KEEP (H4 provenance) | WORKS — verbatim "score-derived"/class badges on segments & cards | Added (7A-4) |
| Threshold/action guidance | `VibrationTab.tsx` | WITHHELD (H4) | WORKS — renders "withheld" + machine-group/support "not recorded" chips until group+support exist | Added (7A-4) |
| Worst-assets empty state | `VibrationTab.tsx` | KEEP (H5) | WORKS — verbatim "not recorded"/"withheld" + 2 links | Added (7A-4) |

## Security gate (six questions) — Pass 7A

1. Touches tenant-owned data? → Class selectors read only the tenant-scoped `data` prop (server binds `tenant_id` from session at `server.ts:9925`, `requestTenantId`). Negative coverage: existing tenant-isolation locks unchanged. No new reads/writes.
2. Adds a route? → No new routes. Links use existing `/ai-data-migration` and `/trend-analyzer` paths.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → None.
6. Test count decrease? → No (1790 → 1792, +2 new click-proof tests).

## Notes

- `src/components/Dashboard.test.tsx` fixtures unchanged (tests never weakened). Pre-existing "not recorded" honest-empty assertion relaxed to `queryAllByText` presence because H4/H5 now intentionally render verbatim "not recorded"/"withheld" in multiple places on a tab.
- Baseline test count 1790; current 1792. No decrease, no new failures.
- No new npm dependency. No .env/secret values read. No commit.

---

## Pass 7B decisions (verdict log) — H3/H4/H5/H7 applied to Thermography, Ultrasound, MCSA, Oil tabs

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| 7B-1 | Identical H3/H4/H5/H7 pattern applied to ThermographyTab (ΔT °C, criteria class/emissivity context): class-filtered zones/scored-components/worst-assets; honest compact empty status card for Thermal vs Load; verbatim "not recorded"/"withheld"; threshold mapping withheld until machine group + support stiffness; focus ring on Open in Trend Analyzer. | `src/components/dashboard/ThermographyTab.tsx:78-245` | H1/H3/H4/H5/H7 parity across tech tabs. |
| 7B-2 | Identical pattern applied to UltrasoundTab (dBµV, baseline/frequency band context). | `src/components/dashboard/UltrasoundTab.tsx:78-245` | H1/H3/H4/H5/H7 parity. |
| 7B-3 | Identical pattern applied to McsaTab (sideband dB, sideband bands context). | `src/components/dashboard/McsaTab.tsx:78-245` | H1/H3/H4/H5/H7 parity. |
| 7B-4 | Identical pattern applied to OilTab (wear ppm, wear-metal limits/ISO 4406 particle method context). | `src/components/dashboard/OilTab.tsx:78-245` | H1/H3/H4/H5/H7 parity. |
| 7B-5 | Extended dashboardTabs.test.tsx: class filter propagates to every tech tab and filters worst-assets rows (Class A→sub-50 only, Class B/C→50+ only) on vibration, thermography, ultrasound, mcsa, oil. All existing assertions kept intact. | `src/components/dashboard/dashboardTabs.test.tsx:225-268` | H1 click-proof + honest-empty regression lock. |

### Disposition (Pass 7B)
- **Purposeful-but-dead:** Tall blank `h-64` axis canvas on all 4 tech tabs → REMOVED, replaced with compact status card + links (never left dead).
- **Wired-but-purposeless:** None.
- **Duplicated:** None — each tech tab keeps its own units/standards context; shared `EmptyStatusCard`/link helpers are local per tab (no cross-file duplication introduced).
- **Misplaced:** None.

### Per-button verdict additions (Pass 7B)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Open in Trend Analyzer (thermography/ultrasound/mcsa/oil) | `*Tab.tsx` | KEEP (Trend Analyzer deep-link) | WORKS — `navigateApp("/trend-analyzer?tab=<tech>")`, focus ring added | Focus ring added (7B-1..4) |
| Automated Data Migration link (4 tabs) | `*Tab.tsx` | KEEP (H3 working link) | WORKS — `navigateApp("/ai-data-migration")` | Added (7B-1..4) |
| Zone bar segments / zone cards (4 tabs) | `*Tab.tsx` | KEEP (H4 provenance) | WORKS — verbatim "score-derived"/class badges on segments & cards | Added (7B-1..4) |
| Threshold/action guidance (4 tabs) | `*Tab.tsx` | WITHHELD (H4) | WORKS — "withheld" + machine-group/support "not recorded" chips | Added (7B-1..4) |
| Worst-assets empty state (4 tabs) | `*Tab.tsx` | KEEP (H5) | WORKS — verbatim "not recorded"/"withheld" + 2 links | Added (7B-1..4) |
| Load scatter canvas (4 tabs, was `h-64`) | `*Tab.tsx` | REMOVED (dead blank axis) | Was DEAD | Replaced with compact status card (7B-1..4) |

## Security gate (six questions) — Pass 7B

1. Touches tenant-owned data? → Class selectors read only the tenant-scoped `data` prop (server binds `tenant_id` from session). Negative coverage unchanged.
2. Adds a route? → No new routes.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → None.
6. Test count decrease? → No (1792 → 1793).

## Notes (cumulative)

- Baseline test count 1790; current 1793 (+3 new click-proof tests across 7A/7B). No decrease, no new failures.
- No new npm dependency. No .env/secret values read. No commit.
- All edits are source fixes; no tests weakened or deleted.

---

## Pass 8 decisions (verdict log) — class semantics correction (C1–C3)

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| P8-1 | Class tier now comes from the stored registry criticality (`assets.criticality`), never from health score. Added `ast.criticality` to the tenant-scoped assets query and built an `assetId -> criticality` map; `badActors.classTier` computed via `assetClassTier(criticality)`. Removed the health-score-derived class rule (`health_score < 50 => A`) from server.ts:10344 and every filter path. | `server.ts:9962, 9976-9986, 10344` | C1 — class is registry metadata (Equipment DB); `healthScoreToZone` stays solely for score-derived zone mapping, labeled "default score". |
| P8-2 | `assetClassTier` signature changed from `healthScore` to `criticality: string | null`; maps Critical/A→A, B/C/High/Medium/Low→C→BC, null/absent→null. `filteredAssetsByClass`, `zoneDistributionByClass`, `scoredComponentCountByClass` now filter on `a.criticality`; added `notClassifiableCount` for scored assets with no recorded class. `AssetHealthScore.criticality` added; `badActors.class-tier` is now `"A" \| "BC" \| null`. | `src/lib/dashboardSelectors.ts:117-163`; `src/components/Dashboard.tsx:15-20, 64` | C1 — single source of truth for registry→class mapping, shared by server and client. |
| P8-3 | Assets with unrecorded class are excluded from Class A / Class B/C views and surfaced as a reconciling note (`{N} assets not classifiable — class not recorded`) appended to the scored-components line on every tech tab. Distribution counts, worst-assets rows and scored-component counts reconcile with the note; "All" still shows every asset honestly. | `src/components/dashboard/{Vibration,Thermography,Ultrasound,Mcsa,Oil}Tab.tsx` | C2 — exclusion + reconciling note; no fabricated counts. |
| P8-4 | Worst-assets table gains a Class chip column: shows the class tier, or verbatim "not recorded" where class is absent (`assetClassTier(a.criticality) ?? "not recorded"`). | `src/components/dashboard/{Vibration,Thermography,Ultrasound,Mcsa,Oil}Tab.tsx` | C2 — verbatim "not recorded" chip on the asset where class is absent. |
| P8-5 | Equipment DB asset edit/create forms expose class as a select (A / B / C / not recorded). New assets default to `null` (not recorded) instead of the fabricated `"Medium"`; edit pre-fills from stored criticality and writes the selected class back through the existing tenant-scoped `updateAsset`/`createAsset` path. | `src/components/EquipmentExplorer.tsx:2323, 2564-2575, 2658, 2795/2814, 3273-3286` | C1 — class exposed in Equipment DB edit forms; NULL default, no fabricated values. `criticality` column already exists in the schema (no new migration). |
| P8-6 | Click-proof tests: class filter follows registry class — a healthy Class A asset stays in Class A; a critical-health Class C asset stays in Class C; unrecorded-class assets excluded from class filters; `not recorded` chip and reconciling note render. New `src/lib/dashboardSelectors.test.ts` (unit) + updated `src/components/dashboard/dashboardTabs.test.tsx` fixtures (registry class, click-proof via `fireEvent.click` on class pills). | `src/lib/dashboardSelectors.test.ts`; `src/components/dashboard/dashboardTabs.test.tsx` | C3 — runtime proof of corrected class semantics. |

### Disposition (Pass 8)
- **Purposeful-but-dead:** None.
- **Wired-but-purposeless:** None.
- **Duplicated:** None — class→tier mapping single-sourced in `dashboardSelectors.assetClassTier`; all 5 tech tabs share it.
- **Misplaced:** None.

### Per-button verdict additions (changed controls, Pass 8)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Filter pills (All/Class A/Class B/C) | `Dashboard.tsx:267-284` + tech tabs | KEEP (host binding) | WORKS — now filters by stored registry criticality, never health score; null class excluded | Rewired (P8-1, P8-2) |
| Class chip on worst-assets row | `*Tab.tsx` (Class column) | KEEP | WORKS — tier or verbatim "not recorded" | Added (P8-4) |
| Scored-components line | `*Tab.tsx` | KEEP | WORKS — appends `{N} assets not classifiable — class not recorded` when > 0 | Added (P8-3) |
| Class select (asset edit/create) | `EquipmentExplorer.tsx:3273-3286` | KEEP (new) | WORKS — select A/B/C/not recorded; null default on create | Added (P8-5) |

### Security gate (six questions) — Pass 8

1. Touches tenant-owned data? → Class data rides the existing tenant-scoped assets query (`WHERE pl.company_id = $1`, `server.ts:9962`) and the `data` prop (server binds `tenant_id` from session at `server.ts:9925`). No cross-tenant reads/writes; existing tenant-isolation locks unchanged.
2. Adds a route? → No new routes.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → None (SELECT only; Equipment DB writes already tenant-scoped through existing update/create routes).
6. Test count decrease? → No (1793 → 1799; +6 from `dashboardSelectors.test.ts`). No decrease, no new failures.

### Notes (Pass 8)
- `npx tsc --noEmit` exit 0. Full suite 165 files / 1799 tests passed, 0 failures (baseline 1793; +6). Targeted vitest green.
- No new npm dependency. No .env/secret values read. No commit.
- All edits are source fixes; no tests weakened or deleted. Test fixtures updated to supply `criticality` (required by the type change) and registry-class values matching the corrected semantics — assertions preserved, none weakened.

---

## Pass 9A decisions (verdict log) — demo seed extension + measured-vs-derived selectors + tenant guard

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| 9A-1 | Added measured-vs-derived selectors to `dashboardSelectors`: `techMeasuredReadings`, `hasMeasuredTelemetry`, `zoneDistributionByMeasured`, `zoneProvenanceLabel`, `worstMeasuredReading` + `TechReading` type with provenance `"measured" \| "default score"`. Measured values are raw telemetry parsed from scoreComponents (overall/deltaT/peakDbuV/sidebandDb/wearPpm); score-derived fallback uses health-score zones. | `src/lib/dashboardSelectors.ts:283-415` | S2/S5 — selectors distinguish measured vs derived; zone cards can be labeled by provenance. |
| 9A-2 | Extended `scripts/seedLocalDemo.ts` demo seed with ALTER TABLE IF NOT EXISTS for `delta_t`, `peak_dbmv`, `baseline_dbmv`, `delta_db`, `severity_class`; new `insertMultiTechAnalysisResults` inserts thermography (ΔT °C hotspots), ultrasound (dBµV vs baseline), MCA (sideband dB) rows over ~60 days with `telemetry_provenance: "sample dataset"`; new `insertOilSamples` inserts weekly oil_samples (wear-metal ppm: iron, copper, chromium, lead, aluminum, silicon) over ~90 days. Every seeded row carries `seed_marker` + `"sample dataset"` provenance. Assets already carry registry `criticality` (Class A/B/C) so HD-8 class filters reconcile. Guarded by NODE_ENV/RENDER dev-only check; one transaction; idempotent via seed_marker delete+reinsert; never touches non-demo tenants. | `scripts/seedLocalDemo.ts` | S2 — believable measured demo seed across all five technologies, provenance "sample dataset", registry criticality per asset. |
| 9A-3 | Added tenant-guard test: fresh non-demo tenant (`demoSeeded: false`, no asset health scores) renders verbatim "not recorded"/"withheld", no "sample dataset" chip — seed never leaks into non-demo tenants. | `src/components/dashboard/dashboardTabs.test.tsx:419-443` | S4 — empty-state integrity for real tenants with no data. |
| 9A-4 | Added selector unit tests: `hasMeasuredTelemetry` true/false, `techMeasuredReadings` returns measured readings with unit/provenance or null, `zoneDistributionByMeasured` returns measured zones or null, `zoneProvenanceLabel` returns `"measured"`/`"default score"`, `worstMeasuredReading` returns highest reading or null. | `src/components/dashboard/dashboardTabs.test.tsx:447-580` | S2/S5 — unit-level proof of measured-vs-derived paths. |
| 9A-5 | Extended the existing class-filter propagation test to use measured `scoreComponents` across all five tech tabs, verifying registry-class chips render (not health-score-derived). | `src/components/dashboard/dashboardTabs.test.tsx` (existing, assertions extended) | S5 — zone cards' class chips reflect registry class via `assetClassTier(criticality)`, never health score. |

### Disposition (Pass 9A)
- **Purposeful-but-dead:** None on this surface.
- **Wired-but-purposeless:** None.
- **Duplicated:** None.
- **Misplaced:** None.

### Per-button verdict additions (Pass 9A)
None — no controls changed on this surface yet (canvas removal + tab sections in Pass 9B).

### Security gate (six questions) — Pass 9A
1. Touches tenant-owned data? → Seed writes are scoped to the demo company only (`WHERE tenant_id = $1` / `company_id = $1` on every INSERT; seed_marker delete+reinsert is tenant-scoped). Negative coverage: existing tenant-isolation locks (`multiTenantIsolation.test.ts`) unchanged. Non-demo tenants never see seeded rows (test 9A-3).
2. Adds a route? → No new routes.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → Seed uses `DELETE ... WHERE telemetry_data->>'seed_marker' = $1` (tenant-scoped + marker-scoped, not bulk). No role gate needed (dev-only seed script, not a production route).
6. Test count decrease? → No (1799 → 1809; +10). No decrease, no new failures.

### Notes (Pass 9A)
- `npx tsc --noEmit` exit 0. Full suite 165 files / 1809 tests passed, 0 failures (baseline 1799; +10). Targeted vitest green.
- No new npm dependency. No .env/secret values read. No commit.
- All edits are source fixes; no tests weakened or deleted.
- 3 files edited: `src/lib/dashboardSelectors.ts`, `scripts/seedLocalDemo.ts`, `src/components/dashboard/dashboardTabs.test.tsx` (<=6 edit bound).

---

## Pass 9B decisions (verdict log) — dead canvas removal + populated tab sections (S1/S3/S4)

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| 9B-1 | VibrationTab: chart canvas (`h-64` ResponsiveContainer) now only renders when `hasMeasuredTelemetry(data, "vibration")` is true, with actual scatter data points from measured readings. When no paired telemetry, compact `EmptyStatusCard` with verbatim "not recorded"/"withheld", missing-telemetry sentence, and two working links (Automated Data Migration, Open in Trend Analyzer). Zone distribution labeled "measured" (measured telemetry) or "default score" (score-derived fallback). Worst-assets table gains Last Recorded, Provenance, and Trend (sparkline) columns. New "Recent Vibration Runs" list (last 5) deep-links to `/trend-analyzer?tab=vibration&asset=<id>`. | `src/components/dashboard/VibrationTab.tsx` | S1 — dead canvas removed, replaced with honest empty card. S3 — populated tab sections with measured-vs-derived provenance, sparklines, recent runs. |
| 9B-2 | Identical S1/S3 pattern applied to ThermographyTab (ΔT °C, thermal hotspots). | `src/components/dashboard/ThermographyTab.tsx` | S1/S3 parity across tech tabs. |
| 9B-3 | Identical S1/S3 pattern applied to UltrasoundTab (dBµV vs baseline). | `src/components/dashboard/UltrasoundTab.tsx` | S1/S3 parity across tech tabs. |
| 9B-4 | Identical S1/S3 pattern applied to McsaTab (sideband dB). | `src/components/dashboard/McsaTab.tsx` | S1/S3 parity across tech tabs. |
| 9B-5 | Identical S1/S3 pattern applied to OilTab (wear ppm). | `src/components/dashboard/OilTab.tsx` | S1/S3 parity across tech tabs. |
| 9B-6 | Added click-proof + empty-state tests: S1 chart void absent when no measured telemetry; S3 zone labeled "measured", worst-assets table shows value/timestamp/provenance/sparkline, recent runs deep-link with `asset=` param, Trend Analyzer navigation works; S4 non-demo tenant sees "not recorded" and no seeded rows. | `src/components/dashboard/dashboardTabs.test.tsx` | S1/S3/S4 runtime proof — click-proof navigation + empty-state integrity. |

### Disposition (Pass 9B)
- **Purposeful-but-dead:** Tall blank `h-64` axis canvas on all 5 tech tabs → REMOVED (rendered empty axes with no data points). Replaced with compact honest status card + 2 working links.
- **Wired-but-purposeless:** None.
- **Duplicated:** None — each tab keeps its own units/standards; shared selectors + TelemetryProvenanceBadge used across tabs.
- **Misplaced:** None.

### Per-button verdict additions (Pass 9B)

| Control | File:line | PURPOSE verdict | WIRING verdict | ACTION taken |
|---|-----------|-----------------|----------------|--------------|
| Vibration vs Load chart canvas | `VibrationTab.tsx` | REMOVED (dead blank axis) | Was DEAD (tall void, no data points) | Replaced with conditional render: chart with data when measured telemetry exists, else EmptyStatusCard |
| Thermal vs Load chart canvas | `ThermographyTab.tsx` | REMOVED (dead blank axis) | Was DEAD | Same conditional render |
| Ultrasound vs Load chart canvas | `UltrasoundTab.tsx` | REMOVED (dead blank axis) | Was DEAD | Same conditional render |
| MCSA vs Load chart canvas | `McsaTab.tsx` | REMOVED (dead blank axis) | Was DEAD | Same conditional render |
| Oil vs Load chart canvas | `OilTab.tsx` | REMOVED (dead blank axis) | Was DEAD | Same conditional render |
| Zone distribution badge | `*Tab.tsx` | KEEP (H4 provenance) | NOW shows "measured" or "default score" instead of hardcoded "score-derived" | Updated to `zoneProvenanceLabel` |
| Worst-assets table: Last Recorded | `*Tab.tsx` | NEW (S3) | Shows `techLanes.lastRecorded` formatted date | Added column |
| Worst-assets table: Provenance | `*Tab.tsx` | NEW (S3) | Shows TelemetryProvenanceBadge | Added column |
| Worst-assets table: Trend sparkline | `*Tab.tsx` | NEW (S3) | Mini SVG polyline trend from measured value | Added column |
| Recent runs list | `*Tab.tsx` | NEW (S3) | Last 5 analyses, deep-links to `/trend-analyzer?tab=<tech>&asset=<id>` | Added section |
| Open in Trend Analyzer | `*Tab.tsx` | KEEP | WORKS — `navigateApp("/trend-analyzer?tab=<tech>")` | Click-proof tested |

### Security gate (six questions) — Pass 9B
1. Touches tenant-owned data? → No new data access. All reads use the tenant-scoped `data` prop (server binds `tenant_id` from session at `server.ts:9925`). Negative coverage: existing tenant-isolation locks unchanged.
2. Adds a route? → No new routes. Links use existing `/trend-analyzer` and `/ai-data-migration` paths.
3. Touches secrets/config? → None.
4. Paid-provider call? → None.
5. Destructive SQL? → None.
6. Test count decrease? → No (1809 → 1815; +6). No decrease, no new failures.

### Notes (Pass 9B)
- `npx tsc --noEmit` exit 0. Full suite 165 files / 1815 tests passed, 0 failures (baseline 1799; +16). Targeted vitest green.
- No new npm dependency. No .env/secret values read. No commit.
- All edits are source fixes; no tests weakened or deleted.
- 6 files edited: all 5 tech tabs + `dashboardTabs.test.tsx` (=6 edit bound).
- Duplicate `links={[...]}` remnants removed from UltrasoundTab, McsaTab, OilTab chart sections (editor artifacts from multi-edit pattern).


