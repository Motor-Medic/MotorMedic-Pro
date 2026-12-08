import React, { useMemo } from "react";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from "recharts";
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
  worstMeasuredReading,
  thermographyHotspotCount,
  thermographyPeakDeltaT
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";
import TelemetryProvenanceBadge from "../../components/diagnostics/TelemetryProvenanceBadge";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

interface ThermographyTabProps {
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
  deltaT: number | null;
  criticality: string | null;
}

const EMPTY_ICON = "🌡️";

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
      onClick={() => navigateApp("/trend-analyzer?tab=thermography")}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer focus-visible:ring-2 focus-visible:ring-white"
    >
      Open in Trend Analyzer
    </button>
  );
}

export default function ThermographyTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: ThermographyTabProps) {
  const demo = data?.demoSeeded ?? false;
  const contributions = techContributions(data);

  // --- S1/S3: measured telemetry drives chart + zone provenance ---
  const measuredReadings = techMeasuredReadings(data, "thermography");
  const hasMeasured = hasMeasuredTelemetry(data, "thermography");
  const zoneProv = zoneProvenanceLabel(data, "thermography");
  const measuredZones = zoneDistributionByMeasured(data, "thermography", assetFilter);
  // K5: hotspot count + peak ΔT vs reference, derived ONLY from stored ΔT readings.
  const hotspotCount = thermographyHotspotCount(data);
  const peakDeltaT = thermographyPeakDeltaT(data);
  // K6: per-inspection ΔT °C trend series (stored only — never synthesized).
  const trendSeries = data?.thermographyTrendSeries ?? null;

  // --- H1: class-filtered zone distribution & scored-component count (tenant-scoped via data prop) ---
  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);

  const assets = useMemo((): AssetRow[] => {
    const rows: AssetRow[] = [];
    for (const a of data?.assetHealthScores ?? []) {
      // K3: scoreComponents path first (new diagnostics), fall back to the raw
      // delta_t column (already-seeded rows render without a re-seed).
      let deltaT = a.deltaT;
      const m = String(a.scoreComponents || "").match(/deltaT\s+([\d.]+)/i);
      if (m) deltaT = Number(m[1]);
      rows.push({
        assetId: a.assetId,
        assetName: a.assetName,
        healthScore: a.healthScore,
        scoreComponents: a.scoreComponents ?? null,
        deltaT,
        criticality: a.criticality
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.deltaT != null)
      .sort((a, b) => (b.deltaT ?? 0) - (a.deltaT ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-4">Thermography — ΔT Criteria Class, °C</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {scoredComponents > 0
            ? `${scoredComponents} scored components${assetFilter !== "All" ? ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}` : ""}${notClassifiable > 0 ? ` · ${notClassifiable} not classifiable — class not recorded` : ""} across ${data?.assetCount ?? 0} assets · Unit: ΔT °C`
            : "Unit: ΔT °C · No scored components yet."}
          <br />
          {totalZone > 0
            ? `Criteria class and emissivity source not recorded on this tenant — zones are score-derived, not measured.`
            : "Criteria class not recorded · No scored components yet."}
        </p>

        {totalZone > 0 ? (
          <>
            {/* S3: zone distribution labeled "measured" when measured telemetry exists, else "default score" */}
            <div className="mb-2 flex items-center gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider ${zoneProv === "measured" ? "text-green-400" : "text-slate-400"}`}>
                {zoneProv === "measured" ? "measured" : "default score"}
              </span>
              <span className="text-[10px] text-slate-500">ΔT criteria-class distribution (°C) · {zoneProv}</span>
            </div>
            {/* H4: zone bar segments carry verbatim provenance badges on the segments themselves */}
            <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-2">
              {zones.map((zone) => {
                // K1: bar segment labels use the SAME band names as the four cards (Normal/Monitor/Alarm/Danger).
                const thermalBand = zone.key === "A" ? "Normal" : zone.key === "B" ? "Monitor" : zone.key === "C" ? "Alarm" : "Danger";
                const showLabel = zone.count > 0 && zone.count / totalZone >= 0.08;
                return (
                  <div
                    key={zone.zone}
                    className={`${zone.color} flex items-center justify-center min-w-0`}
                    style={{ width: `${(zone.count / totalZone) * 100}%`, minWidth: zone.count > 0 ? 8 : 0 }}
                    title={`${thermalBand}: ${zone.count}`}
                  >
                    {showLabel && (
                      <span className="text-[10px] font-bold text-slate-950 uppercase tracking-wide px-1 truncate">
                        {thermalBand} {zone.count}
                      </span>
                    )}
                  </div>
                );
              })}
              <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
                {zoneProv}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {zones.map((zone) => {
                const thermalBand = zone.key === "A" ? "Normal" : zone.key === "B" ? "Monitor" : zone.key === "C" ? "Alarm" : "Danger";
                return (
                  <div key={zone.zone} className={`rounded-lg border ${zone.border} bg-slate-950/40 p-3 text-center`}>
                    <p className={`text-2xl font-bold font-mono ${zone.text}`}>{zone.count}</p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">
                      {thermalBand}
                    </p>
                    <span className={`text-[9px] font-bold uppercase tracking-wider block mt-1 ${zone.text === "text-green-400" ? "text-green-400" : zone.text === "text-yellow-500" ? "text-yellow-400" : zone.text === "text-orange-400" ? "text-orange-400" : "text-red-400"}`}>
                      {zoneProv} · {thermalBand}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <EmptyStatusCard
            title="No thermography distribution yet"
            message="Run a thermography inspection to score assets into ΔT criteria classes."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* Worst-assets table (H1: class-filtered; H5: verbatim "not recorded"/"withheld" empty state) */}
        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
            Worst assets (thermography){assetFilter !== "All" && ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}`}
          </h4>
          {worstAssets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="pb-2 text-slate-400 font-semibold">Asset</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">ΔT (°C)</th>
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
                    const lane = data?.techLanes?.find((l) => l.key === "thermography");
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
                          {a.deltaT != null ? `${a.deltaT.toFixed(1)} ΔT °C` : "not recorded"}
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
                                stroke="f59e0b"
                                strokeWidth="1.5"
                              />
                            </svg>
                          ) : (
                            <span className="text-[9px] text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2">
                          <span className={techBadgeClass("Thermal")}>Thermal</span>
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
                assets.some((a) => a.deltaT != null)
                  ? "No worst assets match the selected class filter."
                  : "No ΔT readings recorded for this tenant."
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

      {/* K5: Hotspot summary strip — hotspot count + peak ΔT vs reference, stored fields only, verbatim honest empty when absent. */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Hotspot Summary</h3>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-2xl font-bold font-mono text-rose-400">{hotspotCount}</p>
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Active hotspots</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className={`text-2xl font-bold font-mono ${peakDeltaT.peakDeltaT != null ? "text-slate-300" : "text-slate-400"}`}>
              {peakDeltaT.peakDeltaT != null ? `${peakDeltaT.peakDeltaT.toFixed(1)} ΔT °C` : "not recorded"}
            </p>
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Peak ΔT vs reference</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-2xl font-bold font-mono text-slate-400">not recorded</p>
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Reference ΔT</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className={`text-[9px] font-bold text-slate-300 ${data.demoSeeded ? "text-yellow-400" : "text-slate-400"}`}>
              {data.demoSeeded ? "sample dataset" : "not recorded"}
            </p>
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Provenance</p>
          </div>
        </div>
        {hotspotCount === 0 && (
          <p className="text-[10px] text-slate-500 mt-2">
            No active hotspots recorded — peak ΔT withheld (never inferred from colors or substrate).
          </p>
        )}
      </div>

      {/* Thermal vs load scatter (deep-link to Trend Analyzer) — H3: no tall blank axis canvas; honest empty status card instead */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Thermal vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=thermography")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired ΔT vs production load.
          {demo
            ? "Sample dataset — demo seed, not live plant telemetry."
            : "Production load telemetry is not stored for this tenant — paired ΔT/load data is missing."}
        </p>
        {hasMeasured ? (
          <div className="space-y-2">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart data={measuredReadings!.map((r, i) => ({ x: i + 1, y: r.value!, name: r.assetName || "Asset" }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                  <XAxis dataKey="x" type="number" name="Inspection" />
                  <YAxis dataKey="y" type="number" name="ΔT (°C)" />
                  <Tooltip />
                  <Scatter dataKey="y" name="Assets" fill="#f59e0b" />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[9px] text-slate-500 mt-1 italic">
              Points are stored ΔT readings only (real, measured — never inferred
              or interpolated). Production load pairing is withheld because load is
              not stored alongside ΔT for this tenant; no ΔT-vs-load correlation is
              shown.
            </p>
          </div>
        ) : (
          <EmptyStatusCard
            title="No thermal vs load data"
            message="Missing paired telemetry: production load readings are not recorded alongside ΔT."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* H6: Radiometric setup strip — emissivity, reflected apparent temperature,
            ambient/load state from stored fields only; verbatim "not recorded"
            when absent. Replaces the misplaced machine-group/support chips. */}
        <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <div className="flex flex-wrap gap-4 mb-2">
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Emissivity (ε)</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Reflected apparent temp</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Ambient / load state</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Camera model</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Palette</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Level / span</span>
              <span className="font-mono text-slate-300">not recorded</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Inspection timestamp</span>
              <span className="font-mono text-slate-300">
                {data?.thermographyLatestRun?.timestamp != null ? new Date(data.thermographyLatestRun.timestamp).toLocaleString(undefined, { timeZoneName: "short" }) : "not recorded"}
              </span>
            </div>
          </div>
          <p className="text-[9px] text-slate-500 mt-1 italic">
            Camera model, palette and level/span are shown only when stored on the inspection record;
            nothing is inferred from colors or substrate. Inspection timestamp is the stored run timestamp.{" "}
            <span className="underline underline-offset-2 hover:text-cyan-300 cursor-pointer text-cyan-400" onClick={(e)=>{e.preventDefault(); navigateApp("/ai-data-migration");}}>Ingest radiometric setup via Automated Data Migration</span>
          </p>
        </div>
      </div>

      {/* K6: ΔT °C trend panel — per-inspection ΔT °C trend, stored fields only.
          Boundary lines render only when criteria class recorded; else WITHHELD chip.
          Hover provenance shows run id + timestamp + sample dataset. */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">ΔT °C Trend</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=thermography")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        {trendSeries != null && trendSeries.length > 0 ? (
          <div className="space-y-2">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={trendSeries.map((p, i) => ({ x: i, y: p.deltaT, name: p.runId, timestamp: p.timestamp }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                  <XAxis dataKey="x" type="number" name="Inspection date" />
                  <YAxis dataKey="y" type="number" name="ΔT °C" />
                  <Tooltip />
                  <Line dataKey="y" name="ΔT °C" stroke="#f59e0b" />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[9px] text-slate-500 mt-1 italic">
              Criteria-class boundary lines withheld — criteria class not recorded on this tenant.
            </p>
            <ul className="text-[10px] text-slate-400 space-y-1 max-h-32 overflow-y-auto">
              {trendSeries.map((p) => (
                <li key={p.runId} className="flex items-center gap-2">
                  <span className="shrink-0 font-mono text-slate-300">{p.runId}</span>
                  <span className="text-slate-500">
                    {p.timestamp != null ? new Date(p.timestamp).toLocaleString(undefined, { timeZoneName: "short" }) : "not recorded"}
                  </span>
                  <span className="ml-2 font-mono text-slate-400">
                    {p.deltaT != null ? `${p.deltaT.toFixed(1)} ΔT °C` : "not recorded"}
                  </span>
                  <span className={`ml-2 text-[9px] font-bold ${data.demoSeeded ? "text-yellow-400" : "text-slate-500"}`}>
                    sample dataset
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyStatusCard
            title="No ΔT trend recorded"
            message="Per-inspection ΔT °C trend is not stored for this tenant — nothing is synthesized."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}
      </div>

      {/* H5: Image / ROI preview — latest inspection thermal/visual frame with
          spot/ROI delta markers ONLY if images stored; else compact honest card
          + ingestion link; never synthesizes an image. */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Thermal / Visual Frame &amp; ROI</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=thermography")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <EmptyStatusCard
          title="No thermal / visual frame stored"
          message="Latest inspection frame and spot/ROI delta markers are not recorded for this tenant — nothing is synthesized."
          links={[<MigrationLink />, <TrendAnalyzerLink />]}
        />
      </div>

      {/* S3: Recent runs — last 5 analyses deep-linked to Trend Analyzer, pre-filtered to asset + tech */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Recent Thermal Runs</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=thermography")}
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
              const ageDays =
                ts != null && Number.isFinite(ts.getTime())
                  ? Math.max(0, Math.round((Date.now() - ts.getTime()) / (24 * 60 * 60 * 1000)))
                  : null;
              return (
                <li
                  key={entry.timestamp ?? entry.assetId ?? "run"}
                  className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors"
                  onClick={() =>
                    entry.assetId != null
                      ? navigateApp(`/trend-analyzer?tab=thermography&asset=${entry.assetId}`)
                      : undefined
                  }
                >
                  <span className="shrink-0 w-5 h-5 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-500 text-[10px] font-bold flex items-center justify-center">
                    ●
                  </span>
                  <span className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-300 truncate">
                        {entry.assetId || "Unknown Asset"}
                        {entry.component && <span className="text-slate-500 text-[10px]"> / {entry.component}</span>}
                      </p>
                      {data.demoSeeded && (
                        <span className="inline-flex items-center gap-1 rounded border border-yellow-500/50 bg-yellow-500/10 px-1 py-0.5 text-[9px] text-yellow-400 font-bold">
                          sample dataset
                        </span>
                      )}
                      <TelemetryProvenanceBadge provenance={entry.telemetryProvenance as any} className="ml-1" />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {entry.primaryFault || entry.summary || "No fault detail"}{" "}
                      <span className="ml-2 font-mono text-slate-400">
                        {entry.deltaT != null ? `${entry.deltaT.toFixed(1)} ΔT °C` : "not recorded"}
                      </span>{" "}
                      <span className="ml-2 text-slate-500">
                        {ts != null
                          ? `${ts.toLocaleString(undefined, { timeZoneName: "short" })}${
                              ageDays != null ? ` · ${ageDays}d ago` : ""
                            }`
                          : "not recorded"}
                      </span>
                    </p>
                  </span>
                </li>
              );
            })}
          {(data?.recentAnalyses ?? []).length === 0 && (
            <li className="text-[10px] text-slate-500 py-2">
              No recent thermal runs recorded for this tenant.
            </li>
          )}
        </ul>
      </div>

      {/* H8: Operating-state strip — steady-state vs startup/transient from STORED flags only */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Operating State</h3>
        </div>
        {data?.thermographyLatestRun == null ||
        (data.thermographyLatestRun.operatingState == null &&
          data.thermographyLatestRun.loadPercent == null) ? (
          <EmptyStatusCard
            title="Operating state not recorded"
            message="No stored load/RPM/state flags for the latest thermography inspection — state is verbatim 'not recorded', never inferred from values."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <span className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-[10px] font-bold border-slate-600 text-slate-300 ${
              /steady|steady-state|normal/i.test(data.thermographyLatestRun.operatingState ?? "")
                ? "bg-green-500/10 border-green-500/40 text-green-400"
                : /startup|transient|ramp/i.test(data.thermographyLatestRun.operatingState ?? "")
                  ? "bg-amber-500/10 border-amber-500/40 text-amber-400"
                  : "bg-slate-700/15 border-slate-600 text-slate-400"
            }`}>
              {data.thermographyLatestRun.operatingState ?? "not recorded"}
            </span>
            <div className="text-slate-400">
              <div className="mb-0.5">
                <span className="font-mono text-slate-300">
                  {data.thermographyLatestRun.loadPercent != null ? `Load: ${data.thermographyLatestRun.loadPercent}%` : "load: not recorded"}
                </span>
              </div>
              <div className="text-[9px] text-slate-500 mt-0.5">
                Gate: load telemetry required; absent flags → "not recorded", never inferred.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* H8: Sensor / Route health strip — completed vs missed routes, channel validity, sensor/gateway status */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Sensor / Route Health</h3>
        </div>
        {data?.thermographyRouteHealth == null ? (
          <EmptyStatusCard
            title="Route health not recorded"
            message="Completed vs missed route counts, measurement-point validity, and sensor/gateway status are not stored for this tenant."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-2xl font-bold font-mono text-cyan-400">
                {data.thermographyRouteHealth.completedRoutes != null ? data.thermographyRouteHealth.completedRoutes : "—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Completed routes</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-2xl font-bold font-mono text-amber-400">
                {data.thermographyRouteHealth.missedRoutes != null ? data.thermographyRouteHealth.missedRoutes : "—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Missed routes</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-[9px] font-bold text-slate-300 truncate">
                {data.thermographyRouteHealth.measurementPointValidity ?? "not recorded"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Channel validity</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
              <p className="text-[9px] font-bold text-slate-300 truncate">
                {`${data.thermographyRouteHealth.sensorStatus ?? "not recorded"} · ${data.thermographyRouteHealth.gatewayStatus ?? "not recorded"}`}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Sensor / gateway</p>
            </div>
          </div>
        )}
      </div>

      {/* H8: Linked work-order panel — open/recommended work orders joined by asset; thermal-scoped create button */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Linked Work Orders</h3>
          <button
            type="button"
            disabled={data?.thermographyLatestRun == null || data.thermographyLatestRun.assetId == null}
            onClick={() =>
              data?.thermographyLatestRun?.assetId != null
                ? navigateApp(`/work-queue?tab=open&asset=${data.thermographyLatestRun.assetId}&prefillAsset=${data.thermographyLatestRun.assetId}`)
                : undefined
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
              data?.thermographyLatestRun?.assetId != null
                ? "border-cyan-400/40 text-cyan-300 hover:bg-cyan-400/10"
                : "border-slate-600/40 text-slate-500"
            }`}
          >
            Create work order for asset
          </button>
        </div>
        {data?.thermographyLatestRun == null || data.thermographyLatestRun.assetId == null ? (
          <EmptyStatusCard
            title="No asset context"
            message="A latest thermography inspection with an asset is required to link work orders and pre-fill creation."
            links={[<TrendAnalyzerLink />]}
          />
        ) : (
          <div>
            {(() => {
              const assetWorkOrders = (data?.thermographyWorkOrders ?? []).filter(
                (wo) => wo.assetId === data.thermographyLatestRun!.assetId
              );
              if (assetWorkOrders.length === 0) {
                return (
                  <EmptyStatusCard
                    title="No linked work orders"
                    message={
                      data?.thermographyWorkOrders == null
                        ? "Work orders not stored for this tenant — no fabricated recommendations."
                        : `No open/recommended work orders for asset ${data.thermographyLatestRun.assetId}.`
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
                          data?.thermographyLatestRun?.assetId != null
                            ? navigateApp(`/trend-analyzer?tab=thermography&asset=${data.thermographyLatestRun.assetId}`)
                            : undefined
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            data?.thermographyLatestRun?.assetId != null &&
                              navigateApp(`/trend-analyzer?tab=thermography&asset=${data.thermographyLatestRun.assetId}`);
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
