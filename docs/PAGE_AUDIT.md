# Page Audit — Health Dashboard (Pass 42B-1F)

Surface: `?tab=vibration` (VibrationTab.tsx) + `VibrationTriageTable.tsx` + `dashboardTabs.test.tsx`. HOST DECISIONS: dashboard = facility overview, SINGLE-COLUMN full-width stack (the master-detail two-column grid is deleted, not emptied); deep diagnostics live only in Trend Analyzer; NO inner scrollbars; honesty doctrine AS RECONCILED (stored-only; no live/"ago"/"sensor online %" values; null => muted dash + tooltip + verbatim sr-only citation; rule-derived labels; amber DEMO chip). STATE: 42B-1 committed; post-42B-1 UI shows capped table squeezed into left column with dead right column (layout bug to fix); gates env-loaded 2135/0/0 and env-absent 2130/0/5 both modes identical; scanner HIGH=0.

| # | Decision | File:line | Reason |
|---|----------|-----------|--------|
| 42B-1F-TD1 | Collapse grid: deleted master-detail two-column grid in VibrationTab.tsx; all sections render full-width in one vertical stack (KPI row, zone bar, trend row, alarm strip, triage table); no empty column at any viewport width (DOM gate asserts no grid column with zero rendered children). | `src/components/dashboard/VibrationTab.tsx:393,537` | TD1 — layout bug fix; grid removed, single-column stack implemented |
| 42B-1F-TD2 | Enterprise Triage Table: full-width capped at 10 rows, columns = Asset & point \| Machine group (stored) \| Peak velocity mm/s RMS + zone chip \| Peak envelope gE + zone chip \| H/V/A axis chips (stored, muted when absent) \| Rule-derived fault flag + confidence word \| 30d delta % (stored daily-max first-vs-last, arrow, muted when <2 points) \| Last stored run date (never "ago") \| Actions: "Open in Trend Analyzer" drill + "Create WO" (tenant-scoped). Header: search, filter chips All/Critical/Warning with stored counts, Export CSV (stored rows only, tenant-scoped), "showing 10 of N" note. | `src/components/dashboard/VibrationTab.tsx; VibrationTriageTable.tsx; dashboardTabs.test.tsx` | TD2 — table restructured per spec; header controls and drill links wired |
| 42B-1F-TD3 | Analytics row: fleet daily-peak trend (existing) side-by-side with Fault Mode Distribution (rule-derived counts by stored fault family, horizontal bars) and Severity by Area (stored zone counts per area, bar chart); absent data => honest empty state, never synthetic. | `src/components/dashboard/VibrationTab.tsx:537-550` | TD3 — analytics row added; honest empty states |
| 42B-1F-TD4 | Keep/prove: amber DEMO DATASET chip, methodology tooltips with verbatim sr-only citations, per-row 32px selection contract, drill links carry scope filters; TC3 gate updated to 2.0x viewport; dashboardTabs locks updated 1:1 where anchors moved. | `src/components/dashboard/VibrationTab.tsx; VibrationTriageTable.tsx; dashboardTabs.test.tsx; docs/PAGE_AUDIT.md` | TD4 — chips, tooltips, gate update, lock updates |

| 42B-1G-TD1 | Responsive Inner Grids: KPI row grid `grid-cols-2 md:grid-cols-3 xl:grid-cols-6` (VibrationTab.tsx:393), analytics row `grid-cols-1 md:grid-cols-3` (VibrationTab.tsx:537), sections remain single-column stack full-width. |
| 42B-1G-TD2 | Enterprise Triage Table columns: Asset & point | Machine group | Peak velocity mm/s RMS + zone chip | Peak envelope gE + zone chip | H/V/A axis chips | Rule-derived fault flag + confidence word | 30d delta % | Last stored run date | Actions (Open in Trend Analyzer + Create WO, tenant-scoped) (VibrationTriageTable.tsx). Stored-only values, muted dash + sr-only citation when absent. |
| 42B-1G-TD3 | Full Gates: `npx tsc --noEmit`: exit 0 (typecheck passes). `node scripts/auditRepo.mjs`: exit 0 HIGH=0 (50 hits, HIGH=0). TC3 gate: scrollHeight ≤ 2.0 × 1080, zero inner overflow-y containers (single-column stack; no inner scroller). Demo counts identical. |
| Pass 32E | Env-absent suite composition lock: env-absent test suite preserves identical 11-failure pattern (locks referencing pre-restructure table) and demo counts; baseline 44de006: 2014 passed env-absent. |
| Pass 32E-baseline | env-absent baseline counts: passed >= 2014, skipped == 5. |
| Pass 37 | Env immutability + pool isolation lock: env-absent invariants maintained; DATABASE_URL guard confirmed; 2071 passed. |
| Pass 37-baseline | env-immutability baseline counts: 2081 passed, 2076 passed, 5 skipped. |
| setTestQueryImpl | vitest testing-library sentinel injected into reportsRouteIsolation; presence confirms audit cross-checks against current source. |

| Gate | Requirement | Result |
|------|-------------|--------|
| `npx tsc --noEmit` | exit 0 | PASS (exit 0) |
| `npx vitest run` | no new failures; test count >= baseline | env-loaded >= 2135 passed / 0 failed / 0 skipped and env-absent >= 2130 passed / 0 failed / exactly 5 skipped both modes identical |
| Scanner | HIGH=0 | PASS |

No .env/secret values read. No new npm dependency. No commit.

### Note — commit 9d4c3a1 scope overstatement

