/**
 * Vibration diagnostic workspace — stored-data contract + rule-derived selectors.
 *
 * Every value here comes from a stored record. Nothing is synthesized:
 * absent evidence yields `null` (rendered by the UI as the verbatim
 * "not recorded" / "withheld" copy), never a zero, a default or an inferred
 * machine class. The only computed values are explicitly rule-derived and are
 * returned together with their basis string:
 *   - bearing fault stage 1-4 (documented envelope/kurtosis bands below)
 *   - dominant-fault confidence band (matching stored spectral evidence)
 *   - ISO 20816 zone colour (stored machine class required — no default class)
 *   - battery-low flag (< 20 % stored battery, documented threshold)
 *
 * Kinematics (1X..10X, BPFO/BPFI/BSF/FTF, GMF, BPF) are only produced from a
 * recorded rpm plus recorded bearing model/order multipliers, pole count, gear
 * teeth or blade count. Missing prerequisites are reported, never guessed.
 */

import { classifyZone, type IsoZone } from "./isoZone";
import {
  calculateBearingFaultFrequencies,
  lookupBearingGeometry,
  frequenciesFromOrders,
  type BearingFaultFrequenciesHz
} from "./bearingFaultFrequencies";

export type VibrationAxis = "x" | "y" | "z";
export const VIBRATION_AXES: VibrationAxis[] = ["x", "y", "z"];

export type VibrationFftUnit = "velocity" | "acceleration" | "displacement" | "enveloped";
export const VIBRATION_FFT_UNITS: VibrationFftUnit[] = [
  "velocity",
  "acceleration",
  "displacement",
  "enveloped"
];

export const VIBRATION_FFT_UNIT_LABEL: Record<VibrationFftUnit, string> = {
  velocity: "Velocity (mm/s RMS)",
  acceleration: "Acceleration (g)",
  displacement: "Displacement (µm)",
  enveloped: "Enveloped (gE)"
};

export interface VibrationSpectrumPoint {
  frequency: number;
  amplitude: number | null;
  label: string | null;
}

export interface VibrationWaveformPoint {
  time: number;
  amplitude: number;
}

export interface VibrationAxisReading {
  velocityMmS: number | null;
  accelerationG: number | null;
  temperatureC: number | null;
}

export interface VibrationPointRun {
  runId: string;
  timestamp: string | null;
  rpm: number | null;
  rpmSource: string | null;
  axis: Record<VibrationAxis, VibrationAxisReading>;
  /** Only units with stored bins appear here; an absent unit is never fabricated. */
  fft: Partial<Record<VibrationFftUnit, VibrationSpectrumPoint[]>>;
  waveform: VibrationWaveformPoint[] | null;
  /** Stored baseline spectrum, or null when no baseline was recorded. */
  baselineSpectrum: VibrationSpectrumPoint[] | null;
}

export interface VibrationNameplate {
  motorHp: number | null;
  motorKw: number | null;
  rpm: number | null;
  bearingDeModel: string | null;
  bearingNdeModel: string | null;
  mountingOrientation: string | null;
}

export interface VibrationSensorState {
  /** Stored gateway/sensor status text, e.g. "connected" / "offline". */
  status: string | null;
  batteryPercent: number | null;
  /** Stored gateway flag: true when the route scan missed this point. */
  missedReading: boolean | null;
  lastReadingAt: string | null;
  /** Stored acknowledgement flag for the point's latest reading. */
  acknowledged: boolean | null;
}

export interface VibrationTriaxialSample {
  timestamp: string | null;
  h: number | null;
  v: number | null;
  a: number | null;
}

export interface VibrationKinematics {
  poles: number | null;
  gearTeeth: number | null;
  blades: number | null;
  orders: {
    bpfo: number | null;
    bpfi: number | null;
    bsf: number | null;
    ftf: number | null;
  } | null;
}

