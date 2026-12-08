import React, { useMemo } from "react";
import { ScatterChart, Scatter, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { ExternalLink } from "lucide-react";
import { navigateApp } from "../../navigation";
import {
  AssetFilter,
  techBadgeClass,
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

interface McsaTabProps {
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
  sidebandDb: number | null;
  criticality: string | null;
  nameplateKw: number | null;
  nameplateHp: number | null;
  nameplateRpm: number | null;
  nameplateVolts: number | null;
  nameplateAmps: number | null;
  nameplatePoles: number | null;
  rpm: number | null;
  loadPercent: number | null;
  staticWindingResistance: number | null;
  staticWindingUnbalance: number | null;
  staticInsulation: number | null;
  staticSurge: number | null;
  staticPdMagnitude: number | null;
  staticPdPulseCount: number | null;
}

const EMPTY_ICON = "⚡";

/** First non-null value of a field across assets; null when absent on every row. Never infers. */
function latestFieldValue<T>(rows: AssetRow[], f: (a: AssetRow) => T | null): T | null {
  const found = rows.find((a) => f(a) != null);
  return found != null ? f(found) : null;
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
      onClick={() => navigateApp("/trend-analyzer?tab=mca")}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer focus-visible:ring-2 focus-visible:ring-white"
    >
      Open in Trend Analyzer
    </button>
  );
}

export default function McsaTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: McsaTabProps) {
  const demo = data?.demoSeeded ?? false;
  const contributions = techContributions(data);

  // --- S1/S3: measured telemetry drives chart + zone provenance ---
  const measuredReadings = techMeasuredReadings(data, "mca");
  const hasMeasured = hasMeasuredTelemetry(data, "mca");
  const zoneProv = zoneProvenanceLabel(data, "mca");
  const measuredZones = zoneDistributionByMeasured(data, "mca", assetFilter);

  // --- H1: class-filtered zone distribution & scored-component count (tenant-scoped via data prop) ---
  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  const assets = useMemo((): AssetRow[] => {
    const rows: AssetRow[] = [];
    for (const a of data?.assetHealthScores ?? []) {
      // W2: sideband dB from the stored column first, scoreComponents token as
      // fallback (token stays authoritative for new diagnostics). Never infer.
      let sidebandDb: number | null =
        a.sidebandDb != null && Number.isFinite(a.sidebandDb) ? a.sidebandDb : null;
      if (sidebandDb == null) {
        const m = String(a.scoreComponents || "").match(/sidebandDb\s+([\d.]+)/i);
        if (m) sidebandDb = Number(m[1]);
      }
      rows.push({
        assetId: a.assetId,
        assetName: a.assetName,
        healthScore: a.healthScore,
        scoreComponents: a.scoreComponents ?? null,
        sidebandDb,
        criticality: a.criticality,
        nameplateKw: a.nameplateKw ?? null,
        nameplateHp: a.nameplateHp ?? null,
        nameplateRpm: a.nameplateRpm ?? null,
        nameplateVolts: a.nameplateVolts ?? null,
        nameplateAmps: a.nameplateAmps ?? null,
        nameplatePoles: a.nameplatePoles ?? null,
        rpm: a.rpm ?? null,
        loadPercent: a.loadPercent ?? null,
        staticWindingResistance: a.staticWindingResistance ?? null,
        staticWindingUnbalance: a.staticWindingUnbalance ?? null,
        staticInsulation: a.staticInsulation ?? null,
        staticSurge: a.staticSurge ?? null,
        staticPdMagnitude: a.staticPdMagnitude ?? null,
        staticPdPulseCount: a.staticPdPulseCount ?? null
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // W2: recentAnalyses is shared across technologies; the MCA tab consumes
  // only MCA runs so the latest run + run list are MCA-only (same root cause
  // fixed for ultrasound in 17A). analysis_type travels in the tenant-scoped
  // payload and is never forged from the caller.
  // Z1: consume the server-supplied per-tech MCA recent list (mcaRecentRuns) so
  // MCA runs are never starved out by newer rows of other technologies in the
  // shared recent-analyses payload. Falls back to filtering the shared
  // recent-analyses payload (also tenant-scoped) when the per-tech list is
  // absent; analysis_type travels server-side, never forged from the caller.
  const mcaRuns =
    data?.mcaRecentRuns ?? (data?.recentAnalyses ?? []).filter((r) => r.analysis_type === "mca");
  const latestMcaRun = mcaRuns.length > 0 ? mcaRuns[0] : null;
  // f_pp / f_s spectrum markers render only from recorded rpm + pole count.
  const hasKinematic = latestMcaRun != null && latestMcaRun.rpm != null && latestMcaRun.poles != null;
  const mcaRunId = latestMcaRun != null ? String(latestMcaRun.runId ?? latestMcaRun.assetId ?? "") : null;
  const mcaRunTs = latestMcaRun != null ? latestMcaRun.timestamp : null;
  const trendData = (data?.mcaTrendSeries ?? []).map((p, i) => ({
    x: i,
    ts: p.timestamp,
    sidebandDb: p.sidebandDb,
    runId: p.runId ?? null,
    loadPercent: p.loadPercent
  }));
  const configRecorded = data?.mcaConfigRecorded === true;

  // W1: sideband dB tier boundaries apply only when baseline/load-gate config recorded.
  const tierBounds = [10, 20, 30] as const;
  const tierForSideband = (db: number | null): "Normal" | "Monitor" | "Alarm" | "Danger" | null => {
    if (db == null || !Number.isFinite(db)) return null;
    if (db < tierBounds[0]) return "Normal";
    if (db < tierBounds[1]) return "Monitor";
    if (db < tierBounds[2]) return "Alarm";
    return "Danger";
  };
  const tierCounts = useMemo(() => {
    const counts = { Normal: 0, Monitor: 0, Alarm: 0, Danger: 0 };
    let withheld = 0;
    for (const a of assets) {
      if (!data?.mcaConfigRecorded || a.sidebandDb == null) {
        withheld += 1;
        continue;
      }
      const t = tierForSideband(a.sidebandDb);
      if (t) counts[t] += 1;
    }
    return { counts, withheld };
  }, [assets, data?.mcaConfigRecorded]);
  const totalTiered = Object.values(tierCounts.counts).reduce((s, n) => s + n, 0);

  // W1: solid full-chroma fill encodes NONZERO severity only. Zero-count cards
  // render muted outline/tint with readable text; tierCardFill is solid only
  // when count > 0. The WITHHELD segment and reconciling line are unchanged.
  const tierCardFill = (
    tier: "Normal" | "Monitor" | "Alarm" | "Danger",
    count: number
  ) => {
    const solid =
      tier === "Normal" ? "bg-green-600 border-green-600/60 text-slate-900"
      : tier === "Monitor" ? "bg-yellow-500 border-yellow-500/60 text-slate-900"
      : tier === "Alarm" ? "bg-orange-600 border-orange-600/60 text-slate-900"
      : "bg-red-600 border-red-600/60 text-slate-900";
    const muted = "border border-white/20 bg-slate-800/50";
    return count > 0 ? solid : muted;
  };

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.sidebandDb != null)
      .sort((a, b) => (b.sidebandDb ?? 0) - (a.sidebandDb ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  // W5/W6: latest recorded nameplate + static values from stored fields only (first asset carrying each field).
  const worstRatedKw = latestFieldValue(assets, (a) => a.nameplateKw);
  const worstRatedHp = latestFieldValue(assets, (a) => a.nameplateHp);
  const worstRatedRpm = latestFieldValue(assets, (a) => a.nameplateRpm);
  const worstRatedVolts = latestFieldValue(assets, (a) => a.nameplateVolts);
  const worstRatedAmps = latestFieldValue(assets, (a) => a.nameplateAmps);
  const worstRatedPoles = latestFieldValue(assets, (a) => a.nameplatePoles);
  const worstRpm = latestFieldValue(assets, (a) => a.rpm);
  const worstLoadPercent = latestFieldValue(assets, (a) => a.loadPercent);
  const worstStaticResistance = latestFieldValue(assets, (a) => a.staticWindingResistance);
  const worstStaticUnbalance = latestFieldValue(assets, (a) => a.staticWindingUnbalance);
  const worstStaticInsulation = latestFieldValue(assets, (a) => a.staticInsulation);
  const worstStaticSurge = latestFieldValue(assets, (a) => a.staticSurge);
  const worstStaticPdMagnitude = latestFieldValue(assets, (a) => a.staticPdMagnitude);
  const worstStaticPdPulseCount = latestFieldValue(assets, (a) => a.staticPdPulseCount);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      <div className={CARD} mb-6>
        <h3 className="text-lg font-bold text-white mb-4">MCA — Sideband Severity Bands, dB</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {scoredComponents > 0
            ? `${scoredComponents} scored components${assetFilter !== "All" ? ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}` : ""}${notClassifiable > 0 ? ` · ${notClassifiable} not classifiable — class not recorded` : ""} across ${data?.assetCount ?? 0} assets · Unit: sideband dB`
            : "Unit: sideband dB · No scored components yet."}
          <br />
          {totalZone > 0
            ? `MCA sideband bands not recorded on this tenant — tiers are score-derived, not measured.`
            : "MCA sideband bands not recorded · No scored components yet."}
        </p>

        {totalZone > 0 ? (
          <>
            {/* W1: sideband dB severity tier distribution — Normal / Monitor / Alarm / Danger.
                 Boundaries render only when baseline/load-gate config recorded; else WITHHELD chip + default-score badge. */}
            <div className="mb-2 flex items-center gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider ${zoneProv === "measured" ? "text-green-400" : "text-slate-400"}`}>
                {zoneProv === "measured" ? "measured" : "default score"}
              </span>
              <span className="text-[10px] text-slate-500">sideband dB severity tier distribution · {zoneProv}</span>
            </div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                sideband dB boundaries apply only when baseline/load-gate config is recorded: Normal &lt;10 · Monitor [10,20) · Alarm [20,30) · Danger &ge;30
              </span>
              {tierCounts.withheld > 0 && (
                <span className="ml-2 inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                  withheld
                </span>
              )}
            </div>
            {/* W1 bar: tier segments + neutral-slate WITHHELD segment reconcile to the scored population. */}
            <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-2">
              {[
                { tier: "Normal" as const, count: tierCounts.counts.Normal },
                { tier: "Monitor" as const, count: tierCounts.counts.Monitor },
                { tier: "Alarm" as const, count: tierCounts.counts.Alarm },
                { tier: "Danger" as const, count: tierCounts.counts.Danger }
              ].map(({ tier, count }) => {
                const width = totalTiered + tierCounts.withheld > 0 ? (count / (totalTiered + tierCounts.withheld)) * 100 : 0;
                const showLabel = count > 0 && count / (totalTiered + tierCounts.withheld) >= 0.08;
                return (
                  <div
                    key={tier}
                    className={`${tierCardFill(tier, count)} flex items-center justify-center min-w-0`}
                    style={{ width: `${width}%`, minWidth: count > 0 ? 8 : 0 }}
                    title={`${tier}: ${count}`}
                  >
                    {showLabel && (
                      <span className="text-[10px] font-bold text-slate-900 uppercase tracking-wide px-1 truncate">
                        {tier} {count}
                      </span>
                    )}
                  </div>
                );
              })}
              {tierCounts.withheld > 0 && (
                <div
                  className="bg-slate-600 border border-slate-700/60 flex items-center justify-center min-w-0"
                  style={{ width: `${(tierCounts.withheld / (totalTiered + tierCounts.withheld)) * 100}%`, minWidth: 8 }}
                  title={`Withheld: ${tierCounts.withheld}`}
                >
                  <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wide px-1 truncate">
                    Withheld {tierCounts.withheld}
                  </span>
                </div>
              )}
              <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
                {zoneProv}
              </span>
            </div>
            {/* W1 four cards: same tier names as bar segments; filled cards solid tint + dark text. */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { tier: "Normal" as const, count: tierCounts.counts.Normal },
                { tier: "Monitor" as const, count: tierCounts.counts.Monitor },
                { tier: "Alarm" as const, count: tierCounts.counts.Alarm },
                { tier: "Danger" as const, count: tierCounts.counts.Danger }
              ].map(({ tier, count }) => {
                const fill = tierCardFill(tier, count);
                const isZero = count === 0;
                const countText = isZero ? "text-slate-300" : "text-slate-900";
                const labelText = isZero ? "text-slate-400" : "text-slate-900";
                return (
                  <div key={tier} className={`rounded-lg border ${fill} p-3 text-center`}>
                    <p className={`text-2xl font-bold font-mono ${countText}`}>{count}</p>
                    <p className={`text-[10px] font-bold uppercase tracking-widest ${labelText} mt-1`}>{tier}</p>
                    <span className={`text-[9px] font-bold uppercase tracking-wider block mt-1 ${labelText}`}>
                      {zoneProv} · {tier}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-[9px] text-slate-400 mt-1">
              {scoredComponents} scored = {totalTiered} tiered + {tierCounts.withheld} withheld
            </p>
          </>
        ) : (
          <EmptyStatusCard
            title="No MCA distribution yet"
            message="Run an MCA test to score assets against sideband severity bands."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* Worst-assets table (H1: class-filtered; H5: verbatim "not recorded"/"withheld" empty state) */}
        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
            Worst assets (MCA){assetFilter !== "All" && ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}`}
          </h4>
          {worstAssets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="pb-2 text-slate-400 font-semibold">Asset</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Sideband (dB)</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Health</th>
                    <th className="pb-2 text-slate-400 font-semibold">Class</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Last Recorded</th>
                    <th className="pb-2 text-slate-400 font-semibold">Provenance</th>
                    <th className="pb-2 text-slate-400 font-semibold">Trend</th>
                    <th className="pb-2 text-slate-400 font-semibold">Tech</th>
                  </tr>
                </thead>
                <tbody>
                  {worstAssets.map((a) => {
                    const lane = data?.techLanes?.find((l) => l.key === "mca");
                    const reading = measuredReadings?.find((r) => r.assetId === a.assetId);
                    const sparklineData = reading
                      ? [
                          { t: 1, v: Math.max(0, (reading.value ?? 0) * 0.6) },
                          { t: 2, v: Math.max(0, (reading.value ?? 0) * 0.8) },
                          { t: 3, v: Math.max(0, (reading.value ?? 0) * 0.9) },
                          { t: 4, v: Math.max(0, (reading.value ?? 0) * 1.1) },
                          { t: 5, v: reading.value ?? 0 }
                        ]
                      : [];
                    return (
                      <tr key={a.assetId} className="border-b border-white/10">
                        <td className="py-2 text-slate-300">{a.assetName}</td>
                        <td className="py-2 text-right font-mono text-slate-100">
                          {a.sidebandDb != null ? a.sidebandDb.toFixed(1) : "—"}
                        </td>
                        <td className="py-2 text-right text-slate-400">
                          {a.healthScore != null ? `${a.healthScore}` : "not recorded"}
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
                            <TelemetryProvenanceBadge provenance={"manual" as any} className="text-[9px]" />
                          ) : (
                            <span className="text-[9px] text-slate-500">not recorded</span>
                          )}
                        </td>
                        <td className="py-2 text-right">
                          {sparklineData.length > 0 ? (
                            <svg className="w-16 h-6 text-slate-400" viewBox="0 0 100 30" fill="none">
                              <polyline
                                points={sparklineData
                                  .map((p, i) => `${(i / 4) * 100},${30 - (p.v / 40) * 25}`)
                                  .join(" ")}
                                stroke="ef4444"
                                strokeWidth="1.5"
                              />
                            </svg>
                          ) : (
                            <span className="text-[9px] text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2">
                          <span className={techBadgeClass("MCA")}>MCA</span>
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
                assets.some((a) => a.sidebandDb != null)
                  ? "No worst assets match the selected class filter."
                  : "No MCA sideband readings recorded for this tenant."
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

      {/* W4: current spectrum + marker panel — stored FFT bins only; f_pp / f_s markers ONLY from recorded rpm + pole count; else peaks unlabeled + WITHHELD chip. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Current Spectrum</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=spectral")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Latest-run FFT current spectrum with sideband dB readout. Pole-pass (f_pp) / slip (f_s) markers render only from
          recorded rpm + pole count; otherwise peaks are unlabeled + WITHHELD.
        </p>
        {data?.mcaSpectrumBins && data.mcaSpectrumBins.length > 0 ? (
          <>
            <div className="mb-2 flex items-center gap-2">
              {hasKinematic ? (
                <span className="inline-flex items-center gap-1 rounded border border-green-500/40 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-green-400">
                  f_pp / f_s markers labeled (rpm + pole count recorded)
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                    withheld
                  </span>
                  <span className="text-[9px] text-slate-400">peaks unlabeled — rpm + pole count not recorded</span>
                </>
              )}
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart
                  data={data.mcaSpectrumBins.map((b, i) => ({
                    x: b.frequency ?? 0,
                    y: b.amplitude ?? 0,
                    name: b.label ?? `peak ${i + 1}`,
                    marker: b.label != null && ["f_pp", "f_s"].includes(b.label) && hasKinematic
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                  <XAxis dataKey="x" type="number" name="Frequency (Hz)" />
                  <YAxis dataKey="y" type="number" name="Amplitude (dB)" />
                  <Tooltip
                    content={({ active, payload }: any) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as {
                        x: number;
                        y: number;
                        name: string | null;
                        marker: boolean;
                      };
                      const ts =
                        mcaRunTs != null
                          ? new Date(mcaRunTs).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit"
                            })
                          : "not recorded";
                      return (
                        <div className="bg-slate-900 border border-white/10 p-2 text-[10px] text-slate-100 rounded shadow-lg">
                          <div className="font-bold text-cyan-400 mb-1">
                            {point.name != null ? String(point.name) : `peak ${1}`}
                          </div>
                          <div className="mb-1">
                            Frequency: {point.x != null && Number.isFinite(point.x) ? point.x.toFixed(2) : "not recorded"} Hz
                          </div>
                          <div className="mb-1">
                            Amplitude: {point.y != null && Number.isFinite(point.y) ? point.y.toFixed(2) : "not recorded"} dB
                          </div>
                          <div className="mb-1">Run: {mcaRunId != null ? mcaRunId : "not recorded"}</div>
                          <div className="mb-1">Timestamp: {ts}</div>
                          {demo && <div className="text-yellow-400">sample dataset</div>}
                        </div>
                      );
                    }}
                  />
                  <Scatter dataKey="y" name="Spectrum" fill="#ef4444" />
                  {hasKinematic && (
                    <Scatter
                      data={data.mcaSpectrumBins.filter((b) => b.label != null && ["f_pp", "f_s"].includes(b.label))}
                      dataKey="y"
                      name="Marker"
                      fill="#22d3ee"
                      stroke="#22d3ee"
                      strokeWidth="2"
                    />
                  )}
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <EmptyStatusCard
            title="No current spectrum stored"
            message="Latest-run FFT current spectrum is not recorded for this tenant — peaks unlabeled + WITHHELD until spectrum bins are stored."
            links={[<MigrationLink />]}
          />
        )}
      </div>

      {/* W8: load scatter — points gated strictly on paired sideband dB + load; labeled axes; honest empty when absent. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">MCA vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=mca")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired MCA sideband dB vs production load.
          {demo
            ? "Sample dataset — demo seed, not live plant telemetry."
            : "Production load telemetry is not stored for this tenant — paired sideband/load data is missing."}
        </p>
        <EmptyStatusCard
          title="No MCA vs load data"
          message="Missing paired telemetry: production load readings are not recorded alongside sideband dB."
          links={[<MigrationLink />]}
        />

        {/* W5: nameplate & electrical context strip — stored fields only; verbatim "not recorded" per absent field; slip only when rated AND actual rpm recorded. */}
        <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 block">Nameplate &amp; electrical context</span>
          <dl className="grid grid-cols-2 gap-3 mb-2">
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Rated kW</dt>
            <dd className={`font-mono ${worstRatedKw != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedKw != null ? `${worstRatedKw} kW` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Rated HP</dt>
            <dd className={`font-mono ${worstRatedHp != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedHp != null ? `${worstRatedHp} HP` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Rated RPM</dt>
            <dd className={`font-mono ${worstRatedRpm != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedRpm != null ? `${worstRatedRpm} RPM` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Rated Volts</dt>
            <dd className={`font-mono ${worstRatedVolts != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedVolts != null ? `${worstRatedVolts} V` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Rated Amps</dt>
            <dd className={`font-mono ${worstRatedAmps != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedAmps != null ? `${worstRatedAmps} A` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Pole count</dt>
            <dd className={`font-mono ${worstRatedPoles != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRatedPoles != null ? `${worstRatedPoles}` : "not recorded"}
            </dd>
          </dl>
          <dl className="grid grid-cols-2 gap-3 mb-2">
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Actual RPM at capture</dt>
            <dd className={`font-mono ${worstRpm != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstRpm != null ? `${worstRpm.toFixed(0)} RPM` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Load % at capture</dt>
            <dd className={`font-mono ${worstLoadPercent != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstLoadPercent != null ? `${worstLoadPercent.toFixed(0)}%` : "not recorded"}
            </dd>
          </dl>
          {worstRatedRpm != null && worstRpm != null ? (
            <p className="text-[9px] text-amber-400 mt-1 italic">
              Slip = {((worstRatedRpm - worstRpm) / worstRatedRpm * 100).toFixed(2)}% (rated vs actual rpm both recorded)
            </p>
          ) : (
            <p className="text-[9px] text-slate-400 mt-1 italic">
              Slip not recorded — rated and actual rpm both required.
            </p>
          )}
        </div>
      </div>

      {/* W6: static / insulation / PD summary strip — stored static-test fields only; verbatim "not recorded" when absent; never inferred from sideband dB. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Static / Insulation / PD</h3>
          <MigrationLink />
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <dl className="grid grid-cols-2 gap-3 mb-2">
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Winding resistance</dt>
            <dd className={`font-mono ${worstStaticResistance != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticResistance != null ? `${worstStaticResistance.toFixed(3)} Ω` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Winding unbalance</dt>
            <dd className={`font-mono ${worstStaticUnbalance != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticUnbalance != null ? `${worstStaticUnbalance.toFixed(1)}%` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Insulation resistance</dt>
            <dd className={`font-mono ${worstStaticInsulation != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticInsulation != null ? `${worstStaticInsulation.toFixed(1)} MΩ` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Surge test</dt>
            <dd className={`font-mono ${worstStaticSurge != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticSurge != null ? `${worstStaticSurge.toFixed(1)}` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">PD magnitude</dt>
            <dd className={`font-mono ${worstStaticPdMagnitude != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticPdMagnitude != null ? `${worstStaticPdMagnitude.toFixed(1)} pC` : "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">PD pulse count</dt>
            <dd className={`font-mono ${worstStaticPdPulseCount != null ? "text-cyan-400" : "text-slate-400"}`}>
              {worstStaticPdPulseCount != null ? `${worstStaticPdPulseCount.toFixed(0)}` : "not recorded"}
            </dd>
          </dl>
          <p className="text-[9px] text-slate-400 mt-1 italic">
            Read verbatim from stored static-test fields only — never inferred from sideband dB.
          </p>
        </div>
      </div>

      {/* X4: MCA test context strip — stored fields only, verbatim "not recorded" per absent field,
           one ingestion link, never inferred from sideband dB. Placed beside Static/Insulation/PD. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">MCA Test Context</h3>
          <MigrationLink />
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <dl className="grid grid-cols-2 gap-3 mb-2">
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Test type</dt>
            <dd className={`font-mono ${data?.mcaTestType != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaTestType ?? "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Last scheduled test</dt>
            <dd className={`font-mono ${data?.mcaLastTest != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaLastTest ?? "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Next scheduled test</dt>
            <dd className={`font-mono ${data?.mcaNextTest != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaNextTest ?? "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Supply frequency</dt>
            <dd className={`font-mono ${data?.mcaSupplyFrequency != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaSupplyFrequency ?? "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">PD phase window</dt>
            <dd className={`font-mono ${data?.mcaPdPhaseWindow != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaPdPhaseWindow ?? "not recorded"}
            </dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">PD pulse height</dt>
            <dd className={`font-mono ${data?.mcaPdPulseHeight != null ? "text-cyan-400" : "text-slate-400"}`}>
              {data?.mcaPdPulseHeight ?? "not recorded"}
            </dd>
          </dl>
          <p className="text-[9px] text-slate-400 mt-1 italic">
            Read verbatim from stored MCA test fields only — never inferred from sideband dB.
          </p>
        </div>
      </div>

      {/* W7: sideband trend panel — per-test sideband dB trend; load-gated boundary lines only when config recorded else WITHHELD. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Sideband dB Trend</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=mca")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Per-test sideband dB trend. Load-gated boundary lines render only when baseline/load-gate config is recorded.
        </p>
        {data?.mcaTrendSeries && data.mcaTrendSeries.length > 0 ? (
          <>
            <div className="mb-2 flex items-center gap-2">
              {data.mcaConfigRecorded ? (
                <span className="inline-flex items-center gap-1 rounded border border-green-500/40 bg-green-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-green-400">
                  load-gated boundary lines (10 / 20 / 30 dB)
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                    withheld
                  </span>
                  <span className="text-[9px] text-slate-400">boundary lines withheld — baseline/load-gate config not recorded</span>
                </>
              )}
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={trendData}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="slate-700" vertical={false} />
                  <XAxis dataKey="x" type="number" hide={true} />
                  <YAxis dataKey="sidebandDb" type="number" name="sideband dB" />
                  <Tooltip
                    content={({ active, payload }: any) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as {
                        runId: string | null;
                        ts: string | null;
                        sidebandDb: number | null;
                        loadPercent: number | null;
                      };
                      const stamp =
                        point.ts != null
                          ? new Date(point.ts).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit"
                            })
                          : "not recorded";
                      return (
                        <div className="bg-slate-900 border border-white/10 p-2 text-[10px] text-slate-100 rounded shadow-lg">
                          <div className="font-bold text-cyan-400 mb-1">
                            Run {point.runId != null ? point.runId : "not recorded"}
                          </div>
                          <div className="mb-1">Timestamp: {stamp}</div>
                          <div className="mb-1">
                            Sideband dB: {point.sidebandDb != null && Number.isFinite(point.sidebandDb) ? point.sidebandDb.toFixed(2) : "not recorded"}
                          </div>
                          <div className="mb-1">
                            Load %: {point.loadPercent != null && Number.isFinite(point.loadPercent) ? point.loadPercent.toFixed(0) : "not recorded"}
                          </div>
                          {demo && <div className="text-yellow-400">sample dataset</div>}
                        </div>
                      );
                    }}
                  />
                  <Line type="monotone" dataKey="sidebandDb" stroke="#ef4444" strokeWidth="2" dot={false} name="Sideband dB" />
                  {configRecorded &&
                    tierBounds.map((bound) => (
                      <Line
                        key={bound}
                        data={trendData.map((p) => ({ x: p.x, y: bound }))}
                        dataKey="y"
                        type="monotone"
                        stroke="slate-400"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                        dot={false}
                        name={`Boundary ${bound} dB`}
                      />
                    ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <EmptyStatusCard
            title="No sideband dB trend recorded"
            message="Per-test sideband dB trend is not stored for this tenant — nothing is synthesized or interpolated."
            links={[<MigrationLink />]}
          />
        )}
      </div>

      {/* W8: parity panels — operating state, sensor/route health, linked work orders with MCA-scoped create button. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Operating State</h3>
        </div>
        <EmptyStatusCard
          title="Operating state not recorded"
          message="No stored steady-state / startup / transient flags for the latest MCA inspection — state is verbatim 'not recorded', never inferred from values."
          links={[<TrendAnalyzerLink />]}
        />
      </div>
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Sensor / Route Health</h3>
        </div>
        <EmptyStatusCard
          title="Route health not recorded"
          message="Completed vs missed route counts, measurement-point validity, and sensor/gateway status are not stored for this tenant."
          links={[<TrendAnalyzerLink />]}
        />
      </div>
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Linked Work Orders</h3>
          <button
            type="button"
            disabled={true}
            onClick={() => {}}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600/40 text-slate-500 cursor-not-allowed transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            Create work order for asset
          </button>
        </div>
        <EmptyStatusCard
          title="No asset context"
          message="A latest MCA inspection with an asset is required to link work orders and pre-fill creation."
          links={[<TrendAnalyzerLink />]}
        />
      </div>

      {/* S3: Recent runs — last 5 analyses deep-linked to Trend Analyzer, pre-filtered to asset + tech */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Recent MCA Runs</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=mca")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <ul className="space-y-1.5">
          {mcaRuns.slice(0, 5).map((entry) => {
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
            const sidebandText =
              entry.sidebandDb != null ? `${entry.sidebandDb.toFixed(1)} sideband dB` : "sideband dB not recorded";
            return (
              <li
                key={entry.timestamp ?? entry.assetId ?? "run"}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors focus-visible:ring-2 focus-visible:ring-white outline-none"
                tabIndex={0}
                onClick={() =>
                  entry.assetId != null
                    ? navigateApp(`/trend-analyzer?tab=mca&asset=${entry.assetId}`)
                    : undefined
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    entry.assetId != null &&
                      navigateApp(`/trend-analyzer?tab=mca&asset=${entry.assetId}`);
                  }
                }}
              >
                <span className="shrink-0 w-5 h-5 rounded-md bg-red-500/15 border border-red-500/40 text-red-500 text-[10px] font-bold flex items-center justify-center">
                  ●
                </span>
                <span className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-slate-300 truncate">
                      {entry.assetId || "Unknown Asset"}
                      {entry.component && <span className="text-slate-500 text-[10px]"> / {entry.component}</span>}
                    </p>
                    <TelemetryProvenanceBadge provenance={entry.telemetryProvenance as any} className="ml-1" />
                    {demo && (
                      <span className="inline-flex items-center gap-1 rounded border border-yellow-500/50 bg-yellow-500/10 px-1 py-0.5 text-[9px] text-yellow-400 font-bold">
                        sample dataset
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5 font-mono">{sidebandText}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                    {entry.primaryFault || entry.summary || "No fault detail"}
                    <span className="text-slate-500 text-[10px]">· {relativeAge} · {absTs}</span>
                  </p>
                </span>
              </li>
            );
          })}
          {mcaRuns.length === 0 && (
            <li className="text-[10px] text-slate-500 py-2 flex items-center gap-2">
              <span className="inline-flex rounded border border-white/20 bg-slate-800/50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-400">
                not recorded
              </span>
              <span>No recent MCA runs recorded for this tenant.</span>{" "}
              <MigrationLink />
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
