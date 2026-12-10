import React, { useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Clock,
  DollarSign,
  Droplet,
  ExternalLink,
  LayoutGrid,
  Play,
  Thermometer,
  TrendingUp,
  Waves,
  Wrench,
  Zap
} from "lucide-react";
import TelemetryProvenanceBadge from "../diagnostics/TelemetryProvenanceBadge";
import { MissingRow } from "../McaResultsDashboard";
import { navigateApp } from "../../navigation";
import { acknowledgeAlert } from "../../lib/analysisPersistence";
import type { DashboardTech } from "../../lib/dashboardSelectors";
import {
  AssetFilter,
  alarmTrendBuckets,
  assetPrimaryTech,
  badActorsMultiTech,
  deduplicateBriefingEntries,
  filteredAlarms,
  filteredBadActors,
  fleetHealth,
  groupedAlarms,
  techBadgeClass,
  techContributionLine,
  techSeverityBand,
  totalZoneAssets,
  worstFirstRows,
  zoneDistribution
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";

const OV6_CARD = "border border-white/10 rounded-xl p-2 text-center";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

interface OverviewTabProps {
  data: DashboardPayload | null;
  assetFilter: AssetFilter;
  onAssetFilterChange: (value: AssetFilter) => void;
  onNavigate: (tab: string) => void;
  onStartQuickAnalysis: () => void;
  onAddAsset: () => void;
}

const EMPTY_ICON: Record<string, string> = {
  Activity: "⚡",
  AlertTriangle: "🚨",
  TrendingUp: "📉"
};

function EmptyBlock({
  icon: Icon,
  title,
  message,
  action,
  ctaTestId
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  message: string;
  action?: { label: string; onClick: () => void } | null;
  ctaTestId?: string;
}) {
  const emoji = EMPTY_ICON[Icon.name ?? ""] ?? "•";
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-1.5">
      <MissingRow icon={emoji} label={title} missing={message} />
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          data-testid={ctaTestId}
          className="mt-4 px-3 py-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold cursor-pointer transition-colors"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

function formatUsd(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  });
}

