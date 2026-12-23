import React, { useEffect, useMemo, useState } from "react";
import { LineChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from "recharts";
import { navigateApp } from "../../navigation";
import { filterTrendByTimeRange, type TrendTimeRange } from "../../lib/vibration/trendSeries";
import {
  AssetFilter,
  assetClassTier,
  techContributions,
  totalZoneAssets,
  scoredComponentCountByClass,
  zoneDistributionByClass,
  notClassifiableCount,
  hasMeasuredTelemetry,
  techMeasuredReadings,
  zoneDistributionByMeasured,
  zoneProvenanceLabel,
  worstMeasuredReading
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";
import VibrationFleetOverview, { VibrationProvenanceBadge } from "./VibrationFleetOverview";
import VibrationTriageTable from "./VibrationTriageTable";
import {
  computeVibrationKpis,
  faultCallout,
  pointIsoZone,
  assetLevelPoints,
  vibrationTriageRows,
  type VibrationPoint,
  type VibrationPointRun,
  type VibrationWorkspace
} from "../../lib/vibration/vibrationWorkspace";
import { useQueryParam } from "../../lib/useQueryParam";
import { ISO_ZONE_COLOR } from "../../lib/vibration/vibrationWorkspace";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";
const TIME_RANGES: TrendTimeRange[] = ["7D", "30D", "90D", "1Y"];
const TREND_MAX_POINTS = 50;
const ZONE_IDS = ["A", "B", "C", "D"] as const;

interface DownsampledTrend {
  points: Array<{ runId: string; timestamp: string | null; overallVelocityMmS: number | null; envelopeEnergyG: number | null }>;
  downsampled: boolean;
}
function downsampleTrend(
  rows: Array<{ runId: string; timestamp: string | null; overallVelocityMmS: number | null; envelopeEnergyG: number | null }>,
  maxPoints: number
): DownsampledTrend {
  if (rows.length <= maxPoints) return { points: rows, downsampled: false };
  const buckets: Array<Array<typeof rows[number]>> = [];
  let current: Array<typeof rows[number]> = [];
  let currentDay: string | null = null;
  for (const row of rows) {
    const day = row.timestamp != null ? row.timestamp.slice(0, 10) : null;
    if (day != null && day !== currentDay) {
      if (current.length > 0) buckets.push(current);
      current = [];
      currentDay = day;
    }
    current.push(row);
  }
  if (current.length > 0) buckets.push(current);
  const points = buckets.map((bucket) => {
    const byVel = bucket.filter((r) => r.overallVelocityMmS != null);
    return byVel.length > 0
      ? byVel.reduce((best, r) => (r.overallVelocityMmS ?? 0) > (best.overallVelocityMmS ?? 0) ? r : best)
      : bucket[0];
  });
  return { points, downsampled: true };
}

type TrendPoint = NonNullable<DashboardPayload["vibrationTrendSeries"]>[number];
type LatestRun = NonNullable<DashboardPayload["vibrationLatestRun"]>;

interface VibrationTabProps {
  data: DashboardPayload | null;
  assetFilter: AssetFilter;
  onAssetFilterChange: (value: AssetFilter) => void;
  onNavigate: (tab: string) => void;
}

/** Muted em-dash rendered wherever a stored value is absent, with a
 *  title/aria tooltip of "not recorded". Never a bare "—" or "withheld" word. */
function NotRecordedDash({ title = "not recorded" }: { title?: string }) {
  return (
    <span className="text-slate-500 font-mono" title={title} aria-label={title}>
      —
    </span>
  );
}

/** Strip trim; return null when empty – used throughout UI to keep absent
 *  evidence honest (never zero or inferred). */
function cleanString(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function TrendAnalyzerLink() {
  return (
    <button
      type="button"
      onClick={() => navigateApp(`/trend-analyzer?tab=vibration`)}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer"
    >
      Open in Trend Analyzer
    </button>
  );
}

export default function VibrationTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: VibrationTabProps) {
  const demo = data?.demoSeeded ?? false;
  const latestRun = data?.vibrationLatestRun ?? null;

  const measuredReadings = techMeasuredReadings(data, "vibration");
  const hasMeasured = hasMeasuredTelemetry(data, "vibration");
  const zoneProv = zoneProvenanceLabel(data, "vibration");

  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  const [trendRange, setTrendRange] = useState<TrendTimeRange>("30D");
  const onSelectPoint = (point: VibrationPoint) => setSelectedPointId(point.pointId);

  const workspace = (data?.vibrationWorkspace ?? null) as
    | (VibrationWorkspace & { filterOptions?: Partial<Record<string, string[] | null>> | null })
    | null;
  const workspacePoints = workspace?.points ?? [];
  const assetLevelRows = useMemo(
    () =>
      (data?.assetHealthScores ?? []).map((asset) => {
        const match = String(asset.scoreComponents ?? "").match(/overall\s+([\d.]+)/);
        return {
          assetId: asset.assetId,
          assetName: asset.assetName,
          overallVelocityMmS: match ? Number(match[1]) : null
        };
      }),
    [data?.assetHealthScores]
  );
  const basePoints = useMemo(
    () => (workspacePoints.length > 0 ? workspacePoints : assetLevelPoints(assetLevelRows)),
    [workspacePoints, assetLevelRows]
  );
  const classScopedPoints = useMemo(() => {
    if (assetFilter === "All") return basePoints;
    const wanted = assetFilter === "Class A" ? "A" : "BC";
    const allowed = new Set(
      (data?.assetHealthScores ?? [])
        .filter((asset) => assetClassTier(asset.criticality) === wanted)
        .map((asset) => asset.assetId)
    );
    return basePoints.filter((point) => allowed.has(point.assetId));
  }, [basePoints, data?.assetHealthScores, assetFilter]);
  const defaultPointId = useMemo(() => {
    const ordered = [...classScopedPoints].sort(
      (a, b) =>
        (b.velocityMmS ?? -1) - (a.velocityMmS ?? -1) ||
        (b.accelerationG ?? -1) - (a.accelerationG ?? -1)
    );
    return ordered[0]?.pointId ?? null;
  }, [classScopedPoints]);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(defaultPointId);
  const urlZone = useQueryParam("vzf");
  const [zoneFilter, setZoneFilter] = useState<"A" | "B" | "C" | "D" | null>(
    (urlZone ?? "").match(/^[ABCD]$/) ? (urlZone as "A" | "B" | "C" | "D") : null
  );
  const zoneCounts = useMemo(
    () =>
      ["A", "B", "C", "D"].reduce<Record<string, number>>(
        (acc, z) => {
          acc[z] = classScopedPoints.filter((p) => pointIsoZone(p) === z).length;
          return acc;
        },
        {} as Record<string, number>
      ),
    [classScopedPoints]
  );
  const zoneCountsTotal = useMemo(
    () => Object.values(zoneCounts).reduce((a, b) => a + b, 0),
    [zoneCounts]
  );
  const focusedPoints = useMemo(() => {
    let pts = classScopedPoints;
    if (zoneFilter != null) {
      pts = pts.filter((point) => pointIsoZone(point) === zoneFilter);
    }
    return pts;
  }, [classScopedPoints, zoneFilter]);
  // Aside search state — declared before the list memo that reads it.
  const [assetSearch, setAssetSearch] = useState("");
  // Search narrows the grouped asset list (same haystack as the pre-42A cards);
  // non-matching groups unmount entirely (VG3 lock).
  const listPoints = useMemo(() => {
    const needle = assetSearch.trim().toLowerCase();
    if (needle === "") return focusedPoints;
    return focusedPoints.filter((point) =>
      `${point.assetName ?? ""} ${point.location ?? ""} ${point.pointId}`
        .toLowerCase()
        .includes(needle)
    );
  }, [focusedPoints, assetSearch]);

  // Pass 42B-1 (TC1): worst-first grouped point table capped at the top 10 point rows.
  // Search narrows the same capped set; the "+N more" drill carries the current scope
  // filters to the Trend Analyzer vibration deep-dive.
  const TABLE_CAP = 10;
  const cappedPoints = useMemo(() => listPoints.slice(0, TABLE_CAP), [listPoints]);
  const morePoints = useMemo(() => Math.max(0, listPoints.length - TABLE_CAP), [listPoints]);

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const selectedPointRunCtx = useMemo(() => {
    if (selectedPointId == null) return null;
    const point = classScopedPoints.find((p) => p.pointId === selectedPointId);
    if (point == null || point.runs.length === 0) return null;
    const run = selectedRunId
      ? point.runs.find((r) => r.runId === selectedRunId) ?? point.runs[0]
      : point.runs[0];
    return { point, run };
  }, [classScopedPoints, selectedPointId, selectedRunId]);
  const selectedPointCtxConfidence =
    selectedPointRunCtx?.point != null ? faultCallout(selectedPointRunCtx.point).confidence : null;
  const selectedRunCtx = selectedPointRunCtx;
  const allRuns = useMemo(() => {
    const collected: Array<{ point: VibrationPoint; run: VibrationPointRun }> = [];
    for (const point of workspacePoints) {
      for (const run of point.runs) collected.push({ point, run });
    }
    return collected.sort((a, b) => {
      const ta = a.run.timestamp ? Date.parse(a.run.timestamp) : NaN;
      const tb = b.run.timestamp ? Date.parse(b.run.timestamp) : NaN;
      return tb - ta;
    });
  }, [workspacePoints]);

  function MiniStat({
    title,
    value,
    unit,
    sub
  }: {
    title: string;
    value: string | React.ReactNode;
    unit?: string;
    sub: string;
  }) {
    return (
      <div className="rounded-lg border border-white/10 bg-slate-950/40 p-2 text-[10px]">
        <p className="text-slate-500 font-bold uppercase tracking-wider mb-0.5">{title}</p>
        <div className="flex items-baseline gap-1">
          {typeof value === "string" ? (
            <span className="font-mono text-white">{value}</span>
          ) : (
            value
          )}
          {unit != null && <span className="text-slate-500 font-mono text-[9px]">{unit}</span>}
        </div>
        <p className="text-[9px] text-slate-400 mt-1">{sub}</p>
      </div>
    );
  }


  const seriesAvg30d = useMemo(() => {
    const rows = filterTrendByTimeRange(data?.vibrationTrendSeries ?? [], "30D");
    const values = rows
      .map((row) => row.overallVelocityMmS)
      .filter((value): value is number => value != null && Number.isFinite(value));
    if (values.length === 0) return null;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }, [data?.vibrationTrendSeries]);

  /* ========================================================================= */
  /* TF1 helpers — Fault Mode Distribution + Severity by Area                 */
  /* ========================================================================= */

  /** Count distinct fault families from stored peak labels across class-scoped points.
   *  Returns a record mapping fault-family label -> count.
   *  Only counts when a point has a stored faultLabel or faultCategory; absent
   *  evidence yields null (honest empty state), never synthesized. */
  function faultFamilyCounts(
    points: NonNullable<NonNullable<DashboardPayload["vibrationWorkspace"]>["points"]>
  ): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const point of points) {
      const label = cleanString(point.faultLabel) ?? cleanString(point.faultCategory);
      if (label == null) continue;
      counts[label] = (counts[label] ?? 0) + 1;
    }
    return counts;
  }

  /** Honest empty-state em-dash for a chart title when no fault data is stored. */
  function NotRecordedChartTitle({ title }: { title: string }) {
    return (
      <span className="text-slate-500 font-mono" title={title}>
        —
      </span>
    );
  }

  /** Render horizontal fault-family bars with direct value labels + "?" tooltip.
   *  One bar per distinct stored fault family; bars are rule-derived counts from
   *  stored spectral peak labels; honest empty state when no families are stored. */
  function faultModeDistribution(data: DashboardPayload | null) {
    const points = (data?.vibrationWorkspace?.points ?? []) as VibrationPoint[];
    const counts = faultFamilyCounts(points);
    if (Object.keys(counts).length === 0) {
      return <NotRecordedChartTitle title="Fault Mode Distribution not recorded" />;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return (
      <div className="space-y-1">
        {sorted.map(([family, count], i) => (
          <div
            key={family}
            className="flex items-baseline gap-1.5 text-[9px]"
            title={`Fault family: ${family} · ${count} points`}
          >
            <span
              className={`flex-1 shrink-0 bg-slate-800/60 rounded-full h-2`}
              title={family}
            >
              &nbsp;
            </span>
            <span className="text-slate-300">{family}</span>
            <span className="font-mono text-white">{count}</span>
            <span
              className="ml-2 text-[9px] text-slate-400"
              title={`Rule-derived count from stored peak labels`}
            >
              ?
            </span>
          </div>
        ))}
      </div>
    );
  }

  /** Compute zone counts per area from stored triaxial data.
   *  Returns a record mapping area name -> {A: count, B: count, C: count, D: count}.
   *  Only uses stored machine class + velocity to classify zones; never invents a
   *  default class. Returns null when no points have machine class recorded. */
  function zoneCountsPerArea(
    points: NonNullable<NonNullable<DashboardPayload["vibrationWorkspace"]>["points"]>
  ): Record<string, Record<string, number>> | null {
    const byArea: Record<string, Record<string, number>> = {};
    for (const point of points) {
      if (point.machineClass == null) continue; // no zone without stored class
      const zone = pointIsoZone(point); // null when machineClass absent
      if (zone == null) continue;
      const area = point.assetName ?? point.assetId ?? "unknown";
      if (byArea[area] == null) byArea[area] = { A: 0, B: 0, C: 0, D: 0 };
      if (zone in byArea[area]) byArea[area][zone] += 1;
    }
    if (Object.keys(byArea).length === 0) return null;
    return byArea;
  }

  /** Render stacked/grouped bars of stored zone counts per area with a zone-color legend.
   *  Honest empty state only at zero rows (no stored machine class → muted dash + tooltip). */
  function severityByArea(data: DashboardPayload | null, zoneCounts: Record<string, number>) {
    const points = (data?.vibrationWorkspace?.points ?? []) as VibrationPoint[];
    const zc = zoneCountsPerArea(points);
    if (zc == null) {
      return <NotRecordedChartTitle title="Severity by Area not recorded" />;
    }
    const areas = Object.keys(zc).sort();
    // Build a compact legend once
    const zoneLabels: Record<string, string> = { A: "Good", B: "Acceptable", C: "Unsatisfactory", D: "Unacceptable" };
    return (
      <div className="space-y-1">
        {areas.map((area) => {
          const zoneDist = zc[area];
          const total = Object.values(zoneDist).reduce((a, b) => a + b, 0);
          return (
            <div key={area} className="flex items-baseline gap-1 text-[9px]">
              <span className="font-medium truncate w-full">{area}</span>
              <span className="text-slate-300">{total > 0 ? total : "—"}</span>
              <span className="ml-2">
                {ZONE_IDS.map((z) => {
                  const c = zoneDist[z] ?? 0;
                  if (c === 0) return null;
                  return (
                    <span
                      key={z}
                      className={`inline-flex rounded border px-1 py-0.5 text-[7px] font-bold ${ISO_ZONE_COLOR[z]}`}
                      title={`Zone ${z}: ${c} point${c === 1 ? "" : "s"} ${zoneLabels[z]}`}
                    >
                      {z}
                    </span>
                  );
                })}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  const crestFactor = selectedPointRunCtx?.point.crestFactor ?? null;
  const impactLabel =
    crestFactor == null
      ? null
      : crestFactor >= 4
        ? "impacting"
        : crestFactor >= 3
          ? "moderate"
          : "smooth";

  const activeAlarms = useMemo(() => {
    let critical = 0;
    let warning = 0;
    for (const point of classScopedPoints) {
      if (point.velocityMmS == null) continue;
      const limit = point.overallLimitMmS;
      if (limit == null || limit <= 0) continue;
      if (point.velocityMmS > limit) critical += 1;
      else if (point.velocityMmS > limit * 0.7) warning += 1;
    }
    return { critical, warning };
  }, [classScopedPoints]);

  function drillAllInTrendAnalyzer() {
    const params = new URLSearchParams({ tab: "vibration" });
    if (assetFilter !== "All") params.set("assetFilter", assetFilter);
    if (zoneFilter != null) params.set("vzf", zoneFilter);
    const s = assetSearch.trim();
    if (s) params.set("search", s);
    navigateApp(`/trend-analyzer?${params.toString()}`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* VG1: breadcrumb header — Plant > Area > Asset from stored fields only. */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/90 backdrop-blur px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <nav
          aria-label="Vibration breadcrumb"
          className="flex min-w-0 items-center gap-1.5 text-[11px]"
        >
          <span className="uppercase tracking-wider text-[10px] text-slate-500">Plant</span>
          <span className="truncate font-semibold text-slate-200">
            {data?.plantName ?? <NotRecordedDash title="plant not recorded" />}
          </span>
          <span className="text-slate-600">/</span>
          <span className="uppercase tracking-wider text-[10px] text-slate-500">Area</span>
          <span className="truncate font-semibold text-slate-200">
            {data?.area ?? <NotRecordedDash title="area not recorded" />}
          </span>
          <span className="text-slate-600">/</span>
          <span className="uppercase tracking-wider text-[10px] text-slate-500">Asset</span>
          <span className="truncate font-semibold text-cyan-300">
            {selectedPointRunCtx?.point.assetName ?? <NotRecordedDash title="asset not recorded" />}
          </span>
          <span
            className="ml-1 text-[9px] font-medium text-slate-500"
            title={
              demo
                ? "Postgres connected · sample dataset — demo seed, not live plant telemetry"
                : "Postgres connected · live tenant"
            }
          >
            {demo ? "sample dataset — demo seed" : "live tenant"}
          </span>
        </nav>
        <div className="flex items-center gap-2">
          {/* VG1 + W3: provenance badge — demo seeds render the amber seeded-feed
           *  badge (never green live); green live telemetry only when the sensor
           *  status is stored on a non-demo tenant; else muted dash. */}
          <VibrationProvenanceBadge
            demo={demo}
            sensorStatus={
              data?.vibrationRouteHealth?.sensorStatus ??
              selectedPointRunCtx?.point.sensor?.status ??
              null
            }
          />
          <label
            htmlFor="vibration-timeframe"
            className="text-[10px] uppercase tracking-wider text-slate-500"
          >
            Window
          </label>
          <select
            id="vibration-timeframe"
            aria-label="Trend time window"
            value={trendRange}
            onChange={(event) => setTrendRange(event.target.value as TrendTimeRange)}
            className="rounded border border-white/10 bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            {(["7D", "30D", "90D"] as TrendTimeRange[]).map((range) => (
              <option key={range} value={range}>
                {range}
              </option>
            ))}
          </select>
          {/* VG1: ops status chip derived from stored ISO zone counts (rule-labeled). */}
          <span
            data-testid="vibration-ops-chip"
            className="rounded border border-white/10 bg-slate-950 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-300"
            title="Rule-derived from stored ISO 20816 zone counts"
          >
            {zoneCountsTotal === 0
              ? "Not scored"
              : zoneCounts.D > 0
                ? `Critical · ${zoneCounts.D}`
                : zoneCounts.C > 0
                  ? `Watch · ${zoneCounts.C}`
                  : "Normal"}
          </span>
          {/* TF3: machine group + support stiffness from stored latest run */}
          {latestRun?.machineGroup != null ? (
            <span
              data-testid="vibration-machine-group"
              className="rounded border border-white/10 bg-slate-950 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-300"
              title={`Machine group: ${latestRun.machineGroup}${
                latestRun.supportStiffness != null ? ` · ${latestRun.supportStiffness}` : ""
              }`}
            >
              {latestRun.machineGroup}{latestRun.supportStiffness != null ? ` · ${latestRun.supportStiffness}` : ""}
            </span>
          ) : (
            <NotRecordedDash title="machine group not recorded" />
          )}
          {/* TF5: 30d delta from stored per-point daily series */}
          {(() => {
            const series = data?.vibrationTrendSeries ?? [];
            const values = series
              .map((row) => row.overallVelocityMmS)
              .filter((v): v is number => v != null && Number.isFinite(v));
            if (values.length < 2) {
              return (
                <span
                  className="text-slate-500 font-mono"
                  title="30d delta not recorded — insufficient stored history"
                >
                  —
                </span>
              );
            }
            const first = values[0];
            const last = values[values.length - 1];
            const percent = ((last - first) / first) * 100;
            const arrow = percent >= 0 ? "▲" : "▼";
            const colorClass = percent >= 0 ? "text-emerald-400" : "text-red-400";
            return (
              <span
                className={`text-[9px] font-mono ${colorClass}`}
                title={`30d delta: ${arrow} ${Math.abs(percent).toFixed(1)}% from first to last stored daily peak`}
              >
                {arrow} {Math.abs(percent).toFixed(1)}%
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => navigateApp(`/trend-analyzer?tab=vibration`)}
            className="inline-flex items-center gap-1.5 rounded border border-white/20 px-2 py-0.5 text-[9px] font-bold text-cyan-300 hover:border-white/30 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white"
            title="Open the full vibration Trend Analyzer"
          >
            Open in Trend Analyzer
          </button>
        </div>
      </header>

      {/* VG2: KPI band — four tiles, stored-only values, dense type scale. */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 px-4 py-2 text-[10px]">
        <MiniStat
          title="Overall velocity"
          value={
            selectedPointRunCtx?.point.velocityMmS != null ? (
              <span className="flex items-baseline gap-1.5">
                <span className="font-mono text-[20px] leading-none text-white">
                  {selectedPointRunCtx.point.velocityMmS.toFixed(2)}
                </span>
                {seriesAvg30d != null && seriesAvg30d > 0 && (
                  <span
                    className={`font-mono text-[10px] ${
                      selectedPointRunCtx.point.velocityMmS >= seriesAvg30d ? "text-amber-400" : "text-emerald-400"
                    }`}
                    title={`Δ vs stored 30-day mean ${seriesAvg30d.toFixed(2)} mm/s RMS`}
                  >
                    {selectedPointRunCtx.point.velocityMmS >= seriesAvg30d ? "▲" : "▼"}{" "}
                    {Math.abs(
                      ((selectedPointRunCtx.point.velocityMmS - seriesAvg30d) / seriesAvg30d) * 100
                    ).toFixed(1)}
                    %
                  </span>
                )}
              </span>
            ) : (
              <NotRecordedDash title="overall velocity not recorded" />
            )
          }
          unit="mm/s RMS"
          sub={selectedPointRunCtx?.point.velocityMmS != null ? "vs stored 30-day mean" : "not recorded"}
        />
        <MiniStat
          title="Envelope gE / Crest CF"
          value={
            selectedPointRunCtx?.point.envelopeG != null ? (
              <span className="flex items-baseline gap-1.5">
                <span className="font-mono text-[20px] leading-none text-white">
                  {selectedPointRunCtx.point.envelopeG.toFixed(3)}
                </span>
                {crestFactor != null && (
                  <span
                    className="font-mono text-[10px] text-slate-300"
                    title="Crest factor rule: ≥4 impacting, ≥3 moderate, else smooth"
                  >
                    CF {crestFactor.toFixed(2)}
                  </span>
                )}
              </span>
            ) : (
              <NotRecordedDash title="envelope energy not recorded" />
            )
          }
          unit="g · CF"
          sub={impactLabel != null ? `impact rule · ${impactLabel}` : "crest factor not recorded"}
        />
        <MiniStat
          title="Dominant fault"
          value={
            <span className="text-[14px] font-semibold leading-tight text-white">
              {selectedPointRunCtx?.point.faultLabel ?? (
                <NotRecordedDash title="dominant fault not recorded" />
              )}
            </span>
          }
          sub={
            selectedPointCtxConfidence != null
              ? `rule-derived · ${selectedPointCtxConfidence}`
              : "confidence not recorded"
          }
        />
        <MiniStat
          title="Active alarms"
          value={
            <span className="flex items-baseline gap-1.5 leading-none">
              <span
                className={`font-mono text-[15px] ${
                  selectedPointRunCtx?.point.velocityMmS != null &&
                  selectedPointRunCtx.point.overallLimitMmS != null &&
                  selectedPointRunCtx.point.overallLimitMmS > 0 &&
                  selectedPointRunCtx.point.velocityMmS > selectedPointRunCtx.point.overallLimitMmS
                    ? "text-red-400"
                    : "text-white"
                }`}
              >
                {selectedPointRunCtx?.point.velocityMmS != null &&
                selectedPointRunCtx.point.overallLimitMmS != null &&
                selectedPointRunCtx.point.overallLimitMmS > 0 &&
                selectedPointRunCtx.point.velocityMmS > selectedPointRunCtx.point.overallLimitMmS
                  ? 1
                  : 0}{" "}
                critical
              </span>
              <span
                className={`font-mono text-[15px] ${
                  selectedPointRunCtx?.point.velocityMmS != null &&
                  selectedPointRunCtx.point.overallLimitMmS != null &&
                  selectedPointRunCtx.point.overallLimitMmS > 0 &&
                  selectedPointRunCtx.point.velocityMmS <= selectedPointRunCtx.point.overallLimitMmS &&
                  selectedPointRunCtx.point.velocityMmS > selectedPointRunCtx.point.overallLimitMmS * 0.7
                    ? "text-amber-400"
                    : "text-white"
                }`}
              >
                {selectedPointRunCtx?.point.velocityMmS != null &&
                selectedPointRunCtx.point.overallLimitMmS != null &&
                selectedPointRunCtx.point.overallLimitMmS > 0 &&
                selectedPointRunCtx.point.velocityMmS <= selectedPointRunCtx.point.overallLimitMmS &&
                selectedPointRunCtx.point.velocityMmS > selectedPointRunCtx.point.overallLimitMmS * 0.7
                  ? 1
                  : 0}{" "}
                warning
              </span>
            </span>
          }
          sub={
            zoneCountsTotal === 0
              ? "no scored points stored"
              : `selected point · fleet ${activeAlarms.critical} crit / ${activeAlarms.warning} warn`
          }
        />
      </div>

      {/* PASS 42A: facility-wide fleet overview (W2) — KPI row, ISO zone bar,
       *  fleet daily-peak trend, alarm strip. The grouped asset list lives in
       *  the aside below; zone pills stay the fleet filter; all values
       *  stored-only. */}
      <div className="px-4 pt-1">
        <VibrationFleetOverview
          data={data}
          demo={demo}
          points={classScopedPoints}
          zoneCounts={zoneCounts}
          criticalAlarms={activeAlarms.critical}
          warningAlarms={activeAlarms.warning}
        />
      </div>

      <div className="px-4 pb-4">
        {/* VG3: Worst Assets section — full-width single column, no grid, no empty column at any viewport. */}
        
        {/* PASS 42B-1F TD3: Analytics row — fleet daily-peak trend (existing Recharts LineChart
         * from VibrationFleetOverview) side-by-side with Fault Mode Distribution (rule-derived
         * counts by stored fault family, horizontal bars) and Severity by Area (stored zone counts
         * per area, bar chart). Honest empty states when data absent. */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-2 py-2 text-[10px]">
          <div>
            <strong>Fault Mode Distribution</strong>
            {faultModeDistribution(data)}
          </div>
          <div>
            <strong>Severity by Area</strong>
            {severityByArea(data, zoneCounts)}
          </div>
        </div>
        <aside
          className="rounded-xl border border-white/10 bg-slate-900/40 p-2"
          aria-label="Worst assets"
        >
          <div className="mb-2 flex flex-wrap items-center gap-1 text-[9px]">
            {ZONE_IDS.map((zone) => {
              const active = zoneFilter === zone;
              const count = zoneCounts[zone];
              return (
                <button
                  key={zone}
                  type="button"
                  role="button"
                  aria-pressed={active}
                  onClick={() => {
                    const next = zoneFilter === zone ? null : zone;
                    setZoneFilter(next);
                    const params = new URLSearchParams(window.location.search);
                    params.set("tab", "vibration");
                    if (next != null) params.set("vzf", next);
                    else params.delete("vzf");
                    navigateApp(`?${params.toString()}`);
                  }}
                  className={`flex h-6 items-center justify-center rounded border px-1.5 text-[9px] font-bold transition-colors cursor-pointer ${
                    active
                      ? "bg-cyan-400 border-cyan-400 text-cyan-950 shadow-sm"
                      : "border-white/10 bg-slate-950 text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
                  }`}
                >
                  Zone {zone}
                  <span className="ml-0.5 opacity-70">{count}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setZoneFilter(null);
                const params = new URLSearchParams(window.location.search);
                params.set("tab", "vibration");
                params.delete("vzf");
                navigateApp(`?${params.toString()}`);
              }}
              aria-pressed={zoneFilter == null}
              className="ml-1 flex h-6 items-center justify-center rounded border border-white/10 px-1.5 text-[9px] font-bold text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
            >
              All
            </button>
          </div>
          <div className="relative mb-2">
            <input
              type="search"
              value={assetSearch}
              onChange={(event) => setAssetSearch(event.target.value)}
              placeholder="Search assets / points…"
              aria-label="Search assets or points"
              className="w-full rounded border border-white/10 bg-slate-950 px-2 py-1 text-[10px] text-slate-100 focus:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 outline-none"
            />
          </div>
          {morePoints > 0 ? (
            <>
              <p className="mb-1.5 text-[9px] text-slate-500">
                showing {cappedPoints.length} of {listPoints.length} stored points · click a row to open it in Trend Analyzer
              </p>
              <button
                type="button"
                onClick={drillAllInTrendAnalyzer}
                className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[9px] font-bold text-cyan-300 hover:border-white/30 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white"
                title={`Open all ${listPoints.length} in-scope points in the Trend Analyzer vibration deep-dive`}
              >
                +{morePoints} more — open all in Trend Analyzer
              </button>
            </>
          ) : (
            <p className="mb-1.5 text-[9px] text-slate-500">
              {listPoints.length}{" "}
              of {focusedPoints.length} stored points · click a row to open it in Trend Analyzer
            </p>
          )}

          {/* PASS 42A: the asset list is the worst-first GROUPED-BY-ASSET table
           *  (host verdict 3). Groups default OPEN so the point-row selection
           *  contract (P3/VB3/S3/VG3) stays click-proof; the chevron collapses
           *  in place. No inner scroll container — the window is the only
           *  scroller (VE1). */}
          {focusedPoints.length === 0 ? (
            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
              {zoneCountsTotal === 0
                ? "No vibration measurement points stored for this tenant — triage not recorded, never inferred."
                : `No stored measurement point matches Zone ${zoneFilter ?? "filters"} — widen the search or zone filter.`}
            </div>
          ) : (
            <VibrationTriageTable
              rows={vibrationTriageRows(cappedPoints)}
              selectedPointId={selectedPointId}
              onSelectPoint={onSelectPoint}
              onOpenTrendAnalyzer={(point) =>
                navigateApp(`/trend-analyzer?tab=vibration&asset=${point.assetId}`)}
              emptyMessage="No vibration measurement points stored for this tenant — triage not recorded, never inferred."
            />
          )}
        </aside>







      </div>
    </div>
  );
}
