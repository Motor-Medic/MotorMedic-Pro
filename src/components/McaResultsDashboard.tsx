import React, { useEffect, useMemo, useState } from "react";
import CmmsPayloadBridge from "./diagnostics/CmmsPayloadBridge";
import { useDiagnosticsIntelligence } from "../lib/diagnostics/useDiagnosticsIntelligence";
import McaSixFaultZoneMatrix from "./reports/McaSixFaultZoneMatrix";
import {
  deriveMcaSixFaultZones,
  type McaBarChartRecord
} from "../lib/mca/mcaBarChart";
import {
  fetchAnalysisResults,
  type SavedAnalysisResult
} from "../lib/analysisPersistence";
import {
  extractMcaWindingFromSaved,
  mcaTripletHasData
} from "../lib/mca/mcaPersistence";
import { percentUnbalance } from "../lib/mca/windingBalanceCalculator";
import {
  completeness,
  healthIndex,
  MCA_CONFIDENCE_LABEL,
  type McaConfidenceRecord
} from "../lib/mca/mcaConfidence";
import {
  deepMergeMcaSsot,
  EMPTY_MCA_SSOT,
  mcaSsotFromSaved
} from "../lib/mca/mcaSsot";
import { buildMcaAuditTrail } from "../lib/mca/mcaAuditTrail";
import { buildMcaNarrative } from "../lib/mca/mcaNarrative";
import {
  MCA_IR_CITATION,
  MCA_DEFAULT_SCORE_PROVENANCE,
  HEALTH_SCORE_DEFAULT_PROVENANCE,
  DIAGNOSE_NOT_RECORDED,
  DIAGNOSE_NOT_RECORDED_FOR_ASSET,
  DIAGNOSE_NORMALIZATION_NOT_APPLIED,
  DIAGNOSE_SAMPLE_DATASET,
  evaluateMcaSeverity
} from "../lib/maintenance/prescriptiveDictionary";

const NEUTRAL_BADGE_CLASS =
  "bg-slate-500/15 border-slate-500/40 text-slate-400";

/** Classify a narrative sentence into a tag chip. Sentence text is unchanged. */
function classifyNarrative(sentence: string): { label: string; className: string } {
  const s = sentence;
  if (s.startsWith("MCA record")) {
    return { label: "RECORD", className: "bg-slate-700/60 border-slate-600 text-slate-300" };
  }
  if (s.includes(": VISION-EXTRACTED") || s.includes(": STORED")) {
    return { label: "CAPTURED", className: "bg-cyan-900/30 border-cyan-500/40 text-slate-300" };
  }
  if (s.includes("withheld -")) {
    return { label: "WITHHELD", className: "bg-amber-900/30 border-amber-700/50 text-amber-300/80" };
  }
  if (s.startsWith("Overall confidence")) {
    return { label: "CONFIDENCE", className: "bg-yellow-900/30 border-yellow-700/50 text-yellow-300" };
  }
  if (s.includes(": blocked -")) {
    return { label: "STANDARDS", className: "bg-red-900/30 border-red-700/50 text-red-300/90" };
  }
  if (s.startsWith("Not captured by current schema")) {
    return { label: "SCHEMA", className: "bg-slate-700/60 border-slate-600 text-slate-400" };
  }
  return { label: "CAPTURED", className: "bg-slate-700/60 border-slate-600 text-slate-400" };
}

/** Subtest rows rendered by the completeness & confidence card. */
const COMPLETENESS_ROWS = [
  { key: "groundwall", label: "Groundwall / IR" },
  { key: "winding", label: "Winding balance" },
  { key: "ric", label: "Rotor influence" },
  { key: "surge", label: "Surge" }
] as const;

/**
 * Unified provenance for MCA section badges: the grouped-bar record
 * (vision-extracted from the uploaded report) wins; otherwise stored winding
 * phase values; otherwise the sample dataset.
 */
export type McaSectionProvenance = "vision" | "stored" | "sample";

