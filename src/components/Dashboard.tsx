import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutDashboard, Activity, Thermometer, Waves, Zap, Droplet } from "lucide-react";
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
  criticality: string | null;
  /** Raw stored delta_t °C column (fallback when scoreComponents lacks the deltaT token). */
  deltaT?: number | null;
  /** Raw stored peak_dbmv dBµV column (fallback when scoreComponents lacks the peakDbuV token). */
  peakDbmv?: number | null;
  /** Raw stored baseline_dbmv dBµV column. */
  baselineDbmv?: number | null;
  /** Raw stored delta_db dB column. */
  deltaDb?: number | null;
  /** Raw stored MCA sideband dB column (scoreComponents-token fallback lives in McsaTab). */
  sidebandDb?: number | null;
  /** Raw stored MCA pole-pass Hz marker (computed only from recorded rpm/pole count). */
  polePassHz?: number | null;
  /** Raw stored MCA slip Hz marker (computed only from recorded rated + actual rpm). */
  slipHz?: number | null;
  /** Raw stored MCA rpm at capture. */
  rpm?: number | null;
  /** Raw stored MCA load percent at capture. */
  loadPercent?: number | null;
  /** Nameplate: rated kW (null when not recorded). */
  nameplateKw?: number | null;
  /** Nameplate: rated HP (null when not recorded). */
  nameplateHp?: number | null;
  /** Nameplate: rated RPM (null when not recorded). */
  nameplateRpm?: number | null;
  /** Nameplate: rated volts (null when not recorded). */
  nameplateVolts?: number | null;
  /** Nameplate: rated amps (null when not recorded). */
  nameplateAmps?: number | null;
  /** Nameplate: pole count (null when not recorded). */
  nameplatePoles?: number | null;
  /** Static: winding resistance (null when not recorded). */
  staticWindingResistance?: number | null;
  /** Static: winding unbalance % (null when not recorded). */
  staticWindingUnbalance?: number | null;
  /** Static: insulation resistance (null when not recorded). */
  staticInsulation?: number | null;
  /** Static: surge test (null when not recorded). */
  staticSurge?: number | null;
  /** Static: PD magnitude (null when not recorded). */
  staticPdMagnitude?: number | null;
  /** Static: PD pulse count (null when not recorded). */
  staticPdPulseCount?: number | null;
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
    classTier: "A" | "BC" | null;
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
    /** Stored delta_t °C for thermography runs (null when not recorded). */
    deltaT?: number | null;
    /** Stored peak dBµV for ultrasound runs (null when not recorded). */
    peakDbmv?: number | null;
    /** Stored baseline dBµV for ultrasound runs (null when not recorded). */
    baselineDbmv?: number | null;
    /** Stored delta dB for ultrasound runs (null when not recorded). */
    deltaDb?: number | null;
    /** Stored application/fault mode for ultrasound runs (null when not recorded). */
    applicationMode?: string | null;
    /** Stored tuned kHz band for ultrasound runs (null when not recorded). */
    frequencyKhz?: number | null;
    /** Stored MCA sideband dB at capture (null when not recorded). */
    sidebandDb?: number | null;
    /** Stored MCA pole-pass Hz marker; computed only from recorded rpm/pole count. */
    polePassHz?: number | null;
    /** Stored MCA slip Hz marker; computed only from recorded rated + actual rpm. */
    slipHz?: number | null;
    /** Stored MCA rpm at capture (null when not recorded). */
    rpm?: number | null;
    /** Stored MCA pole count at capture (null when not recorded); gates f_pp / f_s markers. */
    poles?: number | null;
    /** Stored MCA run id for hover provenance (null when not recorded). */
    runId?: string | null;
    /** Stored MCA load percent at capture (null when not recorded). */
    loadPercent?: number | null;
    /** Stored analysis technology of the run; lets tech tabs select their own runs from the shared recent-analyses payload. */
    analysis_type?: string | null;
  }>;
  correlationData: unknown[];
  error?: string;
  assetHealthScores: AssetHealthScore[];
  fleetAggregates: FleetAggregates;
  demoSeeded?: boolean;
  /** Stored per-run vibration trend points (velocity + envelope energy) for the
   * Velocity + Envelope trend panel (P1) and per-asset trend sparklines (D3).
   * Stored only — never synthesized.
   * Absent → compact honest empty card; never a fabricated series. */
  vibrationTrendSeries?: Array<{
    runId: string;
    assetId: string;
    timestamp: string | null;
    overallVelocityMmS: number | null;
    envelopeEnergyG: number | null;
  }>;
  /** Latest stored vibration diagnostic record for the spectrum + waveform
   * preview (P2) and worst-asset operating-state detail (P3/P5). Stored only.
   * Absent → honest empty card / verbatim "not recorded"; never inferred. */
  vibrationLatestRun?: {
    runId: string;
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    overallVelocityMmS: number | null;
    envelopeEnergyG: number | null;
    crestFactor: number | null;
    operatingState: string | null;
    loadFactorPercent: number | null;
    rpm: number | null;
    rpmSource: string | null;
    machineGroup: string | null;
    supportStiffness: string | null;
    sensorLabel: string | null;
    bearingLabel: string | null;
    peaks: Array<{ frequency: number; amplitude: number | null; label: string | null }>;
    waveform: Array<{ time: number; amplitude: number }>;
  };
  /** P5 operating-state strip source (stored flags only). */
  vibrationOperatingState?: {
    operatingState: string | null;
    loadFactorPercent: number | null;
    rpm: number | null;
    rpmSource: string | null;
    loadGateContext: string | null;
  };
  /** P6 sensor/route health strip source. Absent → verbatim "not recorded". */
  vibrationRouteHealth?: {
    completedRoutes: number | null;
    missedRoutes: number | null;
    measurementPointValidity: string | null;
    sensorStatus: string | null;
    gatewayStatus: string | null;
  };
  /** P7 linked work orders joined by asset. Absent → honest empty. */
  vibrationWorkOrders?: Array<{
    workOrderId: string;
    assetId: string;
    status: string;
    dueDate: string | null;
    recommended: boolean;
  }>;

  /** W4: latest stored MCA current spectrum (FFT bins) for the spectrum + marker
   *  panel. Stored only — never synthesized from sideband dB.
   *  Absent → honest empty card; peaks unlabeled + WITHHELD when kinematic/electrical
   *  specs are not recorded. */
  mcaSpectrumBins?: Array<{ frequency: number; amplitude: number | null; label: string | null }>;
  /** W7: per-test sideband dB trend points. Stored only — never synthesized. */
  mcaTrendSeries?: Array<{ runId: string; timestamp: string | null; sidebandDb: number | null; loadPercent: number | null }>;
  /** W8 operating-state strip source (stored flags only). */
  mcaOperatingState?: {
    operatingState: string | null;
    loadFactorPercent: number | null;
    rpm: number | null;
    rpmSource: string | null;
    loadGateContext: string | null;
  };
  /** W8 sensor/route health strip source. Absent → verbatim "not recorded". */
  mcaRouteHealth?: {
    completedRoutes: number | null;
    missedRoutes: number | null;
    measurementPointValidity: string | null;
    sensorStatus: string | null;
    gatewayStatus: string | null;
  };
  /** W8 linked work orders joined by asset. Absent → honest empty. */
  mcaWorkOrders?: Array<{
    workOrderId: string;
    assetId: string;
    status: string;
    dueDate: string | null;
    recommended: boolean;
  }>;
  /** W1: sideband dB baseline/load-gate config recorded? Gates tier boundaries;
   *  when false, tier boundaries are WITHHELD + default-score badge. */
  mcaConfigRecorded?: boolean;
  /** X4: MCA test context strip — stored fields only; verbatim "not recorded"
   *  when absent; never inferred from sideband dB. */
  mcaTestType?: string | null;            // route / acceptance / post-repair verification
  mcaLastTest?: string | null;            // last scheduled test (stored timestamp)
  mcaNextTest?: string | null;            // next scheduled test (stored timestamp)
  mcaSupplyFrequency?: string | null;     // supply frequency (50/60 Hz)
  mcaPdPhaseWindow?: string | null;       // PD phase-window summary
  mcaPdPulseHeight?: string | null;       // PD pulse-height summary

  /** Z1: per-tech recent-run lists (server applies the tech filter in SQL with
   *  an adequate limit so no tech tab silently starves). Tenant-scoped. */
  mcaRecentRuns?: Array<{
    assetId: string | null;
    component: string | null;
    healthScore: number | null;
    primaryFault: string | null;
    severity: string | null;
    summary: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    sidebandDb?: number | null;
    rpm?: number | null;
    poles?: number | null;
    runId?: string | null;
    loadPercent?: number | null;
    analysis_type?: string | null;
  }>;
  vibrationRecentRuns?: Array<{
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    primaryFault: string | null;
    summary: string | null;
  }>;
  thermographyRecentRuns?: Array<{
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    primaryFault: string | null;
    summary: string | null;
    deltaT?: number | null;
  }>;
  ultrasoundRecentRuns?: Array<{
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    primaryFault: string | null;
    summary: string | null;
    peakDbmv?: number | null;
  }>;
  oilRecentRuns?: Array<{
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    primaryFault: string | null;
    summary: string | null;
  }>;
  /** O1: dedicated tenant-scoped per-tech oil recent list from oil_samples
   *  (never the shared analysis_results list). Leading wear-metal ppm + unit,
   *  relative age + absolute timestamp, sample port, per-row sample-dataset chip. */
  oilRecentSamples?: Array<{
    id: string;
    sampleDate: string | null;
    operatingHours: number | null;
    iron: number | null;
    copper: number | null;
    chromium: number | null;
    lead: number | null;
    aluminum: number | null;
    silicon: number | null;
    tin: number | null;
    nickel: number | null;
    ironAlarmLimit: number | null;
    copperAlarmLimit: number | null;
    chromiumAlarmLimit: number | null;
    leadAlarmLimit: number | null;
    aluminumAlarmLimit: number | null;
    siliconAlarmLimit: number | null;
    viscosity40c: number | null;
    waterPpm: number | null;
    iso4um: number | null;
    iso6um: number | null;
    iso14um: number | null;
    samplePort: string | null;
    seedMarker: string | null;
    telemetryProvenance: string | null;
  }>;

  /** H8/H4: latest stored thermography inspection record. Stored only — never
   *  inferred. Absent → honest empty card / verbatim "not recorded". */
  thermographyLatestRun?: {
    runId: string;
    assetId: string | null;
    component: string | null;
    timestamp: string | null;
    healthScore: number | null;
    primaryFault: string | null;
    deltaT: number | null;
    referenceTemp: number | null;
    hotspotTemp: number | null;
    severityClass: string | null;
    emissivity: number | null;
    reflectedApparentTemp: number | null;
    ambientTemp: number | null;
    loadPercent: number | null;
    operatingState: string | null;
    machineGroup: string | null;
    supportStiffness: string | null;
    sensorLabel: string | null;
    imageUrl: string | null;
    visualUrl: string | null;
    roiDeltas: Array<{ label: string; deltaT: number | null }>;
  };
  /** H4: stored per-inspection ΔT trend points. Stored only — never synthesized. */
  thermographyTrendSeries?: Array<{
    runId: string;
    assetId: string;
    timestamp: string | null;
    deltaT: number | null;
    hotspotTemp: number | null;
    referenceTemp: number | null;
  }>;
  /** H8: linked thermography work orders joined by asset. Absent → honest empty. */
  thermographyWorkOrders?: Array<{
    workOrderId: string;
    assetId: string;
    status: string;
    dueDate: string | null;
    recommended: boolean;
  }>;
  /** H8: thermography sensor / route health strip source. Absent → verbatim "not recorded". */
  thermographyRouteHealth?: {
    completedRoutes: number | null;
    missedRoutes: number | null;
    measurementPointValidity: string | null;
    sensorStatus: string | null;
    gatewayStatus: string | null;
  };
};

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";

