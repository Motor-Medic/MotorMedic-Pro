import React, { useMemo, useState } from "react";
import { ScatterChart, Scatter, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Label } from "recharts";
import { ExternalLink } from "lucide-react";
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
import TierDistribution from "./TierDistribution";
import TelemetryProvenanceBadge from "../../components/diagnostics/TelemetryProvenanceBadge";
import VibrationFilterBar from "./VibrationFilterBar";
import VibrationKpiCards, { type VibrationKpiFocus } from "./VibrationKpiCards";
import VibrationTriageTable from "./VibrationTriageTable";
import {
  availableMarkers,
  bearingStageFor,
  buildWorkOrderPrefill,
  computeVibrationKpis,
  faultCallout,
  isSensorConnected,
  nameplateFields,
  pointIsoZone,
  vibrationTriageRows,
  assetLevelPoints,
  type VibrationFilterKey,
  type VibrationFilterState,
  type VibrationPoint,
  type VibrationPointRun,
  type VibrationWorkspace
} from "../../lib/vibration/vibrationWorkspace";
import { useQueryParam } from "../../lib/useQueryParam";
import VibrationFftViewer from "./VibrationFftViewer";
import VibrationWaveformViewer from "./VibrationWaveformViewer";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";
const TIME_RANGES: TrendTimeRange[] = ["7D", "30D", "90D", "1Y"];
const TREND_MAX_POINTS = 50;

/** Honest downsampling to <= maxPoints using per-bucket daily max; never
 *  invents points. Returns the input unchanged when already within budget,
 *  and flags whether downsampling occurred (for the "daily max" label). */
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
const ZONE_IDS = ["A", "B", "C", "D"] as const;

type TrendPoint = NonNullable<DashboardPayload["vibrationTrendSeries"]>[number];
type LatestRun = NonNullable<DashboardPayload["vibrationLatestRun"]>;

interface VibrationTabProps {
  data: DashboardPayload | null;
  assetFilter: AssetFilter;
  onAssetFilterChange: (value: AssetFilter) => void;
  onNavigate: (tab: string) => void;
}

/** Compact honest empty state: verbatim "not recorded"/"withheld", missing telemetry, two working links. */
function EmptyStatusCard({ title, message, links }: { title: string; message: string; links: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] leading-snug">
      <div className="font-medium text-slate-300 mb-1">{title}</div>
      <div className="text-slate-400 mb-2">{message}</div>
      <div className="flex items-center gap-2 text-slate-300">{links}</div>
    </div>
  );
}