export function mcaSectionProvenance(
  hasBarChart: boolean,
  hasWinding: boolean
): McaSectionProvenance {
  if (hasBarChart) return "vision";
  if (hasWinding) return "stored";
  return "sample";
}

/** Labels rendered by the unified section badges. */
export const MCA_SECTION_PROVENANCE_LABELS: Record<McaSectionProvenance, string> = {
  vision: "VISION-EXTRACTED FROM UPLOADED REPORT (BAR CHART)",
  stored: "STORED PHASE VALUES - VISION-EXTRACTED",
  sample: "SAMPLE DATASET - NOT THIS ASSET'S MEASURED VALUES",
};

/** Honest empty state when phase values exist but no grouped-bar report was stored. */
const WINDING_NO_GROUPED_BAR =
  "Phase values are stored for this run, but no grouped-bar report was stored — the six-zone matrix needs the grouped-bar record.";

/**
 * % unbalance from one stored phase triplet. An all-zero triplet is the
 * unmeasured sentinel, not a real 0% imbalance: it stays absent (null).
 */
function tripletUnbalance(
  triplet: [number, number, number]
): number | null {
  return mcaTripletHasData(triplet) ? percentUnbalance(triplet) : null;
}

function StaticActionBar({
  onNewAnalysis,
  onExportPdf,
  onManagerReport,
  position
}: {
  onNewAnalysis: () => void;
  onExportPdf: () => void;
  onManagerReport: () => void;
  position: "top" | "bottom";
}) {
  return (
    <div
      className={`flex justify-between items-center py-4 border-slate-800 gap-3 flex-wrap ${
        position === "top" ? "mb-6 border-b" : "mt-6 border-t"
      }`}
    >
      <button
        type="button"
        onClick={onNewAnalysis}
        className="text-slate-400 hover:text-white text-sm font-medium flex items-center gap-2 cursor-pointer bg-transparent border-0"
      >
        ← Run New Analysis
      </button>
      <div className="flex gap-3 flex-wrap">
        <button
          type="button"
          onClick={onExportPdf}
          className="border border-slate-700 text-white hover:bg-slate-800 px-4 py-2 rounded-lg text-sm cursor-pointer transition-colors"
        >
          Export Report JSON (audit trail)
        </button>
        <button
          type="button"
          onClick={onManagerReport}
          className="border border-slate-700 text-white hover:bg-slate-800 px-4 py-2 rounded-lg text-sm cursor-pointer transition-colors"
        >
          Manager Report
        </button>
      </div>
    </div>
  );
}

export interface McaResultsDashboardProps {
  assetLabel: string;
  componentLabel?: string;
  /** Asset key used to look up saved records; matches the persistence key. */
  assetId: string;
  /** Short asset tag for CMMS payloads. */
  assetTag?: string;
  /** Active diagnosis text; empty when no analysis has been run. */
  primaryFault?: string;
  severity?: string | null;
  confidencePercent?: number | null;
  healthScore?: number | null;
  recommendations?: string[];
  /** Saved analysis_results id; null until the analysis is persisted. */
  savedAnalysisId?: string | null;
  /** AR-20d provenance: true when healthScore is default-derived, not measured. */
  healthScoreIsDefault?: boolean;
  /** Logged-in user, pre-fills the sign-off name field. */
  engineerName?: string;
  /** Grouped-bar MCA record persisted with this run (stored values only). */
  barChart?: McaBarChartRecord | null;
  /**
   * Saved analysis row for this run. Winding-only records carry their phase
   * triplets here (peaks[0].winding) even when no grouped-bar report exists.
   * When omitted, the dashboard resolves the row from savedAnalysisId.
   */
  selectedAnalysis?: SavedAnalysisResult | null;
  onNewAnalysis: () => void;
  onSaveWorkOrder: () => void;
  onToast?: (message: string, type?: "success" | "info" | "warning" | "error") => void;
}

const NO_RECOMMENDATIONS: string[] = [];