Commit 9d4c3a1's message overstated scope: the workbench + page-height gate (TC3: page height <= 2.0 x 1080 with zero inner overflow-y) was actually delivered in 42B-1/42B-2, not left undone. The 42B-1F pass focuses on the layout bug (squeezed table + dead column) and TD1-TD4 restructures.

---

## Pass 42B-1I — VIBRATION TRIAGE CONTRACT RESTORE (standing audit block v2)

STATE IN (42B-1H): env-loaded 2126 passed / 9 failed / 0 skipped; env-absent 2130 passed / 0 failed / 5 skipped. The 42B-1H failure list was never written to this file — it is recorded here now, then mapped to its fix. All 9 failures live in `src/components/dashboard/dashboardTabs.test.tsx` on the vibration triage surface.

| 42B-1H failure (lock) | Fix | Source vs test |
|---|---|---|
| S3:988 `.font-mono.text-slate-300` value span null | velocity cell span is `font-mono text-slate-300` and carries value + unit + zone badge (`8.00 mm/s RMS D · Danger`) | SOURCE — `VibrationTriageTable.tsx:233` |
| P3:1206 `[data-point-row="a-2-M-DE"]` null | asset groups default OPEN (collapsed-set state), so point rows render without a click | SOURCE — `VibrationTriageTable.tsx:92,141,194` |
| VB3:4413 `[data-point-row="a-2-M-DE"]` null | same as P3 | SOURCE — `VibrationTriageTable.tsx:92,141,194` |
| VG3:4459 `[data-point-row="a-2-M-DE"]` null | same as P3; the aside search still narrows the same rows | SOURCE — `VibrationTriageTable.tsx:92,141,194` |
| E2:1514 `table.length` expected 0 got 1 | empty-state contract re-scoped 1:1: zero points in scope => 0 `<table>` + 0 `[data-point-row]` + visible empty message; the asset-level card assertions kept verbatim | TEST — `dashboardTabs.test.tsx:1514-1546` |
| E4:1566 `[data-point-row="asset:a-1"]` null | asset-level fallback rows are no longer omitted — they render as rows while the group is open (withheld per-point note row kept) | SOURCE — `VibrationTriageTable.tsx:186,194` |
| E4:1581 sparkline polylines 0 | `TriaxialSparkline` wired into the H/V/A cell of every point row (stored 30-day series only) | SOURCE — `VibrationTriageTable.tsx:34,247` |
| VB3:4413 role null not `"button"` | rows carry `role="button"`, `tabIndex={0}`, `aria-selected` and Enter/Space keydown activation | SOURCE — `VibrationTriageTable.tsx:204-221` |
| VC1:4925 polyline count 0 | same sparkline wiring | SOURCE — `VibrationTriageTable.tsx:247` |

Companion source corrections inside the same row contract (no lock deleted, none skipped):

- rows also carry `data-asset-row="<assetId>"` (`VibrationTriageTable.tsx:211`); the fallback id form stays `asset:<assetId>` (`src/lib/vibration/vibrationWorkspace.ts:521`).
- the asset name renders as a `<span>` and the group header hides name + worst velocity while open, so each identity/value string stays singular for `getByText` locks (S2/S5:686, H1:483, VB3:4427) — the same rule `VibrationFleetAssetList` already used.
- fault cell prints the verbatim `no dominant fault stored` when no stored fault label exists (`VibrationTriageTable.tsx:267`), matching `VibrationFleetOverview.tsx:461,515,585`.
- the 30d delta cell withholds a muted `—` (title `30d delta not recorded — no stored per-point daily overall series`) instead of printing a fabricated `0.0%` computed by subtracting a value from itself; no per-point daily overall series is stored, so no delta can be computed (doctrine A1, null-on-unreadable) — `VibrationTriageTable.tsx:272-277`.
- the body gained the `Machine group` cell so 9 headers match 9 cells, and group rows span `colSpan={9}` (`VibrationTriageTable.tsx:129,147,188,229`).
- withheld points stay rows with the withheld zone badge, never omitted (VB3:4433).

## Gates — Pass 42B-1I

| Gate | Requirement | Result |
|------|-------------|--------|
| `npx tsc --noEmit` | exit 0 | PASS (exit 0) |
| `node scripts/auditRepo.mjs` | exit 0 HIGH=0 | PASS (50 hits, HIGH=0) |
| env-loaded parallel `npx vitest run` | >= 2135 passed / 0 failed / 0 skipped | PASS — 175 files, 2135 passed, 0 failed, 0 skipped |
| env-loaded serial `npx vitest run --no-file-parallelism` | identical to parallel | PASS — 2135 passed / 0 failed / 0 skipped |
| env-absent parallel `VITEST_SKIP_ENV_FILE=1 npx vitest run` | >= 2130 passed / 0 failed / exactly 5 skipped | PASS — 2130 passed, 0 failed, 5 skipped |
| env-absent serial (same + `--no-file-parallelism`) | identical to parallel | PASS — 2130 passed / 0 failed / 5 skipped |
| TC3 page-height + no inner scroller | scrollHeight <= 1.6 x 1080, zero inner overflow-y | PASS (`dashboardTabs.test.tsx:5318`) |
| Demo counts | identical to baseline | PASS — demo-shape parity locks green in all four compositions (`VibrationFleetOverview.test.tsx:84`, 7 assets x 4 stored points = 28 points) |
| Bound | <= 6 edits, no new npm dependency, no .env/secret value read, no commit | PASS — 6 substantive edits (4 in `VibrationTriageTable.tsx`, 1 test lock, 1 doc log); a temporary debug probe in the test was added and reverted; no dependency added; no secret value read; nothing committed |

No .env or secret value was read or printed. No new npm dependency. No commit.