export interface VibrationPoint {
  pointId: string;
  assetId: string;
  assetName: string | null;
  /** M-DE / M-NDE / P-DE / P-NDE (stored location label). */
  location: string;
  machineClass: string | null;
  driveType: string | null;
  bearingType: string | null;
  faultCategory: string | null;
  /** Stored dominant fault callout text from the diagnostic record. */
  faultLabel: string | null;
  runningRpm: number | null;
  velocityMmS: number | null;
  accelerationG: number | null;
  crestFactor: number | null;
  kurtosis: number | null;
  bearingModel: string | null;
  envelopeG: number | null;
  /** Stored plant envelope alert limit (g). Required before stages are assigned. */
  envelopeLimitG: number | null;
  /** Stored ISO overall velocity limit (mm/s RMS). Required before alarm counts. */
  overallLimitMmS: number | null;
  triaxial30d: VibrationTriaxialSample[] | null;
  sensor: VibrationSensorState | null;
  runs: VibrationPointRun[];
  nameplate: VibrationNameplate | null;
  kinematics: VibrationKinematics | null;
  /** Stored maintenance context (last inspection, open work orders). */
  maintenance?: { lastInspection: string | null; openWorkOrders: number | null } | null;
  /**
   * True only for the asset-level fallback row used when a tenant has no stored
   * per-point workspace. All point-level fields stay null for such a row.
   */
  assetLevel?: boolean;
}

export interface VibrationWorkspace {
  /** Stored ISO 10816/20816 machine group per point; no class means no zone colour. */
  points: VibrationPoint[];
  /** True only when at least one stored limit pair (overall mm/s RMS + envelope g) exists. */
  limitsRecorded: boolean;
}

export type VibrationFilterKey = "machineClass" | "driveType" | "bearingType" | "faultCategory";

export const VIBRATION_FILTER_LABEL: Record<VibrationFilterKey, string> = {
  machineClass: "Machine class",
  driveType: "Drive type",
  bearingType: "Bearing type",
  faultCategory: "Fault category"
};

/** ISO 10816/20816 machine groups 1-4, offered only when recorded. */
export const ISO_MACHINE_CLASS_OPTIONS = ["I", "II", "III", "IV"];

export type VibrationFilterState = Partial<Record<VibrationFilterKey, string | null>>;