/** Compact one-line honest empty state: icon, label, doctrine value, exact gaps. */
function MissingRow({
  icon,
  label,
  missing,
  value,
  note
}: {
  icon: string;
  label: React.ReactNode;
  missing: string;
  value?: string;
  note?: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-1.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] leading-snug">
        <span aria-hidden="true" className="text-slate-500">
          {icon}
        </span>
        <span className="font-medium text-slate-300 break-words">{label}</span>
        {value ? (
          <span
            className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${NEUTRAL_BADGE_CLASS}`}
          >
            {value}
          </span>
        ) : null}
        <span className="text-slate-500 break-words">missing: {missing}</span>
      </div>
      {note ? (
        <p className="mt-0.5 text-[10px] leading-snug text-slate-600 break-words">
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** Small section-header chip: n/m fields recorded for this section. */
function RecordedChip({
  present,
  required
}: {
  present: number;
  required: number;
}) {
  const complete = required > 0 && present >= required;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
        complete
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
          : "border-slate-600 bg-slate-800/60 text-slate-400"
      }`}
    >
      {present}/{required} recorded
    </span>
  );
}

/** Dense recorded-value card: label, value + unit, verdict line. */
function ValueCard({
  label,
  value,
  unit,
  verdict
}: {
  label: string;
  value: string;
  unit?: string;
  verdict?: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 break-words">
        {label}
      </p>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1">
        <span className="font-mono text-sm font-bold text-slate-100 break-words">
          {value}
        </span>
        {unit ? <span className="text-[10px] text-slate-500">{unit}</span> : null}
      </p>
      {verdict ? (
        <p className="mt-0.5 text-[10px] leading-snug text-slate-400 break-words">
          {verdict}
        </p>
      ) : null}
    </div>
  );
}

