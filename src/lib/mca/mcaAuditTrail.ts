/**
 * TA-C3c — honest per-section MCA audit-trail entries for export.
 *
 * Every entry reports only facts already on the saved analysis row:
 *   - status: "captured" only when that section's per-section presence SSOT
 *     is satisfied; otherwise "absent".
 *   - sourceFlag: the persisted run-level telemetry_provenance tag
 *     (telemetryProvenanceOf, src/lib/analysisPersistence.ts:152-168), or null
 *     when the row was saved before the tag existed OR the section is absent.
 *     Never inferred.
 *   - provenanceLabel: the per-section badge; captured sections carry their true
 *     label (vision / stored / measured-IR / assumed-EAR), absent sections
 *     carry a withheld string naming exactly what is missing.
 *   - capturedAt: the passed createdAt for captured sections, null otherwise.
 *   - presentFields: the fact fields detected for that section; [] when absent.
 * Nothing here is fabricated, imputed, or claimed as custody, and one section's
 * provenance is never attached to another section.
 */
import type { SavedAnalysisResult } from "../analysisPersistence";
import { telemetryProvenanceOf } from "../analysisPersistence";
import {
  extractMcaBarChartFromSaved,
  extractMcaGroundwallFromSaved,
  extractMcaWindingFromSaved,
  mcaTripletHasData
} from "./mcaPersistence";
import {
  deepMergeMcaSsot,
  EMPTY_MCA_SSOT,
  hasMcaSsotRotorInfluence,
  hasMcaSsotSurge,
  mcaSsotFromSaved,
  type McaSsotRecord
} from "./mcaSsot";

/** Fields the current schema never stores — disclosed, never imputed. */
export const MCA_AUDIT_NOT_CAPTURED: { field: string; reason: string }[] = [
  {
    field: "operator identity",
    reason: "no user/operator column on analysis_results"
  },
  {
    field: "extraction timestamp",
    reason: "saved_at/extractedAt not stored by current schema"
  }
];

export interface McaAuditTrailEntry {
  section: string;
  status: "captured" | "absent";
  sourceFlag: string | null;
  provenanceLabel: string;
  capturedAt: string | null;
  presentFields: string[];
}

export interface McaAuditTrail {
  sections: McaAuditTrailEntry[];
  notCaptured: { field: string; reason: string }[];
}

/** MCA audit-trail sections, in export order. */
export const MCA_AUDIT_SECTIONS = [
  "Motor Health Matrix (Six Fault Zones)",
  "Automated Fault Algorithms",
  "Groundwall / Insulation Resistance",
  "Winding Balance",
  "Rotor Influence",
  "Surge"
] as const;

/** Captured-section provenance labels (true labels only). */
const LABEL_MATRIX_CAPTURED = "VISION-EXTRACTED FROM UPLOADED REPORT (BAR CHART)";
const LABEL_ALGORITHMS_CAPTURED = LABEL_MATRIX_CAPTURED;
const LABEL_WINDING_CAPTURED = "STORED PHASE VALUES - VISION-EXTRACTED";
const LABEL_GROUNDWALL_CAPTURED = "STORED MEASURED IR - TELEMETRY";
const LABEL_ROTOR_CAPTURED = "STORED ROTOR INFLUENCE SERIES";
const LABEL_SURGE_CAPTURED = "STORED SURGE WAVEFORM";
const LABEL_SURGE_ASSUMED = "ASSUMED - MANUAL EAR ONLY";

/** Absent-section withheld labels (names exactly what is missing). */
const WITHHELD_MATRIX = "withheld - no grouped-bar report stored";
const WITHHELD_ALGORITHMS = "withheld - no grouped-bar report stored";
const WITHHELD_GROUNDWALL = "withheld - no measured IR stored";
const WITHHELD_WINDING = "withheld - no winding triplet stored";
const WITHHELD_ROTOR = "withheld - no RIC series stored";
const WITHHELD_SURGE = "withheld - no surge series stored";

function phaseFieldsPresent(
  winding: ReturnType<typeof extractMcaWindingFromSaved>
): string[] {
  const fields: string[] = [];
  const phases = {
    phaseR: winding.phaseR,
    phaseL: winding.phaseL,
    phaseZ: winding.phaseZ,
    phaseFi: winding.phaseFi,
    phaseIF: winding.phaseIF
  };
  for (const [key, triplet] of Object.entries(phases)) {
    if (mcaTripletHasData(triplet as [number, number, number])) {
      fields.push(key);
    }
  }
  return fields;
}

/**
 * Groundwall measured-IR presence (GW-4 sentinel rule). A stored zero triplet
 * is the absent sentinel, not a real measurement: only a positive IR / PI /
 * DAR value counts as measured.
 */
function gwHasMeasuredIr(
  gw: ReturnType<typeof extractMcaGroundwallFromSaved>
): boolean {
  return (
    (gw.ir15sMOmega ?? 0) > 0 ||
    (gw.ir30sMOmega ?? 0) > 0 ||
    (gw.ir1mMOmega ?? 0) > 0 ||
    (gw.ir10mMOmega ?? 0) > 0 ||
    (gw.reportPi ?? 0) > 0 ||
    (gw.reportDar ?? 0) > 0
  );
}

/** Surge captured via manual EAR only (no multi-point waveform, manual provenance). */
function surgeManualEarOnly(record: SavedAnalysisResult | null): boolean {
  if (telemetryProvenanceOf(record) !== "manual") return false;
  const surge = extractMcaSurgeFromSavedIfPresent(record);
  return (
    surge.waveform.length < 2 &&
    surge.ear != null &&
    surge.test_voltage_v != null &&
    surge.test_voltage_v > 0
  );
}

