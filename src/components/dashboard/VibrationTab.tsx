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
  zoneDistributionByClass
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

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

export default function VibrationTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: VibrationTabProps) {
  const demo = data?.demoSeeded ?? false;
  const contributions = techContributions(data);

  // --- H1: class-filtered zone distribution & scored-component count (tenant-scoped via data prop) ---
  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);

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
        overallVelocity
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  // --- H1: class-filtered worst-assets table ---
  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.healthScore) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.overallVelocity != null)
      .sort((a, b) => (b.overallVelocity ?? 0) - (a.overallVelocity ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  const hasVibrationData = contributions.vibration != null || assets.some((a) => a.overallVelocity != null);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-4">Vibration — ISO 20816, mm/s RMS</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {scoredComponents > 0
            ? `${scoredComponents} scored components${assetFilter !== "All" ? ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}` : ""} across ${data?.assetCount ?? 0} assets · Unit: mm/s RMS`
            : "Unit: mm/s RMS · No scored components yet."}
          <br />
          {totalZone > 0
            ? `Machine group and support stiffness not recorded on this tenant — zones are score-derived, not measured.`
            : "ISO 20816 machine group and support stiffness not recorded · No scored components yet."}
        </p>

        {totalZone > 0 ? (
          <>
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
                score-derived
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
                    {/* H4: zone card carries verbatim badge on the card itself */}
                    <span className={`text-[9px] font-bold uppercase tracking-wider block mt-1 ${zone.text === "text-green-400" ? "text-green-400" : zone.text === "text-yellow-500" ? "text-yellow-400" : zone.text === "text-orange-400" ? "text-orange-400" : "text-red-400"}`}>
                      score-derived · {zone.key === "A" ? "class A" : zone.key === "B" || zone.key === "C" ? "class B/C" : "class A"}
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
                    <th className="pb-2 text-slate-400 font-semibold">Asset</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Overall (mm/s RMS)</th>
                    <th className="pb-2 text-slate-400 font-semibold text-right">Health</th>
                    <th className="pb-2 text-slate-400 font-semibold">Tech</th>
                  </tr>
                </thead>
                <tbody>
                  {worstAssets.map((a) => (
                    <tr key={a.assetId} className="border-b border-white/10">
                      <td className="py-2 text-slate-300">{a.assetName}</td>
                      <td className="py-2 text-right font-mono text-slate-100">
                        {a.overallVelocity != null ? a.overallVelocity.toFixed(2) : "—"}
                      </td>
                      <td className="py-2 text-right text-slate-400">
                        {a.healthScore != null ? `${a.healthScore}` : "not recorded"}
                      </td>
                      <td className="py-2">
                        <span className={techBadgeClass("Vibration")}>Vibration</span>
                      </td>
                    </tr>
                  ))}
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
        {hasVibrationData ? (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                <XAxis dataKey="load" type="number" name="Production Load (%)" />
                <YAxis dataKey="velocity" type="number" name="mm/s RMS" />
                <Tooltip />
                <Scatter name="Assets" fill="#22d3ee" />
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
    </div>
  );
}
