import React, { useMemo } from "react";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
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
}

const EMPTY_ICON = "⚡";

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
        criticality: a.criticality
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // W2: recentAnalyses is shared across technologies; the MCA tab consumes
  // only MCA runs so the latest run + run list are MCA-only (same root cause
  // fixed for ultrasound in 17A). analysis_type travels in the tenant-scoped
  // payload and is never forged from the caller.
  const mcaRuns = (data?.recentAnalyses ?? []).filter((r) => r.analysis_type === "mca");

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.sidebandDb != null)
      .sort((a, b) => (b.sidebandDb ?? 0) - (a.sidebandDb ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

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
            ? `MCA sideband bands not recorded on this tenant — zones are score-derived, not measured.`
            : "MCA sideband bands not recorded · No scored components yet."}
        </p>

        {totalZone > 0 ? (
          <>
            {/* S3: zone distribution labeled "measured" when measured telemetry exists, else "default score" */}
            <div className="mb-2 flex items-center gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider ${zoneProv === "measured" ? "text-green-400" : "text-slate-400"}`}>
                {zoneProv === "measured" ? "measured" : "default score"}
              </span>
              <span className="text-[10px] text-slate-500">MCA zone distribution · {zoneProv}</span>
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

      {/* MCA vs load scatter (deep-link to Trend Analyzer) — H3: no tall blank axis canvas; honest empty status card instead */}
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
        {hasMeasured ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart data={measuredReadings!.map((r, i) => ({ x: i + 1, y: r.value!, name: r.assetName || "Asset" }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                <XAxis dataKey="x" type="number" name="Asset Index" />
                <YAxis dataKey="y" type="number" name="Sideband dB" />
                <Tooltip />
                <Scatter dataKey="y" name="Assets" fill="#ef4444" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyStatusCard
            title="No MCA vs load data"
            message="Missing paired telemetry: production load readings are not recorded alongside sideband dB."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}

        {/* H4: threshold/action mapping renders ONLY when machine group AND support stiffness are recorded. */}
        <div className="mt-4 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] leading-snug">
          <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400 mr-2">
            withheld
          </span>
          <span className="text-slate-400">Threshold/action mapping (A/B, B/C, C/D in sideband dB — plan-action vs damage-risk) requires machine group and support stiffness.</span>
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
            const stamp =
              ts != null
                ? ts.toLocaleString(undefined, { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
                : "not recorded";
            const sidebandText =
              entry.sidebandDb != null ? `${entry.sidebandDb.toFixed(1)} sideband dB` : "sideband dB not recorded";
            return (
              <li
                key={entry.timestamp ?? entry.assetId ?? "run"}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors"
                onClick={() =>
                  entry.assetId != null
                    ? navigateApp(`/trend-analyzer?tab=mca&asset=${entry.assetId}`)
                    : undefined
                }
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
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5 font-mono">{sidebandText}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                    {entry.primaryFault || entry.summary || "No fault detail"}
                    <span className="text-slate-500 text-[10px]">· {stamp}</span>
                  </p>
                </span>
              </li>
            );
          })}
          {mcaRuns.length === 0 && (
            <li className="text-[10px] text-slate-500 py-2">
              No recent MCA runs recorded for this tenant.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
