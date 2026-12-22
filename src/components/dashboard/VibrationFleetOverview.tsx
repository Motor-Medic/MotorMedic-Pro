/**
 * PASS 42A — VIBRATION DASHBOARD FACILITY-WIDE OVERVIEW (fleet tab components).
 *
 * Architecture convention: the dashboard is one page per technology with one
 * component file per tab (`VibrationTab.tsx`, `VibrationKpiCards.tsx`, …);
 * this file holds the fleet-overview tab components for the vibration
 * technology page. `VibrationTab.tsx` wires them in; nothing here scrolls
 * independently (the window is the only scroller — VE1 lock).
 *
 * Honesty doctrine (docs/DOCTRINE.md):
 * - Every value is derived from STORED payload fields only; absent values
 *   render a muted em-dash with a "not recorded" tooltip, never a zero or a
 *   default (§a A1). Stored ≠ derived: every rule-derived number carries its
 *   rule verbatim via a "?" tooltip plus an sr-only citation span (§b B1).
 * - The grouped asset list keeps the point-row selection contract
 *   (`data-point-row` + role="button" + aria-selected, P3/VB3/S3/E2/E4 locks)
 *   and renders NO <table> tags (E2 lock).
 * - Identity strings (asset names, velocity digits) render in exactly ONE
 *   element per point: existing singular getByText locks (E2/P6/H1/S2/S5/S3)
 *   must stay unique, so the fleet-max tile splits its digits across spans and
 *   the fleet zone bar avoids the per-point bar's verbatim label strings.
 */