function cleanString(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function finiteOrNull(value: number | null | undefined): number | null {
  const n = Number(value);
  return value != null && Number.isFinite(n) ? n : null;
}

/** Distinct stored values for a filter dimension; null when the dimension is not recorded at all. */
export function filterOptions(
  points: VibrationPoint[],
  key: VibrationFilterKey
): string[] | null {
  const values = new Set<string>();
  for (const point of points) {
    const value = cleanString(point[key]);
    if (value != null) values.add(value);
  }
  return values.size > 0 ? [...values].sort() : null;
}

function matchesFilters(point: VibrationPoint, filters: VibrationFilterState): boolean {
  for (const key of Object.keys(filters) as VibrationFilterKey[]) {
    const wanted = cleanString(filters[key]);
    if (wanted == null) continue;
    if (cleanString(point[key]) !== wanted) return false;
  }
  return true;
}

export function filterVibrationPoints(
  points: VibrationPoint[],
  filters: VibrationFilterState
): VibrationPoint[] {
  return points.filter((point) => matchesFilters(point, filters));
}

/**
 * ISO 20816 zone for a point. Requires a STORED machine class: without one the
 * zone is null (no default class is substituted, so no invented colour).
 */
export function pointIsoZone(point: VibrationPoint): IsoZone | null {
  if (point.machineClass == null) return null;
  return classifyZone(point.velocityMmS, point.machineClass);
}

export const ISO_ZONE_COLOR: Record<IsoZone, string> = {
  A: "text-green-400 border-green-500/50 bg-green-500/10",
  B: "text-yellow-400 border-yellow-500/50 bg-yellow-500/10",
  C: "text-orange-400 border-orange-500/50 bg-orange-500/10",
  D: "text-red-400 border-red-500/50 bg-red-500/10"
};

/* ------------------------------------------------------------------ */
/* Rule-derived bearing defect stage                                   */
/* ------------------------------------------------------------------ */

/**
 * Documented rule (rule-derived, NOT an ML probability and NOT an ISO stage):
 *   stage 4: envelope g >= 4.0 x stored envelope limit OR kurtosis >= 8.0
 *   stage 3: envelope g >= 2.0 x stored envelope limit OR kurtosis >= 6.0
 *   stage 2: envelope g >= 1.0 x stored envelope limit OR kurtosis >= 4.5
 *   stage 1: envelope g >= 0.5 x stored envelope limit OR kurtosis >= 3.5
 * Requires stored envelope evidence and either a stored envelope limit or a
 * stored kurtosis; otherwise the stage is null (rendered "not recorded").
 */
export const BEARING_STAGE_RULE =
  "Rule-derived stage (not an ML score): envelope g vs stored alert limit — stage 4 at 4.0x, stage 3 at 2.0x, stage 2 at 1.0x, stage 1 at 0.5x; kurtosis bands 3.5 / 4.5 / 6.0 / 8.0.";

export const KURTOSIS_STAGE_BANDS: ReadonlyArray<{ stage: 1 | 2 | 3 | 4; kurtosis: number; envelopeRatio: number }> = [
  { stage: 4, kurtosis: 8.0, envelopeRatio: 4.0 },
  { stage: 3, kurtosis: 6.0, envelopeRatio: 2.0 },
  { stage: 2, kurtosis: 4.5, envelopeRatio: 1.0 },
  { stage: 1, kurtosis: 3.5, envelopeRatio: 0.5 }
];

export type BearingStage = 1 | 2 | 3 | 4;

export function bearingStageFor(point: VibrationPoint): BearingStage | null {
  const envelope = finiteOrNull(point.envelopeG);
  const limit = finiteOrNull(point.envelopeLimitG);
  const kurtosis = finiteOrNull(point.kurtosis);
  const envelopeRatio =
    envelope != null && limit != null && limit > 0 ? envelope / limit : null;
  if (envelopeRatio == null && kurtosis == null) return null;
  for (const band of KURTOSIS_STAGE_BANDS) {
    const envelopeHit = envelopeRatio != null && envelopeRatio >= band.envelopeRatio;
    const kurtosisHit = kurtosis != null && kurtosis >= band.kurtosis;
    if (envelopeHit || kurtosisHit) return band.stage;
  }
  return null;
}

export interface BearingStageSummary {
  /** null count => no stored evidence for any point, so the card is "not recorded". */
  counts: Record<BearingStage, number | null>;
  evidencePoints: number;
  rule: string;
}

export function bearingStageSummary(points: VibrationPoint[]): BearingStageSummary {
  const counts: Record<BearingStage, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let evidencePoints = 0;
  for (const point of points) {
    const stage = bearingStageFor(point);
    if (stage == null) continue;
    evidencePoints += 1;
    counts[stage] += 1;
  }
  return {
    counts:
      evidencePoints > 0
        ? counts
        : { 1: null, 2: null, 3: null, 4: null },
    evidencePoints,
    rule: BEARING_STAGE_RULE
  };
}

/* ------------------------------------------------------------------ */
/* KPI cards                                                           */
/* ------------------------------------------------------------------ */

export interface VibrationKpiSummary {
  sensors: {
    connected: number | null;
    batteryLow: number | null;
    missed: number | null;
    basis: string;
  };
  alarms: {
    overallExceedances: number | null;
    envelopeBreaches: number | null;
    limitsRecorded: boolean;
  };
  stages: BearingStageSummary;
  unacknowledged: {
    count: number | null;
    basis: string;
  };
}

export const SENSOR_BATTERY_LOW_PERCENT = 20;

/** A stored gateway status counts as connected only when it says so. */
export function isSensorConnected(status: string | null): boolean {
  return /connect|online|synced|ok/i.test(String(status ?? ""));
}

export function computeVibrationKpis(points: VibrationPoint[]): VibrationKpiSummary {
  let connected = 0;
  let batteryLow = 0;
  let missed = 0;
  let statusRecorded = 0;
  let batteryRecorded = 0;
  let missedRecorded = 0;
  let unacknowledged = 0;
  let ackRecorded = 0;

  for (const point of points) {
    const sensor = point.sensor;
    if (sensor == null) continue;
    if (sensor.status != null) {
      statusRecorded += 1;
      if (isSensorConnected(sensor.status)) connected += 1;
    }
    if (sensor.batteryPercent != null && Number.isFinite(sensor.batteryPercent)) {
      batteryRecorded += 1;
      if (sensor.batteryPercent < SENSOR_BATTERY_LOW_PERCENT) batteryLow += 1;
    }
    if (sensor.missedReading != null) {
      missedRecorded += 1;
      if (sensor.missedReading) missed += 1;
    }
    if (sensor.acknowledged != null) {
      ackRecorded += 1;
      if (!sensor.acknowledged) unacknowledged += 1;
    }
  }

  let overallExceedances = 0;
  let envelopeBreaches = 0;
  let overallLimitRecorded = 0;
  let envelopeLimitRecorded = 0;
  for (const point of points) {
    if (point.velocityMmS != null && point.overallLimitMmS != null) {
      overallLimitRecorded += 1;
      if (point.velocityMmS > point.overallLimitMmS) overallExceedances += 1;
    }
    if (point.envelopeG != null && point.envelopeLimitG != null) {
      envelopeLimitRecorded += 1;
      if (point.envelopeG > point.envelopeLimitG) envelopeBreaches += 1;
    }
  }

  return {
    sensors: {
      connected: statusRecorded > 0 ? connected : null,
      batteryLow: batteryRecorded > 0 ? batteryLow : null,
      missed: missedRecorded > 0 ? missed : null,
      basis: `Stored sensor/gateway fields · connected = stored status, battery low < ${SENSOR_BATTERY_LOW_PERCENT}%, missed = stored gateway flag.`
    },
    alarms: {
      overallExceedances: overallLimitRecorded > 0 ? overallExceedances : null,
      envelopeBreaches: envelopeLimitRecorded > 0 ? envelopeBreaches : null,
      limitsRecorded: overallLimitRecorded > 0 || envelopeLimitRecorded > 0
    },
    stages: bearingStageSummary(points),
    unacknowledged: {
      count: ackRecorded > 0 ? unacknowledged : null,
      basis: "Stored acknowledgement flag per measurement point."
    }
  };
}

/* ------------------------------------------------------------------ */
/* Dominant fault callout + rule-derived confidence band               */
/* ------------------------------------------------------------------ */

export type ConfidenceBand = "low" | "medium" | "high";

export interface FaultCallout {
  fault: string | null;
  confidence: ConfidenceBand | null;
  basis: string;
}

const FAULT_MARKERS: Record<string, RegExp> = {
  unbalance: /1X|unbalanc/i,
  misalignment: /2X|misalign/i,
  looseness: /3X|4X|looseness|harmoni/i,
  "bearing defect": /BPFO|BPFI|BSF|FTF|bearing|envelop/i,
  bearing: /BPFO|BPFI|BSF|FTF|bearing|envelop/i
};

function matchingPeakCount(point: VibrationPoint, marker: RegExp | null): number {
  if (marker == null) return 0;
  const latest = point.runs[point.runs.length - 1];
  if (latest == null) return 0;
  const peaks = Object.values(latest.fft).flatMap((bins) => bins ?? []);
  const unique = new Set(
    peaks
      .filter((peak) => peak.label != null && marker.test(String(peak.label)))
      .map((peak) => String(peak.label))
  );
  return unique.size;
}

/**
 * Rule-derived confidence band for a STORED fault callout. Evidence is the
 * count of distinct stored spectral peak labels matching the fault family and
 * whether a stored envelope ratio exceeds 1. No percentage is invented.
 */
export function faultCallout(point: VibrationPoint): FaultCallout {
  const fault = cleanString(point.faultLabel) ?? cleanString(point.faultCategory);
  if (fault == null) {
    return { fault: null, confidence: null, basis: "No dominant fault stored for this point." };
  }
  const markerKey = Object.keys(FAULT_MARKERS).find((key) =>
    new RegExp(key, "i").test(fault)
  );
  const marker = markerKey ? FAULT_MARKERS[markerKey] : null;
  const matches = matchingPeakCount(point, marker);
  const envelopeHit =
    point.envelopeG != null &&
    point.envelopeLimitG != null &&
    point.envelopeLimitG > 0 &&
    point.envelopeG > point.envelopeLimitG;
  const zone = pointIsoZone(point);
  const severe = zone === "D" || envelopeHit;

  let confidence: ConfidenceBand | null = null;
  if (matches >= 2 || (matches >= 1 && severe)) confidence = "high";
  else if (matches >= 1) confidence = "medium";
  else if (severe) confidence = "low";
  else confidence = null;

  const basis =
    confidence == null
      ? "No stored spectral peak matches this fault family — confidence withheld."
      : `Rule-derived confidence (not an ML probability): ${matches} matching stored peak label${matches === 1 ? "" : "s"}${
          envelopeHit ? " + stored envelope above limit" : ""
        }${zone === "D" ? " + stored overall in ISO zone D" : ""}.`;

  return { fault, confidence, basis };
}

export function confidenceBadgeClass(band: ConfidenceBand): string {
  if (band === "high") return "border-red-500/50 bg-red-500/10 text-red-400";
  if (band === "medium") return "border-amber-500/50 bg-amber-500/10 text-amber-400";
  return "border-slate-500/50 bg-slate-500/10 text-slate-300";
}

/* ------------------------------------------------------------------ */
/* Triage rows                                                         */
/* ------------------------------------------------------------------ */

export interface VibrationTriageRow {
  point: VibrationPoint;
  zone: IsoZone | null;
  stage: BearingStage | null;
  callout: FaultCallout;
  severityRank: number;
}

/** Worst-first: ISO zone D→A, then velocity desc, then acceleration desc. */
export function vibrationTriageRows(points: VibrationPoint[]): VibrationTriageRow[] {
  const zoneRank: Record<IsoZone, number> = { D: 4, C: 3, B: 2, A: 1 };
  return points
    .map((point) => {
      const zone = pointIsoZone(point);
      return {
        point,
        zone,
        stage: bearingStageFor(point),
        callout: faultCallout(point),
        severityRank: zone != null ? zoneRank[zone] : 0
      };
    })
    .sort(
      (a, b) =>
        b.severityRank - a.severityRank ||
        (b.point.velocityMmS ?? -1) - (a.point.velocityMmS ?? -1) ||
        (b.point.accelerationG ?? -1) - (a.point.accelerationG ?? -1)
    );
}

export interface VibrationAssetLevelRow {
  assetId: string;
  assetName: string | null;
  /** Stored asset-level overall velocity (mm/s RMS) from the stored score components. */
  overallVelocityMmS: number | null;
}

/**
 * Asset-level triage rows used ONLY when a tenant has no stored per-point
 * workspace. They carry the stored asset overall velocity and nothing else:
 * every point-level field stays null so the UI withholds it (no fabricated
 * measurement point, machine class, sensor state or sparkline).
 */
export function assetLevelPoints(rows: VibrationAssetLevelRow[]): VibrationPoint[] {
  return rows
    .filter(
      (row) => row.overallVelocityMmS != null && Number.isFinite(row.overallVelocityMmS)
    )
    .map((row) => ({
      pointId: `asset:${row.assetId}`,
      assetId: row.assetId,
      assetName: row.assetName,
      location: "",
      machineClass: null,
      driveType: null,
      bearingType: null,
      faultCategory: null,
      faultLabel: null,
      runningRpm: null,
      velocityMmS: row.overallVelocityMmS,
      accelerationG: null,
      crestFactor: null,
      kurtosis: null,
      bearingModel: null,
      envelopeG: null,
      envelopeLimitG: null,
      overallLimitMmS: null,
      triaxial30d: null,
      sensor: null,
      runs: [],
      nameplate: null,
      kinematics: null,
      assetLevel: true
    }));
}

/** Stored 30-day triaxial series — one polyline per axis; null when that axis was not stored. */
export function triaxialSparklinePaths(
  point: VibrationPoint,
  width = 100,
  height = 30
): Record<"h" | "v" | "a", string | null> {
  const samples = point.triaxial30d ?? [];
  const values = (key: "h" | "v" | "a") =>
    samples.map((sample) => sample[key]).filter((v): v is number => v != null && Number.isFinite(v));
  const axisPath = (key: "h" | "v" | "a"): string | null => {
    const series = values(key);
    if (series.length < 2) return null;
    const max = Math.max(...series, 0.0001);
    return series
      .map((value, i) => {
        const x = series.length === 1 ? 0 : (i / (series.length - 1)) * width;
        const y = height - (value / max) * (height - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };
  return { h: axisPath("h"), v: axisPath("v"), a: axisPath("a") };
}

/* ------------------------------------------------------------------ */
/* Workbench: trend, spectrum, waveform, kinematics                    */
/* ------------------------------------------------------------------ */

export function runsAscending(point: VibrationPoint): VibrationPointRun[] {
  return [...point.runs].sort((a, b) => {
    const ta = a.timestamp != null ? Date.parse(a.timestamp) : NaN;
    const tb = b.timestamp != null ? Date.parse(b.timestamp) : NaN;
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    return 0;
  });
}

export interface VibrationTrendDatum {
  runId: string;
  timestamp: string | null;
  velocityMmS: number | null;
  accelerationG: number | null;
  temperatureC: number | null;
}

/** One trend datum per stored run for the selected axis. Missing fields stay null. */
export function axisTrend(point: VibrationPoint, axis: VibrationAxis): VibrationTrendDatum[] {
  return runsAscending(point).map((run) => {
    const reading = run.axis[axis];
    return {
      runId: run.runId,
      timestamp: run.timestamp,
      velocityMmS: reading?.velocityMmS ?? null,
      accelerationG: reading?.accelerationG ?? null,
      temperatureC: reading?.temperatureC ?? null
    };
  });
}

export function storedFftUnits(run: VibrationPointRun | null): VibrationFftUnit[] {
  if (run == null) return [];
  return VIBRATION_FFT_UNITS.filter((unit) => (run.fft[unit] ?? []).length > 0);
}

export interface FrequencyMarker {
  id: string;
  label: string;
  hz: number;
  kind: "harmonic" | "bearing" | "machine";
}

/**
 * Markers are produced only from recorded rpm plus recorded bearing order
 * multipliers/model, pole count, gear teeth or blade count. Every disabled
 * toggle returns its verbatim WITHHELD reason.
 */
export function availableMarkers(
  point: VibrationPoint,
  run: VibrationPointRun | null
): { markers: FrequencyMarker[]; withheld: string[] } {
  const markers: FrequencyMarker[] = [];
  const withheld: string[] = [];
  const rpm = finiteOrNull(run?.rpm ?? point.runningRpm);
  if (rpm == null || rpm <= 0) {
    withheld.push("1X–10X harmonics, sidebands, GMF, BPF, BPFO/BPFI/BSF/FTF — running RPM not recorded.");
    return { markers, withheld };
  }
  const shaftHz = rpm / 60;
  for (let order = 1; order <= 10; order += 1) {
    markers.push({
      id: `${order}X`,
      label: `${order}X`,
      hz: round3(shaftHz * order),
      kind: "harmonic"
    });
  }

  const kinematics = point.kinematics;
  let bearing: BearingFaultFrequenciesHz | null = null;
  if (kinematics?.orders != null) {
    bearing = frequenciesFromOrders(
      kinematics.orders,
      rpm,
      point.bearingModel ?? "kinematics"
    );
  }
  if (bearing == null && point.bearingModel != null) {
    const geometry = lookupBearingGeometry(point.bearingModel);
    if (geometry != null) bearing = calculateBearingFaultFrequencies(geometry, rpm);
  }
  if (bearing != null) {
    markers.push(
      { id: "BPFO", label: "BPFO", hz: bearing.bpfo, kind: "bearing" },
      { id: "BPFI", label: "BPFI", hz: bearing.bpfi, kind: "bearing" },
      { id: "BSF", label: "BSF", hz: bearing.bsf, kind: "bearing" },
      { id: "FTF", label: "FTF", hz: bearing.ftf, kind: "bearing" }
    );
  } else {
    withheld.push(
      "BPFO/BPFI/BSF/FTF — bearing model geometry or stored order multipliers not recorded."
    );
  }

  const gearTeeth = finiteOrNull(kinematics?.gearTeeth ?? null);
  if (gearTeeth != null && gearTeeth > 0) {
    markers.push({
      id: "GMF",
      label: "GMF",
      hz: round3(shaftHz * gearTeeth),
      kind: "machine"
    });
  } else {
    withheld.push("GMF — gear tooth count not recorded.");
  }

  const blades = finiteOrNull(kinematics?.blades ?? null);
  if (blades != null && blades > 0) {
    markers.push({
      id: "BPF",
      label: "BPF",
      hz: round3(shaftHz * blades),
      kind: "machine"
    });
  } else {
    withheld.push("BPF — blade/impeller count not recorded.");
  }

  return { markers, withheld };
}

/** Sidebands need a recorded running speed and a stored dominant peak. */
export function sidebandMarkers(
  run: VibrationPointRun | null,
  unit: VibrationFftUnit
): { markers: FrequencyMarker[]; withheldReason: string | null } {
  const rpm = finiteOrNull(run?.rpm ?? null);
  const bins = (run?.fft[unit] ?? []).filter(
    (bin) => bin.amplitude != null && Number.isFinite(bin.amplitude)
  );
  if (rpm == null || rpm <= 0) {
    return { markers: [], withheldReason: "Sidebands — running RPM not recorded." };
  }
  if (bins.length === 0) {
    return { markers: [], withheldReason: "Sidebands — no stored spectrum peaks for this unit." };
  }
  const dominant = bins.reduce((best, bin) =>
    (bin.amplitude ?? 0) > (best.amplitude ?? 0) ? bin : best
  );
  const spacing = rpm / 60;
  if (!(dominant.frequency > spacing)) {
    return { markers: [], withheldReason: "Sidebands — dominant peak below one shaft order." };
  }
  return {
    markers: [
      { id: "SB-", label: `${dominant.label ?? "peak"} −1X`, hz: round3(dominant.frequency - spacing), kind: "harmonic" },
      { id: "SB+", label: `${dominant.label ?? "peak"} +1X`, hz: round3(dominant.frequency + spacing), kind: "harmonic" }
    ],
    withheldReason: null
  };
}

export function hasBaselineSpectrum(run: VibrationPointRun | null): boolean {
  return run != null && Array.isArray(run.baselineSpectrum) && run.baselineSpectrum.length > 0;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/* ------------------------------------------------------------------ */
/* Work-order prefill + FFT snapshot                                   */
/* ------------------------------------------------------------------ */

/** Rule-mapped corrective action per stored fault category; null when no mapping is stored. */
export const WORK_ORDER_ACTION_MAP: ReadonlyArray<{ match: RegExp; action: string }> = [
  { match: /unbalance/i, action: "Balance the rotor to ISO 1940 grade and re-run the vibration survey." },
  { match: /misalignment/i, action: "Laser-align the drive train and re-check soft foot before restart." },
  { match: /looseness/i, action: "Torque-check foundation/mounting fasteners and inspect for cracked welds." },
  { match: /bearing/i, action: "Inspect/replace the bearing set, verify lubrication and re-baseline envelope energy." },
  { match: /lubric/i, action: "Re-lubricate to the stored spec and re-measure envelope energy." }
];

export function correctiveActionFor(fault: string | null): string | null {
  if (fault == null) return null;
  return WORK_ORDER_ACTION_MAP.find((entry) => entry.match.test(fault))?.action ?? null;
}

export interface WorkOrderPrefill {
  assetId: string;
  fault: string;
  action: string;
  attachmentRef: string;
  snapshotSvg: string;
}

export function workOrderAttachmentRef(runId: string): string {
  return `vibration:fft-snapshot:${runId}`;
}

/** Deterministic annotated FFT SVG built from the current viewer state (stored bins only). */
export function buildFftSnapshotSvg(params: {
  assetName: string | null;
  pointId: string;
  axis: VibrationAxis;
  unit: VibrationFftUnit;
  run: VibrationPointRun;
  markers: FrequencyMarker[];
  demo: boolean;
}): string {
  const { assetName, pointId, axis, unit, run, markers, demo } = params;
  const bins = (run.fft[unit] ?? []).filter(
    (bin): bin is VibrationSpectrumPoint & { amplitude: number } =>
      bin.amplitude != null && Number.isFinite(bin.amplitude)
  );
  const width = 640;
  const height = 300;
  const pad = 36;
  const maxFreq = Math.max(...bins.map((bin) => bin.frequency), 1);
  const maxAmp = Math.max(...bins.map((bin) => bin.amplitude), 0.0001);
  const points = bins
    .map((bin) => {
      const x = pad + (bin.frequency / maxFreq) * (width - pad * 2);
      const y = height - pad - (bin.amplitude / maxAmp) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const markerLines = markers
    .filter((marker) => marker.hz <= maxFreq)
    .map((marker) => {
      const x = pad + (marker.hz / maxFreq) * (width - pad * 2);
      return `<line x1="${x.toFixed(1)}" y1="${pad}" x2="${x.toFixed(1)}" y2="${
        height - pad
      }" stroke="#64748b" stroke-dasharray="3 3"/><text x="${(x + 2).toFixed(1)}" y="${
        pad + 10
      }" fill="#94a3b8" font-size="9">${escapeXml(marker.label)}</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#020617"/><text x="${pad}" y="20" fill="#e2e8f0" font-size="12">${
    escapeXml(assetName ?? pointId)
  } · ${pointId} · axis ${axis.toUpperCase()} · ${VIBRATION_FFT_UNIT_LABEL[unit]}</text><text x="${pad}" y="34" fill="#94a3b8" font-size="9">Run ${
    escapeXml(run.runId)
  } · ${escapeXml(run.timestamp ?? "timestamp not recorded")}${demo ? " · sample dataset" : ""}</text>${markerLines}<polyline points="${points}" fill="none" stroke="#22d3ee" stroke-width="1.5"/><text x="${width / 2}" y="${
    height - 8
  }" fill="#94a3b8" font-size="10" text-anchor="middle">Frequency (Hz)</text></svg>`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildWorkOrderPrefill(params: {
  point: VibrationPoint;
  run: VibrationPointRun | null;
  axis: VibrationAxis;
  unit: VibrationFftUnit;
  markers: FrequencyMarker[];
  demo: boolean;
}): WorkOrderPrefill | null {
  const { point, run, axis, unit, markers, demo } = params;
  if (run == null) return null;
  const fault = cleanString(point.faultLabel) ?? cleanString(point.faultCategory);
  const action = correctiveActionFor(fault);
  if (fault == null || action == null) return null;
  return {
    assetId: point.assetId,
    fault,
    action,
    attachmentRef: workOrderAttachmentRef(run.runId),
    snapshotSvg: buildFftSnapshotSvg({
      assetName: point.assetName,
      pointId: point.pointId,
      axis,
      unit,
      run,
      markers,
      demo
    })
  };
}

/** Honest per-field metadata: null means "not recorded" at the call site. */
export function nameplateFields(point: VibrationPoint) {
  return {
    motorHp: finiteOrNull(point.nameplate?.motorHp ?? null),
    motorKw: finiteOrNull(point.nameplate?.motorKw ?? null),
    rpm: finiteOrNull(point.nameplate?.rpm ?? null),
    bearingDeModel: cleanString(point.nameplate?.bearingDeModel ?? null),
    bearingNdeModel: cleanString(point.nameplate?.bearingNdeModel ?? null),
    mountingOrientation: cleanString(point.nameplate?.mountingOrientation ?? null)
  };
}