function coerceNum(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function entryFor(
  section: string,
  present: boolean,
  capturedLabel: string,
  withheldLabel: string,
  presentFields: string[],
  sourceFlag: string | null,
  capturedAt: string | null
): McaAuditTrailEntry {
  if (!present) {
    return {
      section,
      status: "absent",
      sourceFlag: null,
      provenanceLabel: withheldLabel,
      capturedAt: null,
      presentFields: []
    };
  }
  return {
    section,
    status: "captured",
    sourceFlag,
    provenanceLabel: capturedLabel,
    capturedAt,
    presentFields
  };
}

/**
 * Build the audit trail for one saved MCA analysis row. Each section is
 * gated on its own presence SSOT; absent sections report null sourceFlag,
 * their withheld label, null capturedAt and empty presentFields.
 */
export function buildMcaAuditTrail(
  record: SavedAnalysisResult | null,
  createdAt: string | null
): McaAuditTrail {
  const capturedAt = createdAt ?? null;
  const sourceFlag = telemetryProvenanceOf(record);

  const barChart = extractMcaBarChartFromSaved(record) != null;
  const winding = extractMcaWindingFromSaved(record);
  const gwSnapshot = extractMcaGroundwallFromSaved(record);
  const gwPresent = gwHasMeasuredIr(gwSnapshot);
  const windingPresent =
    mcaTripletHasData(winding.phaseR) ||
    mcaTripletHasData(winding.phaseL) ||
    mcaTripletHasData(winding.phaseZ) ||
    mcaTripletHasData(winding.phaseFi) ||
    mcaTripletHasData(winding.phaseIF);
  const windingFields = phaseFieldsPresent(winding);

  const ssot: McaSsotRecord = deepMergeMcaSsot(
    EMPTY_MCA_SSOT,
    mcaSsotFromSaved(record)
  );
  const ricPresent = hasMcaSsotRotorInfluence(ssot);
  const surgeWaveform = hasMcaSsotSurge(ssot);
  const surgePresent = surgeWaveform || surgeManualEarOnly(record);

  const sections: McaAuditTrailEntry[] = [
    entryFor(
      "Motor Health Matrix (Six Fault Zones)",
      barChart,
      LABEL_MATRIX_CAPTURED,
      WITHHELD_MATRIX,
      barChart ? ["bar_chart"] : [],
      sourceFlag,
      barChart ? capturedAt : null
    ),
    entryFor(
      "Automated Fault Algorithms",
      barChart,
      LABEL_ALGORITHMS_CAPTURED,
      WITHHELD_ALGORITHMS,
      barChart ? ["bar_chart"] : [],
      sourceFlag,
      barChart ? capturedAt : null
    ),
    entryFor(
      "Groundwall / Insulation Resistance",
      gwPresent,
      LABEL_GROUNDWALL_CAPTURED,
      WITHHELD_GROUNDWALL,
      gwPresent ? ["groundwall"] : [],
      sourceFlag,
      gwPresent ? capturedAt : null
    ),
    entryFor(
      "Winding Balance",
      windingPresent,
      LABEL_WINDING_CAPTURED,
      WITHHELD_WINDING,
      windingPresent ? windingFields : [],
      sourceFlag,
      windingPresent ? capturedAt : null
    ),
    entryFor(
      "Rotor Influence",
      ricPresent,
      LABEL_ROTOR_CAPTURED,
      WITHHELD_ROTOR,
      ricPresent ? ["ric"] : [],
      sourceFlag,
      ricPresent ? capturedAt : null
    ),
    entryFor(
      "Surge",
      surgePresent,
      surgeWaveform ? LABEL_SURGE_CAPTURED : LABEL_SURGE_ASSUMED,
      WITHHELD_SURGE,
      surgePresent ? ["surge"] : [],
      sourceFlag,
      surgePresent ? capturedAt : null
    )
  ];

  return { sections, notCaptured: MCA_AUDIT_NOT_CAPTURED };
}

/** Extract surge telemetry if present on the row; empty shape when absent. */
function extractMcaSurgeFromSavedIfPresent(
  record: SavedAnalysisResult | null
): { waveform: unknown[]; ear: number | null; test_voltage_v: number | null } {
  if (!record) return { waveform: [], ear: null, test_voltage_v: null };
  const tele =
    record.telemetry_data && typeof record.telemetry_data === "object"
      ? (record.telemetry_data as Record<string, unknown>)
      : {};
  const candidates: unknown[] = [
    tele.surge,
    tele.surge_waveform,
    tele.surgeWaveform
  ];
  for (const raw of record.peaks ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as Record<string, unknown>;
    candidates.push(p.surge, p.surge_waveform, p.surgeWaveform);
    const nested = p.surge as Record<string, unknown> | undefined;
    if (nested) {
      candidates.push(nested.waveform, nested.data);
    }
  }
  let ear: number | null = null;
  let testVoltageV: number | null = null;
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const wf = o.waveform ?? o.data ?? (Array.isArray(c) ? c : null);
    if (Array.isArray(wf) && wf.length > 0) {
      return {
        waveform: wf,
        ear: coerceNum(o.ear ?? o.EAR ?? o.maxEar),
        test_voltage_v: coerceNum(o.test_voltage_v ?? o.testVoltageV)
      };
    }
    // Remember EAR / test voltage from a surge-shaped candidate even when no
    // multi-point waveform exists (manual-EAR-only capture path).
    if (ear == null) ear = coerceNum(o.ear ?? o.EAR ?? o.maxEar);
    if (testVoltageV == null) testVoltageV = coerceNum(o.test_voltage_v ?? o.testVoltageV);
  }
  return { waveform: [], ear, test_voltage_v: testVoltageV };
}
