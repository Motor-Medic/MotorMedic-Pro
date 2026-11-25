/**
 * MCA confidence helpers - pure, derived-only.
 *
 * Every value is computed from stored fields. Nothing here is a measured
 * score: the disclosure label rides on every healthIndex result so a
 * derived number can never be mistaken for an instrument reading.
 */
import { deriveMcaSixFaultZones, type McaBarChartRecord } from "./mcaBarChart";
import { mcaTripletHasData } from "./mcaPersistence";
import {
  hasMcaSsotGroundwall,
  hasMcaSsotRotorInfluence,
  hasMcaSsotSurge,
  type McaSsotRecord
} from "./mcaSsot";
import { percentUnbalance } from "./windingBalanceCalculator";
import { evaluateMcaSeverity } from "../maintenance/prescriptiveDictionary";

export const MCA_CONFIDENCE_LABEL =
  "derived - completeness-weighted from stored classes; not a measured score";

/**
 * SSOT record plus the optional grouped-bar record that is stored alongside
 * it. The bar chart is only used to read stored zone unbalance values.
 */
export type McaConfidenceRecord = McaSsotRecord & {
  barChart?: McaBarChartRecord | null;
};

export type McaCompletenessEntry = {
  present: number;
  required: number;
  missing: string[];
};

export type McaCompleteness = {
  groundwall: McaCompletenessEntry;
  winding: McaCompletenessEntry;
  ric: McaCompletenessEntry;
  surge: McaCompletenessEntry;
  totalPresent: number;
  totalRequired: number;
  /** totalPresent / totalRequired, 0 when nothing is required. */
  overallRatio: number;
};

export type McaHealthIndex = {
  value: number;
  band: number;
  label: string;
};

function hasNumber(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function hasPositive(v: number | null | undefined): boolean {
  return hasNumber(v) && v > 0;
}

function entry(
  fields: Array<{ name: string; ok: boolean }>
): McaCompletenessEntry {
  const missing = fields.filter((f) => !f.ok).map((f) => f.name);
  return {
    present: fields.length - missing.length,
    required: fields.length,
    missing
  };
}

/**
 * Per-subtest presence over the required field sets. A zero test voltage or
 * IR value is the unmeasured sentinel, so only positives count; a winding
 * temperature of 0 C is a real reading and counts when finite.
 */
export function completeness(record: McaConfidenceRecord): McaCompleteness {
  const gw = record.groundwall;
  const gwAny = hasMcaSsotGroundwall(record);
  const groundwall = entry([
    { name: "kV", ok: hasPositive(gw.rated_voltage_v) },
    { name: "testV", ok: gwAny && hasPositive(gw.test_voltage) },
    { name: "IR 30s", ok: gwAny && hasPositive(gw.ir_30s) },
    { name: "IR 1m", ok: gwAny && hasPositive(gw.ir_1m) },
    { name: "IR 10m", ok: gwAny && hasPositive(gw.ir_10m) },
    { name: "windingTemp", ok: hasNumber(gw.winding_temp_c) }
  ]);

  const pb = record.phase_balance;
  const winding = entry([
    { name: "resistance", ok: mcaTripletHasData(pb.resistance) },
    { name: "inductance", ok: mcaTripletHasData(pb.inductance) },
    { name: "impedance", ok: mcaTripletHasData(pb.impedance) },
    { name: "phase_angle", ok: mcaTripletHasData(pb.phase_angle) },
    { name: "if_ratio", ok: mcaTripletHasData(pb.if_ratio) }
  ]);

  const series = record.rotor_influence.series;
  const ricAny = hasMcaSsotRotorInfluence(record);
  const ric = entry([
    { name: "angle", ok: ricAny && series.some((p) => hasNumber(p.angle)) },
    { name: "L12", ok: ricAny && series.some((p) => hasNumber(p.l12)) },
    { name: "L23", ok: ricAny && series.some((p) => hasNumber(p.l23)) },
    { name: "L31", ok: ricAny && series.some((p) => hasNumber(p.l31)) }
  ]);

  const sg = record.surge;
  const surgeOk =
    hasMcaSsotSurge(record) ||
    (hasNumber(sg.ear ?? undefined) && hasPositive(sg.test_voltage_v));
  const surge = entry([
    { name: "multi-point waveform or EAR + testV", ok: surgeOk }
  ]);

  const totalPresent =
    groundwall.present + winding.present + ric.present + surge.present;
  const totalRequired =
    groundwall.required + winding.required + ric.required + surge.required;

  return {
    groundwall,
    winding,
    ric,
    surge,
    totalPresent,
    totalRequired,
    overallRatio: totalRequired > 0 ? totalPresent / totalRequired : 0
  };
}

/** Stored class number carried by the bracket; Satisfactory is level 0. */
function classLevel(clazz: string): number {
  const m = /^class\s*([1-4])\b/i.exec(clazz.trim());
  return m ? Number(m[1]) : 0;
}

/** Zone unbalance values, bar-chart first then the winding triplet fallback. */
function zoneUnbalances(record: McaConfidenceRecord): number[] {
  if (record.barChart) {
    const fromBar = deriveMcaSixFaultZones(record.barChart)
      .map((zone) => zone.unbalance_pct)
      .filter(hasNumber);
    if (fromBar.length > 0) return fromBar;
  }

  const pb = record.phase_balance;
  return [pb.resistance, pb.inductance, pb.impedance]
    .filter((t) => mcaTripletHasData(t))
    .map((t) => percentUnbalance(t))
    .filter(hasNumber);
}

/**
 * Worst stored zone class (0 = Satisfactory, 1-4 = class number), or null
 * when no zone unbalance value is stored. Mirrors the dashboard's max over
 * zones, but maxes class levels rather than raw percentages.
 */
export function worstZoneClass(record: McaConfidenceRecord): number | null {
  const values = zoneUnbalances(record);
  if (values.length === 0) return null;
  return values.reduce(
    (worst, pct) =>
      Math.max(worst, classLevel(evaluateMcaSeverity(pct).clazz)),
    0
  );
}

/**
 * Completeness-weighted derived health index. Null only when there is no
 * classed zone AND no stored completeness at all.
 */
export function healthIndex(record: McaConfidenceRecord): McaHealthIndex | null {
  const worst = worstZoneClass(record);
  const { overallRatio } = completeness(record);
  if (worst == null && overallRatio === 0) return null;

  const base = [100, 85, 70, 50, 25][Math.min(worst ?? 0, 4)];
  const band = Math.round(20 * (1 - overallRatio));
  return {
    value: Math.max(0, base - band),
    band,
    label: MCA_CONFIDENCE_LABEL
  };
}