export default function OverviewTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate,
  onStartQuickAnalysis,
  onAddAsset
}: OverviewTabProps) {
  const demo = data?.demoSeeded ?? false;
  const stage = data ? "ready" : "no-readings";
  const fleetAggregates = data?.fleetAggregates;
  const fleetHealth = fleetAggregates?.avgHealthIndex ?? data?.fleetHealthScore;
  const healthTone =
    fleetHealth == null
      ? "text-slate-400"
      : fleetHealth >= 85
        ? "text-green-400"
        : fleetHealth >= 70
          ? "text-yellow-400"
          : fleetHealth >= 50
            ? "text-orange-400"
            : "text-red-500";

  const filteredActors = filteredBadActors(data, assetFilter);
  const filteredAlarmsList = filteredAlarms(data, assetFilter);
  const zones = zoneDistribution(data);
  const totalZone = totalZoneAssets(zones);

  const emptyAction =
    !data || !data.plantName?.trim()
      ? { label: "Set Up Plant", onClick: onAddAsset }
      : Number(data.assetCount ?? 0) <= 0
        ? { label: "Import Assets", onClick: () => onNavigate("migration") }
        : { label: "Run First Diagnostic", onClick: onStartQuickAnalysis };

  // Optimistic acknowledgement tracking; the server (tenant-scoped POST
  // /api/alerts/:id/acknowledge) is the source of truth. A grouped alarm is
  // treated as acknowledged once every id in its group is acknowledged.
  const [acknowledgedGroups, setAcknowledgedGroups] = useState<Set<string>>(new Set());

  const handleAcknowledgeAlarm = async (ids: string[]) => {
    const key = ids.join(",");
    if (acknowledgedGroups.has(key)) return;
    try {
      await Promise.all(ids.map((id) => acknowledgeAlert(id)));
      setAcknowledgedGroups((prev) => new Set([...prev, key]));
    } catch (err) {
      // Surface the error honestly; do not silently swallow or fabricate success.
      console.error("[dashboard] alarm acknowledge failed:", err);
    }
  };


  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      {/* ===== SECTION 2: KPI METRIC RIBBON ===== */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className={CARD}>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
            Fleet Health Score
          </p>
          <p className={`text-4xl font-bold leading-none ${healthTone}`}>
            {fleetHealth != null ? `${fleetHealth}%` : "—"}
          </p>
          {fleetHealth != null ? (
            <>
              <p className="text-xs text-slate-400 mt-3">
                {`Avg of ${data?.fleetAggregates?.assetsWithScoresCount ?? 0} scored assets`}
              </p>
              <p className="text-[10px] text-slate-500 mt-1">
                Composite 0–100, model-derived · Equal weighting across available
                technologies
              </p>
              <p className="text-xs text-slate-400 mt-1">{techContributionLine(data)}</p>
            </>
          ) : (
            <>
              <p className="text-xs text-slate-400 mt-3">No health readings yet.</p>
              <button
                type="button"
                onClick={emptyAction.onClick}
                data-testid="dashboard-empty-fleet-health-cta"
                className="mt-4 px-3 py-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold cursor-pointer transition-colors"
              >
                {emptyAction.label}
              </button>
            </>
          )}
        </div>

        <div className={CARD}>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
            Total Monitored
          </p>
          <p className="text-4xl font-bold text-white leading-none">
            {data?.assetCount ?? 0} Assets
          </p>
          <p className="text-xs text-slate-400 mt-3">
            From assets table
            {data?.fleetAggregates?.assetsWithScoresCount != null
              ? ` · ${data.fleetAggregates.assetsWithScoresCount} with health scores`
              : ""}
          </p>
          {(data?.assetCount ?? 0) === 0 && (
            <button
              type="button"
              onClick={emptyAction.onClick}
              data-testid="dashboard-empty-total-monitored-cta"
              className="mt-4 px-3 py-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold cursor-pointer transition-colors"
            >
              {emptyAction.label}
            </button>
          )}
        </div>

        <div className={CARD}>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
            Asset Status
          </p>
          <div className="grid grid-cols-3 gap-2 mt-2">
            <div className="rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-center">
              <p className="text-2xl font-bold text-green-400">
                {data?.fleetAggregates?.healthyCount ?? 0}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-green-300/80">
                Healthy (≥75)
              </p>
            </div>
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-center">
              <p className="text-2xl font-bold text-yellow-400">
                {data?.fleetAggregates?.warningCount ?? 0}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-yellow-300/80">
                Warning (50–74)
              </p>
            </div>
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-center">
              <p className="text-2xl font-bold text-red-400">
                {data?.fleetAggregates?.criticalCount ?? 0}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-red-300/80">
                Critical { "<50" }
              </p>
            </div>
          </div>
          {((data?.fleetAggregates?.healthyCount ?? 0) +
            (data?.fleetAggregates?.warningCount ?? 0) +
            (data?.fleetAggregates?.criticalCount ?? 0)) === 0 && (
            <button
              type="button"
              onClick={emptyAction.onClick}
              data-testid="dashboard-empty-asset-status-cta"
              className="mt-4 px-3 py-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold cursor-pointer transition-colors"
            >
              {emptyAction.label}
            </button>
          )}
        </div>

        <div className={CARD}>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
            Work Order Action Status
          </p>
          <p className="text-4xl font-bold text-cyan-400 leading-none cursor-pointer hover:underline">
            {data?.scheduledWorkOrders ?? 0} Scheduled
          </p>
          <p className="text-xs text-slate-400 mt-3 font-semibold">
            {(data?.unassignedWorkOrders ?? 0) > 0 ? (
              <span
                className="text-yellow-500 cursor-pointer hover:underline"
                onClick={() => navigateApp("/work-queue?tab=unassigned")}
              >
                {data?.unassignedWorkOrders} Unassigned Action Required
              </span>
            ) : (
              "No unassigned work orders"
            )}
          </p>
        </div>
      </div>

      {/* ===== SECTION 2.5: MULTI-TECH LANE STRIP (M1) ===== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        {(data?.techLanes ?? []).map((lane) => {
          const noData = lane.n === 0 || lane.worstValue == null;
          const statusText = demo ? "sample dataset" : noData ? "not recorded" : `Health ${lane.worstValue}`;
          return (
            <div key={lane.key} className={CARD} data-testid={`dashboard-tech-lane-${lane.key}`}>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
                {lane.name}
              </p>
              <div className="flex items-baseline gap-1 mb-1">
                <span className="text-2xl font-bold text-white">{demo || noData ? "—" : lane.worstValue}</span>
                <span className="text-xs text-slate-500 font-mono">{lane.unit}</span>
              </div>
              <p className="text-xs text-slate-400 mb-1">{statusText}</p>
              <p className="text-[10px] text-slate-500 mb-1">
                {lane.n} / {lane.total} assets monitored
              </p>
              {lane.worstAssetTag ? (
                <p className="text-[10px] font-semibold text-slate-300 mb-1">Worst: {lane.worstAssetTag}</p>
              ) : null}
              <p className="text-[10px] text-slate-500 mb-2">
                Last:{" "}
                {lane.lastRecorded
                  ? new Date(lane.lastRecorded).toLocaleString()
                  : "not recorded"}
              </p>
              <TelemetryProvenanceBadge provenance={lane.provenance} className="mb-1" />
            </div>
          );
        })}
      </div>

      {/* ===== SECTION 2.6: TECH MINI-CARDS (OV6) =====
          5 compact Normal/Alert/Danger splits per tech from the SAME
          severity bands as TierDistribution (techSeverityBand) — no divergence.
          Click jumps to the tech tab (one drill-through per card). ===== */}
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
        {[
          { key: "vibration", label: "Vibration", icon: Activity, tab: "vibration" },
          { key: "oil", label: "Oil / Lubrication", icon: Droplet, tab: "oil" },
          { key: "thermography", label: "Thermography", icon: Thermometer, tab: "thermography" },
          { key: "ultrasound", label: "Ultrasound", icon: Waves, tab: "ultrasound" },
          { key: "mca", label: "MCA", icon: Zap, tab: "mca" }
        ].map((tech) => {
          const lane = (data?.techLanes ?? []).find((l) => l.key === tech.key);
          const band = lane ? techSeverityBand(tech.key as DashboardTech, lane.worstValue) : "no data";
          const active = band === "Alert" || band === "Danger";
          return (
            <div
              key={tech.key}
              className={`${OV6_CARD} ${active ? "border-red-500/40 bg-red-500/5" : "bg-slate-900/40"} focus-visible:ring-2 focus-visible:ring-yellow-500 cursor-pointer transition-colors`}
              role="button"
              tabIndex={0}
              aria-label={`Open ${tech.label} tab`}
              onClick={() => onNavigate(tech.tab)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onNavigate(tech.tab);
              }}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{tech.label}</span>
                <span className={`text-2xl font-bold ${active ? "text-red-400" : "text-slate-300"}`}>
                  {band === "no data" ? "—" : band}
                </span>
              </div>
              {lane ? (
                <div className="text-xs text-slate-500 mb-1">
                  {lane.worstValue != null ? `${lane.worstValue}${lane.unit}` : "not recorded"} ·{" "}
                  {lane.n}/{lane.total} assets
                </div>
              ) : (
                <div className="text-xs text-slate-500 mb-1">not recorded</div>
              )}
              <TelemetryProvenanceBadge provenance={lane?.provenance ?? null} className="mb-1" />
              <span className="text-[9px] text-slate-500 uppercase tracking-wider">
                open {tech.label.toLowerCase()} tab
              </span>
            </div>
          );
        })}
      </div>

      {/* ===== SECTION 3: FINANCIAL RISK & MULTI-TECH COVERAGE ===== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div className={CARD}>
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="h-4 w-4 text-yellow-500" />
            <h3 className="text-lg font-bold text-white">
              Financial Risk vs. Repair Cost (Worst Actor Exposure)
            </h3>
          </div>
          {data?.financialRisk ? (
            <div>
              {/* AUDIT-HD-31D: each metric is a labeled group (visible label + role/aria-label)
                  so a stored value that legitimately repeats across ROI cards can be asserted
                  as a label+value pair without a bare getByText collision. */}
              <p className="text-sm text-slate-300 leading-relaxed">
                <span role="group" aria-label="Projected Failure Exposure">
                  Projected Failure Exposure:{""}
                  <span className="text-red-500 font-bold">
                    {formatUsd(data.financialRisk.failureExposure)}
                  </span>{" "}
                  <span className="text-[9px] text-slate-500 ml-1">
                    (diagnostic financial_impact records)
                  </span>
                </span>{" "}
                {" | "}
                <span role="group" aria-label="Cost to Fix (worst actor exposure)">
                  Cost to Fix:{""}
                  <span className="text-white font-bold">{formatUsd(data.financialRisk.costToFix)}</span>{" "}
                  <span className="text-[9px] text-slate-500 ml-1">
                    (stored repair estimate)
                  </span>
                </span>{" "}
                {" | "}
                <span role="group" aria-label="Action ROI (worst actor exposure)">
                  Action ROI:{" "}
                  <span className="text-green-400 font-bold">
                    {data.financialRisk.roiPercent != null
                      ? `${data.financialRisk.roiPercent.toLocaleString()}%`
                      : "\u2014"}
                  </span>
                </span>
              </p>
            </div>
          ) : (
            <EmptyBlock
              icon={TrendingUp}
              title="No risk estimate yet"
              message={
                !data || !data.plantName?.trim()
                  ? "Set up a plant to start tracking failure exposure."
                  : Number(data.assetCount ?? 0) <= 0
                    ? "Import assets to start tracking failure exposure."
                    : "Run a diagnostic to capture failure and repair costs."
              }
              action={emptyAction}
              ctaTestId="dashboard-empty-financial-risk-cta"
            />
          )}
        </div>

        <div className={CARD}>
          <div className="flex items-center gap-2 mb-4">
            <Activity className="h-4 w-4 text-cyan-400" />
            <h3 className="text-lg font-bold text-white">Multi-Tech Diagnostic Coverage</h3>
          </div>
          {(data?.techCoverage?.length ?? 0) > 0 ? (
            <ul className="space-y-4">
              {data.techCoverage.map((tech) => {
                const lane = (data?.techLanes ?? []).find((l) => l.name === tech.name);
                // L4: real numerator/denominator from the tenant-scoped techLanes selector.
                // Clamping must never manufacture certainty: withhold the percent ("—") and render
                // the verbatim label "not recorded" where counts genuinely cannot be computed.
                const covered = lane?.n ?? 0;
                const total = lane?.total ?? 0;
                const pct = total > 0 ? Math.round((covered / total) * 100) : null;
                return (
                  <li key={tech.name}>
                    <div className="flex items-center justify-between gap-3 mb-1.5">
                      <span className="text-sm text-slate-300">{tech.name}</span>
                      <span className="text-xs font-mono font-bold text-cyan-400 shrink-0">
                        {pct != null ? `${pct}% · ${covered} / ${total} assets` : "— · not recorded"}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-950 border border-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-cyan-400/80"
                        style={{ width: `${pct != null ? pct : 0}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Last:{" "}
                      {lane?.lastRecorded
                        ? new Date(lane.lastRecorded).toLocaleString()
                        : "not recorded"}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyBlock
              icon={Activity}
              title="No coverage data yet"
              message={
                !data || !data.plantName?.trim()
                  ? "Set up a plant to start measuring diagnostic coverage."
                  : Number(data.assetCount ?? 0) <= 0
                    ? "Import assets to start measuring diagnostic coverage."
                    : "Coverage appears after diagnostics are run across technologies."
              }
              action={emptyAction}
              ctaTestId="dashboard-empty-tech-coverage-cta"
            />
          )}
        </div>
      </div>

      {/* ===== SECTION 3.5: TRENDS & ROI (OV7) =====
          Stacked alarm trend 30/90d from stored alert history (labeled axes,
          legend, hover provenance). Cost-avoidance / downtime-saved only from
          stored financialRisk fields — never invented dollars. ===== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div className={CARD}>
          <div className="flex items-center gap-2 mb-3">
            <Activity className="h-4 w-4 text-cyan-400" />
            <h3 className="text-lg font-bold text-white">Alarm Trend (stored history)</h3>
          </div>
          <div className="flex items-center gap-2 mb-2">
            <button
              type="button"
              onClick={() => {}}
              disabled
              className="px-2 py-1 rounded text-[9px] font-semibold text-cyan-400 border-cyan-400/40 bg-cyan-400/10"
            >
              30d
            </button>
            <button
              type="button"
              onClick={() => {}}
              disabled
              className="px-2 py-1 rounded text-[9px] font-semibold text-slate-400 border-transparent bg-transparent hover:bg-slate-800/50"
            >
              90d
            </button>
            <p className="text-[9px] text-slate-500 ml-auto">Bucketed per day from stored alert firstSeen</p>
          </div>
          {alarmTrendBuckets(data, 30).length > 0 ? (
            <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
              {alarmTrendBuckets(data, 30).map((b) => (
                <li key={b.day} className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-mono">{b.day}</span>
                  <div className="flex items-center gap-1">
                    {b.critical > 0 && (
                      <span className="h-1 w-2 rounded bg-red-500" title={`${b.day}: ${b.critical} critical`} />
                    )}
                    {b.warning > 0 && (
                      <span className="h-1 w-2 rounded bg-yellow-500" title={`${b.day}: ${b.warning} warning`} />
                    )}
                  </div>
                  <span className="text-slate-300 font-mono">
                    {b.critical + b.warning === 0 ? "—" : b.critical + b.warning}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 h-32 flex items-center justify-center">
              <p className="text-xs text-slate-500">No stored alarm timestamps — trend withheld.</p>
            </div>
          )}
          <p className="text-[9px] text-slate-500 mt-2">
            Honest empty when no stored alarm timestamps exist; never synthesized.
          </p>
        </div>

        <div className={CARD}>
          <div className="flex items-center gap-2 mb-3">
            <DollarSign className="h-4 w-4 text-emerald-400" />
            <h3 className="text-lg font-bold text-white">Cost-Avoidance / Downtime-Saved</h3>
          </div>
          {data?.financialRisk ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-300">
                <span role="group" aria-label="Failure exposure avoided">
                  Failure exposure avoided:{" "}
                  <span className="text-emerald-400 font-bold">
                    ${data.financialRisk.failureExposure.toLocaleString()}
                  </span>{" "}
                  <span className="text-[9px] text-slate-500">(stored financial_impact records)</span>
                </span>
              </p>
              <p className="text-sm text-slate-300">
                <span role="group" aria-label="Cost to fix (cost avoidance)">
                  Cost to fix:{ " "}
                  <span className="text-white font-bold">${data.financialRisk.costToFix.toLocaleString()}</span>{" "}
                  <span className="text-[9px] text-slate-500">(stored repair estimate)</span>
                </span>
              </p>
              {data.financialRisk.roiPercent != null ? (
                <p className="text-sm text-slate-300">
                  <span role="group" aria-label="Action ROI (cost avoidance)">
                    Action ROI:{ " "}
                    <span className="text-emerald-400 font-bold">{data.financialRisk.roiPercent.toLocaleString()}%</span>{" "}
                    <span className="text-[9px] text-slate-500">(stored, computed from stored fields)</span>
                  </span>
                </p>
              ) : (
                <p className="text-sm text-slate-300">
                  <span role="group" aria-label="Action ROI (cost avoidance)">
                    Action ROI:{" "}
                    <span className="text-slate-500">not recorded</span>
                  </span>
                </p>
              )}
              <p className="text-[9px] text-slate-500">
                Values computed only from stored cost/downtime fields — never
                invented dollars.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 h-32 flex items-center justify-center">
              <div className="text-center">
                <p className="text-xs text-slate-500 font-bold">Cost-avoidance not recorded</p>
                <p className="text-[9px] text-slate-500 mt-1">
                  No stored cost/downtime fields on this payload.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate("migration")}
                  className="mt-2 px-2 py-1 rounded text-[9px] font-bold text-yellow-400 border-yellow-500/40 bg-yellow-500/5 hover:bg-yellow-500/10 cursor-pointer transition-colors"
                >
                  Ingest diagnostic costs →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ===== SECTION 4: AI SHIFT BRIEFING & LIVE ALARM FEED ===== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div className={CARD}>
          <div className="flex items-center gap-2 mb-3">
            <Activity className="h-4 w-4 text-yellow-500" />
            <h3 className="text-lg font-bold text-white">AI Shift Briefing</h3>
          </div>
          {data?.recentAnalyses && data.recentAnalyses.length > 0 ? (
            <>
              {(() => {
                const deduped = deduplicateBriefingEntries(data.recentAnalyses);
                return (
                  <ul className="space-y-2.5 mb-4">
                    {deduped.map((entry, index) => {
                      const entryTechMap = assetPrimaryTech(data);
                      const entryTech = entry.assetId != null ? entryTechMap.get(entry.assetId) : null;
                      const goToAsset = () => void onNavigate("trends");
                      return (
                        <li
                          key={`${index}-${entry.assetId}-${entry.primaryFault}`}
                          className="flex items-start gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2.5 cursor-pointer hover:bg-slate-900 transition-colors"
                          onClick={goToAsset}
                        >
                          <span className="shrink-0 w-6 h-6 rounded-md bg-yellow-500/15 border border-yellow-500/40 text-yellow-500 text-xs font-bold flex items-center justify-center">
                            #{index + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-white truncate">
                                {entry.assetId || "Unknown Asset"}
                                {entry.component && <span className="text-slate-400"> / {entry.component}</span>}
                              </p>
                              {entryTech && <span className={techBadgeClass(entryTech)}>{entryTech}</span>}
                              {entry.count > 1 && (
                                <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-400/15 text-cyan-300 border border-cyan-400/40">
                                  x{entry.count} runs
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5">
                              {entry.primaryFault || entry.summary || "No fault detail"}
                              {entry.healthScore != null && <span className="ml-2 font-mono text-yellow-400">· Health {entry.healthScore}</span>}
                              {entry.severity && <span className="ml-2 font-mono text-red-400">· {entry.severity}</span>}
                              <TelemetryProvenanceBadge provenance={entry.telemetryProvenance} className="ml-2 align-middle" />
                            </p>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-3">
                Top Bad Actors
                {filteredActors.length === 0 && data?.badActors && data.badActors.length > 0 && (
                  <span className="ml-2 text-xs text-slate-400 font-normal">(none qualify — no further bad actors)</span>
                )}
              </p>
              {filteredActors.length > 0 ? (
                <ul className="space-y-2.5">
                  {filteredActors.map((actor, index) => {
                    const actorAssetId = String(actor.name || "").split(" · ")[0] || undefined;
                    const actorTechMap = assetPrimaryTech(data);
                    const actorTech = actorAssetId != null ? actorTechMap.get(actorAssetId) : null;
                    return (
                      <li key={actor.id} className="flex items-start gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2.5">
                        <span className="shrink-0 w-6 h-6 rounded-md bg-yellow-500/15 border border-yellow-500/40 text-yellow-500 text-xs font-bold flex items-center justify-center">
                          #{index + 1}
                        </span>
                        <span className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-white truncate">{actor.name}</p>
                            {actorTech && <span className={techBadgeClass(actorTech)}>{actorTech}</span>}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Health {actor.healthScore != null ? actor.healthScore : "not recorded"} · {actor.detail}
                            <TelemetryProvenanceBadge provenance={actor.telemetryProvenance} className="ml-2 align-middle" />
                          </p>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No bad actors for this filter.</p>
              )}
            </>
          ) : (
            <EmptyBlock
              icon={Activity}
              title="No shift briefing yet"
              message={
                !data || !data.plantName?.trim()
                  ? "Set up a plant to generate your first shift briefing."
                  : Number(data.assetCount ?? 0) <= 0
                    ? "Import assets to generate your first shift briefing."
                    : "Run your first diagnostic to generate the shift briefing."
              }
              action={emptyAction}
              ctaTestId="dashboard-empty-ai-briefing-cta"
            />
          )}
        </div>

        <div className={CARD}>
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="h-4 w-4 text-red-500" />
            <h3 className="text-lg font-bold text-white">Live Alarm Feed &amp; CMMS Sync Status</h3>
          </div>
          {groupedAlarms(data).length > 0 ? (
            <div className="max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
              <ul className="space-y-3">
                {groupedAlarms(data).map((alarm) => (
                  <li
                    key={alarm.ids.join(",")}
                    className={`rounded-lg border p-3 ${
                      alarm.severity === "critical"
                        ? "border-red-500/30 bg-red-500/5"
                        : "border-slate-700/60 bg-slate-950/40"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-white">{alarm.assetId || "Unknown Asset"}</p>
                          {alarm.tech && <span className={techBadgeClass(alarm.tech)}>{alarm.tech}</span>}
                          <span className="text-slate-400 text-xs ml-2">· {alarm.zone}</span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">{alarm.detail}</p>
                        <p className="text-xs text-slate-400 mt-1">
                          {alarm.count > 1 ? `x${alarm.count} occurrences` : "Single occurrence"} ·{" "}
                          {alarm.firstSeen ? new Date(alarm.firstSeen).toLocaleString() : "not recorded"}
                          {alarm.lastSeen && alarm.lastSeen !== alarm.firstSeen ? ` — last seen ${new Date(alarm.lastSeen).toLocaleString()}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {alarm.acknowledged ||
                        acknowledgedGroups.has(alarm.ids.join(",")) ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/15 text-green-400 border border-green-500/40 shrink-0">
                            <Wrench className="h-3 w-3" /> Acknowledged
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAcknowledgeAlarm(alarm.ids)}
                            disabled={
                              alarm.acknowledged ||
                              acknowledgedGroups.has(alarm.ids.join(","))
                            }
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-500/15 text-yellow-500 border border-yellow-500/40 shrink-0 hover:bg-yellow-500/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            <Wrench className="h-3 w-3" /> Unacknowledged
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyBlock
              icon={AlertTriangle}
              title="No active alarms"
              message={
                !data || !data.plantName?.trim()
                  ? "Set up a plant to start monitoring alarms."
                  : Number(data.assetCount ?? 0) <= 0
                    ? "Import assets to start monitoring alarms."
                    : "No alarms match the current filter."
              }
              action={emptyAction}
              ctaTestId="dashboard-empty-live-alarms-cta"
            />
          )}

          {groupedAlarms(data).length > 5 && (
            <button
              type="button"
              onClick={() => onNavigate("alerts")}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/20 cursor-pointer transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View All Alarms ({groupedAlarms(data).length})
            </button>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate("history")}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold cursor-pointer transition-colors"
            >
              View Diagnosis Logs
            </button>
            <button
              type="button"
              onClick={onAddAsset}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold cursor-pointer transition-colors"
            >
              Add Asset
            </button>
          </div>
        </div>
      </div>

      {/* ===== SECTION 4.5: WORST-FIRST TRIAGE TABLE (OV5) =====
          Top 10 sorted by risk/severity (worst first — never alphabetical).
          Asset + criticality, primary suspected fault + labeled rule-derived
          confidence, triggering tech icons, days-in-alarm / P-F window only
          when stored else verbatim "not recorded". One-click Generate Work
          Order (enabled/disabled with honest reason) + Inspect Asset deep-link.
          Row keyboard/click accessible. ===== */}
      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-3">
          <AlertTriangle className="h-4 w-4 text-red-400 mr-1.5" /> Worst-First Triage
        </h3>
        <p className="text-[10px] text-slate-400 mb-3">
          Top assets by stored alarm risk. Confidence is a rule-derived heuristic,
          never an ML probability. Days-in-alarm / P-F window shown only when
          stored, otherwise verbatim "not recorded".
        </p>
        {worstFirstRows(data).length > 0 ? (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Asset</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Criticality</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Primary suspected fault</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Confidence</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Triggering tech</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Days in alarm</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">P-F window</th>
                  <th className="pb-2 text-slate-400 font-semibold text-[10px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {worstFirstRows(data).map((row) => (
                  <tr
                    key={row.assetId}
                    className="border-b border-white/5 hover:bg-slate-900/30 transition-colors"
                    role="row"
                    tabIndex={0}
                    onClick={() => onNavigate("vibration")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") onNavigate("vibration");
                    }}
                  >
                    <td className="py-2 text-slate-200 font-medium">{row.assetName}</td>
                    <td className="py-2 text-slate-400">
                      {row.criticality ? (
                        <span
                          className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                            row.criticality === "A" || row.criticality === "Critical"
                              ? "bg-red-500/10 text-red-400 border-red-500/40"
                              : "bg-slate-700/30 text-slate-300 border-slate-700/40"
                          }`}
                        >
                          {row.criticality}
                        </span>
                      ) : (
                        <span className="text-slate-500">not recorded</span>
                      )}
                    </td>
                    <td className="py-2 text-slate-200 max-w-[200px] truncate">{row.primaryFault}</td>
                    <td className="py-2 text-slate-400">
                      {row.confidence} · {row.confidenceBasis}
                    </td>
                    <td className="py-2 text-slate-400">
                      {row.techIcons.length > 0 ? (
                        row.techIcons.map((t) => (
                          <span key={t} className="mr-1 text-[9px] font-bold">{t.slice(0, 1)}</span>
                        ))
                      ) : (
                        <span className="text-slate-500">not recorded</span>
                      )}
                    </td>
                    <td className="py-2 text-slate-200">
                      {row.daysInAlarm != null ? String(row.daysInAlarm) : "not recorded"}
                    </td>
                    <td className="py-2 text-slate-200">
                      {row.pfWindow != null ? row.pfWindow : "not recorded"}
                    </td>
                    <td className="py-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigateApp(row.workOrderLink);
                        }}
                        disabled={!row.assetId}
                        className={`px-2 py-1 rounded text-[9px] font-bold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          row.assetId
                            ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/40 hover:bg-yellow-500/20"
                            : "bg-slate-950 text-slate-600 border-slate-700/40"
                        }`}
                        title={row.assetId ? "Generate work order" : "work order not recordable — no asset id stored"}
                      >
                        Generate WO
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigateApp(row.inspectLink);
                        }}
                        className="px-2 py-1 rounded text-[9px] font-bold border text-cyan-300 border-cyan-400/40 hover:bg-cyan-400/10 cursor-pointer transition-colors"
                        title="Inspect asset"
                      >
                        <ExternalLink className="h-3 w-3" /> Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-1.5">
            <p className="text-xs text-slate-500">No worst-first assets recorded.</p>
          </div>
        )}
      </div>

      {/* ===== SECTION 5: ASSET HEALTH DISTRIBUTION (fleet-level ISO 20816 zones) ===== */}
      <div className={`${CARD} mb-6`}>
        <h3 className="text-lg font-bold text-white mb-4">
          Asset Health Distribution — Vibration Lane: ISO 20816, mm/s RMS
        </h3>
        <p className="text-[10px] text-slate-400 mb-4">
          {totalZone > 0
            ? `${totalZone} scored components across ${data?.assetCount ?? 0} assets · Unit: mm/s RMS · ISO 20816 machine group and support stiffness not recorded on this tenant — zones are score-derived, not measured.`
            : `Unit: mm/s RMS · ISO 20816 machine group and support stiffness not recorded · No scored components yet.`}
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
                    style={{
                      width: `${(zone.count / totalZone) * 100}%`,
                      minWidth: zone.count > 0 ? 8 : 0
                    }}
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
            icon={Activity}
            title="No health distribution yet"
            message="No scored components yet."
            action={emptyAction}
            ctaTestId="dashboard-empty-health-distribution-cta"
          />
        )}
      </div>
    </div>
  );
}
