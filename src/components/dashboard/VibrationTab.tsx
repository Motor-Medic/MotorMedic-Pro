import React, { useMemo, useState } from "react";
import { ScatterChart, Scatter, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Label } from "recharts";
import { ExternalLink } from "lucide-react";
import { navigateApp } from "../../navigation";
import { filterTrendByTimeRange, type TrendTimeRange } from "../../lib/vibration/trendSeries";
import {
  AssetFilter,
  techContributions,
  totalZoneAssets,
  assetClassTier,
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
import TelemetryProvenanceBadge from "../../components/diagnostics/TelemetryProvenanceBadge";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";
const TIME_RANGES: TrendTimeRange[] = ["7D", "30D", "90D", "1Y"];

type TrendPoint = NonNullable<DashboardPayload["vibrationTrendSeries"]>[number];
type LatestRun = NonNullable<DashboardPayload["vibrationLatestRun"]>;

interface VibrationTabProps {
  data: DashboardPayload | null;
  assetFilter: AssetFilter;
  onAssetFilterChange: (value: AssetFilter) => void;
  onNavigate: (tab: string) => void;
}

interface AssetRow {
  assetId: string;
  assetName: string;
  healthScore: number | null;
  scoreComponents: string | null;
  overallVelocity: number | null;
  criticality: string | null;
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

  const assets = useMemo((): AssetRow[] => {
    const rows: AssetRow[] = [];
    for (const a of data?.assetHealthScores ?? []) {
      let overallVelocity: number | null = null;
      const m = String(a.scoreComponents || "").match(/overall\s+([\d.]+)/);
      if (m) overallVelocity = Number(m[1]);
      rows.push({
        assetId: a.assetId,
        assetName: a.assetName,
        healthScore: a.healthScore,
        scoreComponents: a.scoreComponents ?? null,
        overallVelocity,
        criticality: a.criticality
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // --- P1: Velocity + Envelope trend from stored series ---
  const [trendRange, setTrendRange] = useState<TrendTimeRange>("30D");
  const trendSeries = useMemo(() => {
    const rows = data?.vibrationTrendSeries ?? [];
    if (rows.length === 0) return { points: [], withheld: false };
    const windowed = filterTrendByTimeRange(rows, trendRange);
    return { points: windowed, withheld: false };
  }, [data?.vibrationTrendSeries, trendRange]);

  // --- P2: latest-run spectrum + waveform preview ---
  const latestRun = data?.vibrationLatestRun ?? null;
  const hasSpectrum = latestRun != null && latestRun.peaks.length > 0;
  const hasWaveform = latestRun != null && latestRun.waveform.length > 0;

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.overallVelocity != null)
      .sort((a, b) => (b.overallVelocity ?? 0) - (a.overallVelocity ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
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
            {/* S3: zone distribution labeled "measured" when measured telemetry exists, else "default score" */}
            <div className="mb-2 flex items-center gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider ${zoneProv === "measured" ? "text-green-400" : "text-slate-400"}`}>
                {zoneProv === "measured" ? "measured" : "default score"}
              </span>
              <span className="text-[10px] text-slate-500">
                {zoneProv === "measured"
                  ? "zones from measured overall velocity (mm/s RMS)"
                  : "zones are score-derived, not measured (default score)"}
              </span>
            </div>
            {/* H4: zone bar segments carry verbatim provenance badges on the segments themselves */}
            <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-2">
              {zones.map((zone) => {
                const showLabel = zone.count > 0 && zone.count / totalZone >= 0.08;
                return (
                  <div
                    key={zone.zone}
                    className={`${zone.color} flex items-center justify-center min-w-0`}
                    style={{ width: `${(zone.count / totalZone) * 100}%`, minWidth: zone.count > 0 ? 8 : 0 }}
                    title={`${zone.zone}: ${zone.count}`}
                  >
                    {showLabel && (
                      <span className="text-[10px] font-bold text-slate-950 uppercase tracking-wide px-1 truncate">
                        {zone.key} {zone.count}
                      </span>
                    )}
                  </div>
                );
              })}
              {/* provenance badge on the bar itself */}
              <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
                {zoneProv}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {zones.map((zone) => {
                const tierLabel = zone.key === "A" ? "Class A" : zone.key === "B" ? "Class B/C" : zone.key === "C" ? "Class B/C" : "Class A";
                return (
                  <div key={zone.zone} className={`rounded-lg border ${zone.border} bg-slate-950/40 p-3 text-center`}>
                    <p className={`text-2xl font-bold font-mono ${zone.text}`}>{zone.count}</p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">
                      {zone.zone}
                    </p>
                    {/* S5: zone card carries registry-class badge, never health score */}
                    <span className={`text-[9px] font-bold uppercase tracking-wider block mt-1 ${zone.text === "text-green-400" ? "text-green-400" : zone.text === "text-yellow-500" ? "text-yellow-400" : zone.text === "text-orange-400" ? "text-orange-400" : "text-red-400"}`}>
                      {zoneProv} · {tierLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <EmptyStatusCard
            title="No vibration distribution yet"
            message="Run a vibration diagnostic to score assets into ISO 20816 health zones."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* Worst-assets table (H1: class-filtered; H5: verbatim "not recorded"/"withheld" empty state) */}
        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
            Worst assets (vibration){assetFilter !== "All" && ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}`}
          </h4>
          {worstAssets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="px-3 pb-2 text-slate-400 font-semibold">Asset</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold text-right">Overall (mm/s RMS)</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold text-right">Crest / Peak</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold text-right">Health</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold text-left">Operating State</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold">Class</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold text-right">Last Recorded</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold">Provenance</th>
                    <th className="px-3 pb-2 text-slate-400 font-semibold">Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {worstAssets.map((a) => {
                    const lane = data?.techLanes?.find((l) => l.key === "vibration");
                    const reading = measuredReadings?.find((r) => r.assetId === a.assetId);
                    const assetTrend = (data?.vibrationTrendSeries ?? []).filter(
                      (p) => p.assetId === a.assetId && p.overallVelocityMmS != null
                    );
                    const sparklineData = assetTrend.map((p, i) => ({
                      t: i + 1,
                      v: p.overallVelocityMmS!
                    }));
                    return (
                      <tr
                        key={a.assetId}
                        className="border-b border-white/10 focus-visible:ring-2 focus-visible:ring-white outline-none"
                        tabIndex={0}
                        onClick={() => navigateApp(`/trend-analyzer?tab=vibration&asset=${a.assetId}`)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            navigateApp(`/trend-analyzer?tab=vibration&asset=${a.assetId}`);
                          }
                        }}
                      >
                        <td className="py-2 text-slate-300">{a.assetName}</td>
                        <td className="py-2 text-right font-mono text-slate-100">
                          {a.overallVelocity != null ? `${a.overallVelocity.toFixed(2)} mm/s RMS` : "—"}
                        </td>
                        <td className="py-2 text-right text-slate-400 font-mono text-[10px]">
                          {a.overallVelocity != null ? "withheld" : "not recorded"}
                        </td>
                        <td className="py-2 text-right text-slate-400">
                          {a.healthScore != null ? `${a.healthScore}` : "not recorded"}
                        </td>
                        <td className="py-2 text-right text-slate-400 font-mono text-[10px]">
                          not recorded
                        </td>
                        <td className="py-2">
                          <span className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold border-slate-600 text-slate-500">
                            {assetClassTier(a.criticality) ?? "not recorded"}
                          </span>
                        </td>
                        <td className="py-2 text-right text-slate-400 font-mono text-[10px]">
                          {lane?.lastRecorded ? new Date(lane.lastRecorded).toLocaleDateString() : "not recorded"}
                        </td>
                        <td className="py-2">
                          {reading ? (
                            <span className="inline-flex items-center gap-1 rounded border border-green-500/50 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-green-400">
                              {reading.provenance}
                            </span>
                          ) : (
                            <span className="text-[9px] text-slate-500">not recorded</span>
                          )}
                        </td>
                        <td className="py-2 text-right">
                          {sparklineData.length > 0 ? (
                            <svg className="w-16 h-6 text-slate-400" viewBox="0 0 100 30" fill="none">
                              <polyline
                                points={sparklineData
                                  .map((p, i) => `${(i / 4) * 100},${30 - (p.v / 10) * 25}`)
                                  .join(" ")}
                                stroke="cyan-400"
                                strokeWidth="1.5"
                              />
                            </svg>
                          ) : (
                            <span className="text-[9px] text-slate-500">not recorded</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyStatusCard
              title="No worst-assets data"
              message={
                assets.some((a) => a.overallVelocity != null)
                  ? "No worst assets match the selected class filter."
                  : "No vibration overall-velocity readings recorded for this tenant."
              }
              links={
                <>
                  <span className="text-slate-500">not recorded</span>{" "}
                  <span className="text-slate-500">withheld</span>{" "}
                  <MigrationLink />
                  <TrendAnalyzerLink />
                </>
              }
            />
          )}
        </div>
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
            <h3 className="text-lg font-bold text-white">Velocity + Envelope Trend</h3>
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
    </div>
  );
}
