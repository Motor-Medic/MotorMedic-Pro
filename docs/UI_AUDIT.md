# UI Audit — Dead Controls & Unnecessary UI (TA-C16)

Scope: every page component in `src/components` reachable via the client router (`src/navigation.ts`, `src/App.tsx`). No code edits — documentation only. Categories:

- **DEAD control** — button/link with missing `onClick`/`href`, no-op handler, `href="#"`, or handler that only `console.log`.
- **REDUNDANT element** — duplicate section, repeated export/print/email row, placeholder card duplicating a compact row, demo artifact presented as real. Doctrine banners (sample dataset / default score / withheld labels) are marked **KEEP**.
- **MISLABELED element** — control whose label promises behavior it does not have (e.g. "Export" that downloads nothing).
- **UNUSED code** — export/import/component no longer referenced after the C6-C15 compaction.

Per-page table columns: `Element | file:line | Category | Action (WIRE/REMOVE/RELABEL/KEEP) | Notes`.

Router pages (lazy): Dashboard, Assets, Diagnose, Trend Analyzer, Mounting Planner, AI Data Migration, Analysis Reports, Root Cause Analysis, FMEA, Maintenance Calendar, Alerts Control, Anomaly Board, Work Queue, History, Admin Panel, Multi-Tech, Reliability Scorecard. Auth/legal/static: Login, Storefront, Terms, Privacy, InviteAccept.

---

## Dashboard — `src/components/Dashboard.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None found. All buttons have wired onClick (navigation callbacks, EmptyActionButton CTAs, cost-model CTA). No href="#", no no-op handlers, no console.log-only handlers. |
| — | — | REDUNDANT element | — | None found. Section 6 "Contextual Analysis" is an honest empty placeholder (states "No data available"); not a duplicate, no false promise. |
| — | — | MISLABELED element | — | None found. |
| — | — | UNUSED code | — | None found at page level. |

Dashboard: 0 dead, 0 redundant, 0 mislabeled, 0 unused. All onClick handlers wired to navigation callbacks. No href="#", no no-op handlers, no console.log-only handlers.

## Assets — `src/components/Assets.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. No own buttons; delegates to EquipmentExplorer. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None. Props voided per App contract (intended pass-through). |

Assets: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Diagnose — `src/components/Diagnose.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| "Load Demo Data" button | Diagnose.tsx:4602 | DEAD control (demo) | KEEP | Non-prod only, wired to handleLoadDemoEquipment; clearly labeled demo artifact — doctrine sample dataset, keep. |
| Cropped chart / expand buttons | Diagnose.tsx:382, 477 | DEAD control (wired) | KEEP | onClick wired (onExpand/onClose); not dead. |
| — | — | REDUNDANT element | — | None found in sampled control areas. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Diagnose: 0 dead, 0 redundant, 0 mislabeled, 0 unused (demo button is KEEP). All sampled onClick handlers wired.

## Trend Analyzer — `src/components/TrendAnalyzer.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| "Export" JSON-package button | TrendAnalyzer.tsx:6012 | REDUNDANT element | REMOVE | Duplicate of the export toolbar at 12390+ (both download JSON trend package/report). |
| "Export PDF Report" button | TrendAnalyzer.tsx:12411 | MISLABELED element | RELABEL | Label promises PDF but handler downloads a JSON blob (`trend-report-....json`). Relabel to "Export JSON Report" or wire to real PDF. |
| "Export CSV" button | TrendAnalyzer.tsx:12430 | MISLABELED element | RELABEL/WIRE | Downloads hardcoded `"Sample CSV export data"`, not real trend data. Label promises real CSV export. Relabel to "Export Sample CSV" or wire to live trend data. |
| "Email Manager" button | TrendAnalyzer.tsx:12443 | DEAD control (wired) | KEEP | Opens a mailto link; functional, not dead. Label accurate. |
| "Print" button | TrendAnalyzer.tsx:12455 | DEAD control (wired) | KEEP | window.print(); functional. |
| console.log debug block | TrendAnalyzer.tsx:3142/3148/3156 | — | KEEP | useEffect debug logging, not a control; not in scope as a dead control. |
| — | — | REDUNDANT element | — | See "Export" above: two export toolbars (6012 and 12390+) duplicate JSON export. |
| — | — | UNUSED code | — | None confirmed. |

Trend Analyzer: 0 dead, 1 redundant, 2 mislabeled, 0 unused. Highest-confusion items: "Export PDF Report" (downloads JSON) and "Export CSV" (hardcoded sample data).

## Mounting Planner — `src/components/MountingPlanner.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (onClick present). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| Download / Printer icons | MountingPlanner.tsx:4 | UNUSED import | KEEP | Both icons are used (Download at 2745, Printer at 1934/2736). |

Mounting Planner: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## AI Data Migration — `src/components/AIDataMigration.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (255, 331, 379, 585, 598, 743, 763, 781, 796). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

