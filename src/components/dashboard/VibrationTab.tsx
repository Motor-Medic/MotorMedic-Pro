import React, { useMemo } from "react";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { AlertTriangle, ExternalLink, TrendingUp } from "lucide-react";
import { navigateApp } from "../../navigation";
import {
  AssetFilter,
  techBadgeClass,
  techContributions,
  zoneDistribution,
  totalZoneAssets
} from "../../lib/dashboardSelectors";
import { MissingRow } from "../McaResultsDashboard";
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

const EMPTY_ICON = "📉";

function EmptyBlock({ title, message, ctaTestId }: { title: string; message: string; ctaTestId?: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-1.5">
      <MissingRow icon={EMPTY_ICON} label={title} missing={message} />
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
  const zones = zoneDistribution(data);
  const totalZone = totalZoneAssets(zones);
  const contributions = techContributions(data);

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

  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => a.overallVelocity != null)
      .sort((a, b) => (b.overallVelocity ?? 0) - (a.overallVelocity ?? 0))
      .slice(0, 10);
  }, [assets]);

  const hasVibrationData = contributions.vibration != null || assets.some((a) => a.overallVelocity != null);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-4">Vibration — ISO 20816, mm/s RMS</h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {totalZone > 0
            ? `${totalZone} scored components across ${data?.assetCount ?? 0} assets · Unit: mm/s RMS · ISO 20816 machine group and support stiffness not recorded on this tenant — zones are score-derived, not measured.`
            : "Unit: mm/s RMS · ISO 20816 machine group and support stiffness not recorded · No scored components yet."}
        </p>

        {totalZone > 0 ? (
          <>
            <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-4">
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
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {zones.map((zone) => (
                <div key={zone.zone} className={`rounded-lg border ${zone.border} bg-slate-950/40 p-3 text-center`}>
                  <p className={`text-2xl font-bold font-mono ${zone.text}`}>{zone.count}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">
                    {zone.zone}
                  </p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <EmptyBlock
            title="No vibration distribution yet"
            message="Run a vibration diagnostic to score assets into ISO 20816 health zones."
            ctaTestId="vibration-tab-empty-distribution"
          />
        )}

        {/* Worst-assets table */}
        <div className="mt-6">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
            Worst assets (vibration)
          </h4>
          {hasVibrationData && worstAssets.length > 0 ? (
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
            <EmptyBlock
              title="No worst-assets data"
              message="No vibration overall-velocity readings recorded for this tenant."
              ctaTestId="vibration-tab-empty-worst-assets"
            />
          )}
        </div>
      </div>

      {/* Vibration vs load scatter (deep-link to Trend Analyzer) */}
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Vibration vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=vibration")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired vibration overall velocity vs production load. {demo ? "Sample dataset — demo seed, not live plant telemetry." : "Load telemetry not stored for this tenant — honest empty state per doctrine."}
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
          <EmptyBlock
            title="No vibration vs load data"
            message="No paired vibration/load telemetry recorded for this tenant."
            ctaTestId="vibration-tab-empty-vs-load"
          />
        )}
      </div>
    </div>
  );
}
