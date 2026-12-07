import React, { useCallback, useEffect, useMemo, useState } from "react";
import { navigateApp } from "../navigation";
import { useQueryParam } from "../lib/useQueryParam";
import OverviewTab from "./dashboard/OverviewTab";
import VibrationTab from "./dashboard/VibrationTab";
import ThermographyTab from "./dashboard/ThermographyTab";
import UltrasoundTab from "./dashboard/UltrasoundTab";
import McsaTab from "./dashboard/McsaTab";
import OilTab from "./dashboard/OilTab";
import type { TelemetryProvenance } from "../lib/maintenance/prescriptiveDictionary";

export type AssetFilter = "All" | "Class A" | "Class B/C";

interface AssetHealthScore {
  assetId: string;
  assetName: string;
  healthScore: number | null;
  scoreComponents: string;
}

interface FleetAggregates {
  totalAssets: number;
  criticalCount: number;
  warningCount: number;
  healthyCount: number;
  avgHealthIndex: number | null;
  assetsWithScoresCount: number;
}

export type DashboardPayload = {
  plantName: string | null;
  assetCount: number;
  fleetHealthScore: number | null;
  highAlerts: number;
  warningAlerts: number;
  unacknowledgedAlerts: number;
  scheduledWorkOrders: number;
  unassignedWorkOrders: number;
  financialRisk: {
    failureExposure: number;
    costToFix: number;
    roiPercent: number | null;
  } | null;
  techCoverage: Array<{ name: string; pct: number; detail: string }>;
  techLanes: Array<{
    key: string;
    name: string;
    unit: string;
    n: number;
    total: number;
    worstValue: number | null;
    worstAssetTag: string | null;
    lastRecorded: string | null;
    provenance: TelemetryProvenance | null;
  }>;
  aiBriefing: string | null;
  badActors: Array<{
    id: string;
    name: string;
    detail: string;
    healthScore: number | null;
    severity: string;
    classTier: "A" | "BC";
    telemetryProvenance: TelemetryProvenance | null;
  }>;
  liveAlarms: Array<{
    id: string;
    name: string;
    zone: string;
    detail: string;
    severity: "critical" | "warning";
    acknowledged: boolean;
    assetId: string | null;
    tech: string | null;
    firstSeen: string | null;
    lastSeen: string | null;
  }>;
  healthZones: { A: number; B: number; C: number; D: number };
  recentAnalyses: Array<{
    assetId: string | null;
    component: string | null;
    healthScore: number | null;
    primaryFault: string | null;
    severity: string | null;
    summary: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
  }>;
  correlationData: unknown[];
  error?: string;
  assetHealthScores: AssetHealthScore[];
  fleetAggregates: FleetAggregates;
  demoSeeded?: boolean;
};

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

type DashboardTab = "overview" | "vibration" | "thermography" | "ultrasound" | "mcsa" | "oil";

const TABS: { key: DashboardTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "vibration", label: "Vibration" },
  { key: "thermography", label: "Thermography" },
  { key: "ultrasound", label: "Ultrasound" },
  { key: "mcsa", label: "MCSA" },
  { key: "oil", label: "Oil/Lubrication" }
];

const FILTER_OPTIONS: { value: AssetFilter; label: string }[] = [
  { value: "All", label: "All Assets" },
  { value: "Class A", label: "Class A (Critical)" },
  { value: "Class B/C", label: "Class B/C" }
];

interface DashboardProps {
  companyId: number;
  onNavigate: (tab: string) => void;
  onSelectReport?: (report: any) => void;
  onStartQuickAnalysis: () => void;
  onAddAsset: () => void;
  initialData?: DashboardPayload | null;
  initialLoading?: boolean;
}