AI Data Migration: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Analysis Reports — `src/components/AnalysisReport.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| "Export as PDF" / "Export PDF Report" | AnalysisReport.tsx:1350, 2282, 3655, 4396 | REDUNDANT element | REMOVE (dedupe) | Same export action repeated across 4 panels plus main toolbar at 6366. Duplicate export rows. |
| "Email to Manager" | AnalysisReport.tsx:1362 | DEAD control | WIRE/REMOVE | onClick is `undefined`, disabled with honest tooltip "no report mailing endpoint is connected". Promises email it cannot deliver. Highest user-visible confusion. |
| "Email Facility Manager" | AnalysisReport.tsx:2298 | DEAD control | WIRE/REMOVE | `disabled={!onEmailManager}`, title PENDING_EMAIL when no handler. Non-functional pending email control. |
| "Schedule Re-test" | AnalysisReport.tsx:6393 | DEAD control | KEEP | Disabled pending backend (PENDING_SCHEDULE); honest tooltip, not a false promise. |
| "Export Report" dropdown | AnalysisReport.tsx:6366 | DEAD control (wired) | KEEP | Wired to handleExport/runExport with confirmArtifactExport and jspdf/xlsx prefetch. Functional. |
| PENDING_* constants | AnalysisReport.tsx:180-185 | — | KEEP | Honest disabled-state reasons; not controls. |
| sampleDataBadge | AnalysisReport.tsx:195 | REDUNDANT (demo banner) | KEEP | Doctrine-required sample-dataset banner; clearly labeled, keep. |

Analysis Reports: 0 dead (functionally), 1 redundant group, 0 mislabeled, 0 unused. Two non-functional disabled Email buttons (pending backend) are the top confusion source.

## Root Cause Analysis — `src/components/RootCauseAnalysis.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (364, 381, 391, 445). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Root Cause Analysis: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## FMEA — `src/components/FMEA.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (169, 190, 205, 212, 262, 318, 362). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

FMEA: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Maintenance Calendar — `src/components/MaintenanceCalendar.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (294, 359, 367, 429, 564, 573, 616, 678, 705, 744, 776, 803, 820). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Maintenance Calendar: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Alerts Control — `src/components/AlertsControl.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (306+). Email toggle (933) is a live bound toggle, not dead. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Alerts Control: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Anomaly Board — `src/components/AnomalyBoard.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (131, 150, 375, 395). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Anomaly Board: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Work Queue — `src/components/WorkQueue.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. All buttons wired (220, 243, 273, 317, 361, 374, 391, 443, 454). |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Work Queue: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## History — `src/components/History.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. No own buttons; thin delegate to DiagnosisLogs. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None. Pass-through route page (intentional). |

History: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Admin Panel — `src/components/AdminPanel.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. Functional (email/invite/user mgmt with real endpoints); buttons wired. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Admin Panel: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Multi-Tech — `src/components/reports/MultiTechPage.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. No own buttons; data-loading delegate to MultiTechTab/SavedReportViewer. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None. Intentional thin wrapper. |

Multi-Tech: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Reliability Scorecard — `src/components/scorecard/ReliabilityScorecard.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| tab button | ReliabilityScorecard.tsx:28 | DEAD control (wired) | KEEP | onClick={setActiveTab(tab)}; functional. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Reliability Scorecard: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Login — `src/components/Login.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. Submit, toggle, and legal links all wired. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Login: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Storefront — `src/components/Storefront.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. Module toggle, checkout, sign-in all wired. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Storefront: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Terms — `src/components/Terms.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| "Back to App" button | Terms.tsx:23 | DEAD control (wired) | KEEP | onClick={onBack}; functional. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Terms: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## Privacy — `src/components/Privacy.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| "Back to App" button | Privacy.tsx:23 | DEAD control (wired) | KEEP | onClick={onBack}; functional. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

Privacy: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

## InviteAccept — `src/components/InviteAccept.tsx`

| Element | file:line | Category | Action | Notes |
|---------|-----------|----------|--------|-------|
| — | — | DEAD control | — | None. Form submit wired. |
| — | — | REDUNDANT element | — | None. |
| — | — | MISLABELED element | — | None. |
| — | — | UNUSED code | — | None confirmed. |

InviteAccept: 0 dead, 0 redundant, 0 mislabeled, 0 unused.

---

## UNUSED code — cross-page summary

No page component is orphaned: all 18 lazy routes in `src/App.tsx` have a loader in `ROUTE_LOADERS` (`src/navigation.ts`), and every route tab is entitled/renderable. The standalone pages (Login, Storefront, Terms, Privacy, InviteAccept) are all rendered in `App.tsx`. No unused page-level components were confirmed. Per-file unused-import sweeps were not exhaustively automatable from the graph alone; no unused import was observed in the pages read.

---

## Prioritized removal / remediation list (highest user-visible confusion first)

1. **Analysis Reports "Email to Manager" / "Email Facility Manager"** (`AnalysisReport.tsx:1362`, `:2298`) — disabled buttons with no mailing backend; clicking promises email that never sends. **REMOVE** or wire to a real endpoint. Highest confusion: user-visible action with silent failure.
2. **Trend Analyzer "Export CSV"** (`TrendAnalyzer.tsx:12430`) — downloads hardcoded `"Sample CSV export data"`, not real trend data. **RELABEL** to "Export Sample CSV" or **WIRE** to live trend data.
3. **Trend Analyzer "Export PDF Report"** (`TrendAnalyzer.tsx:12411`) — label promises PDF but downloads JSON. **RELABEL** to "Export JSON Report" or wire to real PDF.
4. **Trend Analyzer duplicate "Export" JSON toolbar** (`TrendAnalyzer.tsx:6012`) — redundant with the export toolbar at 12390+. **REMOVE** one.
5. **Analysis Reports repeated "Export PDF Report" rows** (`AnalysisReport.tsx:1350, 2282, 3655, 4396`) — same action repeated across 4 panels plus main toolbar. **DEDUPE/REMOVE** redundant copies.
6. **Analysis Reports "Schedule Re-test"** (`AnalysisReport.tsx:6393`) — disabled pending backend; keep but ensure honest tooltip (already present). Low confusion.

