import React, { useEffect, useMemo, useState } from "react";
import { LineChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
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
import VibrationFftViewer from "./VibrationFftViewer";
import VibrationWaveformViewer from "./VibrationWaveformViewer";
import {
  availableMarkers,
  buildWorkOrderPrefill,
  computeVibrationKpis,
  faultCallout,
  ISO_ZONE_COLOR,
  nameplateFields,
  pointIsoZone,
  vibrationTriageRows,
  triaxialSparklinePaths,
  assetLevelPoints,
  type VibrationPoint,
  type VibrationPointRun,
  type VibrationWorkspace
} from "../../lib/vibration/vibrationWorkspace";
import { useQueryParam } from "../../lib/useQueryParam";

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

function EmptyStatusCard({ title, message, links }: { title: string; message: string; links: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] leading-snug">
      <div className="font-medium text-slate-300 mb-1">{title}</div>
      <div className="text-slate-400 mb-2">{message}</div>
      <div className="flex items-center gap-2 text-slate-300">{links}</div>
    </div>
  );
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
  const latestRun = data?.vibrationLatestRun ?? null;

  const measuredReadings = techMeasuredReadings(data, "vibration");
  const hasMeasured = hasMeasuredTelemetry(data, "vibration");
  const zoneProv = zoneProvenanceLabel(data, "vibration");

  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  const [trendRange, setTrendRange] = useState<TrendTimeRange>("30D");
  const trendSeries = useMemo(() => {
    const rows = data?.vibrationTrendSeries ?? [];
    if (rows.length === 0) return { points: [], withheld: false, downsampled: false };
    const windowed = filterTrendByTimeRange(rows, trendRange);
    const { points, downsampled } = downsampleTrend(windowed, TREND_MAX_POINTS);
    return { points, withheld: false, downsampled };
  }, [data?.vibrationTrendSeries, trendRange]);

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
  const triageRows = useMemo(() => vibrationTriageRows(focusedPoints), [focusedPoints]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [analystVerdict, setAnalystVerdict] = useState<"agree" | "override" | null>(null);
  const [overrideNote, setOverrideNote] = useState<string | null>(null);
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

  function pathsVisible(point: VibrationPoint): boolean {
    const tri = point.triaxial30d ?? [];
    return ["h", "v", "a"].some((key) => tri.some((s) => s[key] != null && Number.isFinite(s[key])));
  }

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

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/90 backdrop-blur px-4 py-2 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 text-slate-400">
          <span className="font-bold text-slate-100">Vibration</span>
          <span className="text-[9px] font-medium">{demo ? "sample dataset — demo seed" : "live tenant"}</span>
        </div>
        <div className="flex items-center gap-2">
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

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 px-4 py-2 text-[10px]">
        <MiniStat
          title="Overall velocity"
          value={
            selectedPointRunCtx?.point.velocityMmS != null
              ? selectedPointRunCtx.point.velocityMmS.toFixed(2)
              : <NotRecordedDash title="overall velocity not recorded" />
          }
          unit="mm/s RMS"
          sub={selectedPointRunCtx?.point.velocityMmS != null ? "vs 30-day average · stored only" : "not recorded"}
        />
        <MiniStat
          title="Envelope gE / Crest CF"
          value={
            selectedPointRunCtx?.point.envelopeG != null
              ? selectedPointRunCtx.point.envelopeG.toFixed(3)
              : <NotRecordedDash title="envelope energy not recorded" />
          }
          unit="g · CF"
          sub="stored only"
        />
        <MiniStat
          title="Dominant fault"
          value={selectedPointRunCtx?.point.faultLabel ?? <NotRecordedDash title="dominant fault not recorded" />}
          sub={selectedPointCtxConfidence != null ? `rule-derived · ${selectedPointCtxConfidence}` : "not recorded"}
        />
        <MiniStat
          title="Active alarms"
          value={
            selectedPointRunCtx?.point.overallLimitMmS != null &&
            selectedPointRunCtx.point.velocityMmS != null &&
            selectedPointRunCtx.point.velocityMmS > selectedPointRunCtx.point.overallLimitMmS
              ? "1 critical"
              : "0"
          }
          sub="severity color on exceedance"
        />
      </div>

      <div className="px-4 py-2 border-b border-white/10 bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-3 mb-2">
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
              onClick={() => {
                setZoneFilter(null);
                const params = new URLSearchParams(window.location.search);
                params.set("tab", "vibration");
                params.delete("vzf");
                navigateApp(`?${params.toString()}`);
              }}
              className="ml-1 flex h-6 items-center justify-center rounded border border-white/10 px-1.5 text-[9px] font-bold text-slate-400 hover:border-white/30 hover:text-white focus-visible:ring-2 focus-visible:ring-white"
            >
              All
            </button>
          </div>
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              placeholder="Search assets / points…"
              className="w-full rounded border border-white/10 bg-slate-950 px-2 py-1 text-[10px] text-slate-100 focus:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 outline-none"
            />
          </div>
          <p className="text-[8px] text-slate-500">{triageRows.length} rows · click a point to open tiers 2–4 in place</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {triageRows.length === 0 ? (
            <div className="col-span-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
              {zoneCountsTotal === 0
                ? "No vibration measurement points stored for this tenant — triage not recorded, never inferred."
                : `No stored measurement point matches the Zone ${zoneFilter} filter.`}
            </div>
          ) : (
            triageRows.map((row) => {
              const p = row.point;
              const selected = p.pointId === selectedPointId;
              const crest: string | React.ReactNode =
                p.crestFactor == null && p.kurtosis == null
                  ? <NotRecordedDash title="crest / kurtosis not recorded" />
                  : `${p.crestFactor != null ? p.crestFactor.toFixed(2) : "not recorded"} / ${
                      p.kurtosis != null ? p.kurtosis.toFixed(2) : "not recorded"
                    }`;
              return (
                <div
                  key={p.pointId}
                  data-point-row={p.pointId}
                  tabIndex={0}
                  role="button"
                  aria-selected={selected}
                  aria-label={`Point ${p.location || p.pointId}, ${p.assetName}, ${p.velocityMmS != null ? p.velocityMmS.toFixed(2) + " mm/s RMS" : "not recorded"}`}
                  onClick={() => setSelectedPointId(p.pointId)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedPointId(p.pointId);
                    }
                  }}
                  className={`rounded-lg border p-2.5 text-[10px] transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-white outline-none ${selected ? "bg-cyan-500/10 border-cyan-400" : "border-white/10 bg-slate-950/50 hover:border-white/30"}`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`w-2 h-2 rounded-full ${p.velocityMmS != null && p.velocityMmS > (p.overallLimitMmS ?? 999) ? "bg-red-500" : p.velocityMmS != null && p.velocityMmS > (p.overallLimitMmS ?? 999) / 2 ? "bg-amber-500" : "bg-green-500"}`} />
                    <span className="font-semibold text-slate-200 truncate">{p.assetName ?? p.location ?? "location not recorded"}</span>
                    <span className="text-[9px] text-slate-500 ml-1">{p.location}</span>
                    <span className="ml-auto font-mono text-slate-300">
                      {p.velocityMmS != null ? `${p.velocityMmS.toFixed(2)} mm/s` : <NotRecordedDash title="velocity not recorded" />}
                    </span>
                  </div>
                  <div className="text-[9px] text-slate-400 mb-1">
                    {p.runningRpm != null ? `${p.runningRpm} RPM` : "RPM not recorded"} &nbsp;·&nbsp;
                    <span className={`inline-flex rounded border px-1 py-0.5 text-[8px] font-bold uppercase ${row.zone ? ISO_ZONE_COLOR[row.zone] : "border-slate-600 text-slate-500"}`}>
                      {row.zone ?? <NotRecordedDash title="zone not recorded" />}
                    </span>
                  </div>
                  <div className="text-[9px] text-slate-500">
                    {row.callout.fault != null ? row.callout.fault : "no dominant fault stored"} &nbsp;
                    {row.callout.confidence != null ? `(rule-derived · ${row.callout.confidence})` : ""}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[9px]">
                    <span className="text-[8px] font-mono leading-none">{pathsVisible(p) ? "H" : <NotRecordedDash title="H axis not recorded" />}</span>
                    <span className="text-[8px] font-mono leading-none">{pathsVisible(p) ? "V" : <NotRecordedDash title="V axis not recorded" />}</span>
                    <span className="text-[8px] font-mono leading-none">{pathsVisible(p) ? "A" : <NotRecordedDash title="A axis not recorded" />}</span>
                    <span className="ml-auto text-slate-500">{crest}</span>
                  </div>
                  {pathsVisible(p) && (
                    <div className="mt-1 flex items-end gap-1 h-5">
                      {["h", "v", "a"].map((key, i) => {
                        const path = triaxialSparklinePaths(p)[key as "h"];
                        if (!path) return null;
                        return (
                          <svg key={key} viewBox="0 0 24 10" className="h-4 w-6" fill="none">
                            <polyline
                              points={path}
                              stroke={i === 0 ? "#22d3ee" : i === 1 ? "#34d399" : "#fbbf24"}
                              strokeWidth="1.2"
                              fill="none"
                            />
                          </svg>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <main className="flex-1 p-4 space-y-3 min-w-0">
        {selectedPointRunCtx ? (
          <div className={`${CARD} mb-6`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-white">FFT Spectrum + Time Waveform</h3>
              <p className="text-[9px] text-slate-400">
                Stored bins and samples for point {selectedPointRunCtx.point.location}{demo ? " · sample dataset" : ""}.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <VibrationFftViewer point={selectedPointRunCtx.point} run={selectedPointRunCtx.run} demo={demo} />
              <VibrationWaveformViewer run={selectedPointRunCtx.run} demo={demo} />
            </div>
          </div>
        ) : null}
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
            <>
              {/* VE4: inline zone bar — zone pills with inline counts + provenance + reconciling text (replaces four large zone cards) */}
              <div className="flex flex-wrap items-center gap-3 mb-2">
                {zones.map((zone) => {
                  const active = zone.count > 0;
                  return (
                    <button
                      key={zone.key}
                      type="button"
                      className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[9px] font-bold transition-colors ${
                        active
                          ? zone.key === "A"
                            ? "bg-green-600 border-green-600/60 text-slate-900"
                            : zone.key === "B"
                              ? "bg-yellow-500 border-yellow-500/60 text-slate-900"
                              : zone.key === "C"
                                ? "bg-orange-600 border-orange-600/60 text-slate-900"
                                : "bg-red-600 border-red-600/60 text-slate-900"
                          : "border-white/10 bg-slate-950 text-slate-500"
                      }`}
                    >
                      {zone.key} {zone.count}
                    </button>
                  );
                })}
                <span className={`ml-auto text-[9px] font-bold uppercase tracking-wider border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60 ${
                  zoneProv === "measured" ? "text-cyan-400 border-cyan-400/40" : "text-slate-400 border-slate-700/60"
                }`}>
                  {zoneProv === "measured" ? "MEASURED" : "DEFAULT SCORE"}
                </span>
              </div>
              <p className="text-[9px] text-slate-400 leading-snug font-mono mb-2">
                {scoredComponents} scored = {zoneCountsTotal} tiered + {Math.max(0, scoredComponents - totalZone)} withheld{zoneProv === "measured" ? " · machine group/support stiffness from stored run" : " · machine group/support stiffness not recorded — ISO 20816 boundaries withheld"}.
              </p>
            </>
          ) : (
            <EmptyStatusCard
              title="No vibration distribution yet"
              message="Run a vibration diagnostic to score assets into ISO 20816 health zones."
              links={[<MigrationLink />, <TrendAnalyzerLink />]}
            />
          )}
        </div>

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
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="overallVelocityMmS"
                    stroke="#22d3ee"
                    strokeWidth="2"
                    dot={false}
                    fill="#22d3ee"
                    fillOpacity={0.1}
                    name="Overall velocity (mm/s RMS)"
                  />
                  <Line
                    type="monotone"
                    dataKey="envelopeEnergyG"
                    stroke="#fbbf24"
                    strokeWidth="2"
                    dot={false}
                    yAxisId={1}
                    name="Envelope energy (g)"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {latestRun != null && latestRun.machineGroup != null && latestRun.supportStiffness != null && (
            <div className="mt-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
              <span className="inline-flex rounded border border-green-500/40 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-green-400 mr-2">
                ISO 20816 zones
              </span>
              <span className="text-slate-400">
                Boundaries for machine group {latestRun.machineGroup}, support stiffness {latestRun.supportStiffness} · class II bands: A/B 2.3, B/C 4.5, C/D 7.1 mm/s RMS.
              </span>
            </div>
          )}
        </div>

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
                    {disabled ? "Export work order" : "Export work order + attach FFT snapshot"}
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

        {/* VE8: 3-column footer strip — machine specs / sensor telemetry /
         *  maintenance. Operating-state fields live here only (standalone card
         *  removed in Pass 36). Absent fields render muted em-dash + tooltip. */}
        <footer className="border-t border-white/10 bg-slate-950/80 px-4 py-4 mt-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[10px]">
            <div className="rounded-lg border border-white/10 bg-slate-950/50 p-3">
              <p className="text-slate-500 font-bold uppercase tracking-wider mb-2">Machine specs</p>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Motor HP</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.motorHp != null
                      ? String(selectedRunCtx.point.nameplate.motorHp)
                      : <NotRecordedDash title="motor HP not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Motor kW</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.motorKw != null
                      ? String(selectedRunCtx.point.nameplate.motorKw)
                      : <NotRecordedDash title="motor kW not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">RPM</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.rpm != null
                      ? String(selectedRunCtx.point.nameplate.rpm)
                      : <NotRecordedDash title="nameplate RPM not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bearing DE</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.bearingDeModel ?? (
                      <NotRecordedDash title="bearing DE model not recorded" />
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bearing NDE</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.bearingNdeModel ?? (
                      <NotRecordedDash title="bearing NDE model not recorded" />
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Mounting</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.nameplate?.mountingOrientation ?? (
                      <NotRecordedDash title="mounting orientation not recorded" />
                    )}
                  </span>
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/50 p-3">
              <p className="text-slate-500 font-bold uppercase tracking-wider mb-2">Sensor telemetry</p>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Operating state</span>
                  <span className="text-slate-300 font-mono">
                    {latestRun?.operatingState ?? <NotRecordedDash title="operating state not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Load</span>
                  <span className="text-slate-300 font-mono">
                    {latestRun?.loadFactorPercent != null
                      ? `${latestRun.loadFactorPercent}%`
                      : <NotRecordedDash title="load not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Speed</span>
                  <span className="text-slate-300 font-mono">
                    {latestRun?.rpm != null ? `${latestRun.rpm} RPM` : <NotRecordedDash title="speed not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">RPM source</span>
                  <span className="text-slate-300 font-mono">
                    {latestRun?.rpmSource ?? <NotRecordedDash title="RPM source not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Sensor status</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.sensor?.status ?? (
                      <NotRecordedDash title="sensor status not recorded" />
                    )}
                  </span>
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/50 p-3">
              <p className="text-slate-500 font-bold uppercase tracking-wider mb-2">Maintenance</p>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Last inspection</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.maintenance?.lastInspection != null
                      ? new Date(selectedRunCtx.point.maintenance.lastInspection).toLocaleDateString()
                      : <NotRecordedDash title="last inspection not recorded" />}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Open work orders</span>
                  <span className="text-slate-300 font-mono">
                    {selectedRunCtx?.point.maintenance?.openWorkOrders != null
                      ? String(selectedRunCtx.point.maintenance.openWorkOrders)
                      : <NotRecordedDash title="open work orders not recorded" />}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <p className="text-[9px] text-slate-500 mt-3">
            Provenance: values from the latest stored vibration run and nameplate; absent fields are muted, never inferred.
          </p>
        </footer>
      </main>
    </div>
  );
}