type DashboardTab = "overview" | "vibration" | "thermography" | "ultrasound" | "mcsa" | "oil";

const TABS: { key: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "vibration", label: "Vibration", icon: Activity },
  { key: "thermography", label: "Thermography", icon: Thermometer },
  { key: "ultrasound", label: "Ultrasound", icon: Waves },
  { key: "mcsa", label: "MCA", icon: Zap },
  { key: "oil", label: "Oil/Lubrication", icon: Droplet }
];

const FILTER_OPTIONS: { value: AssetFilter; label: string }[] = [
  { value: "All", label: "All Assets" },
  { value: "Class A", label: "Class A (Critical)" },
  { value: "Class B/C", label: "Class B/C" }
];

/** Per-tab honesty caption: states exactly what the class filter affects on that tab.
   Tech lanes, coverage and fleet KPIs always stay fleet-wide (never filtered by class). */
const FILTER_SCOPE: Record<DashboardTab, string> = {
  overview: "Scope: filters bad actors & alarms by class. Tech lanes, coverage & distributions are fleet-wide.",
  vibration: "Scope: filters worst-assets table, zone distribution & scored-component count by class (mm/s RMS). Tech lanes & fleet KPIs stay fleet-wide.",
  thermography: "Scope: filters worst-assets table, tier distribution & scored-component count by class (ΔT °C). Tech lanes & fleet KPIs stay fleet-wide.",
  ultrasound: "Scope: filters worst-assets table, tier distribution & scored-component count by class (dBµV). Tech lanes & fleet KPIs stay fleet-wide.",
  mcsa: "Scope: filters worst-assets table, tier distribution & scored-component count by class (sideband dB). Tech lanes & fleet KPIs stay fleet-wide.",
  oil: "Scope: filters worst-assets table, tier distribution & scored-component count by class (wear ppm). Tech lanes & fleet KPIs stay fleet-wide."
};