function MigrationLink() {
  return (
    <a
      onClick={(e) => {
        e.preventDefault();
        navigateApp("/ai-data-migration");
      }}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer"
    >
      Automated Data Migration
    </a>
  );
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

/** Shared 7D/30D/90D/1Y range control used by P1 trend + P2 preview. */
function TimeRangeControl({
  value,
  onChange
}: { value: TrendTimeRange; onChange: (v: TrendTimeRange) => void }) {
  return (
    <div className="flex items-center gap-2 text-[10px] text-slate-400">
      <span className="font-bold uppercase tracking-wider text-slate-300">Range:</span>
      {TIME_RANGES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
            value === r
              ? "bg-white/10 border-white text-white"
              : "bg-slate-800/40 border-white/35 text-slate-400 hover:border-white/70 hover:text-white"
          }`}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

export default function VibrationTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: VibrationTabProps) {
  const demo = data?.demoSeeded ?? false;
  const contributions = techContributions(data);

  // --- S1/S3: measured telemetry drives chart + zone provenance ---
  const measuredReadings = techMeasuredReadings(data, "vibration");
  const hasMeasured = hasMeasuredTelemetry(data, "vibration");
  const zoneProv = zoneProvenanceLabel(data, "vibration");
  const measuredZones = zoneDistributionByMeasured(data, "vibration", assetFilter);

  // --- H1: class-filtered zone distribution & scored-component count (tenant-scoped via data prop) ---
  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  // --- P1: Velocity + Envelope trend from stored series ---
  const [trendRange, setTrendRange] = useState<TrendTimeRange>("30D");
  const trendSeries = useMemo(() => {
    const rows = data?.vibrationTrendSeries ?? [];
    if (rows.length === 0) return { points: [], withheld: false, downsampled: false };
    const windowed = filterTrendByTimeRange(rows, trendRange);
    const { points, downsampled } = downsampleTrend(windowed, TREND_MAX_POINTS);
    return { points, withheld: false, downsampled };
  }, [data?.vibrationTrendSeries, trendRange]);

  // --- P2: latest-run spectrum + waveform preview ---
  const latestRun = data?.vibrationLatestRun ?? null;
  const hasSpectrum = latestRun != null && latestRun.peaks.length > 0;
  const hasWaveform = latestRun != null && latestRun.waveform.length > 0;

  // --- VB1/VB2/VB3: stored per-point workspace drives filters, KPI cards & triage ---
  const workspace = (data?.vibrationWorkspace ?? null) as
    | (VibrationWorkspace & { filterOptions?: Partial<Record<VibrationFilterKey, string[] | null>> | null })
    | null;
  const workspacePoints = workspace?.points ?? [];
  // Honest fallback: tenants without a stored per-point workspace keep the
  // stored asset-level overall velocity in the canonical table. Point-level
  // columns stay withheld (never fabricated) and the class filter still applies.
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
  const urlVmc = useQueryParam("vmc");
  const urlVdt = useQueryParam("vdt");
  const urlVbt = useQueryParam("vbt");
  const urlVfc = useQueryParam("vfc");
  const filters: VibrationFilterState = {
    machineClass: urlVmc,
    driveType: urlVdt,
    bearingType: urlVbt,
    faultCategory: urlVfc
  };
  const applyFilters = (next: VibrationFilterState) => {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "vibration");
    const keys: Array<[VibrationFilterKey, string]> = [
      ["machineClass", "vmc"],
      ["driveType", "vdt"],
      ["bearingType", "vbt"],
      ["faultCategory", "vfc"]
    ];
    for (const [key, param] of keys) {
      const value = next[key];
      if (value != null && value !== "") params.set(param, value);
      else params.delete(param);
    }
    navigateApp(`?${params.toString()}`);
  };

  const [kpiFocus, setKpiFocus] = useState<VibrationKpiFocus | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  // VC4 zone filter — URL-synced, filters triage live.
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
  // VC6 master-detail: single selected point drives the unified right-pane workbench.
  const selectedPointCtx = useMemo(() => {
    if (selectedPointId == null) return null;
    const point = classScopedPoints.find((p) => p.pointId === selectedPointId);
    if (point == null) return null;
    const run = point.runs.length > 0 ? point.runs[0] : null;
    return { point, run };
  }, [classScopedPoints, selectedPointId]);
  // --- VB4: master-detail single selected-run state ---
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  // --- VB8: analyst verdict (agree/override) with provenance ---
  const [analystVerdict, setAnalystVerdict] = useState<"agree" | "override" | null>(null);
  const [overrideNote, setOverrideNote] = useState<string | null>(null);
  const selectedRunCtx = useMemo(() => {
    if (selectedRunId == null) return null;
    for (const point of workspacePoints) {
      const run = point.runs.find((r) => r.runId === selectedRunId);
      if (run != null) return { point, run };
    }
    return null;
  }, [workspacePoints, selectedRunId]);
  // All stored runs across points, newest first — VB5 run selector source.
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
  const kpiSummary = useMemo(() => computeVibrationKpis(workspacePoints), [workspacePoints]);
  const focusedPoints = useMemo(() => {
    let pts = classScopedPoints;
    // VC4: zone filter narrows triage live (URL-synced via vzf).
    if (zoneFilter != null) {
      pts = pts.filter((point) => pointIsoZone(point) === zoneFilter);
    }
    if (kpiFocus == null) return pts;
    return pts.filter((point) => {
      const sensor = point.sensor;
      if (kpiFocus === "sensors") {
        return (
          (sensor?.status != null && !isSensorConnected(sensor.status)) ||
          (sensor?.batteryPercent != null && sensor.batteryPercent < 20) ||
          sensor?.missedReading === true
        );
      }
      if (kpiFocus === "alarms") {
        return (
          (point.velocityMmS != null &&
            point.overallLimitMmS != null &&
            point.velocityMmS > point.overallLimitMmS) ||
          (point.envelopeG != null &&
            point.envelopeLimitG != null &&
            point.envelopeG > point.envelopeLimitG)
        );
      }
      if (kpiFocus === "stages") return bearingStageFor(point) != null;
      return sensor?.acknowledged === false;
    });
  }, [classScopedPoints, kpiFocus]);
  const triageRows = useMemo(() => vibrationTriageRows(focusedPoints), [focusedPoints]);

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* VC2 split-screen: left 30% sticky scrollable triage pane | right 70% diagnostic canvas.
          Palette scrollbars on both panes; page stays within ~2 viewports. */}
      <div className="flex flex-1 min-w-0 overflow-hidden">
        {/* LEFT PANE — triage (30%, sticky, scrollable) */}
        <aside className="w-3/10 shrink-0 min-w-0 border-r border-white/10 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-slate-950">
          {/* VC7 asset header strip — name, RPM, ISO class, condensed specs, Create Work Order top-right */}
          <div className="px-3 py-2 border-b border-white/10 bg-slate-950/80 sticky top-0 z-10">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                  Selected asset
                </p>
                <h4 className="text-sm font-bold text-slate-100 truncate leading-tight">
                  {selectedPointCtx?.point.assetName ?? "No point selected"}
                </h4>
                <div className="flex flex-wrap gap-2 text-[9px] text-slate-400 mt-1">
                  <span>
                    {selectedPointCtx?.point.runningRpm != null
                      ? `${selectedPointCtx.point.runningRpm} RPM`
                      : "RPM not recorded"}
                  </span>
                  <span>·</span>
                  <span>
                    {selectedPointCtx?.point.machineClass != null
                      ? `ISO ${selectedPointCtx.point.machineClass}`
                      : "ISO class not recorded"}
                  </span>
                  <span>·</span>
                  <span>
                    {selectedPointCtx?.point.velocityMmS != null
                      ? `${selectedPointCtx.point.velocityMmS.toFixed(2)} mm/s RMS`
                      : "overall not recorded"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={selectedPointCtx == null || selectedPointCtx.point.assetId == null}
                onClick={() =>
                  selectedPointCtx?.point.assetId != null
                    ? navigateApp(`/work-queue?tab=open&asset=${selectedPointCtx.point.assetId}&prefillAsset=${selectedPointCtx.point.assetId}`)
                    : undefined
                }
                className={`px-2.5 py-1 rounded border text-[9px] font-bold transition-colors cursor-pointer ${selectedPointCtx != null && selectedPointCtx.point.assetId != null ? "border-cyan-400/40 text-cyan-300 bg-cyan-400/10 hover:bg-cyan-400/10" : "border-white/10 bg-slate-950 text-slate-500 cursor-not-allowed"} focus-visible:ring-2 focus-visible:ring-white`}
                title={
                  selectedPointCtx == null || selectedPointCtx.point.assetId == null
                    ? "Create work order — no asset context yet (select a point)."
                    : "Create pre-filled work order for selected asset"
                }
              >
                Create Work Order
              </button>
            </div>
          </div>

          {/* VC4 interactive zone bar — clicking a segment/card filters triage live, URL-synced */}
          <div className="px-3 py-2 border-b border-white/10 bg-slate-950/60">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Health zone filter
            </p>
            <div className="flex items-center gap-1 text-[9px]">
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
                onClick={() => setZoneFilter(null)}
                className="ml-1 flex h-6 items-center justify-center rounded border border-white/10 px-1.5 text-[9px] font-bold text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
              >
                All
              </button>
            </div>
            <p className="text-[8px] text-slate-500 mt-1">
              Click a zone segment/card to filter triage live (URL-synced).
            </p>
          </div>

          {/* VC5 triage list — compact rows, status dot + asset + overall + trend + AI tag; expandable points */}
          <div className="px-2 pb-4">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Worst assets (vibration){zoneFilter != null ? ` · Zone ${zoneFilter}` : ""}
              </h4>
              <span className="text-[9px] text-slate-500">{triageRows.length} rows</span>
            </div>
            {triageRows.length === 0 ? (
              <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400 max-h-[120px]">
                {zoneCountsTotal === 0
                  ? "No vibration measurement points stored for this tenant — triage withheld, never inferred."
                  : `No stored measurement point matches the Zone ${zoneFilter} filter.`}
              </div>
            ) : (
              <div className="overflow-y-auto max-h-[62vh] scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-slate-950 pr-1">
                <VibrationTriageTable
                  rows={triageRows}
                  selectedPointId={selectedPointId}
                  onSelectPoint={(point) => setSelectedPointId(point.pointId)}
                  onOpenTrendAnalyzer={(point) =>
                    navigateApp(`/trend-analyzer?tab=vibration&asset=${point.assetId}`)
                  }
                  emptyMessage={
                    basePoints.length === 0
                      ? "No vibration measurement points stored for this tenant — triage withheld, never inferred."
                      : focusedPoints.length === 0
                        ? "No stored measurement point matches the active drill-through/filter."
                        : "No vibration triage rows stored for this tenant."
                  }
                />
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT PANE — diagnostic canvas (70%, scrollable) */}
        <main className="w-7/10 shrink-0 min-w-0 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-600 scrollbar-track-slate-950">
          {/* Right-pane content rendered below (unified workbench VC6) */}
          <div className="p-4 space-y-3 min-w-0">
          <VibrationFilterBar
            options={workspace?.filterOptions ?? null}
          filters={filters}
          onChange={applyFilters}
        />
        <div className="mt-3">
          <VibrationKpiCards summary={kpiSummary} focus={kpiFocus} onFocus={setKpiFocus} />
        </div>
        {kpiFocus != null && (
          <div
            className="mt-2 flex items-center gap-2 text-[10px] text-slate-400"
            data-testid="vibration-drillthrough"
          >
            <span>
              Drill-through active: {kpiFocus} · {focusedPoints.length} stored point
              {focusedPoints.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={() => setKpiFocus(null)}
              className="rounded border border-white/20 px-2 py-0.5 text-[9px] font-bold text-slate-300 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
            >
              Clear drill-through
            </button>
          </div>
        )}
        {workspace == null &&
          (basePoints.length === 0 ? (
            <p className="mt-3 text-[10px] text-slate-400">
              Per-point vibration workspace not recorded for this tenant — filters, KPI counts and
              triage rows are withheld, never inferred.
            </p>
          ) : (
            <p className="mt-3 text-[10px] text-slate-400">
              Per-point vibration workspace not recorded for this tenant — the triage table shows
              only the stored asset-level overall velocity; point-level columns are withheld.
            </p>
          ))}

      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-4">Vibration — ISO 20816, mm/s RMS</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {scoredComponents > 0
            ? `${scoredComponents} scored components${assetFilter !== "All" ? ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}` : ""}${notClassifiable > 0 ? ` · ${notClassifiable} not classifiable — class not recorded` : ""} across ${data?.assetCount ?? 0} assets · Unit: mm/s RMS`
            : "Unit: mm/s RMS · No scored components yet."}
          {totalZone > 0 ? null : (
            <>
              <br />
              ISO 20816 machine group and support stiffness not recorded · No scored components yet.
            </>
          )}
        </p>

        {totalZone > 0 ? (
          <TierDistribution
            tiers={zones.map((zone) => ({
              name: zone.zone,
              count: zone.count,
              hue:
                zone.key === "A"
                  ? "bg-green-600 border-green-600/60"
                  : zone.key === "B"
                    ? "bg-yellow-500 border-yellow-500/60"
                    : zone.key === "C"
                      ? "bg-orange-600 border-orange-600/60"
                      : "bg-red-600 border-red-600/60"
            }))}
            withheldCount={Math.max(0, scoredComponents - totalZone)}
            scoredCount={scoredComponents}
            provenance={zoneProv}
            boundariesText={
              latestRun != null && latestRun.machineGroup != null && latestRun.supportStiffness != null
                ? `ISO 20816 boundaries — machine group ${latestRun.machineGroup}, support stiffness ${latestRun.supportStiffness} · class II bands: A/B 2.3, B/C 4.5, C/D 7.1 mm/s RMS`
                : null
            }
            unitLabel="mm/s RMS"
          />
        ) : (
          <EmptyStatusCard
            title="No vibration distribution yet"
            message="Run a vibration diagnostic to score assets into ISO 20816 health zones."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}
      </div>

      {/* Vibration vs load scatter (deep-link to Trend Analyzer) — H3: no tall blank axis canvas; honest empty status card instead */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Vibration vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=vibration")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired vibration overall velocity vs production load.
          {demo
            ? "Sample dataset — demo seed, not live plant telemetry."
            : "Production load telemetry is not stored for this tenant — paired vibration/load data is missing."}
        </p>
        {hasMeasured ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart data={measuredReadings!.map((r, i) => ({ x: i + 1, y: r.value!, name: r.assetName || "Asset" }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                <XAxis dataKey="x" type="number">
                  <Label value="Production Load (%)" position="bottom" offset={10} />
                </XAxis>
                <YAxis dataKey="y" type="number">
                  <Label value="Overall Velocity (mm/s RMS)" position="left" offset={10} />
                </YAxis>
                <Tooltip
                  content={({ active, payload }: any) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0].payload as { x: number; y: number; name: string };
                    return (
                      <div className="bg-slate-900 border border-white/10 p-2 text-[10px] text-slate-100 rounded shadow-lg">
                        <div className="font-bold text-cyan-400 mb-1">{point.name}</div>
                        <div className="mb-1">Overall velocity: {point.y != null ? point.y.toFixed(2) : "not recorded"} mm/s RMS</div>
                        <div className="mb-1">Production load: {point.x != null ? point.x : "not recorded"}%</div>
                      </div>
                    );
                  }}
                />
                <Scatter dataKey="y" name="Assets" fill="#22d3ee" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyStatusCard
            title="No vibration vs load data"
            message="Missing paired telemetry: production load readings are not recorded alongside vibration overall velocity."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* H4: threshold/action mapping renders ONLY when machine group AND support stiffness are recorded.
            Neither is stored on this tenant, so guidance is withheld verbatim. */}
        <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400 mr-2">
            withheld
          </span>
          <span className="text-slate-400">Threshold/action mapping (A/B, B/C, C/D in mm/s RMS — plan-action vs damage-risk) requires machine group and support stiffness.</span>
          <div className="flex gap-3 mt-1">
            <span className="flex items-center gap-1 text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-600" /> machine group: <span className="text-slate-400 font-mono">not recorded</span>
            </span>
            <span className="flex items-center gap-1 text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-600" /> support stiffness: <span className="text-slate-400 font-mono">not recorded</span>
            </span>
          </div>
        </div>
      </div>

      {/* P1: Velocity + Envelope trend panel — inline dual-axis trend from stored series */}
      <div className={`${CARD} mb-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-white">Velocity + Envelope Trend</h3>
              {trendSeries.downsampled && (
                <span className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-cyan-400/10 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                  daily max · downsampled to {TREND_MAX_POINTS} pts
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400 mb-1">
              Stored per-run series only. {demo ? "Sample dataset — demo seed, not live plant telemetry." : "No series synthesized when nothing is stored."}
            </p>
          </div>
          <TimeRangeControl value={trendRange} onChange={setTrendRange} />
        </div>
        {trendSeries.points.length === 0 ? (
          <EmptyStatusCard
            title="No velocity + envelope trend stored"
            message={
              trendSeries.withheld
                ? "Trend series is withheld — not recorded for this tenant."
                : "No vibration trend series recorded for this window. Run a vibration diagnostic to build the series."
            }
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trendSeries.points.map((p) => ({
                  ...p,
                  date: p.timestamp ? new Date(p.timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "\u2014"
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="slate-700" vertical={false} />
                <XAxis dataKey="date" type="category" tick={{ fontSize: 10, fill: "slate-500" }} />
                <YAxis
                  dataKey="overallVelocityMmS"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  tick={{ fontSize: 10, fill: "slate-500" }}
                  name="mm/s RMS"
                  unit="mm/s RMS"
                />
                <YAxis
                  orientation="right"
                  dataKey="envelopeEnergyG"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  tick={{ fontSize: 10, fill: "slate-500" }}
                  name="Envelope (g)"
                  unit="g"
                />
                <Tooltip
                  content={({ payload, active }: any) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0].payload as TrendPoint;
                    const runId = point.runId;
                    const ts = point.timestamp != null ? new Date(point.timestamp).toLocaleString() : "not recorded";
                    const vel = point.overallVelocityMmS != null ? `${point.overallVelocityMmS.toFixed(2)} mm/s RMS` : "not recorded";
                    const env = point.envelopeEnergyG != null ? `${point.envelopeEnergyG.toFixed(3)} g` : "not recorded";
                    return (
                      <div className="bg-slate-900 border border-white/10 p-2 text-[10px] text-slate-100 rounded shadow-lg">
                        <div className="font-bold text-cyan-400 mb-1">Run {runId}</div>
                        <div className="mb-1">Timestamp: {ts}</div>
                        <div className="mb-1">Overall velocity: {vel}</div>
                        <div className="mb-1">Envelope energy: {env}</div>
                        {demo && <div className="text-yellow-400">sample dataset</div>}
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="overallVelocityMmS"
                  stroke="#22d3ee"
                  strokeWidth="2"
                  dot={false}
                  name="Overall velocity (mm/s RMS)"
                />
                <Line
                  type="monotone"
                  dataKey="envelopeEnergyG"
                  stroke="#a78bfa"
                  strokeWidth="2"
                  dot={false}
                  yAxisId={1}
                  name="Envelope energy (g)"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {latestRun != null ? (
          <div className="mt-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
            {latestRun.machineGroup != null && latestRun.supportStiffness != null ? (
              <>
                <span className="inline-flex rounded border border-green-500/40 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-green-400 mr-2">
                  ISO 20816 zones
                </span>
                <span className="text-slate-400">
                  Boundaries for machine group {latestRun.machineGroup}, support stiffness {latestRun.supportStiffness} · class II bands: A/B 2.3, B/C 4.5, C/D 7.1 mm/s RMS.
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400 mr-2">
                  withheld
                </span>
                <span className="text-slate-400">
                  ISO 20816 boundary lines withheld — machine group and/or support stiffness not recorded on this run.{" "}
                  <span className="font-mono">machine group: {latestRun.machineGroup ?? "not recorded"} · support stiffness: {latestRun.supportStiffness ?? "not recorded"}</span>
                </span>
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* P2: Spectrum + Waveform preview */}
      <div className={`${CARD} mb-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-lg font-bold text-white">Latest Run — Spectrum + Waveform</h3>
            <p className="text-[10px] text-slate-400 mb-1">
              FFT spectrum with fault-frequency markers from recorded kinematic specs only.{" "}
              {latestRun != null && latestRun.rpmSource ? `RPM: ${latestRun.rpmSource}` : ""}
            </p>
          </div>
          <button
            type="button"
            disabled={!latestRun}
            onClick={() =>
              latestRun != null ? navigateApp(`/trend-analyzer?tab=spectral&asset=${latestRun.assetId ?? ""}`) : undefined
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
              latestRun ? "border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10" : "border-slate-600/40 text-slate-500"
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" /> Drill into Spectral &amp; Harmonics
          </button>
        </div>
        {latestRun == null ? (
          <EmptyStatusCard
            title="No latest vibration run stored"
            message="No vibration diagnostic record is stored for this tenant. Spectrum and waveform are withheld — never inferred."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-start">
            {/* Spectrum */}
            <div className="col-span-2 md:col-span-2 min-h-[200px]">
              <div className="flex items-center gap-2 mb-2 text-[10px]">
                <span className="font-bold text-white">Spectrum (FFT)</span>
                {hasSpectrum ? null : (
                  <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                    withheld
                  </span>
                )}
              </div>
              {hasSpectrum ? (
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart data={latestRun.peaks.map((p, i) => ({ ...p, i }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                      <XAxis dataKey="frequency" type="number" name="Hz" tick={{ fontSize: 10, fill: "slate-500" }} />
                      <YAxis dataKey="amplitude" type="number" name="Amplitude" tick={{ fontSize: 10, fill: "slate-500" }} />
                      <Tooltip />
                      <Scatter dataKey="amplitude" name="Peaks" fill="#22d3ee" />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyStatusCard
                  title="No spectrum stored"
                  message="Spectral peaks not recorded for this run — peaks left unlabeled; fault-frequency markers withheld until kinematic specs are recorded."
                  links={[<TrendAnalyzerLink />]}
                />
              )}
            </div>
            {/* Waveform */}
            <div className="col-span-2 md:col-span-2 min-h-[200px]">
              <div className="flex items-center gap-2 mb-2 text-[10px]">
                <span className="font-bold text-white">Time Waveform</span>
                {hasWaveform ? null : (
                  <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                    withheld
                  </span>
                )}
              </div>
              {hasWaveform ? (
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={latestRun.waveform.map((p, i) => ({ ...p, i }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                      <XAxis dataKey="time" type="number" name="time" tick={{ fontSize: 10, fill: "slate-500" }} />
                      <YAxis dataKey="amplitude" type="number" name="Amplitude" tick={{ fontSize: 10, fill: "slate-500" }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="amplitude" stroke="#22d3ee" strokeWidth="1.5" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyStatusCard
                  title="No waveform stored"
                  message="Time waveform not recorded for this run."
                  links={[<TrendAnalyzerLink />]}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* S3: Recent runs — last 5 analyses deep-linked to Trend Analyzer, pre-filtered to asset + tech */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Recent Vibration Runs</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=vibration")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <ul className="space-y-1.5">
          {(data?.recentAnalyses ?? [])
            .slice(0, 5)
            .map((entry) => {
              const ts = entry.timestamp != null ? new Date(entry.timestamp) : null;
              const relativeAge =
                ts != null && Number.isFinite(ts.getTime())
                  ? `${Math.max(0, Math.round((Date.now() - ts.getTime()) / 3600000))}h ago`
                  : "not recorded";
              const absTs =
                ts != null && Number.isFinite(ts.getTime())
                  ? ts.toLocaleString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZoneName: "short"
                    })
                  : "not recorded";
              return (
                <li
                  key={entry.timestamp ?? entry.assetId ?? "run"}
                  className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors focus-visible:ring-2 focus-visible:ring-white outline-none"
                  tabIndex={0}
                  onClick={() =>
                    entry.assetId != null
                      ? navigateApp(`/trend-analyzer?tab=vibration&asset=${entry.assetId}`)
                      : undefined
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      entry.assetId != null &&
                        navigateApp(`/trend-analyzer?tab=vibration&asset=${entry.assetId}`);
                    }
                  }}
                >
                  <span className="shrink-0 w-5 h-5 rounded-md bg-cyan-500/15 border border-cyan-500/40 text-cyan-500 text-[10px] font-bold flex items-center justify-center">
                    ●
                  </span>
                  <span className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-300 truncate">
                        {entry.assetId || "Unknown Asset"}
                        {entry.component && <span className="text-slate-500 text-[10px]"> / {entry.component}</span>}
                      </p>
                      <TelemetryProvenanceBadge provenance={entry.telemetryProvenance as any} className="ml-1" />
                      {demo && <span className="inline-flex rounded border border-yellow-500/50 bg-yellow-500/10 px-1 py-0.5 text-[9px] text-yellow-400 font-bold">sample dataset</span>}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {entry.primaryFault || entry.summary || "No fault detail"}{" "}
                      <span className="ml-2 font-mono text-slate-400">
                        {relativeAge} · {absTs}
                      </span>
                      <span className="ml-2 text-slate-500 text-[9px]">mm/s RMS</span>
                    </p>
                  </span>
                </li>
              );
            })}
          {(data?.recentAnalyses ?? []).length === 0 && (
            <li className="text-[10px] text-slate-500 py-2">
              No recent vibration runs recorded for this tenant.
            </li>
          )}
        </ul>
      </div>

      {/* P5: Operating-state strip — steady-state vs startup/transient from STORED flags only */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Operating State</h3>
        </div>
        {latestRun == null || (latestRun.operatingState == null && latestRun.loadFactorPercent == null && latestRun.rpm == null) ? (
          <EmptyStatusCard
            title="Operating state not recorded"
            message="No stored load/RPM/state flags for the latest run — state is verbatim 'not recorded', never inferred from values."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <span className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-[10px] font-bold border-slate-600 text-slate-300 ${
              /steady|steady-state|normal/i.test(latestRun.operatingState ?? "")
                ? "bg-green-500/10 border-green-500/40 text-green-400"
                : /startup|transient|ramp/i.test(latestRun.operatingState ?? "")
                ? "bg-amber-500/10 border-amber-500/40 text-amber-400"
                : "bg-slate-700/15 border-slate-600 text-slate-400"
            }`}>
              {latestRun.operatingState ?? "not recorded"}
            </span>
            <div className="text-slate-400">
              <div className="mb-0.5">
                <span className="font-mono text-slate-300">
                  {latestRun.loadFactorPercent != null ? `Load: ${latestRun.loadFactorPercent}%` : "load: not recorded"}
                </span>{" "}
                <span className="font-mono text-slate-300">
                  {latestRun.rpm != null ? `· Speed: ${latestRun.rpm} RPM` : "· speed: not recorded"}
                </span>{" "}
                <span className="text-[9px] text-slate-500">
                  {latestRun.rpmSource ? `(${latestRun.rpmSource})` : "RPM source not recorded"}
                </span>
              </div>
              <div className="text-[9px] text-slate-500 mt-0.5">
                Gate: load telemetry + stored running speed required; absent flags → "not recorded", never inferred.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* P6: Sensor/Route health strip — completed vs missed routes, channel validity, sensor/gateway status */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Sensor / Route Health</h3>
        </div>
        {data?.vibrationRouteHealth == null ? (
          <EmptyStatusCard
            title="Route health not recorded"
            message="Completed vs missed route counts, measurement-point validity, and sensor/gateway status are not stored for this tenant."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-2xl font-bold font-mono text-cyan-400">
                {data.vibrationRouteHealth.completedRoutes != null ? data.vibrationRouteHealth.completedRoutes : "—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Completed routes</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-2xl font-bold font-mono text-amber-400">
                {data.vibrationRouteHealth.missedRoutes != null ? data.vibrationRouteHealth.missedRoutes : "—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Missed routes</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-[9px] font-bold text-slate-300 truncate">
                {data.vibrationRouteHealth.measurementPointValidity ?? "not recorded"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Channel validity</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-[9px] font-bold text-slate-300 truncate">
                {`${data.vibrationRouteHealth.sensorStatus ?? "not recorded"} · ${data.vibrationRouteHealth.gatewayStatus ?? "not recorded"}`}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Sensor / gateway</p>
            </div>
          </div>
        )}
      </div>

      {/* P7: Linked work-order panel — open/recommended work orders joined by asset */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Linked Work Orders</h3>
          <button
            type="button"
            disabled={latestRun == null || latestRun.assetId == null}
            onClick={() =>
              latestRun?.assetId != null
                ? navigateApp(`/work-queue?tab=open&asset=${latestRun.assetId}&prefillAsset=${latestRun.assetId}`)
                : undefined
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
              latestRun?.assetId != null ? "border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10" : "border-slate-600/40 text-slate-500"
            }`}
          >
            Create work order for asset
          </button>
        </div>
        {latestRun == null || latestRun.assetId == null ? (
          <EmptyStatusCard
            title="No asset context"
            message="A latest vibration run with an asset is required to link work orders and pre-fill creation."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div>
            {(() => {
              const assetWorkOrders = (data?.vibrationWorkOrders ?? []).filter(
                (wo) => wo.assetId === latestRun!.assetId
              );
              if (assetWorkOrders.length === 0) {
                return (
                  <EmptyStatusCard
                    title="No linked work orders"
                    message={
                      data?.vibrationWorkOrders == null
                        ? "Work orders not stored for this tenant — no fabricated recommendations."
                        : `No open/recommended work orders for asset ${latestRun.assetId}.`
                    }
                    links={[<TrendAnalyzerLink />]}
                  />
                );
              }
              return (
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-white/10">
                      <th className="pb-2 text-slate-400 font-semibold">Work Order</th>
                      <th className="pb-2 text-slate-400 font-semibold">Status</th>
                      <th className="pb-2 text-slate-400 font-semibold text-right">Due Date</th>
                      <th className="pb-2 text-slate-400 font-semibold text-center">Recommended</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assetWorkOrders.map((wo) => (
                      <tr
                        key={wo.workOrderId}
                        className="border-b border-white/10 focus-visible:ring-2 focus-visible:ring-white outline-none"
                        tabIndex={0}
                        onClick={() =>
                          latestRun?.assetId != null
                            ? navigateApp(`/trend-analyzer?tab=vibration&asset=${latestRun.assetId}`)
                            : undefined
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            latestRun?.assetId != null &&
                              navigateApp(`/trend-analyzer?tab=vibration&asset=${latestRun.assetId}`);
                          }
                        }}
                      >
                        <td className="py-2 text-slate-300">{wo.workOrderId}</td>
                        <td className="py-2 text-slate-400">{wo.status}</td>
                        <td className="py-2 text-right text-slate-400 font-mono text-[10px]">
                          {wo.dueDate != null ? new Date(wo.dueDate).toLocaleDateString() : "not recorded"}
                        </td>
                        <td className="py-2 text-center">
                          <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[9px] font-bold ${
                            wo.recommended ? "bg-amber-500/10 border-amber-500/40 text-amber-400" : "bg-slate-700/15 border-slate-600 text-slate-500"
                          }`}>
                            {wo.recommended ? "recommended" : "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        )}
      </div>

      {/* VB4-VB7: master-detail workbench — selected run drives FFT + waveform together */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Run Workbench</h3>
          <p className="text-[9px] text-slate-400">
            Select a stored run to view its FFT spectrum and time waveform. Point-level data only —
            {selectedRunId == null ? "no run selected." : `run ${selectedRunId} selected.`}
          </p>
        </div>

        {/* VB5: run selector — clickable timestamp chips select the shared run context */}
        <div className="flex flex-wrap gap-2 mb-4">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
            Stored runs{allRuns.length === 0 ? " — none stored" : ""}
          </span>
          {allRuns.length === 0 ? (
            <span className="text-[9px] text-slate-500">No stored per-point runs for this tenant — workbench withheld.</span>
          ) : (
            allRuns.map(({ point, run }) => {
              const selected = selectedRunId === run.runId;
              const ts = run.timestamp != null ? new Date(run.timestamp).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "timestamp not recorded";
              return (
                <button
                  key={run.runId}
                  type="button"
                  onClick={() => setSelectedRunId(run.runId)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[9px] font-semibold transition-colors ${
                    selected
                      ? "bg-cyan-400/10 border-cyan-400 text-cyan-300 focus-visible:ring-2 focus-visible:ring-white"
                      : "border-white/10 bg-slate-950 text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
                  }`}
                >
                  <span className="font-mono">{run.runId}</span>
                  <span className="text-slate-500">{ts}</span>
                  <span className="ml-auto text-[8px] font-mono text-slate-600">
                    {run.rpm != null ? `${run.rpm} RPM` : "RPM not recorded"}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {selectedRunCtx == null ? (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
            Select a stored run above to load its FFT spectrum and time waveform.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <VibrationFftViewer point={selectedRunCtx.point} run={selectedRunCtx.run} demo={demo} />
            <VibrationWaveformViewer run={selectedRunCtx.run} demo={demo} />
          </div>
        )}
      </div>

      {/* VB8: AI breakdown — rule-derived fault callout + Agree/Override with provenance */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">AI Breakdown — Stored Evidence</h3>
          <p className="text-[9px] text-slate-400">
            Rule-derived dominant-fault callout from stored spectral peaks + envelope. No ML probability.
            {selectedRunCtx == null ? " No run selected." : ""}
          </p>
        </div>
        {selectedRunCtx == null ? (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
            Select a stored run to load the AI breakdown.
          </div>
        ) : (
          (() => {
            const callout = faultCallout(selectedRunCtx.point);
            return (
              <div className="space-y-3">
                <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Dominant fault
                  </p>
                  <p className="text-lg font-mono text-slate-100 mb-1">
                    {callout.fault ?? "not recorded"}
                  </p>
                  <p className="text-[9px] text-slate-400">
                    {callout.confidence != null ? `Confidence: ${callout.confidence}` : "Confidence withheld"}
                  </p>
                  <p className="text-[9px] text-slate-500">{callout.basis}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAnalystVerdict("agree");
                      setOverrideNote(null);
                    }}
                    className={`px-3 py-1 rounded border text-[9px] font-bold transition-colors ${
                      analystVerdict === "agree"
                        ? "bg-green-500/10 border-green-500 text-green-400"
                        : "border-white/10 bg-slate-950 text-slate-400 hover:border-white/30 hover:text-white"
                    }`}
                  >
                    Agree
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnalystVerdict("override");
                      setOverrideNote(null);
                    }}
                    className={`px-3 py-1 rounded border text-[9px] font-bold transition-colors ${
                      analystVerdict === "override"
                        ? "bg-amber-500/10 border-amber-500 text-amber-400"
                        : "border-white/10 bg-slate-950 text-slate-400 hover:border-white/30 hover:text-white"
                    }`}
                  >
                    Override
                  </button>
                </div>
                {analystVerdict === "override" && (
                  <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Override verdict
                    </p>
                    <textarea
                      value={overrideNote ?? ""}
                      onChange={(e) => setOverrideNote(e.target.value || null)}
                      className="w-full min-h-[60px] rounded border border-white/10 bg-slate-900 p-2 text-[10px] text-slate-100 focus-visible:ring-2 focus-visible:ring-white"
                      placeholder="Enter override verdict..."
                    />
                  </div>
                )}
                {analystVerdict != null && (
                  <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Persisted verdict + provenance
                    </p>
                    <p className="text-[9px] text-slate-300 font-mono">
                      {analystVerdict === "agree"
                        ? `Analyst agreed with rule-derived callout: "${callout.fault}". Basis: ${callout.basis}`
                        : `Analyst overrode callout. Override: "${overrideNote ?? ""}". Original rule-derived: "${callout.fault}" — ${callout.basis}`}
                    </p>
                  </div>
                )}
              </div>
            );
          })()
        )}
      </div>

      {/* VB9: metadata card — verbatim per absent field */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Point Metadata</h3>
          <p className="text-[9px] text-slate-400">
            Nameplate fields rendered verbatim; null = "not recorded", never inferred.
            {selectedRunCtx == null ? " No run selected." : ""}
          </p>
        </div>
        {selectedRunCtx == null ? (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
            Select a stored run to load point metadata.
          </div>
        ) : (
          (() => {
            const fields = nameplateFields(selectedRunCtx.point);
            return [
              { label: "Motor HP", value: fields.motorHp },
              { label: "Motor kW", value: fields.motorKw },
              { label: "RPM", value: fields.rpm },
              { label: "Bearing DE Model", value: fields.bearingDeModel },
              { label: "Bearing NDE Model", value: fields.bearingNdeModel },
              { label: "Mounting Orientation", value: fields.mountingOrientation }
            ].map(({ label, value }) => (
              <div key={label} className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  {label}
                </p>
                <p className="text-sm font-mono text-slate-100">
                  {value != null ? String(value) : "not recorded"}
                </p>
              </div>
            ));
          })()
        )}
      </div>

      {/* VB10: work-order export — prefill + annotated FFT snapshot attach */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Work-Order Export</h3>
          <p className="text-[9px] text-slate-400">
            Pre-fills fault + corrective action from stored evidence; attaches annotated FFT snapshot.
            {selectedRunCtx == null ? " No run selected." : ""}
          </p>
        </div>
        {selectedRunCtx == null ? (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
            Select a stored run to enable work-order export.
          </div>
        ) : (
          (() => {
            const markers = availableMarkers(selectedRunCtx.point, selectedRunCtx.run).markers;
            const prefill = buildWorkOrderPrefill({
              point: selectedRunCtx.point,
              run: selectedRunCtx.run,
              axis: "x",
              unit: "velocity",
              markers,
              demo
            });
            const disabled = prefill == null;
            const disabledReason = disabled
              ? selectedRunCtx.run == null
                ? "No stored run for this point."
                : "No stored fault or corrective-action mapping — work-order prefill withheld."
              : null;
            return (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (prefill != null) {
                      navigateApp(
                        `/work-queue?tab=open&asset=${prefill.assetId}&prefillAsset=${prefill.assetId}&workOrderFault=${encodeURIComponent(prefill.fault)}&workOrderAction=${encodeURIComponent(prefill.action)}&attachmentRef=${prefill.attachmentRef}`
                      );
                    }
                  }}
                  className={`px-3 py-1.5 rounded border text-[9px] font-bold transition-colors ${
                    disabled
                      ? "border-white/10 bg-slate-950 text-slate-400 cursor-not-allowed"
                      : "border-cyan-400/40 text-cyan-300 bg-cyan-400/10 hover:bg-cyan-400/10 cursor-pointer"
                  }`}
                  title={disabledReason ?? "Create pre-filled work order with FFT snapshot attachment"}
                >
                  {disabled ? "Export work order — withheld" : "Export work order + attach FFT snapshot"}
                </button>
                {disabled && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-amber-400 mb-1">
                      Disabled — honest reason
                    </p>
                    <p className="text-[9px] text-slate-400">{disabledReason}</p>
                  </div>
                )}
                {!disabled && prefill != null && (
                  <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Prefill summary
                    </p>
                    <p className="text-[9px] text-slate-300 font-mono mb-1">Asset: {prefill.assetId}</p>
                    <p className="text-[9px] text-slate-300 font-mono mb-1">Fault: {prefill.fault}</p>
                    <p className="text-[9px] text-slate-300 font-mono mb-1">Action: {prefill.action}</p>
                    <p className="text-[9px] text-slate-300 font-mono">Attachment: {prefill.attachmentRef}</p>
                  </div>
                )}
              </div>
            );
          })()
        )}
      </div>
        </div>
      </main>
    </div>
  </div>
  );
}