export default function Dashboard({
  companyId,
  onNavigate,
  onSelectReport,
  onStartQuickAnalysis,
  onAddAsset,
  initialData = null,
  initialLoading = initialData == null
}: DashboardProps) {
  void onSelectReport;

  const [assetFilter, setAssetFilter] = useState<AssetFilter>("All");
  const [data, setData] = useState<DashboardPayload | null>(initialData);
  const [loading, setLoading] = useState(initialLoading);
  const [error, setError] = useState<string | null>(null);

  const urlTab = useQueryParam("tab");
  const [activeTab, setActiveTab] = useState<DashboardTab>(
    (urlTab ?? "overview") as DashboardTab
  );

  useEffect(() => {
    if (urlTab && TABS.some((t) => t.key === urlTab)) {
      setActiveTab(urlTab as DashboardTab);
    }
  }, [urlTab]);

  const handleKeyDown = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const idx = TABS.findIndex((t) => t.key === activeTab);
      setActiveTab(TABS[(idx + 1) % TABS.length].key);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const idx = TABS.findIndex((t) => t.key === activeTab);
      setActiveTab(TABS[(idx + TABS.length - 1) % TABS.length].key);
    }
  };

  const syncUrl = useCallback(() => {
    navigateApp(`?tab=${activeTab}`);
  }, [activeTab]);

  useEffect(() => {
    syncUrl();
  }, [activeTab, syncUrl]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const q =
          companyId != null && Number.isFinite(companyId)
            ? `?company_id=${encodeURIComponent(String(companyId))}`
            : "";
        const res = await fetch(`/api/dashboard${q}`);
        const json = (await res.json().catch(() => ({}))) as DashboardPayload;
        if (!res.ok) {
          throw new Error(json?.error || `Dashboard load failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load dashboard");
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  if (loading) {
    return (
      <div className="w-full min-w-0 bg-slate-950 text-slate-100">
        <div className={`${CARD} flex flex-col items-center justify-center py-20`}>
          <p className="text-sm font-semibold text-slate-300">Loading health dashboard…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      {/* Tab bar */}
      <div className="flex flex-col lg:flex-row gap-2 mb-6">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {FILTER_OPTIONS.map((option, index, arr) => (
            <React.Fragment key={option.value}>
              <button
                type="button"
                onClick={() => setAssetFilter(option.value)}
                className={`px-3 py-1.5 rounded text-xs border transition-colors cursor-pointer ${
                  assetFilter === option.value
                    ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30 font-bold"
                    : "bg-slate-800 border-slate-700 text-slate-400"
                }`}
              >
                {option.label}
              </button>
              {index < arr.length - 1 && (
                <span className="text-slate-600 text-xs hidden sm:inline">|</span>
              )}
            </React.Fragment>
          ))}
        </div>
        <div className="w-full text-[10px] text-slate-500 mt-1 mb-2">
          Scope: filters bad actors &amp; alarms by class. Tech lanes, coverage &amp; distributions are fleet-wide aggregates.
        </div>
        <div className="flex gap-1" onKeyDown={handleKeyDown} role="tablist" aria-label="Dashboard tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 rounded text-xs border transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-yellow-500 ${
                activeTab === t.key
                  ? "bg-yellow-500/30 text-yellow-300 border-yellow-500/50 font-bold ring-1 ring-yellow-500"
                  : "bg-slate-800 border-slate-700 text-slate-500"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {error}
        </div>
      )}

      {/* Tab panels */}
      {activeTab === "overview" && (
        <OverviewTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
          onStartQuickAnalysis={onStartQuickAnalysis}
          onAddAsset={onAddAsset}
        />
      )}
      {activeTab === "vibration" && (
        <VibrationTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
        />
      )}
      {activeTab === "thermography" && (
        <ThermographyTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
        />
      )}
      {activeTab === "ultrasound" && (
        <UltrasoundTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
        />
      )}
      {activeTab === "mcsa" && (
        <McsaTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
        />
      )}
      {activeTab === "oil" && (
        <OilTab
          data={data}
          assetFilter={assetFilter}
          onAssetFilterChange={setAssetFilter}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