/* L3 — Trend Analyzer technology-card icon colors, applied in both tab states. */
const ICON_COLORS: Record<DashboardTab, string> = {
  overview: "text-cyan-300",
  vibration: "text-amber-400",
  thermography: "text-rose-400",
  ultrasound: "text-cyan-400",
  mcsa: "text-amber-400",
  oil: "text-teal-400"
};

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
    // X6: the legacy ?tab=mcsa alias renders the MCA tab; normalize the address
    // to the canonical ?tab=mca via replaceState (no new history entry) so old
    // links keep working while the address bar shows the canonical tab.
    if (urlTab === "mcsa") {
      window.history.replaceState({}, "", "?tab=mca");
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
    // X6: write the canonical ?tab=mca (never ?tab=mcsa) when the MCA tab is active.
    navigateApp(`?tab=${activeTab === "mcsa" ? "mca" : activeTab}`);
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

  const hasScoredAssets = data?.assetHealthScores?.some((a) => a.healthScore != null) ?? false;
  // Class-filterable content exists on tech tabs only when there are scored assets
  // (class is derived from the stored health score). Otherwise the pills would
  // filter nothing — hide them instead of rendering dead controls (H1).
  const showFilterRow = activeTab === "overview" || hasScoredAssets;

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      {/* Header: Row 0 = plant name + sample dataset chip, Row 1 = class filter pills, Row 2 = technology tab bar (stacked, never parallel columns) */}
      <div className="flex flex-col gap-2">
        {/* Row 0: plant name + sample dataset chip (H6: visible on every tab without scrolling) */}
        {data?.plantName && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-300">{data.plantName}</span>
            {data.demoSeeded && (
              <span className="inline-flex items-center gap-1 rounded border border-yellow-500/50 bg-yellow-500/10 px-1.5 py-0.5 text-[10px] text-yellow-400 font-bold">
                sample dataset
              </span>
            )}
          </div>
        )}
        {/* Row 1: class filter pills (hidden on tech tabs when there is no class-filterable content) */}
        {showFilterRow && (
          <>
            <div className="flex items-center gap-2">
              {FILTER_OPTIONS.map((option, index, arr) => (
                <React.Fragment key={option.value}>
                  <button
                    type="button"
                    onClick={() => setAssetFilter(option.value)}
                    className={`h-7 px-3 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-yellow-500 ${
                      assetFilter === option.value
                        ? "bg-yellow-500/20 text-yellow-400 border-yellow-500 font-bold"
                        : "bg-slate-800 border-slate-700 text-slate-400"
                    }`}
                  >
                    {option.label}
                  </button>
                  {index < arr.length - 1 && (
                    <span className="text-slate-600 text-[11px] hidden sm:inline">|</span>
                  )}
                </React.Fragment>
              ))}
            </div>
            {/* Scope caption below row 1 (states exactly what the filter affects on this tab) */}
            <div className="w-full text-[11px] text-slate-500">
              {FILTER_SCOPE[activeTab]}
            </div>
          </>
        )}

        {/* Row 2: technology tab pills (L3: borders white, letters white; tech-color icons in both states) */}
        <div className="inline-flex items-center gap-1.5" onKeyDown={handleKeyDown} role="tablist" aria-label="Dashboard tabs">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-white ${
                  activeTab === t.key
                    ? "bg-white/10 border-white text-white font-bold"
                    : "bg-slate-800/40 border-white/35 text-white/85 hover:border-white/70 hover:text-white"
                }`}
              >
                <Icon className={`size-3.5 ${ICON_COLORS[t.key]}`} />
                {t.label}
              </button>
            );
          })}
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
