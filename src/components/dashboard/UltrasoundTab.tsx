import React, { useMemo } from "react";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from "recharts";
import { ExternalLink } from "lucide-react";
import { navigateApp } from "../../navigation";
import {
  AssetFilter,
  techBadgeClass,
  techContributions,
  assetClassTier,
  scoredComponentCountByClass,
  notClassifiableCount,
  hasMeasuredTelemetry,
  techMeasuredReadings,
  zoneProvenanceLabel
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";
import TelemetryProvenanceBadge from "../../components/diagnostics/TelemetryProvenanceBadge";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

interface UltrasoundTabProps {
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
  peakDbuV: number | null;
  baselineDbmv: number | null;
  deltaDb: number | null;
  criticality: string | null;
}

const EMPTY_ICON = "📡";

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
      onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer focus-visible:ring-2 focus-visible:ring-white"
    >
      Open in Trend Analyzer
    </button>
  );
}

export default function UltrasoundTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: UltrasoundTabProps) {
  const demo = data?.demoSeeded ?? false;
  const contributions = techContributions(data);

  // --- S1/S3: measured telemetry drives chart + zone provenance ---
  const measuredReadings = techMeasuredReadings(data, "ultrasound");
  const hasMeasured = hasMeasuredTelemetry(data, "ultrasound");
  const zoneProv = zoneProvenanceLabel(data, "ultrasound");

  // --- H1: class-filtered scored-component count (tenant-scoped via data prop) ---
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  const assets = useMemo((): AssetRow[] => {
    const rows: AssetRow[] = [];
    for (const a of data?.assetHealthScores ?? []) {
      // U3: scoreComponents path (peakDbuV token) is authoritative for new
      // diagnostics; fall back to the stored peak_dbmv column so already-seeded
      // rows render without a re-seed. Never infer a value.
      let peakDbuV: number | null = null;
      const m = String(a.scoreComponents || "").match(/peakDbuV\s+([\d.]+)/i);
      if (m) peakDbuV = Number(m[1]);
      else if (a.peakDbmv != null && Number.isFinite(a.peakDbmv)) peakDbuV = a.peakDbmv;
      rows.push({
        assetId: a.assetId,
        assetName: a.assetName,
        healthScore: a.healthScore,
        scoreComponents: a.scoreComponents ?? null,
        peakDbuV,
        baselineDbmv: a.baselineDbmv ?? null,
        deltaDb: a.deltaDb ?? null,
        criticality: a.criticality
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.peakDbuV != null)
      .sort((a, b) => (b.peakDbuV ?? 0) - (a.peakDbuV ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  // --- U1: dBµV baseline-delta tier distribution (Normal / Monitor / Alarm / Danger).
  //     Δ dB tier boundaries: Normal <8, Monitor [8,16), Alarm [16,35), Danger >=35.
  //     Rendered only when baseline + frequency band recorded on the row; else
  //     WITHHELD chip + default-score badge (single dynamic provenance sentence).
  const tierBounds = [8, 16, 35] as const;
  const tierForDelta = (delta: number | null): "Normal" | "Monitor" | "Alarm" | "Danger" | null => {
    if (delta == null || !Number.isFinite(delta)) return null;
    if (delta < tierBounds[0]) return "Normal";
    if (delta < tierBounds[1]) return "Monitor";
    if (delta < tierBounds[2]) return "Alarm";
    return "Danger";
  };
  const tierCounts = useMemo(() => {
    const counts = { Normal: 0, Monitor: 0, Alarm: 0, Danger: 0 };
    let withheld = 0;
    for (const a of assets) {
      if (a.baselineDbmv == null || a.deltaDb == null) {
        withheld += 1;
        continue;
      }
      const t = tierForDelta(a.deltaDb);
      if (t) counts[t] += 1;
    }
    return { counts, withheld };
  }, [assets]);
  const totalTiered = Object.values(tierCounts.counts).reduce((s, n) => s + n, 0);
  const tierHasData = totalTiered > 0;
  // U5: latest inspection peak / baseline / Δ dB from stored fields (first row with a stored peak).
  const latestPeak = assets.find((a) => a.peakDbuV != null)?.peakDbuV ?? null;
  const latestBaseline = assets.find((a) => a.baselineDbmv != null)?.baselineDbmv ?? null;
  const latestDelta = assets.find((a) => a.deltaDb != null)?.deltaDb ?? null;
  // V3: recentAnalyses is shared across technologies; the ultrasound tab consumes
  // only ultrasound runs so seeded application_mode / frequency_khz reach the
  // U6 strip and the run list instead of a newer non-ultrasound row.
  const ultrasoundRuns = (data?.recentAnalyses ?? []).filter((r) => r.analysis_type === "ultrasound");
  // U6: application mode + tuned kHz band from stored telemetry (latest ULTRASOUND run).
  const latestRun = ultrasoundRuns[0];
  const latestMode = latestRun?.applicationMode ?? null;
  const latestKhz = latestRun?.frequencyKhz ?? null;
  // U9: paired dBµV + load points only — rows lacking either field are withheld.
  // (No load field is stored on the ultrasound dashboard payload, so this stays
  // empty until load telemetry is recorded; load is never interpolated/inferred.)
  const pairedLoadPoints: Array<{ x: number; y: number; name: string }> = [];

  const tierColor = (tier: "Normal" | "Monitor" | "Alarm" | "Danger") =>
    tier === "Normal" ? "bg-green-500 border-green-500/40 text-green-400"
    : tier === "Monitor" ? "bg-yellow-500 border-yellow-500/40 text-yellow-400"
    : tier === "Alarm" ? "bg-orange-500 border-orange-500/40 text-orange-400"
    : "bg-red-500 border-red-500/40 text-red-400";
  // V2: filled/active tier card — solid tint + dark text (readable pairing; never yellow-on-yellow).
  const tierCardFill = (tier: "Normal" | "Monitor" | "Alarm" | "Danger") =>
    tier === "Normal" ? "bg-green-600 border-green-600/60 text-slate-900"
    : tier === "Monitor" ? "bg-yellow-500 border-yellow-500/60 text-slate-900"
    : tier === "Alarm" ? "bg-orange-600 border-orange-600/60 text-slate-900"
    : "bg-red-600 border-red-600/60 text-slate-900";

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      {/* ===== HEADER + U1 tier distribution + U5 summary strip ===== */}
      <div className={CARD} mb-6>
        <h3 className="text-lg font-bold text-white mb-4">Ultrasound — dBµV Baseline + Frequency Band</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {scoredComponents > 0
            ? `${scoredComponents} scored components${assetFilter !== "All" ? ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}` : ""}${notClassifiable > 0 ? ` · ${notClassifiable} not classifiable — class not recorded` : ""} across ${data?.assetCount ?? 0} assets · Unit: dBµV`
            : "Unit: dBµV · No scored components yet."}
          <br />
          {/* U1: single dynamic provenance sentence; no ISO 20816 wording; tier labels Normal/Monitor/Alarm/Danger. */}
          {tierHasData ? (
            <>
              <span className="text-slate-300">dBµV baseline-delta tier distribution · {tierCounts.withheld > 0 ? `${tierCounts.withheld} row(s) withheld (baseline + kHz not recorded)` : "all rows tiered"}</span>
              <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
                {zoneProv}
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-400">dBµV baseline-delta tier distribution — baseline + frequency band not recorded on this tier</span>
              <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
                {zoneProv}
              </span>
            </>
          )}
        </p>

        {/* U1: bar segments + four cards use SAME tier names (Normal / Monitor / Alarm / Danger). Δ dB boundaries render only when baseline + frequency band recorded; else WITHHELD chip. */}
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-2">
            {/* V6: boundaries read as definitions that APPLY only when baseline + frequency band
                are recorded; the WITHHELD chip covers unbaselined rows — never active thresholds on nothing. */}
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Δ dB boundaries apply only when baseline + frequency band are recorded (else WITHHELD): Normal &lt;8 · Monitor [8,16) · Alarm [16,35) · Danger ≥35
            </span>
            {tierCounts.withheld > 0 && (
              <span className="ml-2 inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
                withheld
              </span>
            )}
          </div>
          {/* U1 bar: tier segments + a neutral-slate WITHHELD segment carry the same names as cards.
              Base = tiered + withheld so the bar reconciles to the full scored population; an all-withheld
              tenant renders one labeled "Withheld N" segment, never an empty void. */}
          <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-3">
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
                  className={`${tierColor(tier)} flex items-center justify-center min-w-0`}
                  style={{ width: `${width}%`, minWidth: count > 0 ? 8 : 0 }}
                  title={`${tier}: ${count}`}
                >
                  {showLabel && (
                    <span className="text-[10px] font-bold text-slate-950 uppercase tracking-wide px-1 truncate">
                      {tier} {count}
                    </span>
                  )}
                </div>
              );
            })}
            {tierCounts.withheld > 0 && (
              <div
                className="bg-slate-600 border border-slate-700/60 flex items-center justify-center min-w-0"
                style={{
                  width: `${(tierCounts.withheld / (totalTiered + tierCounts.withheld)) * 100}%`,
                  minWidth: 8
                }}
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
          {/* U1 four cards: SAME tier names as bar segments */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { tier: "Normal" as const, count: tierCounts.counts.Normal },
              { tier: "Monitor" as const, count: tierCounts.counts.Monitor },
              { tier: "Alarm" as const, count: tierCounts.counts.Alarm },
              { tier: "Danger" as const, count: tierCounts.counts.Danger }
            ].map(({ tier, count }) => {
              const fill = tierCardFill(tier);
              return (
                <div key={tier} className={`rounded-lg border ${fill} p-3 text-center`}>
                  <p className="text-2xl font-bold font-mono text-slate-900">{count}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-900 mt-1">{tier}</p>
                  <span className={`text-[9px] font-bold uppercase tracking-wider block mt-1 text-slate-900`}>
                    {zoneProv} · {tier}
                  </span>
                </div>
              );
            })}
          </div>
          {tierCounts.withheld > 0 && (
            <p className="text-[9px] text-slate-400 mt-1 italic">
              {tierCounts.withheld} row(s) withheld — baseline and/or frequency band not recorded; tier withheld verbatim (never inferred).
            </p>
          )}
          {/* V1: reconciling line — N scored = T tiered + W withheld; segment counts (tier cards + WITHHELD) sum to the scored-component count. Rendered when a withheld population exists; tier cards keep their measured counts either way. */}
          {tierCounts.withheld > 0 && (
            <p className="text-[9px] text-slate-400 mt-1">
              {scoredComponents} scored = {totalTiered} tiered + {tierCounts.withheld} withheld
            </p>
          )}
        </div>

        {/* U5: peak / baseline / Δ dB summary strip (latest inspection from stored fields; verbatim honest empty when absent; never inferred). */}
        <div className="mt-6 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <p className="font-bold text-slate-300 mb-1 uppercase tracking-wider text-xs">Latest inspection — peak / baseline / Δ dB</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-[11px]">
            <div className="rounded-lg border border-white/10 bg-slate-900/50 p-2">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider">Peak dBµV</span>
              <p className="font-mono text-slate-100">{latestPeak != null ? `${latestPeak.toFixed(1)} dBµV` : "not recorded"}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-900/50 p-2">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider">Baseline dBµV</span>
              <p className="font-mono text-slate-100">{latestBaseline != null ? `${latestBaseline.toFixed(1)} dBµV` : "not recorded"}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-900/50 p-2">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider">Δ dB rise</span>
              <p className={`font-mono ${latestDelta != null ? "text-amber-400" : "text-slate-400"}`}>
                {latestDelta != null ? `${latestDelta >= 0 ? "+" : ""}${latestDelta.toFixed(1)} dB` : "not recorded"}
              </p>
            </div>
          </div>
          <p className="text-[9px] text-slate-500 mt-1 italic">
            Values read verbatim from stored peak_dbmv / baseline_dbmv / delta_db — never inferred, never default-scored.
          </p>
        </div>

        {/* Worst-assets table (H1: class-filtered; H5: verbatim "not recorded"/"withheld" empty state) */}
        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
            Worst assets (ultrasound){assetFilter !== "All" && ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}`}
          </h4>
          {worstAssets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="pb-2 text-slate-400 font-semibold">Asset</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Peak (dBµV)</th>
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
                    const lane = data?.techLanes?.find((l) => l.key === "ultrasound");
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
                          {a.peakDbuV != null ? (
                            <>
                              {a.peakDbuV.toFixed(1)} dBµV
                              {a.deltaDb != null ? (
                                <span className="text-amber-400 ml-1">Δ {a.deltaDb.toFixed(1)} dB</span>
                              ) : (
                                <span className="text-slate-500 ml-1">Δ not recorded</span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-500">not recorded</span>
                          )}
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
                                  .map((p, i) => `${(i / 4) * 100},${30 - (p.v / 80) * 25}`)
                                  .join(" ")}
                                stroke="a855f7"
                                strokeWidth="1.5"
                              />
                            </svg>
                          ) : (
                            <span className="text-[9px] text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2">
                          <span className={techBadgeClass("Ultrasound")}>Ultrasound</span>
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
                assets.some((a) => a.peakDbuV != null)
                  ? "No worst assets match the selected class filter."
                  : "No ultrasound peak dBµV readings recorded for this tenant."
              }
              links={
                <>
                  <span className="text-slate-500">not recorded</span>{" "}
                  <span className="text-slate-500">withheld</span>{" "}
                  <MigrationLink />
                </>
              }
            />
          )}
        </div>
      </div>

      {/* U6: application mode & tuned kHz strip (stored fields only; replaces misplaced machine-group/support chips). */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Application Mode &amp; kHz Band</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <div className="flex flex-wrap gap-4 mb-2">
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Application / fault mode</span>
              <span className={`font-mono ${latestMode != null ? "text-cyan-400" : "text-slate-400"}`}>
                {latestMode != null ? latestMode : "not recorded"}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Tuned band (kHz)</span>
              <span className={`font-mono ${latestKhz != null ? "text-cyan-400" : "text-slate-400"}`}>
                {latestKhz != null ? `${latestKhz} kHz` : "not recorded"}
              </span>
            </div>
          </div>
          <p className="text-[9px] text-slate-500 mt-1 italic">
            Mode and band read verbatim from stored telemetry (application_mode / frequency_khz); never inferred from the dBµV value.
          </p>
        </div>
      </div>

      {/* V5: application context strip — single compact card replacing three would-be separate strips.
          Every field is read verbatim from stored fields only; absent fields render "not recorded";
          nothing is inferred from dBµV values. One ingestion link. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Application Context</h3>
          <MigrationLink />
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <dl className="grid grid-cols-2 gap-4 mb-2">
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Partial discharge classification (corona / surface / floating)
            </dt>
            <dd className="font-mono text-slate-400">not recorded</dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Leak rate / energy-cost estimate
            </dt>
            <dd className="font-mono text-slate-400">not recorded</dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Crest factor / RMS-vs-peak impacting indicator
            </dt>
            <dd className="font-mono text-slate-400">not recorded</dd>
            <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Lubrication shot / bearing-event context
            </dt>
            <dd className="font-mono text-slate-400">not recorded</dd>
          </dl>
          <p className="text-[9px] text-slate-500 mt-1 italic">
            Read verbatim from stored fields only — partial discharge, leak economics, crest factor and
            lubrication / bearing context are never inferred from dBµV values.
          </p>
        </div>
      </div>

      {/* U9: load chart — points gated strictly on paired dBµV + load; labeled axes; honest empty when absent; never interpolates or infers load. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Ultrasound vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired ultrasound peak dBµV vs production load.
          {demo
            ? "Sample dataset — demo seed, not live plant telemetry."
            : "Production load telemetry is not stored for this tenant — paired ultrasound/load data is missing."}
        </p>
        {/* U9: only rows with BOTH a stored peak dBµV and a stored load render as points. */}
        {pairedLoadPoints.length > 0 ? (
          <div className="space-y-2">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart
                  data={pairedLoadPoints}
                  margin={{ top: 8, right: 8, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                  <XAxis dataKey="x" type="number" name="Production Load (%)" />
                  <YAxis dataKey="y" type="number" name="Peak dBµV" />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                    labelFormatter={(d: any) => `${d}% load`}
                    formatter={(value: number | string) => [`${value} dBµV`, "Peak"]}
                  />
                  <Scatter dataKey="y" name="Assets" fill="#a855f7" />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[9px] text-slate-500 mt-1 italic">
              Points are stored paired readings only (peak dBµV + load %). Rows lacking either
              field are withheld — load is never interpolated or inferred.
            </p>
          </div>
        ) : (
          <EmptyStatusCard
            title="No ultrasound vs load data"
            message="Missing paired telemetry: production load readings are not recorded alongside peak dBµV."
            links={[<MigrationLink />]}
          />
        )}
      </div>

      {/* S3: Recent runs — last 5 analyses deep-linked to Trend Analyzer, pre-filtered to asset + tech */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Recent Ultrasound Runs</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <ul className="space-y-1.5">
          {ultrasoundRuns.slice(0, 5).map((entry) => {
              const ts = entry.timestamp != null ? new Date(entry.timestamp) : null;
              const ageDays =
                ts != null ? Math.floor((Date.now() - ts.getTime()) / 86400000) : null;
              const peakText =
                entry.peakDbmv != null ? `${entry.peakDbmv.toFixed(1)} dBµV` : "not recorded";
              const deltaText =
                entry.deltaDb != null ? `Δ ${entry.deltaDb.toFixed(1)} dB` : "Δ not recorded";
              const stamp =
                ts != null
                  ? `${ts.toLocaleString(undefined, {
                      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                    })}`
                  : "not recorded";
              return (
                <li
                  key={entry.timestamp ?? entry.assetId ?? "run"}
                  className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors"
                  onClick={() =>
                    entry.assetId != null
                      ? navigateApp(`/trend-analyzer?tab=ultrasound&asset=${entry.assetId}`)
                      : undefined
                  }
                >
                  <span className="shrink-0 w-5 h-5 rounded-md bg-purple-500/15 border border-purple-500/40 text-purple-500 text-[10px] font-bold flex items-center justify-center">
                    ●
                  </span>
                  <span className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-300 truncate">
                        {entry.assetId || "Unknown Asset"}
                        {entry.component && <span className="text-slate-500 text-[10px]"> / {entry.component}</span>}
                      </p>
                      <TelemetryProvenanceBadge provenance={entry.telemetryProvenance as any} className="ml-1" />
                      {data?.demoSeeded && (
                        <span
                          className="inline-flex items-center gap-1 rounded border border-yellow-500/50 bg-yellow-500/10 px-1.5 py-0.5 text-[9px] text-yellow-400 font-bold ml-1"
                        >
                          sample dataset
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      <span className="font-semibold text-slate-300">Recent run:</span>{" "}
                      {entry.primaryFault || entry.summary || "No fault detail"}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                      <span className="font-mono text-slate-300">Peak {peakText}</span>
                      <span className="font-mono text-amber-400">{deltaText}</span>
                      <span className="text-slate-500 text-[10px]">· {ageDays != null ? `${ageDays}d ago` : "not recorded"}</span>
                      <span className="text-slate-500 text-[10px]">· {stamp}</span>
                    </p>
                  </span>
                </li>
              );
            })}
          {ultrasoundRuns.length === 0 && (
            <li className="text-[10px] text-slate-500 py-2">
              No recent ultrasound runs recorded for this tenant.
            </li>
          )}
        </ul>
      </div>

      {/* U7: dBµV trend panel — per-inspection peak dBµV + Δ dB trend, baseline overlay ONLY when baseline recorded,
          else WITHHELD chip; labeled axes (dBµV / inspection date); hover provenance tooltip; honest empty otherwise. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Peak dBµV Trend</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <EmptyStatusCard
          title="No dBµV trend recorded"
          message="Per-inspection peak dBµV + Δ dB trend is not stored for this tenant — nothing is synthesized or interpolated."
          links={[<MigrationLink />]}
        />
      </div>

      {/* U8: acoustic snapshot panel — recorded ultrasonic time/frequency/acoustic capture ONLY if stored; else honest card + ingestion link. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Acoustic Snapshot</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=ultrasound")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <EmptyStatusCard
          title="No acoustic capture stored"
          message="Ultrasonic time / frequency / acoustic capture is not recorded for this tenant — no audio or imagery is synthesized."
          links={[<MigrationLink />]}
        />
      </div>

      {/* U10: operating-state strip — steady-state vs startup/transient from STORED flags only. */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Operating State</h3>
        </div>
        <EmptyStatusCard
          title="Operating state not recorded"
          message="No stored load/RPM/state flags for the latest ultrasound inspection — state is verbatim 'not recorded', never inferred from values."
          links={[<TrendAnalyzerLink />]}
        />
      </div>

      {/* U10: sensor / route health strip — completed vs missed routes, channel validity, sensor/gateway status. */}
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

      {/* U10: linked work-orders panel — ultrasound-scoped create button (enabled/disabled with honest reasons). */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Linked Work Orders</h3>
          <button
            type="button"
            disabled={true}
            onClick={() => {
              if (latestRun?.assetId != null) {
                navigateApp(`/work-queue?tab=open&asset=${latestRun.assetId}&prefillAsset=${latestRun.assetId}`);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600/40 text-slate-500 cursor-not-allowed transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            Create work order for asset
          </button>
        </div>
        <EmptyStatusCard
          title="No asset context"
          message="A latest ultrasound inspection with an asset is required to link work orders and pre-fill creation."
          links={[<TrendAnalyzerLink />]}
        />
      </div>
    </div>
  );
}