export default function McaResultsDashboard({
  assetLabel,
  componentLabel,
  assetId,
  assetTag,
  primaryFault = "",
  severity = null,
  confidencePercent = null,
  healthScoreIsDefault = false,
  recommendations = NO_RECOMMENDATIONS,
  savedAnalysisId = null,
  engineerName,
  barChart = null,
  selectedAnalysis: selectedAnalysisProp = null,
  onNewAnalysis,
  onToast
}: McaResultsDashboardProps) {
  const motorHP: number | null = null;
  const recommendReplace = motorHP != null && motorHP < 100;

  // Winding-only runs persist phase triplets with no grouped-bar record. The
  // caller may pass the saved row directly; otherwise resolve it from the
  // persisted id so the cards are not left empty after a save.
  const [resolvedAnalysis, setResolvedAnalysis] =
    useState<SavedAnalysisResult | null>(null);
  useEffect(() => {
    if (selectedAnalysisProp || !savedAnalysisId || !assetId) return;
    let cancelled = false;
    void fetchAnalysisResults({ asset_id: assetId })
      .then((rows) => {
        if (cancelled) return;
        setResolvedAnalysis(
          rows.find((row) => row.id === savedAnalysisId) ?? null
        );
      })
      .catch(() => {
        if (!cancelled) setResolvedAnalysis(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAnalysisProp, savedAnalysisId, assetId]);

  const selectedAnalysis = selectedAnalysisProp ?? resolvedAnalysis;
  const winding = useMemo(
    () => extractMcaWindingFromSaved(selectedAnalysis),
    [selectedAnalysis]
  );

  // Derived completeness/confidence is read-only: the card and the CMMS
  // HEALTH_SCORE both resolve from this single record.
  const confidenceRecord: McaConfidenceRecord = useMemo(
    () => ({
      ...deepMergeMcaSsot(EMPTY_MCA_SSOT, mcaSsotFromSaved(selectedAnalysis)),
      barChart: barChart ?? null
    }),
    [selectedAnalysis, barChart]
  );
  const mcaCompleteness = useMemo(
    () => completeness(confidenceRecord),
    [confidenceRecord]
  );
  const mcaHealth = useMemo(
    () => healthIndex(confidenceRecord),
    [confidenceRecord]
  );
  const narrative = buildMcaNarrative(
    selectedAnalysis,
    selectedAnalysis?.created_at ?? null
  );
  const [copyLabel, setCopyLabel] = useState<"Copy narrative" | "Copied">(
    "Copy narrative"
  );

  // Grouped-bar stored values are the same source the six-zone matrix reads.
  // Computed locally on purpose: the tab and dashboard stay siblings with no
  // new import edge or shared-state module between them.
  const barChartZones = useMemo(
    () => (barChart ? deriveMcaSixFaultZones(barChart) : []),
    [barChart]
  );
  const barChartImbalance = useMemo(() => {
    const values = barChartZones
      .map((zone) => zone.unbalance_pct)
      .filter((n): n is number => typeof n === "number");
    return values.length ? Math.max(...values) : null;
  }, [barChartZones]);

  // Winding fallback: same triplets the tab uses, all-zero triplets treated as
  // absent (unmeasured sentinel) so they can never read as a measured 0%.
  const windingZUnbalance = useMemo(
    () => tripletUnbalance(winding.phaseZ),
    [winding]
  );
  const windingLUnbalance = useMemo(
    () => tripletUnbalance(winding.phaseL),
    [winding]
  );
  const windingAngleUnbalance = useMemo(
    () => tripletUnbalance(winding.phaseFi),
    [winding]
  );
  const windingImbalance = useMemo(() => {
    if (!winding.fromTelemetry) return null;
    const values = [winding.phaseR, winding.phaseL, winding.phaseZ]
      .map(tripletUnbalance)
      .filter((n): n is number => n != null);
    return values.length ? Math.max(...values) : null;
  }, [winding]);

  // Bar-chart path stays primary; winding fills only the hole it leaves.
  const effectiveImbalance = barChartImbalance ?? windingImbalance;
  const zZone = barChartZones.find((zone) => zone.id === "zone-z-0");
  const angleZone = barChartZones.find((zone) => zone.id === "zone-angle-0");
  const lZone = barChartZones.find((zone) => zone.id === "zone-l-0");

  const windingOnly = barChartZones.length === 0 && winding.fromTelemetry;
  const windingZoneRows = useMemo(() => {
    if (!winding.fromTelemetry) return [];
    const z = tripletUnbalance(winding.phaseZ);
    const l = tripletUnbalance(winding.phaseL);
    return [
      {
        id: "winding-r",
        label: "Phase resistance (R) unbalance",
        unbalance: tripletUnbalance(winding.phaseR),
        severity: null
      },
      {
        id: "winding-z",
        label: "Impedance (Z) unbalance",
        unbalance: z,
        severity: z != null ? evaluateMcaSeverity(z) : null
      },
      {
        id: "winding-l",
        label: "Inductance (L) unbalance",
        unbalance: l,
        severity: l != null ? evaluateMcaSeverity(l) : null
      },
      {
        id: "winding-angle",
        label: "Phase-angle unbalance",
        unbalance: tripletUnbalance(winding.phaseFi),
        severity: null
      }
    ];
  }, [winding]);

  const statorVerdict = useMemo(() => {
    const impedance = windingOnly
      ? windingZUnbalance
      : zZone?.unbalance_pct ?? null;
    const angle = windingOnly
      ? windingAngleUnbalance
      : angleZone?.unbalance_pct ?? null;
    // Winding triplets yield a % spread for the angle metric; the grouped-bar
    // record stores a deviation in degrees.
    const angleLabel = windingOnly
      ? "phase-angle unbalance"
      : "phase-angle deviation";
    const angleUnit = windingOnly ? "%" : "°";
    if (impedance == null && angle == null) return null;
    if (impedance == null || angle == null) {
      const present =
        impedance != null
          ? `impedance imbalance ${impedance.toFixed(1)}%`
          : `${angleLabel} ${(angle as number).toFixed(1)}${angleUnit}`;
      return `Threshold not evaluable - ${present} only; the other input is not recorded.`;
    }
    if (impedance > 3 && angle > 2) {
      return `Fault pattern present: impedance imbalance ${impedance.toFixed(1)}% > 3% and ${angleLabel} ${angle.toFixed(1)}${angleUnit} > 2${angleUnit}.`;
    }
    return `No stator winding fault pattern: impedance imbalance ${impedance.toFixed(1)}% (threshold > 3%) and ${angleLabel} ${angle.toFixed(1)}${angleUnit} (threshold > 2${angleUnit}).`;
  }, [
    windingOnly,
    windingZUnbalance,
    windingAngleUnbalance,
    zZone,
    angleZone
  ]);

  const rotorVerdict = useMemo(() => {
    const inductance = windingOnly
      ? windingLUnbalance
      : lZone?.unbalance_pct ?? null;
    if (inductance == null) return null;
    const bracket = evaluateMcaSeverity(inductance);
    return `Inductance imbalance ${inductance.toFixed(1)}% - ${bracket.clazz} (${bracket.action}); confirm rotor bars with a dynamic-rotation test.`;
  }, [windingOnly, windingLUnbalance, lZone]);

  // Load saved records for fusion, prognosis, sign-off and CMMS context
  const {
    loading: intelLoading,
    error: intelError,
    cmmsContext
  } = useDiagnosticsIntelligence({
    assetId,
    assetTag: assetTag || assetLabel,
    component: componentLabel || "",
    primaryFault,
    severity,
    confidencePercent,
    healthScore: mcaHealth?.value ?? null,
    healthScoreIsDefault,
    recommendations,
    savedAnalysisId
  });

  const handleExportPdf = () => {
    const auditTrail = buildMcaAuditTrail(
      selectedAnalysis,
      selectedAnalysis?.created_at ?? null
    );
    const reportData = {
      type: "mca_audit_report",
      timestamp: new Date().toISOString(),
      auditTrail,
      narrative
    };
    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MCA-AuditReport-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast?.("MCA audit-report export initiated", "info");
  };

  const handleManagerReport = () => {
    const reportData = { type: "mca_manager_summary", timestamp: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MCA-Manager-Summary-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast?.("Manager summary export initiated", "info");
  };

  const handleCopyNarrative = () => {
    navigator.clipboard.writeText(narrative.join("\n"));
    setCopyLabel("Copied");
    setTimeout(() => setCopyLabel("Copy narrative"), 1500);
  };

  return (
    <div className="relative space-y-6" style={{ animation: "techParamFade 0.35s ease-out" }}>
      <StaticActionBar
        position="top"
        onNewAnalysis={onNewAnalysis}
        onExportPdf={handleExportPdf}
        onManagerReport={handleManagerReport}
      />

      {/* Header */}
      <div className="bg-slate-900/50 border border-white/10 rounded-xl p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-yellow-400">
              MCA Analysis Results
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-white mt-1">
              {assetLabel}
              {componentLabel ? ` · ${componentLabel}` : ""}
            </h2>
            <p className="text-sm text-slate-500 mt-1 break-words">
              Six Fault Zone analytics · IEEE 43 / NETA · Offline MCA ·{" "}
              {motorHP !== null
                ? `${motorHP} HP`
                : `motor HP ${DIAGNOSE_NOT_RECORDED_FOR_ASSET}`}
            </p>
            <p className="text-[11px] text-slate-600 mt-1 break-words">
              {MCA_IR_CITATION}
            </p>
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 min-w-0 lg:w-80 lg:shrink-0">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Data completeness &amp; confidence
            </p>
            <ul className="mt-2 space-y-1.5">
              {COMPLETENESS_ROWS.map(({ key, label }) => {
                const entry = mcaCompleteness[key];
                return (
                  <li key={key} className="text-[11px]">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-slate-300">{label}</span>
                      <span className="font-mono text-slate-400">
                        {entry.present}/{entry.required}
                      </span>
                    </div>
                    {entry.missing.length > 0 && (
                      <p className="text-slate-500 break-words">
                        missing: {entry.missing.join(", ")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-slate-300">
              Health index:{" "}
              <span className="font-mono text-white">
                {mcaHealth ? `${mcaHealth.value} ± ${mcaHealth.band}` : "---"}
              </span>
              {!mcaHealth && (
                <span className="text-slate-500">
                  {" "}withheld - no stored MCA data
                </span>
              )}
            </p>
            <p className="mt-1 text-[10px] text-slate-500 break-words">
              {MCA_CONFIDENCE_LABEL}
            </p>
          </div>
        </div>
      </div>

      {/* Diagnosis Narrative */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-6 mb-6">
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-slate-200">
            Diagnosis Narrative
          </p>
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
              DERIVED - TEMPLATED FROM STORED FACTS
            </span>
            <button
              type="button"
              onClick={handleCopyNarrative}
              className="border border-slate-600 hover:border-cyan-400 hover:text-cyan-300 text-[10px] font-medium px-2 py-1 rounded text-slate-300 transition-colors"
            >
              {copyLabel}
            </button>
          </div>
          <ul className="space-y-2">
          {narrative.map((sentence, i) => {
            const chip = classifyNarrative(sentence);
            return (
              <li key={i} className="flex items-start gap-2 break-words">
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${chip.className}`}
                >
                  {chip.label}
                </span>
                <p className="text-[12.5px] leading-relaxed break-words">{sentence}</p>
              </li>
            );
          })}
        </ul>
        </div>
      </section>

      {/* 1 — Motor Health Matrix (Spider Chart) */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-6 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-white">
            Motor Health Matrix (Six Fault Zones)
          </h3>
          <RecordedChip
            present={
              barChartZones.length > 0
                ? barChartZones.filter((zone) => zone.unbalance_pct != null)
                    .length
                : windingZoneRows.filter((row) => row.unbalance != null).length
            }
            required={
              barChartZones.length > 0
                ? barChartZones.length
                : windingZoneRows.length > 0
                  ? windingZoneRows.length
                  : 6
            }
          />
          <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
            {MCA_SECTION_PROVENANCE_LABELS[
              mcaSectionProvenance(barChart != null, winding.fromTelemetry)
            ]}
          </span>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 min-w-0">
            {barChart ? (
              <McaSixFaultZoneMatrix barChart={barChart} />
            ) : (
              <div className="space-y-2">
                <MissingRow
                  icon="🕸️"
                  label="Six-zone matrix"
                  missing={
                    winding.fromTelemetry
                      ? "grouped-bar zone record (Z, L, R and phase-angle unbalance)"
                      : "grouped-bar record, six-zone unbalance values"
                  }
                />
                <p className="text-[11px] leading-snug text-slate-500 break-words">
                  {winding.fromTelemetry
                    ? WINDING_NO_GROUPED_BAR
                    : "No fault zone data captured — run an MCA analysis to populate the health matrix."}
                </p>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-1 text-center break-words">
              {MCA_DEFAULT_SCORE_PROVENANCE}
            </p>
            {/* AR-20d — in-memory provenance flag: default-derived scores are
                labelled beside the radar; measured runs render no caption. */}
            {healthScoreIsDefault && (
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400 mt-1 text-center break-words">
                {HEALTH_SCORE_DEFAULT_PROVENANCE}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Zone Status
            </p>
            {barChartZones.length > 0 ? (
              <>
                <p className="text-[11px] text-slate-500">
                  Max stored zone unbalance:{" "}
                  <span className="font-mono text-slate-300">
                    {effectiveImbalance != null
                      ? `${effectiveImbalance.toFixed(2)}%`
                      : "not recorded"}
                  </span>
                </p>
                <ul className="space-y-1.5">
                  {barChartZones.map((zone) => (
                    <li
                      key={zone.id}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-300">{zone.label}</span>
                      <span className="text-right font-mono text-slate-400 shrink-0">
                        {zone.unbalance_pct != null
                          ? `${zone.unbalance_pct}%`
                          : "descriptive"}
                        {zone.severity ? ` · ${zone.severity.clazz}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : windingZoneRows.length > 0 ? (
              <>
                <p className="text-[11px] text-slate-500">
                  Max stored phase unbalance:{" "}
                  <span className="font-mono text-slate-300">
                    {effectiveImbalance != null
                      ? `${effectiveImbalance.toFixed(2)}%`
                      : "not recorded"}
                  </span>
                </p>
                <ul className="space-y-1.5">
                  {windingZoneRows.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-300">{row.label}</span>
                      <span className="text-right font-mono text-slate-400 shrink-0">
                        {row.unbalance != null
                          ? `${row.unbalance}%`
                          : "not recorded"}
                        {row.severity ? ` · ${row.severity.clazz}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <MissingRow
                icon="📉"
                label="Zone scores"
                value="No zone status recorded"
                missing="six-zone unbalance scores from a measured MCA run"
              />
            )}
          </div>
        </div>
      </section>

      {/* 2 — Automated Fault Algorithms */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-6 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h3 className="text-lg font-bold text-white">Automated Fault Algorithms</h3>
          <RecordedChip
            present={[statorVerdict, rotorVerdict].filter(Boolean).length}
            required={3}
          />
          <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
            {MCA_SECTION_PROVENANCE_LABELS[
              mcaSectionProvenance(barChart != null, winding.fromTelemetry)
            ]}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Stator Winding Health
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed break-words">
              Logic: Impedance Imbalance &gt; 3% AND Phase Angle Deviation &gt; 2°
            </p>
            {statorVerdict ? (
              <p className="text-sm font-bold text-slate-200 break-words">
                {statorVerdict}
              </p>
            ) : (
              <MissingRow
                icon="🧲"
                label="Verdict"
                missing={`stored impedance imbalance and phase-angle deviation (${DIAGNOSE_NOT_RECORDED_FOR_ASSET})`}
              />
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Rotor Bar Integrity
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed break-words">
              Logic: Inductance variance during Dynamic Rotation test.
            </p>
            {rotorVerdict ? (
              <p className="text-sm font-bold text-slate-200 break-words">
                {rotorVerdict}
              </p>
            ) : (
              <MissingRow
                icon="⚙️"
                label="Verdict"
                missing={`dynamic-rotation inductance readings (${DIAGNOSE_NOT_RECORDED_FOR_ASSET})`}
              />
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Winding Contamination
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed break-words">
              Logic: Phase Angle stable, but IR below the IEEE 43 voltage-rated
              minimum (kV + 1 MΩ from the stored nameplate; never a flat 100 MΩ
              constant). Verdict omitted when no nameplate voltage is stored.
            </p>
            <MissingRow
              icon="💧"
              label="Verdict"
              missing={`nameplate voltage and IR readings (${DIAGNOSE_NOT_RECORDED_FOR_ASSET})`}
            />
          </div>
        </div>
      </section>

      {/* 3 — Financial Impact */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-5 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h3 className="text-lg font-bold text-white">
            Financial Impact &amp; Lifecycle Analysis
          </h3>
          <RecordedChip present={motorHP != null ? 3 : 0} required={3} />
          <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
            {DIAGNOSE_SAMPLE_DATASET}
          </span>
        </div>
        {motorHP != null ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <ValueCard
              label="Est. Rewind Cost"
              value={DIAGNOSE_NOT_RECORDED}
              unit="USD"
              verdict={`motor HP ${motorHP}`}
            />
            <ValueCard
              label="New Premium Efficient Motor"
              value={DIAGNOSE_NOT_RECORDED}
              unit="USD"
              verdict="rewind vs. replace comparison"
            />
            <ValueCard
              label="Recommend"
              value={recommendReplace ? "REPLACE" : "Rewind"}
              verdict={
                recommendReplace
                  ? "rewind labor costs exceed asset value for <100HP random-wound motors"
                  : "Rewind labor stays below asset value for this motor size"
              }
            />
          </div>
        ) : (
          <MissingRow
            icon="💰"
            label="Repair vs. Replace · Resistive Imbalance Cost"
            value={DIAGNOSE_NOT_RECORDED}
            missing={`Est. Rewind Cost, New Premium Efficient Motor, motor HP, Resistive Imbalance Cost (${DIAGNOSE_NOT_RECORDED_FOR_ASSET})`}
          />
        )}
      </section>

      {/* 4 — AI Procurement & BOM */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-5 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h3 className="text-lg font-bold text-white">AI Procurement &amp; Bill of Materials (BOM)</h3>
          <RecordedChip
            present={barChart != null || winding.fromTelemetry ? 1 : 0}
            required={3}
          />
          <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
            {DIAGNOSE_SAMPLE_DATASET}
          </span>
        </div>
        {barChart != null || winding.fromTelemetry ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <ValueCard
              label="Required Action"
              value="Motor In-Shop Overhaul & Rewind"
              verdict="repair scope from the stored run"
            />
            <ValueCard
              label="Nameplate NEMA Frame"
              value={DIAGNOSE_NOT_RECORDED}
              verdict={DIAGNOSE_NOT_RECORDED_FOR_ASSET}
            />
            <ValueCard
              label="Stator Slots"
              value={DIAGNOSE_NOT_RECORDED}
              verdict={DIAGNOSE_NOT_RECORDED_FOR_ASSET}
            />
          </div>
        ) : (
          <MissingRow
            icon="📦"
            label="Required Action: Motor In-Shop Overhaul & Rewind"
            value={DIAGNOSE_NOT_RECORDED_FOR_ASSET}
            missing="BOM parts list, nameplate NEMA Frame, Stator Slots"
            note="No BOM configured — parts list is generated once a measured analysis defines the repair scope."
          />
        )}
        <div className="mt-3 flex flex-col sm:flex-row gap-2 sm:justify-end">
          <button
            type="button"
            disabled
            title="Procurement integration pending — order endpoint not connected"
            className="bg-slate-800 border border-slate-700 text-slate-400 py-2 px-4 rounded-lg text-xs font-bold cursor-not-allowed transition-colors"
          >
            🛒 Order Overhaul Kit
          </button>
          <button
            type="button"
            disabled
            title="Rewind shop dispatch pending — rewind shop endpoint not connected"
            className="border border-slate-700 bg-slate-800 text-slate-400 py-2 px-4 rounded-lg text-xs font-bold cursor-not-allowed transition-colors"
          >
            🔧 Dispatch to Approved Rewind Shop
          </button>
        </div>
      </section>

      {/* 5 — Visual Verification */}
      <section className="bg-slate-900/50 border border-white/10 rounded-xl p-5 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h3 className="text-lg font-bold text-white">
            Visual Verification (Trending &amp; Analytics)
          </h3>
          <RecordedChip present={0} required={2} />
          <span className="inline-flex rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 break-words">
            {DIAGNOSE_SAMPLE_DATASET}
          </span>
        </div>
        <MissingRow
          icon="📈"
          label={
            <>
              <span>Insulation Resistance / Stator Signature</span>
              <span className="text-slate-600"> · </span>
              <span>Historical Resistance Trend (3 Years)</span>
            </>
          }
          missing="insulation / stator signature readings, 3-phase historical resistance readings"
          note={`🛡️ ${DIAGNOSE_NORMALIZATION_NOT_APPLIED} · No insulation or stator signature data captured — run a measured MCA analysis to populate this chart. · No resistance trend captured — 3-phase historical readings appear after periodic measured runs.`}
        />
      </section>

      {/* 6 — CMMS Work Order Bridge (last content section) */}
      {!intelLoading && !intelError && (
        <CmmsPayloadBridge
          context={cmmsContext}
          sectionId="mca-cmms-data-bridge"
          onToast={onToast}
        />
      )}
      {intelError && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
          Could not load CMMS context: {intelError}
        </div>
      )}

      <StaticActionBar
        position="bottom"
        onNewAnalysis={onNewAnalysis}
        onExportPdf={handleExportPdf}
        onManagerReport={handleManagerReport}
      />
    </div>
  );
}

export { MissingRow, RecordedChip, ValueCard };