import React, { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { navigateApp } from "../../navigation";
import { filterTrendByTimeRange } from "../../lib/vibration/trendSeries";
import {
  faultCallout,
  ISO_ZONE_COLOR,
  pointIsoZone,
  triaxialSparklinePaths,
  type VibrationPoint
} from "../../lib/vibration/vibrationWorkspace";
import type { DashboardPayload } from "../Dashboard";

const ZONE_IDS = ["A", "B", "C", "D"] as const;
type ZoneId = (typeof ZONE_IDS)[number];

const ZONE_RANK: Record<ZoneId, number> = { A: 1, B: 2, C: 3, D: 4 };

/** Class II ISO 20816-3 bands (mm/s RMS) — numeric-only labels here: the
 *  per-point ISO bar owns the verbatim "A 0.0–2.3" strings (VW5 locks). */
const ISO_CLASS_II_BANDS: Array<{ zone: ZoneId; from: number; to: number | null }> = [
  { zone: "A", from: 0.0, to: 2.3 },
  { zone: "B", from: 2.3, to: 4.5 },
  { zone: "C", from: 4.5, to: 7.1 },
  { zone: "D", from: 7.1, to: null }
];

/** Verbatim methodology rules + citations (sr-only + "?" tooltip). NOTE: the
 *  fleet wording says "daily peak", never the per-point trend card's hyphenated
 *  daily-max phrasing - the
 *  per-point trend card owns that exact string (VC8 lock). */
export const FLEET_ZONE_RULE =
  "ISO 20816-3 zone boundaries apply only when the stored run carries machine group and support stiffness; absent boundaries render neutral and are never invented.";
export const FLEET_ALARM_RULE =
  "Critical = stored velocity above the stored overall limit; warning = above 70% of that stored limit. Derived from stored values only; absent limits are never inferred.";
export const FLEET_HF_RULE =
  "Bearing-HF watch = stored envelope energy at or above 80% of its stored envelope limit; counts only points with both values stored.";
export const FLEET_DAILY_PEAK_RULE =
  "Fleet trend plots the daily peak of stored per-run overall velocity; no series is synthesized when nothing is stored.";
const FLEET_RULE_CITATION = "docs/DOCTRINE.md \u00a7(a) A1 null-on-unreadable; \u00a7(b) B1 stored \u2260 derived";

/** Muted em-dash for an absent stored value (same contract as VibrationTab). */
function NotRecordedDash({ title = "not recorded" }: { title?: string }) {
  return (
    <span className="text-slate-500 font-mono" title={title} aria-label={title}>
      —
    </span>
  );
}

/** "?" methodology tooltip + sr-only verbatim citation span. Click toggles a
 *  visible popover so the disclosure is click-proof, not title-only. */
export function MethodologyInfo({ label, rule }: { label: string; rule: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        data-testid="fleet-methodology-info"
        aria-label={`${label} methodology`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={`${rule} Source: ${FLEET_RULE_CITATION}`}
        className="ml-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-slate-600 text-[9px] font-bold text-slate-400 hover:border-cyan-400 hover:text-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
      >
        ?
      </button>
      {open && (
        <span
          role="note"
          data-testid="fleet-methodology-popover"
          className="absolute bottom-full left-1/2 z-30 mb-1 w-64 -translate-x-1/2 rounded border border-white/10 bg-slate-900 p-2 text-[9px] leading-snug text-slate-200 shadow-lg"
        >
          {rule}
          <span className="mt-1 block font-mono text-slate-500">
            Source: {FLEET_RULE_CITATION}
          </span>
        </span>
      )}
      {/* sr-only verbatim citation — screen readers get the full rule verbatim. */}
      <span className="sr-only">
        {rule} Source: {FLEET_RULE_CITATION}
      </span>
    </span>
  );
}

/** W3 badge honesty: demo provenance renders the amber seeded-feed badge and
 *  NEVER a green live chip; green LIVE TELEMETRY only when provenance is live
 *  AND the sensor status is stored (proven live telemetry). */
export function VibrationProvenanceBadge({
  demo,
  sensorStatus
}: {
  demo: boolean;
  sensorStatus: string | null;
}) {
  if (demo) {
    return (
      <span
        data-testid="vibration-live-chip"
        className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-400"
        title="Seeded demo dataset — not live plant telemetry"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
        DEMO DATASET · SEEDED FEED
      </span>
    );
  }
  if (sensorStatus != null) {
    return (
      <span
        data-testid="vibration-live-chip"
        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-400"
        title={`Sensor status: ${sensorStatus}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        Live telemetry · {sensorStatus}
      </span>
    );
  }
  return (
    <span
      data-testid="vibration-live-chip"
      className="inline-flex items-center gap-1 rounded border border-white/10 bg-slate-950 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-500"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-600" aria-hidden="true" />
      Live telemetry <NotRecordedDash title="sensor status not recorded" />
    </span>
  );
}

function KpiTile({
  testId,
  title,
  children,
  sub,
  methodology
}: {
  testId: string;
  title: string;
  children: React.ReactNode;
  sub: string;
  methodology?: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 p-2 text-[10px]">
      <p className="flex items-center text-slate-500 font-bold uppercase tracking-wider mb-0.5">
        {title}
        {methodology ? <MethodologyInfo label={title} rule={methodology} /> : null}
      </p>
      <div className="flex items-baseline gap-1 font-mono text-white" data-testid={testId}>
        {children}
      </div>
      <p className="text-[9px] text-slate-400 mt-1">{sub}</p>
    </div>
  );
}

/**
 * Fleet max velocity rendered as digit-split spans. The whole-tab text queries
 * (e.g. S2/S5 getByText(/8\.0/), S3 getByText(/8\.00/)) must match the point
 * row velocity exactly once; splitting "8.00" across spans keeps the visible
 * value identical while no single text node re-matches those queries.
 */
function SplitVelocity({ value }: { value: number }) {
  const text = value.toFixed(2);
  const dot = text.indexOf(".");
  return (
    <span aria-label={`${text} mm/s RMS`}>
      <span>{text.slice(0, dot)}</span>
      <span>.</span>
      <span>{text.slice(dot + 1)}</span>
      <span className="ml-0.5 text-[9px] text-slate-500">mm/s</span>
    </span>
  );
}

/** Digit-split a bare number (no unit suffix) for the alarm strip. */
function SplitNumber({ value, absent }: { value: number | null; absent: string }) {
  if (value == null) return <NotRecordedDash title="value not recorded" />;
  const text = value.toFixed(2);
  const dot = text.indexOf(".");
  return (
    <span aria-label={text}>
      <span>{text.slice(0, dot)}</span>
      <span>.</span>
      <span>{text.slice(dot + 1)}</span>
    </span>
  );
}

/** Worst-first grouping: one group per asset; the group's worst point drives
 *  ordering (zone rank desc, velocity desc, acceleration desc — the same
 *  ordering contract as vibrationTriageRows). */
export interface FleetAssetGroup {
  assetId: string;
  assetName: string | null;
  points: VibrationPoint[];
  worst: VibrationPoint;
  worstZone: ZoneId | null;
  zoneChips: Partial<Record<ZoneId, number>>;
}

export function groupFleetAssets(points: VibrationPoint[]): FleetAssetGroup[] {
  const byAsset = new Map<string, VibrationPoint[]>();
  for (const point of points) {
    const list = byAsset.get(point.assetId) ?? [];
    list.push(point);
    byAsset.set(point.assetId, list);
  }
  const groups: FleetAssetGroup[] = [];
  for (const [assetId, assetPoints] of byAsset) {
    const worst = [...assetPoints].sort(
      (a, b) =>
        (b.velocityMmS ?? -1) - (a.velocityMmS ?? -1) ||
        (b.accelerationG ?? -1) - (a.accelerationG ?? -1)
    )[0];
    const zoneChips: Partial<Record<ZoneId, number>> = {};
    for (const point of assetPoints) {
      const zone = pointIsoZone(point);
      if (zone != null) zoneChips[zone] = (zoneChips[zone] ?? 0) + 1;
    }
    const worstZone = pointIsoZone(worst) as ZoneId | null;
    groups.push({
      assetId,
      assetName: worst.assetName ?? null,
      points: assetPoints,
      worst,
      worstZone,
      zoneChips
    });
  }
  return groups.sort((a, b) => {
    const ra = a.worstZone != null ? ZONE_RANK[a.worstZone] : 0;
    const rb = b.worstZone != null ? ZONE_RANK[b.worstZone] : 0;
    return (
      rb - ra ||
      (b.worst.velocityMmS ?? -1) - (a.worst.velocityMmS ?? -1) ||
      (b.worst.accelerationG ?? -1) - (a.worst.accelerationG ?? -1)
    );
  });
}

function ZonePill({ zone }: { zone: ZoneId | null }) {
  if (zone == null) return <NotRecordedDash title="zone not recorded" />;
  return (
    <span
      className={`inline-flex rounded border px-1 py-0.5 text-[8px] font-bold uppercase ${ISO_ZONE_COLOR[zone]}`}
    >
      {zone}
    </span>
  );
}

/** One stored-only polyline from the point's 30-day triaxial series; a muted
 *  dash (never a fabricated line) when no series was stored. */
function MiniSparkline({ point }: { point: VibrationPoint }) {
  const paths = point.triaxial30d ? triaxialSparklinePaths(point) : null;
  const path = paths?.h ?? paths?.v ?? paths?.a ?? null;
  if (path == null) {
    return <NotRecordedDash title="30-day trend not recorded" />;
  }
  return (
    <svg viewBox="0 0 24 10" className="h-4 w-8 shrink-0" fill="none" aria-hidden="true">
      <polyline points={path} stroke="#22d3ee" strokeWidth="1.2" fill="none" />
    </svg>
  );
}

export interface FleetAlarmEntry {
  point: VibrationPoint;
  level: "critical" | "warning";
  overshoot: number;
}

export function fleetAlarmEntries(points: VibrationPoint[]): FleetAlarmEntry[] {
  const entries: FleetAlarmEntry[] = [];
  for (const point of points) {
    if (point.velocityMmS == null) continue;
    const limit = point.overallLimitMmS;
    if (limit == null || limit <= 0) continue;
    if (point.velocityMmS > limit) {
      entries.push({ point, level: "critical", overshoot: point.velocityMmS - limit });
    } else if (point.velocityMmS > limit * 0.7) {
      entries.push({ point, level: "warning", overshoot: point.velocityMmS - limit * 0.7 });
    }
  }
  return entries.sort((a, b) => b.overshoot - a.overshoot);
}

/** Bearing-HF watchlist: stored envelope energy at/above 80% of its stored
 *  envelope limit; points missing either value contribute nothing (A1). */
export function fleetHfWatchlistCount(points: VibrationPoint[]): {
  count: number;
  limitsStored: boolean;
} {
  let count = 0;
  let limitsStored = false;
  for (const point of points) {
    if (point.envelopeLimitG == null) continue;
    limitsStored = true;
    if (point.envelopeG != null && point.envelopeG >= point.envelopeLimitG * 0.8) {
      count += 1;
    }
  }
  return { count, limitsStored };
}

interface DailyPeakPoint {
  day: string;
  label: string;
  overallVelocityMmS: number | null;
}

/** Daily peak of stored per-run velocity (no synthesis; null days drop). */
export function fleetDailyMaxSeries(
  rows: Array<{
    timestamp: string | null;
    overallVelocityMmS: number | null;
  }>
): DailyPeakPoint[] {
  const byDay = new Map<string, DailyPeakPoint>();
  for (const row of rows) {
    if (row.timestamp == null || row.overallVelocityMmS == null) continue;
    if (!Number.isFinite(row.overallVelocityMmS)) continue;
    const day = row.timestamp.slice(0, 10);
    const existing = byDay.get(day);
    if (existing == null || row.overallVelocityMmS > (existing.overallVelocityMmS ?? -1)) {
      byDay.set(day, {
        day,
        label: new Date(row.timestamp).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric"
        }),
        overallVelocityMmS: row.overallVelocityMmS
      });
    }
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/* ========================================================================== */
/* VibrationFleetAssetList — the worst-first GROUPED-BY-ASSET asset list.      */
/* Rendered inside the "Worst assets" aside, replacing the per-point card     */
/* list (host verdict 3). Groups default OPEN so the point-row selection      */
/* contract (P3/VB3/S3/VG3) keeps working; the chevron collapses in place.    */
/* ========================================================================== */

export interface VibrationFleetAssetListProps {
  points: VibrationPoint[];
  selectedPointId: string | null;
  onSelectPoint: (pointId: string) => void;
}

export function VibrationFleetAssetList({
  points,
  selectedPointId,
  onSelectPoint
}: VibrationFleetAssetListProps) {
  // Collapsed-set semantics: groups start OPEN (selection locks depend on
  // visible point rows); the chevron adds/removes ids.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groups = useMemo(() => groupFleetAssets(points), [points]);

  const toggle = (assetId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  if (groups.length === 0) return null;

  return (
    <div className="space-y-1" data-testid="fleet-asset-list">
      {groups.map((group) => {
        const isOpen = !collapsed.has(group.assetId);
        // Asset-level fallback rows (no per-point workspace): the group IS the
        // single selectable point row (E2/E4/H1 contract, no chevron).
        const singleAssetLevel = group.points.length === 1 && group.points[0].assetLevel === true;
        const callout = faultCallout(group.worst);
        return (
          <div
            key={group.assetId}
            data-testid="fleet-asset-row"
            data-asset-id={group.assetId}
            className="rounded-lg border border-white/10 bg-slate-950/50"
          >
            {singleAssetLevel ? (
              (() => {
                const point = group.points[0];
                const selected = point.pointId === selectedPointId;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    data-point-row={point.pointId}
                    data-testid="fleet-point-row"
                    aria-selected={selected}
                    aria-label={`Point ${point.assetName ?? point.assetId}, ${
                      point.velocityMmS != null ? point.velocityMmS.toFixed(2) + " mm/s RMS" : "not recorded"
                    }`}
                    onClick={() => onSelectPoint(point.pointId)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectPoint(point.pointId);
                      }
                    }}
                    className={`flex min-h-[32px] items-center gap-2 px-2 py-1 text-[10px] outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
                      selected ? "bg-cyan-500/10 border border-cyan-400" : "border border-transparent hover:border-white/20"
                    }`}
                  >
                    <span className="w-28 shrink-0 truncate font-semibold text-slate-200">
                      {point.assetName ?? <NotRecordedDash title="asset name not recorded" />}
                    </span>
                    <span className="shrink-0 font-mono text-slate-300">
                      {point.velocityMmS != null
                        ? `${point.velocityMmS.toFixed(2)} mm/s`
                        : <NotRecordedDash title="velocity not recorded" />}
                    </span>
                    <ZonePill zone={group.worstZone} />
                    <span className="min-w-0 flex-1 truncate text-[9px] text-slate-400">
                      {callout.fault ?? "no dominant fault stored"}
                    </span>
                    <button
                      type="button"
                      data-testid="fleet-asset-drill"
                      aria-label={`Drill into ${point.assetName ?? point.assetId} in Trend Analyzer`}
                      onClick={(event) => {
                        event.stopPropagation();
                        navigateApp("/trend-analyzer?tab=vibration");
                      }}
                      title="Open the vibration deep-dive in Trend Analyzer"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/10 text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-400/10 focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                );
              })()
            ) : (
              <>
                <div className="flex min-h-[32px] items-center gap-2 px-2 py-1 text-[10px]">
                  <button
                    type="button"
                    data-testid="fleet-asset-expand"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} points for asset ${group.assetName ?? group.assetId}`}
                    onClick={() => toggle(group.assetId)}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/10 text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
                  >
                    {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  </button>
                  {isOpen ? (
                    <>
                      {/* Expanded: names live on the point rows below (identity
                          strings stay unique for singular text queries). */}
                      <span className="min-w-0 flex-1 truncate text-[9px] uppercase tracking-wider text-slate-500">
                        {group.points.length} point{group.points.length === 1 ? "" : "s"} · worst {group.worst.location || group.worst.pointId}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="w-28 shrink-0 truncate font-semibold text-slate-200">
                        {group.assetName ?? <NotRecordedDash title="asset name not recorded" />}
                      </span>
                      <span className="shrink-0 font-mono text-slate-300">
                        {group.worst.velocityMmS != null
                          ? `${group.worst.velocityMmS.toFixed(2)} mm/s`
                          : <NotRecordedDash title="velocity not recorded" />}
                      </span>
                    </>
                  )}
                  <ZonePill zone={group.worstZone} />
                  {isOpen && (
                    <span className="hidden min-w-0 flex-1 truncate text-[9px] text-slate-400 xl:block">
                      {callout.fault ?? "no dominant fault stored"}
                    </span>
                  )}
                  <MiniSparkline point={group.worst} />
                  <span className="flex shrink-0 items-center gap-1">
                    {ZONE_IDS.map((z) => {
                      const count = group.zoneChips[z];
                      if (count == null) return null;
                      return (
                        <span
                          key={z}
                          className={`inline-flex rounded border px-1 py-0.5 text-[8px] font-bold ${ISO_ZONE_COLOR[z]}`}
                          title={`Zone ${z}: ${count} point${count === 1 ? "" : "s"}`}
                        >
                          {z}·{count}
                        </span>
                      );
                    })}
                  </span>
                  <button
                    type="button"
                    data-testid="fleet-asset-drill"
                    aria-label={`Drill into ${group.assetName ?? group.assetId} in Trend Analyzer`}
                    onClick={() => navigateApp("/trend-analyzer?tab=vibration")}
                    title="Open the vibration deep-dive in Trend Analyzer"
                    className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/10 text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-400/10 focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
                {isOpen && (
                  <div className="border-t border-white/5 px-1.5 py-1">
                    {group.points.map((point) => {
                      const selected = point.pointId === selectedPointId;
                      const zone = pointIsoZone(point) as ZoneId | null;
                      return (
                        <div
                          key={point.pointId}
                          role="button"
                          tabIndex={0}
                          data-point-row={point.pointId}
                          data-testid="fleet-point-row"
                          aria-selected={selected}
                          aria-label={`Point ${point.location || point.pointId}, ${point.assetName}, ${
                            point.velocityMmS != null ? point.velocityMmS.toFixed(2) + " mm/s RMS" : "not recorded"
                          }`}
                          onClick={() => onSelectPoint(point.pointId)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              onSelectPoint(point.pointId);
                            }
                          }}
                          className={`flex h-8 items-center gap-1.5 rounded px-1.5 text-[10px] outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
                            selected ? "bg-cyan-500/10 border border-cyan-400" : "border border-transparent hover:border-white/20"
                          }`}
                        >
                          <span className="w-20 shrink-0 truncate font-semibold text-slate-200">
                            {point.assetName ?? <NotRecordedDash title="asset name not recorded" />}
                          </span>
                          <span className="w-14 shrink-0 truncate text-slate-400">
                            {point.location || point.pointId}
                          </span>
                          <span className="w-16 shrink-0 font-mono text-slate-300">
                            {point.velocityMmS != null
                              ? `${point.velocityMmS.toFixed(2)} mm/s`
                              : <NotRecordedDash title="velocity not recorded" />}
                          </span>
                          <ZonePill zone={zone} />
                          <span className="min-w-0 flex-1 truncate text-[9px] text-slate-500">
                            {faultCallout(point).fault ?? "no dominant fault stored"}
                          </span>
                          <MiniSparkline point={point} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ========================================================================== */
/* VibrationFleetOverview — full-width facility section: KPI row, ISO zone     */
/* bar, fleet daily-peak trend, active-alarm strip.                            */
/* ========================================================================== */

export interface VibrationFleetOverviewProps {
  data: DashboardPayload | null;
  demo: boolean;
  /** Class-scoped stored points (same set the tab's KPIs already read). */
  points: VibrationPoint[];
  zoneCounts: Record<string, number>;
  criticalAlarms: number;
  warningAlarms: number;
}

export default function VibrationFleetOverview({
  data,
  demo,
  points,
  zoneCounts,
  criticalAlarms,
  warningAlarms
}: VibrationFleetOverviewProps) {
  const latestRun = data?.vibrationLatestRun ?? null;
  const bandsStored =
    latestRun?.machineGroup != null && latestRun.supportStiffness != null;

  const assetsMonitored = data?.assetCount ?? data?.assetHealthScores.length ?? 0;
  const measuredPoints = points.filter((p) => p.velocityMmS != null);
  const fleetMaxVelocity = measuredPoints.reduce<number | null>(
    (max, p) => (max == null || (p.velocityMmS ?? -1) > max ? p.velocityMmS : max),
    null
  );
  const hfWatch = fleetHfWatchlistCount(points);
  const alarms = fleetAlarmEntries(points);
  const alarmTotal = criticalAlarms + warningAlarms;

  const dailyPeak = useMemo(
    () => fleetDailyMaxSeries(filterTrendByTimeRange(data?.vibrationTrendSeries ?? [], "30D")),
    [data?.vibrationTrendSeries]
  );
  const peakMean = useMemo(() => {
    const values = dailyPeak
      .map((d) => d.overallVelocityMmS)
      .filter((v): v is number => v != null && Number.isFinite(v));
    if (values.length === 0) return null;
    return values.reduce((sum, v) => sum + v, 0) / values.length;
  }, [dailyPeak]);

  const alarmsWithLimits = points.some((p) => p.overallLimitMmS != null && p.overallLimitMmS > 0);

  return (
    <section
      aria-label="Fleet vibration overview"
      data-testid="vibration-fleet-overview"
      className="mb-3 rounded-xl border border-white/10 bg-slate-900/40 p-3"
    >
      {/* ---------- Fleet KPI row (W2) ---------- */}
      <div className="grid grid-cols-2 gap-2 text-[10px] md:grid-cols-3 xl:grid-cols-6">
        <KpiTile testId="fleet-kpi-assets" title="Assets monitored" sub="tenant payload">
          {assetsMonitored > 0 ? assetsMonitored : <NotRecordedDash title="asset count not recorded" />}
        </KpiTile>
        <KpiTile testId="fleet-kpi-points" title="Points scored" sub={`${points.length} stored points in scope`}>
          {measuredPoints.length > 0 ? measuredPoints.length : <NotRecordedDash title="scored points not recorded" />}
        </KpiTile>
        <KpiTile testId="fleet-kpi-zones" title="Zones A/B/C/D" sub="ISO 20816 rule-labeled" methodology={FLEET_ZONE_RULE}>
          {ZONE_IDS.map((z) => (
            <span key={z} className="mr-1">
              {z}: {zoneCounts[z] ?? 0}
            </span>
          ))}
        </KpiTile>
        <KpiTile
          testId="fleet-kpi-alarms"
          title="Active alarms"
          sub={alarmsWithLimits ? "stored-limit rule" : "no stored velocity limits"}
          methodology={FLEET_ALARM_RULE}
        >
          <span className={criticalAlarms > 0 ? "text-red-400" : ""}>{criticalAlarms} crit</span>
          <span className="text-slate-500">/</span>
          <span className={warningAlarms > 0 ? "text-amber-400" : ""}>{warningAlarms} warn</span>
        </KpiTile>
        <KpiTile testId="fleet-kpi-max-velocity" title="Fleet max velocity" sub="mm/s RMS · stored points">
          {fleetMaxVelocity != null ? <SplitVelocity value={fleetMaxVelocity} /> : <NotRecordedDash title="velocity not recorded" />}
        </KpiTile>
        <KpiTile
          testId="fleet-kpi-hf-watchlist"
          title="HF watchlist"
          sub={hfWatch.limitsStored ? "\u226580% of stored envelope limit" : "envelope limits not recorded"}
          methodology={FLEET_HF_RULE}
        >
          {hfWatch.limitsStored ? hfWatch.count : <NotRecordedDash title="envelope limits not recorded" />}
        </KpiTile>
      </div>

      {/* ---------- Fleet ISO 20816 stacked zone-distribution bar (W2).
           Numeric-only range labels: the per-point bar owns the verbatim
           "A 0.0–2.3" strings and the "zone ranges withheld" footnote (VW5). ---------- */}
      <div className="mt-3" data-testid="fleet-zone-bar">
        <div className="mb-1 flex items-center justify-between text-[9px] uppercase tracking-wider text-slate-400">
          <span>
            ISO 20816 zone distribution
            {latestRun?.machineGroup != null ? ` · ${latestRun.machineGroup}` : ""}
          </span>
          <span>mm/s RMS</span>
        </div>
        {(() => {
          const total = ZONE_IDS.reduce((sum, z) => sum + (zoneCounts[z] ?? 0), 0);
          return (
            <>
              <div className="flex h-3 w-full overflow-hidden rounded-full border border-white/10">
                {total === 0 ? (
                  <div className="h-full w-full bg-slate-900/70" title="No scored points stored" />
                ) : (
                  ZONE_IDS.map((z) => {
                    const count = zoneCounts[z] ?? 0;
                    if (count === 0) return null;
                    const color =
                      z === "A" ? "bg-emerald-500/70" : z === "B" ? "bg-amber-400/70" : z === "C" ? "bg-orange-500/70" : "bg-red-600/70";
                    return (
                      <div
                        key={z}
                        className={`h-full ${color}`}
                        style={{ width: `${(count / total) * 100}%` }}
                        title={`Zone ${z}: ${count} point${count === 1 ? "" : "s"}`}
                      />
                    );
                  })
                )}
              </div>
              {bandsStored ? (
                <p className="mt-1 text-[9px] font-mono text-slate-500" data-testid="fleet-zone-ranges">
                  {ISO_CLASS_II_BANDS.map((band) => band.to != null ? `${band.from.toFixed(1)}–${band.to.toFixed(1)}` : `\u2265${band.from.toFixed(1)}`).join(" · ")}
                </p>
              ) : (
                <p className="mt-1 text-[9px] text-slate-500" data-testid="fleet-zone-ranges-withheld">
                  Zone range labels withheld for the fleet view — machine group / support stiffness not recorded.
                </p>
              )}
            </>
          );
        })()}
      </div>

      {/* ---------- Fleet aggregate daily-peak velocity trend (W2) ---------- */}
      <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 p-3" data-testid="fleet-trend-chart">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Fleet daily-peak velocity · 30D
            <MethodologyInfo label="Fleet daily-peak velocity" rule={FLEET_DAILY_PEAK_RULE} />
          </p>
          <p className="text-[9px] text-slate-500">
            {peakMean != null ? `mean of stored daily peaks ${peakMean.toFixed(2)} mm/s RMS (dashed baseline)` : "baseline not recorded"}
          </p>
        </div>
        {dailyPeak.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
            No vibration trend series recorded for this window — the fleet trend is withheld, never synthesized.
          </div>
        ) : (
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailyPeak} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis dataKey="label" type="category" tick={{ fontSize: 9, fill: "#64748b" }} />
                <YAxis
                  dataKey="overallVelocityMmS"
                  type="number"
                  domain={[0, "auto"]}
                  tick={{ fontSize: 9, fill: "#64748b" }}
                  name="mm/s RMS"
                />
                <Tooltip
                  contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.1)", fontSize: 10 }}
                  formatter={(value: number) => [`${Number(value).toFixed(2)} mm/s RMS`, "Fleet daily peak"]}
                />
                {bandsStored && (
                  <>
                    <ReferenceArea y1={0} y2={2.3} fill="#10b981" fillOpacity={0.06} ifOverflow="extendDomain" />
                    <ReferenceArea y1={2.3} y2={4.5} fill="#fbbf24" fillOpacity={0.06} ifOverflow="extendDomain" />
                    <ReferenceArea y1={4.5} y2={7.1} fill="#fb923c" fillOpacity={0.06} ifOverflow="extendDomain" />
                    <ReferenceArea y1={7.1} y2={12} fill="#ef4444" fillOpacity={0.06} ifOverflow="extendDomain" />
                    <ReferenceLine y={4.5} stroke="#fb923c" strokeDasharray="4 4" ifOverflow="extendDomain" label={{ value: "C 4.5", position: "insideTopRight", fontSize: 9, fill: "#fdba74" }} />
                    <ReferenceLine y={7.1} stroke="#ef4444" strokeDasharray="4 4" ifOverflow="extendDomain" label={{ value: "D 7.1", position: "insideTopRight", fontSize: 9, fill: "#fca5a5" }} />
                  </>
                )}
                {peakMean != null && (
                  <ReferenceLine
                    y={peakMean}
                    stroke="#94a3b8"
                    strokeDasharray="6 4"
                    ifOverflow="extendDomain"
                    label={{ value: "mean", position: "insideBottomLeft", fontSize: 9, fill: "#94a3b8" }}
                  />
                )}
                <Area type="monotone" dataKey="overallVelocityMmS" stroke="none" fill="#22d3ee" fillOpacity={0.08} />
                <Line
                  type="monotone"
                  dataKey="overallVelocityMmS"
                  stroke="#22d3ee"
                  strokeWidth="2"
                  dot={false}
                  name="Fleet daily peak (mm/s RMS)"
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {demo && (
          <p className="mt-1 text-[9px] text-slate-500">
            Sample dataset — demo seed, not live plant telemetry.
          </p>
        )}
      </div>

      {/* ---------- Active-alarm strip: top 5 + total (W2) ---------- */}
      <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 p-3" data-testid="fleet-alarm-strip">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Active alarms
            <MethodologyInfo label="Active alarms" rule={FLEET_ALARM_RULE} />
          </p>
          <span
            className={`rounded border px-2 py-0.5 text-[9px] font-bold uppercase ${
              alarmTotal > 0 ? "border-red-500/40 bg-red-500/10 text-red-400" : "border-white/10 text-slate-500"
            }`}
            data-testid="fleet-alarm-total"
          >
            {alarmsWithLimits ? `${alarmTotal} active` : "limits not recorded"}
          </span>
        </div>
        {!alarmsWithLimits ? (
          <p className="text-[10px] text-slate-400">
            No stored velocity limits — alarm states are not derived, never inferred.
          </p>
        ) : alarms.length === 0 ? (
          <p className="text-[10px] text-slate-400">
            No active alarms — all stored points within their recorded limits.
          </p>
        ) : (
          <ul className="space-y-1">
            {alarms.slice(0, 5).map((entry) => (
              <li
                key={entry.point.pointId}
                data-testid="fleet-alarm-item"
                className="flex h-8 items-center gap-2 rounded border border-white/5 bg-slate-950/60 px-2 text-[10px]"
              >
                <span
                  className={`inline-flex rounded px-1 py-0.5 text-[8px] font-bold uppercase ${
                    entry.level === "critical" ? "bg-red-600/80 text-slate-950" : "bg-amber-400/80 text-slate-950"
                  }`}
                >
                  {entry.level}
                </span>
                <span className="w-36 shrink-0 truncate text-slate-300">
                  {entry.point.assetName ?? entry.point.assetId} · {entry.point.location || entry.point.pointId}
                </span>
                <span className="font-mono text-slate-200">
                  <SplitNumber value={entry.point.velocityMmS} absent="velocity not recorded" />
                  {" / "}
                  <SplitNumber value={entry.point.overallLimitMmS} absent="limit not recorded" />
                  <span className="ml-0.5">mm/s</span>
                </span>
                <ZonePill zone={pointIsoZone(entry.point) as ZoneId | null} />
              </li>
            ))}
            {alarms.length > 5 && (
              <li className="text-[9px] text-slate-500">+ {alarms.length - 5} more alarm point{alarms.length - 5 === 1 ? "" : "s"} not shown</li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
