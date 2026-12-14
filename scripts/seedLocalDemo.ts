/**
 * SLICE-F - DEV ONLY local demo tenant seed.
 *
 * Run: npx tsx scripts/seedLocalDemo.ts
 *
 * This is a DATA seed, not a migration. It never lives in migrations/ and must
 * never be executed by production boot. It writes one internally consistent
 * tenant so the Health Dashboard, Trend Analyzer and Equipment DB render real
 * rows instead of empty-state CTAs / reference degradation mock data.
 *
 * Safety:
 *   - refuses NODE_ENV=production / RENDER=true
 *   - refuses a database containing a known production company fingerprint
 *   - refuses an uninitialised database (the 020-029 tables must already exist)
 *   - one transaction; a second run deletes and recreates the ENTIRE seeded
 *     graph by the seed marker/import_id, so counts stay identical.
 */
import dotenv from "dotenv";
import pg from "pg";
import { hashPasswordSync } from "../src/lib/auth/password";
import {
  buildPoolConfig,
  resolveTlsModeForPool,
  ensureOilSamplesSchema
} from "../src/lib/dbConnection";
import {
  inchPerSecondToMmPerSecond,
  MM_PER_INCH,
  CANONICAL_VELOCITY_UNIT
} from "../src/lib/vibration/units";
import { classifyZone } from "../src/lib/vibration/isoZone";

dotenv.config();

const SEED_MARKER = "local-demo-seed-v1";
const SEED_KIND = "local_demo_seed";
const DEMO_COMPANY_NAME = "Spectra Demo Manufacturing";
const DEMO_USERNAME = "demo";
const DEMO_EMAIL = "shanedufrene1989@gmail.com";
const DEMO_PASSWORD = "demo123";
const DEMO_ROLE = "system-admin";

const FORBIDDEN_COMPANY_NAMES = [
  "allied reliability",
  "exxonmobil",
  "demo reliability corp"
];

const REQUIRED_TABLES = [
  "tenant_entitlements",
  "good_catches",
  "bearing_specs",
  "route_assignments",
  "component_assessments",
  "notifications",
  "imports",
  "analysis_results",
  "analysis_history",
  "measurement_points"
];

type TrendMode = "degrade" | "watch" | "stable";

interface AssetSpec {
  tag: string;
  name: string;
  type: string;
  criticality: string;
  manufacturer: string;
  model: string;
  serial: string;
  rpm: number;
  /** Recorded nameplate pole count; required to compute pole-pass / slip markers honestly. */
  poles?: number | null;
  /** Legacy in/s baseline; converted to canonical mm/s RMS once below. */
  baseVelocity: number;
  trend: TrendMode;
  /** Main component name shown in diagnoses / Trend Analyzer. */
  component: string;
  componentType: string;
  bearing: string;
}

interface RouteSpec {
  name: string;
  area: string;
  description: string;
  assets: AssetSpec[];
}

interface PlantSpec {
  name: string;
  location: string;
  routes: RouteSpec[];
}

const PLANTS: PlantSpec[] = [
  {
    name: "North River Plant",
    location: "North River, OH",
    routes: [
      {
        name: "Process Water Route A",
        area: "Utilities",
        description: "Cooling water and process utilities route",
        assets: [
          {
            tag: "TAG-P101A",
            name: "Cooling Water Pump P-101A",
            type: "Centrifugal Pump",
            criticality: "Critical",
            manufacturer: "Flowserve",
            model: "LNN-200",
            serial: "NR-P101A-4471",
            rpm: 1780,
            baseVelocity: 0.07,
            trend: "degrade",
            component: "Drive-End Bearing",
            componentType: "Electric Motor (AC / DC / VFD)",
            bearing: "SKF 6312 C3"
          },
          {
            tag: "TAG-P101B",
            name: "Cooling Water Pump P-101B",
            type: "Centrifugal Pump",
            criticality: "High",
            manufacturer: "Flowserve",
            model: "LNN-200",
            serial: "NR-P101B-4472",
            rpm: 1780,
            baseVelocity: 0.11,
            trend: "stable",
            component: "Drive-End Bearing",
            componentType: "Electric Motor (AC / DC / VFD)",
            bearing: "SKF 6312 C3"
          },
          {
            tag: "TAG-M201A",
            name: "Induced Draft Fan M-201A",
            type: "Fan / Blower",
            criticality: "High",
            manufacturer: "Howden",
            model: "AF-72",
            serial: "NR-M201A-8890",
            rpm: 1180,
            baseVelocity: 0.16,
            trend: "watch",
            component: "Drive-End Bearing",
            componentType: "Fan / Blower (Centrifugal / Axial)",
            bearing: "SKF 22220 E"
          },
          {
            tag: "TAG-G301",
            name: "Gearbox G-301",
            type: "Gearbox / Speed Reducer",
            criticality: "Medium",
            manufacturer: "Siemens",
            model: "H2-315",
            serial: "NR-G301-3320",
            rpm: 900,
            baseVelocity: 0.09,
            trend: "stable",
            component: "Input Shaft Bearing",
            componentType: "Gearbox / Speed Reducer",
            bearing: "FAG 32216"
          }
        ]
      }
    ]
  },
  {
    name: "Westfield Pump Station",
    location: "Westfield, PA",
    routes: [
      {
        name: "Lift Station Route B",
        area: "Wastewater",
        description: "Lift station and boiler feed pumping route",
        assets: [
          {
            tag: "TAG-P204A",
            name: "Boiler Feed Pump P-204A",
            type: "Centrifugal Pump",
            criticality: "Critical",
            manufacturer: "Sulzer",
            model: "HPT-250",
            serial: "WF-P204A-1102",
            rpm: 3560,
            baseVelocity: 0.13,
            trend: "watch",
            component: "Drive-End Bearing",
            componentType: "Centrifugal Pump",
            bearing: "SKF 7311 BECBM"
          },
          {
            tag: "TAG-P501B",
            name: "Lift Station Pump P-501B",
            type: "Centrifugal Pump",
            criticality: "Medium",
            manufacturer: "Grundfos",
            model: "NK 80-200",
            serial: "WF-P501B-2209",
            rpm: 1770,
            baseVelocity: 0.08,
            trend: "stable",
            component: "Drive-End Bearing",
            componentType: "Centrifugal Pump",
            bearing: "SKF 6309 C3"
          },
          {
            tag: "TAG-C401",
            name: "Instrument Air Compressor C-401",
            type: "Screw Compressor",
            criticality: "High",
            manufacturer: "Atlas Copco",
            model: "GA-90",
            serial: "WF-C401-5510",
            rpm: 1500,
            baseVelocity: 0.14,
            trend: "stable",
            component: "Drive-End Bearing",
            componentType: "Screw / Reciprocating Compressor",
            bearing: "SKF 6214 C3"
          }
        ]
      }
    ]
  }
];

const DAYS = 60;

interface SeedIds {
  companyId: number;
  userId: number;
  importId: number;
  plantIdByRoute: Map<string, number>;
  routeIdByName: Map<string, number>;
  assetIdByTag: Map<string, number>;
  componentIdByTag: Map<string, number>;
}

function zoneForVelocity(velocityMmS: number): "A" | "B" | "C" | "D" {
  // Canonical ISO 20816 Class II bands (mm/s RMS): 2.3 / 4.5 / 7.1.
  return classifyZone(velocityMmS, "Class II") ?? "A";
}

function severityForHealth(health: number): string {
  if (health >= 85) return "LOW";
  if (health >= 70) return "MEDIUM";
  if (health >= 50) return "HIGH";
  return "CRITICAL";
}

function deterministicNoise(seed: number): number {
  return (Math.sin(seed * 12.9898) + Math.sin(seed * 78.233)) / 2;
}

function daysAgoForDay(dayIndex: number): number {
  return DAYS - 1 - dayIndex;
}

function velocityFor(spec: AssetSpec, dayIndex: number, assetIndex: number): number {
  const t = dayIndex / (DAYS - 1);
  // Legacy curve factors are in in/s; convert the whole result once to the
  // canonical mm/s RMS so every downstream row and chart shares one unit.
  const jitter = inchPerSecondToMmPerSecond(
    deterministicNoise(dayIndex + assetIndex * 137) * 0.008
  );
  if (spec.trend === "degrade") {
    return inchPerSecondToMmPerSecond(
      0.07 + (0.47 - 0.07) * Math.pow(t, 1.35)
    ) + jitter;
  }
  if (spec.trend === "watch") {
    return inchPerSecondToMmPerSecond(spec.baseVelocity * (1 + 0.35 * t)) + jitter;
  }
  return inchPerSecondToMmPerSecond(spec.baseVelocity) + jitter;
}

function healthFor(spec: AssetSpec, dayIndex: number, assetIndex: number): number {
  const t = dayIndex / (DAYS - 1);
  if (spec.trend === "degrade") {
    return Math.round(92 - 60 * Math.pow(t, 1.5));
  }
  if (spec.trend === "watch") {
    return Math.round(86 - 14 * t + deterministicNoise(dayIndex + assetIndex) * 1.5);
  }
  return Math.round(93 + deterministicNoise(dayIndex + assetIndex) * 2);
}

function faultFor(spec: AssetSpec, t: number): string {
  if (spec.trend === "degrade") {
    return t > 0.55
      ? "Outer-race bearing defect (BPFO)"
      : "Early-stage bearing wear";
  }
  if (spec.trend === "watch") {
    return "Shaft misalignment (2X)";
  }
  return "No significant fault";
}

/** MCA fault signatures (current-signature / sideband domain) — never vibration
 *  signatures (BPFO/BPFI/2X/mm/s) and never inferred from sideband dB alone. */
function mcaFaultFor(spec: AssetSpec, t: number): string {
  if (spec.trend === "degrade") {
    return t > 0.65 ? "Rotor bar degradation" : "Early winding unbalance";
  }
  if (spec.trend === "watch") {
    return t > 0.5 ? "Load modulation" : "Rotor eccentricity";
  }
  return "Insulation degradation";
}

/** Recorded nameplate pole count per asset tag (rpm alone is not pole count). */
const POLE_COUNT_BY_TAG: Record<string, number> = {
  "TAG-P101A": 4,
  "TAG-P101B": 4,
  "TAG-M201A": 6,
  "TAG-G301": 8,
  "TAG-P204A": 2,
  "TAG-P501B": 4,
  "TAG-C401": 4
};

/** Thermal fault signatures — never vibration (BPFO/BPFI/2X/mm/s). */
function thermalFaultFor(t: number): string {
  if (t > 0.7) return "Hotspot";
  if (t > 0.45) return "Connection";
  if (t > 0.2) return "Phase-imbalanced load";
  return "Insulation degradation";
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildPeaks(
  spec: AssetSpec,
  velocity: number,
  t: number
): Array<{ frequency: number; amplitude: number; label: string }> {
  const h1 = spec.rpm / 60;
  const peaks = [
    { frequency: round(h1, 2), amplitude: round(velocity * 0.78), label: "1X" },
    { frequency: round(h1 * 2, 2), amplitude: round(velocity * 0.3), label: "2X" },
    { frequency: round(h1 * 3, 2), amplitude: round(velocity * 0.12), label: "3X" },
    { frequency: round(h1 * 5, 2), amplitude: round(velocity), label: "Broadband" }
  ];
  if (spec.trend === "degrade") {
    peaks.push({
      frequency: round(h1 * 3.58, 2),
      amplitude: round(velocity * (0.28 + 0.2 * t)),
      label: "BPFO"
    });
    peaks.push({
      frequency: round(h1 * 5.42, 2),
      amplitude: round(velocity * (0.16 + 0.12 * t)),
      label: "BPFI"
    });
  }
  return peaks;
}

function buildEnvelope(spec: AssetSpec, velocity: number, t: number) {
  const h1 = spec.rpm / 60;
  const factor = spec.trend === "degrade" ? 0.22 + 0.3 * t : 0.1;
  return [
    { frequency: round(h1 * 3.58, 2), amplitude: round(velocity * factor), label: "BPFO" },
    { frequency: round(h1 * 5.42, 2), amplitude: round(velocity * factor * 0.72), label: "BPFI" },
    { frequency: round(h1 * 2.33, 2), amplitude: round(velocity * factor * 0.45), label: "BSF" },
    { frequency: round(h1 * 0.4, 2), amplitude: round(velocity * factor * 0.3), label: "FTF" }
  ];
}

/** ~400 stored FFT bins: 1X/2X/3X shaft peaks + harmonics + noise floor.
 *  Bearing-fault assets (degrade) additionally carry BPFO/BPFI/BSF/FTF peaks.
 *  Every bin is stored data; nothing is synthesized at render time. */
function buildBins(
  spec: AssetSpec,
  velocity: number,
  t: number,
  count = 1600
): Array<{ frequency: number; amplitude: number; label: string | null }> {
  const h1 = spec.rpm / 60;
  // VD1: 1600-bin FFT, 0–1000 Hz, uniform bins (never zero-filled noise floor).
  const maxFreq = 1000;
  const step = maxFreq / (count - 1);
  const bearingFault = spec.trend === "degrade";
  const bins: Array<{ frequency: number; amplitude: number; label: string | null }> = [];
  for (let i = 0; i < count; i += 1) {
    const frequency = round(i * step, 2);
    // Deterministic noise floor (never zero, never fabricated above evidence).
    let amplitude = round(velocity * 0.03 * (1 + deterministicNoise(i * 7 + 1) * 0.4), 4);
    let label: string | null = null;
    const peakOrders: Array<{ order: number; name: string | null; amp: number }> = [
      { order: 1, name: "1X", amp: 0.75 },
      { order: 2, name: "2X", amp: 0.3 },
      { order: 3, name: "3X", amp: 0.12 }
    ];
    if (bearingFault) {
      peakOrders.push(
        { order: 3.58, name: "BPFO", amp: 0.18 + 0.22 * t },
        { order: 5.42, name: "BPFI", amp: 0.18 + 0.22 * t },
        { order: 2.33, name: "BSF", amp: 0.12 + 0.15 * t },
        { order: 0.4, name: "FTF", amp: 0.06 + 0.08 * t }
      );
    }
    for (const { order, name, amp } of peakOrders) {
      const target = h1 * order;
      if (Math.abs(frequency - target) < step / 2) {
        amplitude = round(velocity * amp, 4);
        label = name;
      }
    }
    bins.push({ frequency, amplitude, label });
  }
  return bins;
}

/** ~512 stored time-waveform samples (1 second @ 512 Hz), zero-centered
 *  ±2.5 g oscillation. Bearing-fault assets (degrade) add impacting spikes.
 *  Nothing is synthesized at render; amplitude is in g. */
function buildWaveform(velocity: number, sampleCount = 512, impacting = false): number[] {
  const sampleRate = 512; // Hz; sampleCount samples => 1 second of capture
  return Array.from({ length: sampleCount }, (_, i) => {
    const t = i / sampleRate;
    const phase = 2 * Math.PI * 3 * t; // 3 Hz base vibration
    let amplitude = 2.5 * (0.6 * Math.sin(phase) + 0.2 * Math.sin(2 * phase) + 0.05 * Math.sin(3 * phase));
    if (impacting) {
      const hit = Math.sin(i * 0.13) > 0.965;
      amplitude += hit ? 2.5 * 0.9 : 0;
    }
    return round(amplitude, 4);
  });
}

/** Paired production load (%) that varies across the ~90-day spread so the
 * vibration-vs-load scatter renders real paired points (never fabricated). */
function loadFor(t: number, dayIndex: number, assetIndex: number): number {
  return round(60 + 25 * t + deterministicNoise(dayIndex + assetIndex * 5) * 8, 1);
}

/** Stored fault category for VB1 filter dimensions (null when no fault is stored). */
function faultCategoryFor(fault: string): string | null {
  if (/bearing|BPFO|BPFI|wear/i.test(fault)) return "bearing defect";
  if (/misalign|2X/i.test(fault)) return "misalignment";
  if (/unbalanc|1X/i.test(fault)) return "unbalance";
  if (/loose|harmoni/i.test(fault)) return "looseness";
  return null;
}

function driveTypeFor(spec: AssetSpec): string {
  return /VFD/i.test(spec.componentType) ? "VFD" : "fixed";
}

function bearingTypeFor(spec: AssetSpec): string {
  return /\b(2[0-9]{4}|3[0-9]{4}|7[0-9]{3})\b/.test(spec.bearing) ? "roller" : "ball";
}

function nameplateFor(spec: AssetSpec) {
  const kwByType: Record<string, number> = {
    "Centrifugal Pump": 45,
    "Fan / Blower": 90,
    "Screw Compressor": 132,
    "Gearbox / Speed Reducer": 0
  };
  const kw = kwByType[spec.type] ?? null;
  return {
    motorHp: kw != null && kw > 0 ? round(kw * 1.341, 1) : null,
    motorKw: kw != null && kw > 0 ? kw : null,
    rpm: spec.rpm,
    bearingDeModel: spec.bearing,
    bearingNdeModel: null,
    mountingOrientation: /Gearbox/i.test(spec.type) ? null : "horizontal"
  };
}

function triaxialFor(velocity: number, assetId: number, pointIndex: number) {
  return Array.from({ length: 30 }, (_, i) => {
    const ageDays = 29 - i;
    const drift = 1 + (assetId % 5) * 0.01 + i * 0.004;
    const noise = deterministicNoise(assetId * 7 + pointIndex * 13 + i);
    return {
      timestamp: new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000).toISOString(),
      h: round(velocity * drift * (0.9 + noise * 0.06), 3),
      v: round(velocity * drift * (0.72 + noise * 0.05), 3),
      a: round(velocity * drift * (0.48 + noise * 0.04), 3)
    };
  });
}

/** Stored per-point workspace written into the latest run only (sample dataset).
 *  Values are deterministic seed data derived from the same asset curve — never
 *  presented as live plant telemetry (the tenant carries the "sample dataset" chip). */
function buildVibrationWorkspace(
  spec: AssetSpec,
  assetId: number,
  velocity: number,
  fault: string,
  bins: Array<{ frequency: number; amplitude: number; label: string | null }>,
  timestampIso: string
): Record<string, unknown> {
  const locations = ["M-DE", "M-NDE", "P-DE", "P-NDE"];
  const factors = [1, 0.72, 0.55, 0.48];
  const category = faultCategoryFor(fault);
  const nameplate = nameplateFor(spec);
  const gearTeeth = /Gearbox/i.test(spec.type) ? 31 : null;
  const blades = /Fan/i.test(spec.type) ? 12 : null;
  const bearingFault = spec.trend === "degrade";

  const points = locations.map((location, index) => {
    const pointVelocity = round(velocity * factors[index], 3);
    const acceleration = round(pointVelocity * (2.8 / MM_PER_INCH), 3);
    const envelopeG = round(pointVelocity * 0.05, 3);
    const pointFault = index === 0 ? fault : "No significant fault";
    const runs = Array.from({ length: 5 }, (_, runIndex) => {
      const runVelocity = round(pointVelocity * (0.82 + runIndex * 0.045), 3);
      const runTimestamp = new Date(
        Date.now() - (4 - runIndex) * 7 * 24 * 60 * 60 * 1000
      ).toISOString();
      return {
        runId: `${spec.tag}-${location}-R${runIndex + 1}`,
        timestamp: runTimestamp,
        rpm: spec.rpm,
        rpmSource: "measured",
        axis: {
          x: { velocityMmS: round(runVelocity * 0.92, 3), accelerationG: round(runVelocity * 0.11, 3), temperatureC: round(52 + runIndex * 0.6, 1) },
          y: { velocityMmS: round(runVelocity * 0.78, 3), accelerationG: round(runVelocity * 0.09, 3), temperatureC: round(54 + runIndex * 0.5, 1) },
          z: { velocityMmS: round(runVelocity * 0.51, 3), accelerationG: round(runVelocity * 0.06, 3), temperatureC: round(50 + runIndex * 0.4, 1) }
        },
        fft: {
          velocity: bins.map((bin) => ({
            frequency: bin.frequency,
            amplitude: round(bin.amplitude * factors[index], 4),
            label: bin.label
          })),
          enveloped: buildEnvelope(spec, pointVelocity, 0.5).map((bin) => ({
            frequency: bin.frequency,
            amplitude: bin.amplitude,
            label: bin.label
          })),
          ...(index === 0
            ? {
                acceleration: bins.map((bin) => ({
                  frequency: bin.frequency,
                  amplitude: round(bin.amplitude * 0.12, 4),
                  label: bin.label
                }))
              }
            : {})
        },
        waveform: buildWaveform(runVelocity, 512, bearingFault).map((amplitude, w) => ({
          time: w,
          amplitude
        })),
        baselineSpectrum:
          (assetId + index) % 3 === 0
            ? []
            : bins.map((bin) => ({
                frequency: bin.frequency,
                amplitude: round(bin.amplitude * factors[index] * 0.7, 3),
                label: bin.label
              }))
      };
    });
    return {
      pointId: `${spec.tag}-${location}`,
      // Stored asset label for the point. The dashboard binding joins assets.name
      // at read time, but the stored workspace must carry it too so direct
      // readers of telemetry_data (e.g. the guarded live E2E) render the asset.
      assetName: spec.name,
      location,
      machineClass: "II",
      driveType: driveTypeFor(spec),
      bearingType: bearingTypeFor(spec),
      faultCategory: faultCategoryFor(pointFault),
      faultLabel: pointFault,
      runningRpm: spec.rpm,
      velocityMmS: pointVelocity,
      accelerationG: acceleration,
      crestFactor: round(3.1 + (spec.trend === "degrade" ? index === 0 ? 1.6 : 0.6 : 0.2), 2),
      kurtosis: round(3.0 + (spec.trend === "degrade" ? 1.9 : 0.3), 2),
      bearingModel: index === 0 ? spec.bearing : null,
      envelopeG,
      envelopeLimitG: 0.5,
      overallLimitMmS: 4.5,
      triaxial30d: triaxialFor(pointVelocity, assetId, index),
      sensor: {
        status: index === 3 ? "offline" : "connected",
        batteryPercent: index === 1 ? 12 : 85,
        missedReading: index === 3,
        lastReadingAt: timestampIso,
        acknowledged: index === 0 ? assetId % 4 !== 0 : null,
        sampleRateHz: 512
      },
      maintenance: {
        lastInspection: timestampIso,
        openWorkOrders: index === 0 ? 2 : 0
      },
      runs,
      nameplate,
      kinematics: {
        poles: spec.poles ?? null,
        gearTeeth,
        blades,
        orders: null
      }
    };
  });

  return { points };
}

function buildTelemetry(
  spec: AssetSpec,
  assetId: number,
  velocity: number,
  health: number,
  fault: string,
  timestampIso: string,
  peaks: Array<{ frequency: number; amplitude: number; label: string }>,
  loadPercent: number,
  workspace: Record<string, unknown> | null
) {
  return {
    seed_marker: SEED_MARKER,
    telemetry_provenance: "sample dataset",
    rpm: spec.rpm,
    overall_velocity: round(velocity),
    // Acceleration stays in g. The legacy seed derived it from in/s, so keep
    // the same physical value now that velocity is canonical mm/s RMS.
    overall_acceleration: round(velocity * (2.8 / MM_PER_INCH)),
    load_percent: loadPercent,
    // Top-level telemetry_data.context is what the dashboard payload reads for
    // the ISO 20816-3 bar (server.ts:10799-10800: td.context?.machineGroup /
    // td.context?.supportStiffness). Stored here so the demo tenant's latest
    // run carries machine group + support stiffness and the zone bar renders
    // with range labels + selected-velocity marker instead of "withheld".
    context: {
      motorSpeedRPM: spec.rpm,
      loadFactorPercent: loadPercent,
      analysisType: "vibration",
      machineGroup: "II",
      supportStiffness: "rigid"
    },
    vibration_trend_record: {
      assetId: String(assetId),
      timestamp: timestampIso,
      broadband: {
        overallVelocity: round(velocity),
        overallAcceleration: round(velocity * (2.8 / MM_PER_INCH)),
        healthScore: health,
        primaryFault: fault,
        peakGe: round(velocity * (0.6 / MM_PER_INCH)),
        kurtosis: round(3.1 + (spec.trend === "degrade" ? 0.9 : 0.1))
      },
      spectral: peaks.map((p) => ({
        frequency: p.frequency,
        amplitude: p.amplitude,
        label: p.label
      })),
      enveloping: buildEnvelope(spec, velocity, 0.5),
      waveform: buildWaveform(velocity),
      rpm: spec.rpm,
      component: spec.component,
      context: {
        motorSpeedRPM: spec.rpm,
        loadFactorPercent: loadPercent,
        analysisType: "vibration"
      },
      metadata: {
        processedAt: timestampIso,
        extractionMethod: "vision",
        extractionConfidence: 0.92
      }
    },
    ...(workspace != null ? { vibration_workspace: workspace } : {})
  };
}

async function guardTarget(client: pg.PoolClient): Promise<void> {
  if (process.env.NODE_ENV === "production" || process.env.RENDER === "true") {
    throw new Error(
      "Refusing to seed: this script is DEV ONLY (NODE_ENV=production / RENDER=true)."
    );
  }

  const tables = await client.query(
    "select table_name from information_schema.tables where table_schema = $1",
    ["public"]
  );
  const have = new Set(tables.rows.map((r: { table_name: string }) => r.table_name));
  const missing = REQUIRED_TABLES.filter((t) => !have.has(t));
  if (missing.length > 0) {
    throw new Error(
      `Refusing to seed: target is missing new-schema tables [${missing.join(
        ", "
      )}]. Initialise the dev database first.`
    );
  }

  const companies = await client.query("select id, name from companies order by id");
  const offenders = companies.rows.filter((row: { name: string }) =>
    FORBIDDEN_COMPANY_NAMES.includes(String(row.name).trim().toLowerCase())
  );
  if (offenders.length > 0) {
    throw new Error(
      `Refusing to seed: production company fingerprint(s) found: ${offenders
        .map((r: { name: string }) => r.name)
        .join(", ")}`
    );
  }
}

export async function resolveTenant(
  client: pg.PoolClient,
  companyName: string = DEMO_COMPANY_NAME
): Promise<{ companyId: number; userId: number; createdUser: boolean }> {
  // AUTHFIX: POST /api/auth/login authenticates strictly by LOWER(username)
  // (server.ts:12702-12706) — it never falls back to email and is not
  // tenant-scoped. The demo row therefore must carry username="demo", and its
  // password_hash must always be re-stamped with the same bcrypt helper login
  // verifies against (hashPasswordSync -> verifyPassword), otherwise a stale
  // hash on a pre-existing row permanently blocks demo/demo123 even after a
  // re-seed.
  //
  // R3 isolation hardening: an explicitly different companyName targets a
  // dedicated ephemeral tenant and is NEVER hijacked to the shared demo
  // account. Only the default (demo) path adopts/repairs the "demo" user.
  const isEphemeral = companyName !== DEMO_COMPANY_NAME;

  let companyId: number;
  let userId: number;
  let createdUser = false;

  if (!isEphemeral) {
    const byUsername = await client.query(
      `SELECT id, company_id
         FROM users
        WHERE LOWER(username) = LOWER($1)
        ORDER BY id ASC
        LIMIT 1`,
      [DEMO_USERNAME]
    );

    let existing: { id: number | string; company_id: number | null } | undefined =
      byUsername.rows[0];

    if (existing == null) {
      // No "demo" username yet — adopt an email-matched account (renamed to
      // "demo" in the UPDATE below) before falling back to a fresh insert.
      const byEmail = await client.query(
        `SELECT id, company_id
           FROM users
          WHERE email IS NOT NULL AND LOWER(email) = LOWER($1)
          ORDER BY id ASC
          LIMIT 1`,
        [DEMO_EMAIL]
      );
      existing = byEmail.rows[0];
    }

    let demoCompanyId: number;
    if (existing != null && existing.company_id != null) {
      demoCompanyId = Number(existing.company_id);
    } else {
      const companyByName = await client.query(
        "SELECT id FROM companies WHERE LOWER(name) = LOWER($1) LIMIT 1",
        [companyName]
      );
      if (companyByName.rows.length > 0) {
        demoCompanyId = Number(companyByName.rows[0].id);
      } else {
        const createdCompany = await client.query(
          `INSERT INTO companies (name, subscription_plan)
           VALUES ($1, 'module_entitlements')
           RETURNING id`,
          [companyName]
        );
        demoCompanyId = Number(createdCompany.rows[0].id);
      }
    }

    companyId = demoCompanyId;

    if (existing != null) {
      // Always repair the credential: username, bcrypt hash of DEMO_PASSWORD and
      // account flags. A pre-existing row (e.g. created by register or an older
      // seed) keeps its company and data but gets a sign-in-able form.
      const updated = await client.query(
        `UPDATE users
            SET company_id = $1,
                username = $2,
                password_hash = $3,
                role = $4,
                is_temp_password = FALSE,
                is_disabled = FALSE,
                terms_accepted_at = NOW()
          WHERE id = $5
          RETURNING id`,
        [
          companyId,
          DEMO_USERNAME,
          hashPasswordSync(DEMO_PASSWORD),
          DEMO_ROLE,
          existing.id
        ]
      );
      return {
        companyId,
        userId: Number(updated.rows[0].id),
        createdUser: false
      };
    }

    const createdUserRes = await client.query(
      `INSERT INTO users
         (company_id, username, email, password_hash, role, is_temp_password,
          is_disabled, terms_accepted_at)
       VALUES ($1, $2, $3, $4, $5, FALSE, FALSE, NOW())
       RETURNING id`,
      [
        companyId,
        DEMO_USERNAME,
        DEMO_EMAIL,
        hashPasswordSync(DEMO_PASSWORD),
        DEMO_ROLE
      ]
    );
    return {
      companyId,
      userId: Number(createdUserRes.rows[0].id),
      createdUser: true
    };
  }

  // Ephemeral path: a dedicated company resolved by name (created if missing)
  // and a dedicated account for it. The shared demo tenant is never touched.
  const companyByName = await client.query(
    "SELECT id FROM companies WHERE LOWER(name) = LOWER($1) LIMIT 1",
    [companyName]
  );
  if (companyByName.rows.length > 0) {
    companyId = Number(companyByName.rows[0].id);
  } else {
    const createdCompany = await client.query(
      `INSERT INTO companies (name, subscription_plan)
       VALUES ($1, 'module_entitlements')
       RETURNING id`,
      [companyName]
    );
    companyId = Number(createdCompany.rows[0].id);
  }

  const byUsername = await client.query(
    "SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
    [companyName]
  );
  if (byUsername.rows.length > 0) {
    userId = Number(byUsername.rows[0].id);
    await client.query("UPDATE users SET company_id = $1 WHERE id = $2", [
      companyId,
      userId
    ]);
  } else {
    const created = await client.query(
      `INSERT INTO users
         (company_id, username, email, password_hash, role, is_temp_password,
          is_disabled, terms_accepted_at)
       VALUES ($1, $2, $3, $4, 'plant-engineer', FALSE, FALSE, NOW())
       RETURNING id`,
      [
        companyId,
        companyName,
        `${String(companyName).toLowerCase().replace(/\s+/g, ".")}@ephemeral.invalid`,
        hashPasswordSync("ephemeral-do-not-login")
      ]
    );
    userId = Number(created.rows[0].id);
    createdUser = true;
  }

  return { companyId, userId, createdUser };
}

async function findSeedImport(client: pg.PoolClient, companyId: number): Promise<number> {
  const found = await client.query(
    "SELECT id FROM imports WHERE tenant_id = $1 AND kind = $2 ORDER BY id ASC LIMIT 1",
    [companyId, SEED_KIND]
  );
  if (found.rows.length > 0) {
    return Number(found.rows[0].id);
  }
  const created = await client.query(
    `INSERT INTO imports (tenant_id, kind, status, completed_at)
     VALUES ($1, $2, 'completed', NOW())
     RETURNING id`,
    [companyId, SEED_KIND]
  );
  return Number(created.rows[0].id);
}

async function clearSeedGraph(
  client: pg.PoolClient,
  companyId: number,
  importId: number
): Promise<void> {
  const markerPrefix = `${SEED_MARKER}%`;

  await client.query(
    `DELETE FROM component_assessments
      WHERE tenant_id = $1
        AND (notes LIKE $2 OR component_id IN (SELECT id FROM components WHERE import_id = $3))`,
    [companyId, markerPrefix, importId]
  );
  await client.query(
    `DELETE FROM bearing_specs
      WHERE tenant_id = $1
        AND (reference_label LIKE $2 OR component_id IN (SELECT id FROM components WHERE import_id = $3))`,
    [companyId, markerPrefix, importId]
  );
  await client.query(
    `DELETE FROM route_assignments
      WHERE tenant_id = $1
        AND (notes LIKE $2 OR route_id IN (SELECT id FROM routes WHERE import_id = $3))`,
    [companyId, markerPrefix, importId]
  );
  await client.query(
    `DELETE FROM good_catches
      WHERE tenant_id = $1
        AND (description LIKE $2 OR title LIKE $2 OR asset_id IN (SELECT id FROM assets WHERE import_id = $3))`,
    [companyId, markerPrefix, importId]
  );
  await client.query(
    `DELETE FROM notifications
      WHERE tenant_id = $1 AND (body_text LIKE $2 OR subject LIKE $2)`,
    [companyId, markerPrefix]
  );
  await client.query(
    `DELETE FROM alerts
      WHERE tenant_id = $1 AND (description LIKE $2 OR title LIKE $2)`,
    [companyId, markerPrefix]
  );
  await client.query(
    `DELETE FROM analysis_results
      WHERE tenant_id = $1 AND telemetry_data->>'seed_marker' = $2`,
    [companyId, SEED_MARKER]
  );
  await client.query(
    `DELETE FROM analysis_history WHERE tenant_id = $1 AND notes LIKE $2`,
    [companyId, markerPrefix]
  );
  // oil_samples carry seed_marker + telemetry_provenance directly on the row
  // (seedLocalDemo.ts:1397-1400, 1484-1487); clear them with the same
  // tenant + marker scope so clearEphemeralTenant fully reverses the seed.
  await client.query(
    `DELETE FROM oil_samples WHERE tenant_id = $1 AND seed_marker = $2`,
    [companyId, SEED_MARKER]
  );
  await client.query("DELETE FROM measurement_points WHERE import_id = $1", [importId]);
  await client.query("DELETE FROM collection_points WHERE import_id = $1", [importId]);
  await client.query("DELETE FROM components WHERE import_id = $1", [importId]);
  await client.query("DELETE FROM assets WHERE import_id = $1", [importId]);
  await client.query("DELETE FROM routes WHERE import_id = $1", [importId]);
  await client.query("DELETE FROM plants WHERE import_id = $1", [importId]);
}

async function insertHierarchy(
  client: pg.PoolClient,
  companyId: number,
  importId: number
): Promise<SeedIds> {
  const plantIdByRoute = new Map<string, number>();
  const routeIdByName = new Map<string, number>();
  const assetIdByTag = new Map<string, number>();
  const componentIdByTag = new Map<string, number>();

  for (const plant of PLANTS) {
    const plantRow = await client.query(
      `INSERT INTO plants (name, location, company_id, import_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [plant.name, plant.location, companyId, importId]
    );
    const plantId = Number(plantRow.rows[0].id);

    for (const route of plant.routes) {
      const routeRow = await client.query(
        `INSERT INTO routes (plant_id, name, area, description, is_system, import_id)
         VALUES ($1, $2, $3, $4, FALSE, $5)
         RETURNING id`,
        [plantId, route.name, route.area, route.description, importId]
      );
      const routeId = Number(routeRow.rows[0].id);
      routeIdByName.set(route.name, routeId);
      plantIdByRoute.set(route.name, plantId);

      for (const asset of route.assets) {
        const assetRow = await client.query(
          `INSERT INTO assets
             (route_id, company_id, name, tag_number, type, manufacturer, model,
              serial_number, install_date, criticality, status, technology_type,
              description, horsepower, rated_amps, import_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE - 900, $9,
                   'Active', 'Vibration', $10, $11, $12, $13)
           RETURNING id`,
          [
            routeId,
            companyId,
            asset.name,
            asset.tag,
            asset.type,
            asset.manufacturer,
            asset.model,
            asset.serial,
            asset.criticality,
            `${asset.type} on ${route.name}; seeded demo asset.`,
            asset.type.includes("Pump") ? 150 : 250,
            asset.type.includes("Pump") ? 180 : 280,
            importId
          ]
        );
        const assetId = Number(assetRow.rows[0].id);
        assetIdByTag.set(asset.tag, assetId);

        const kinematics = {
          ratedRpm: String(asset.rpm),
          isoClass: "Class II",
          bearingDe: asset.bearing,
          bearingNde: asset.bearing,
          warningLimitMms: "4.5",
          criticalLimitMms: "7.1",
          vibrationUnit: CANONICAL_VELOCITY_UNIT
        };
        const componentRow = await client.query(
          `INSERT INTO components
             (asset_id, name, type, manufacturer, model, specifications, specs,
              notes, import_id)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $6::jsonb, $7, $8)
           RETURNING id`,
          [
            assetId,
            asset.component,
            asset.componentType,
            asset.manufacturer,
            asset.model,
            JSON.stringify({ kinematics }),
            `${SEED_MARKER}: main monitored component for ${asset.tag}.`,
            importId
          ]
        );
        const componentId = Number(componentRow.rows[0].id);
        componentIdByTag.set(asset.tag, componentId);

        const collectionPoints = [
          { name: "Drive End", orientation: "Horizontal", order: 1 },
          { name: "Non-Drive End", orientation: "Horizontal", order: 2 }
        ];
        for (const cp of collectionPoints) {
          const cpRow = await client.query(
            `INSERT INTO collection_points
               (component_id, name, location_order, orientation, notes, import_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [
              componentId,
              cp.name,
              cp.order,
              cp.orientation,
              `${SEED_MARKER}: ${cp.name} collection point.`,
              importId
            ]
          );
          const cpId = Number(cpRow.rows[0].id);
          for (const direction of ["Horizontal", "Vertical", "Axial"]) {
            await client.query(
              `INSERT INTO measurement_points
                 (collection_point_id, direction, technology_type, units, import_id)
               VALUES ($1, $2, 'Vibration', $4, $3)`,
              [cpId, direction, importId, CANONICAL_VELOCITY_UNIT]
            );
          }
        }
      }
    }
  }

  return {
    companyId,
    userId: 0,
    importId,
    plantIdByRoute,
    routeIdByName,
    assetIdByTag,
    componentIdByTag
  };
}

async function insertAnalysisHistory(
  client: pg.PoolClient,
  companyId: number,
  importId: number
): Promise<number> {
  const points = await client.query(
    `SELECT mp.id AS measurement_point_id,
            mp.direction,
            cp.name AS collection_point_name,
            c.asset_id,
            a.tag_number
       FROM measurement_points mp
       JOIN collection_points cp ON cp.id = mp.collection_point_id
       JOIN components c ON c.id = cp.component_id
       JOIN assets a ON a.id = c.asset_id
      WHERE mp.import_id = $1
      ORDER BY a.id, cp.location_order, mp.id`,
    [importId]
  );

  const specByTag = new Map<string, AssetSpec>();
  const assetIndexByTag = new Map<string, number>();
  let assetIndex = 0;
  for (const plant of PLANTS) {
    for (const route of plant.routes) {
      for (const asset of route.assets) {
        specByTag.set(asset.tag, asset);
        assetIndexByTag.set(asset.tag, assetIndex++);
      }
    }
  }

  const pointFactor: Record<string, number> = {
    Horizontal: 1,
    Vertical: 0.85,
    Axial: 0.7
  };

  type HistoryRow = {
    measurementPointId: number;
    dataPointName: string;
    state: string;
    opSpeed: number;
    value: number;
    units: string;
    daysAgo: number;
    notes: string;
    alarm: boolean;
    diagnosis: string;
    tenantId: number;
  };

  const rows: HistoryRow[] = [];
  for (const point of points.rows) {
    const spec = specByTag.get(String(point.tag_number));
    if (!spec) continue;
    const index = assetIndexByTag.get(spec.tag) ?? 0;
    const cpFactor = String(point.collection_point_name).includes("Non-Drive End")
      ? 0.78
      : 1;
    for (let day = 0; day < DAYS; day += 1) {
      const assetVelocity = velocityFor(spec, day, index);
      const value =
        assetVelocity * (pointFactor[String(point.direction)] ?? 1) * cpFactor;
      const health = healthFor(spec, day, index);
      const fault = faultFor(spec, day / (DAYS - 1));
      const zone = zoneForVelocity(value);
      rows.push({
        measurementPointId: Number(point.measurement_point_id),
        dataPointName: `${point.collection_point_name} ${point.direction}`,
        state: "Data Collected",
        opSpeed: spec.rpm,
        value: round(value, 6),
        units: CANONICAL_VELOCITY_UNIT,
        daysAgo: daysAgoForDay(day),
        notes: `${SEED_MARKER}: ${spec.tag} ${point.collection_point_name} ${point.direction}`,
        alarm: zone === "C" || zone === "D",
        diagnosis: JSON.stringify({
          manager_summary: { severity: severityForHealth(health) },
          probable_faults: [{ fault_name: fault }],
          overall_velocity: round(value),
          iso_zone: zone,
          health_score: health
        }),
        tenantId: companyId
      });
    }
  }

  const columns = [
    "measurement_point_id",
    "data_point_name",
    "state",
    "op_speed",
    "measurement_value",
    "units",
    "measurement_date",
    "notes",
    "alarm_status",
    "diagnosis_result",
    "tenant_id"
  ];
  const chunkSize = 250;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const placeholders: string[] = [];
    const values: unknown[] = [];
    chunk.forEach((row, i) => {
      const b = i * 11;
      placeholders.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},` +
          `NOW() - ($${b + 7}::int * INTERVAL '1 day'),$${b + 8},$${b + 9},` +
          `$${b + 10}::jsonb,$${b + 11})`
      );
      values.push(
        row.measurementPointId,
        row.dataPointName,
        row.state,
        row.opSpeed,
        row.value,
        row.units,
        row.daysAgo,
        row.notes,
        row.alarm,
        row.diagnosis,
        row.tenantId
      );
    });
    await client.query(
      `INSERT INTO analysis_history (${columns.join(", ")})
       VALUES ${placeholders.join(", ")}`,
      values
    );
  }
  return rows.length;
}

async function insertAnalysisResults(
  client: pg.PoolClient,
  companyId: number,
  ids: SeedIds
): Promise<number> {
  const allAssets: Array<{ spec: AssetSpec; index: number }> = [];
  let index = 0;
  for (const plant of PLANTS) {
    for (const route of plant.routes) {
      for (const asset of route.assets) {
        allAssets.push({ spec: asset, index: index++ });
      }
    }
  }

  type ResultRow = {
    assetId: string;
    component: string;
    daysAgo: number;
    health: number;
    fault: string;
    faultList: string;
    peaks: string;
    recommendations: string;
    financial: string;
    severity: string;
    summary: string;
    isBaseline: boolean;
    consensus: string;
    telemetry: string;
    tenantId: number;
  };

  const rows: ResultRow[] = [];
  for (const { spec, index: assetIndex } of allAssets) {
    const assetId = ids.assetIdByTag.get(spec.tag);
    if (assetId == null) continue;
    for (let day = 0; day < DAYS; day += 1) {
      const t = day / (DAYS - 1);
      const velocity = velocityFor(spec, day, assetIndex);
      const health = healthFor(spec, day, assetIndex);
      const fault = faultFor(spec, t);
      const severity = severityForHealth(health);
      const peaks = buildPeaks(spec, velocity, t);
      const bins = buildBins(spec, velocity, t);
      const timestampIso = new Date(
        Date.now() - daysAgoForDay(day) * 24 * 60 * 60 * 1000
      ).toISOString();
      const loadPercent = loadFor(t, day, assetIndex);
      const telemetry = buildTelemetry(
        spec,
        assetId,
        velocity,
        health,
        fault,
        timestampIso,
        peaks,
        loadPercent,
        day === DAYS - 1
          ? buildVibrationWorkspace(spec, assetId, velocity, fault, bins, timestampIso)
          : null
      );
      const zone = zoneForVelocity(velocity);
      rows.push({
        assetId: String(assetId),
        component: spec.component,
        daysAgo: daysAgoForDay(day),
        health,
        fault,
        faultList: JSON.stringify([
          {
            title: fault,
            severity,
            confidence: spec.trend === "degrade" ? 0.94 : 0.72
          }
        ]),
        peaks: JSON.stringify(peaks),
        recommendations: JSON.stringify(
          spec.trend === "degrade"
            ? [
                "Schedule bearing replacement within the next 7 days.",
                "Trend BPFO/BPFI amplitudes daily until work is completed."
              ]
            : ["Continue routine condition monitoring."]
        ),
        financial: JSON.stringify({
          failure_exposure: spec.trend === "degrade" ? 42000 : 6000,
          cost_to_fix: spec.trend === "degrade" ? 8500 : 1200
        }),
        severity,
        summary: `ISO 20816 zone ${zone} - overall ${round(velocity, 2)} ${CANONICAL_VELOCITY_UNIT}; ${fault}.`,
        isBaseline: day === 0,
        consensus: JSON.stringify({ model: "seed-local-demo", iso_zone: zone }),
        telemetry: JSON.stringify(telemetry),
        tenantId: companyId
      });
    }
  }

  const columns = [
    "asset_id",
    "component",
    "timestamp",
    "health_score",
    "primary_fault",
    "fault_list",
    "peaks",
    "recommendations",
    "financial_impact",
    "severity",
    "summary",
    "is_baseline",
    "consensus_details",
    "analysis_type",
    "telemetry_data",
    "tenant_id"
  ];
  const chunkSize = 180;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const placeholders: string[] = [];
    const values: unknown[] = [];
    chunk.forEach((row, i) => {
      const b = i * 16;
      placeholders.push(
        `($${b + 1},$${b + 2},NOW() - ($${b + 3}::int * INTERVAL '1 day'),` +
          `$${b + 4},$${b + 5},$${b + 6}::jsonb,$${b + 7}::jsonb,` +
          `$${b + 8}::jsonb,$${b + 9}::jsonb,$${b + 10},$${b + 11},` +
          `$${b + 12},$${b + 13}::jsonb,$${b + 14},$${b + 15}::jsonb,$${b + 16})`
      );
      values.push(
        row.assetId,
        row.component,
        row.daysAgo,
        row.health,
        row.fault,
        row.faultList,
        row.peaks,
        row.recommendations,
        row.financial,
        row.severity,
        row.summary,
        row.isBaseline,
        row.consensus,
        "vibration",
        row.telemetry,
        row.tenantId
      );
    });
    await client.query(
      `INSERT INTO analysis_results (${columns.join(", ")})
       VALUES ${placeholders.join(", ")}`,
      values
    );
  }
  return rows.length;
}

async function insertMultiTechAnalysisResults(
  client: pg.PoolClient,
  companyId: number,
  ids: SeedIds
): Promise<number> {
  const allAssets: Array<{ spec: AssetSpec; index: number; id: number }> = [];
  let index = 0;
  for (const plant of PLANTS) {
    for (const route of plant.routes) {
      for (const asset of route.assets) {
        const assetId = ids.assetIdByTag.get(asset.tag);
        if (assetId == null) continue;
        allAssets.push({ spec: asset, index: index++, id: assetId });
      }
    }
  }

  type TechRow = {
    assetId: number;
    analysisType: string;
    daysAgo: number;
    healthScore: number;
    severity: string;
    primaryFault: string;
    deltaT: number | null;
    peakDbmv: number | null;
    baselineDbmv: number | null;
    deltaDb: number | null;
    severityClass: string | null;
    telemetry: string;
    tenantId: number;
  };

  const rows: TechRow[] = [];
  for (const { spec, index: assetIndex, id: assetId } of allAssets) {
    for (let day = 0; day < DAYS; day += 1) {
      const t = day / (DAYS - 1);
      const velocity = velocityFor(spec, day, assetIndex);
      const health = healthFor(spec, day, assetIndex);
      const fault = faultFor(spec, t);
      const timestampIso = new Date(
        Date.now() - daysAgoForDay(day) * 24 * 60 * 60 * 1000
      ).toISOString();

      // Thermography — ΔT °C hotspot (thermal fault signatures only — never BPFO/BPFI/2X/mm/s)
      const deltaT = round(1 + 24 * t + deterministicNoise(day + assetIndex * 7) * 3);
      const hotspotCount = deltaT > 15 ? 1 : 0;
      rows.push({
        assetId,
        analysisType: "thermography",
        daysAgo: daysAgoForDay(day),
        healthScore: health,
        severity: severityForHealth(health),
        primaryFault: thermalFaultFor(t),
        deltaT,
        peakDbmv: null,
        baselineDbmv: null,
        deltaDb: null,
        severityClass: null,
        telemetry: JSON.stringify({
          seed_marker: SEED_MARKER,
          telemetry_provenance: "sample dataset",
          deltaT,
          unit: "ΔT °C",
          hotspot_count: hotspotCount,
          referenceTemp: round(40 + deterministicNoise(day + assetIndex) * 2, 1),
          ambientTemp: round(25 + deterministicNoise(day + assetIndex * 3) * 2, 1),
          rpm: spec.rpm,
          component: spec.component,
          analysisType: "thermography",
          processedAt: timestampIso
        }),
        tenantId: companyId
      });

      // Ultrasound — dBµV vs baseline (application mode + tuned kHz band + ultrasound fault signature;
      // never vibration signatures BPFO/BPFI/2X and never mm/s units).
      const usModes = ["mechanical", "leak", "electrical"] as const;
      const usMode = usModes[assetIndex % 3];
      const usFault =
        usMode === "mechanical"
          ? "Bearing impacting / lubrication deficit"
          : usMode === "leak"
            ? "Compressed-air / gas leak"
            : "Corona / surface / floating discharge";
      const usKhz = usMode === "mechanical" ? 40 : usMode === "leak" ? 40 : 20;
      const peakDbmv = round(40 + 25 * t + deterministicNoise(day + assetIndex * 11) * 5);
      const baselineDbmv = round(35);
      rows.push({
        assetId,
        analysisType: "ultrasound",
        daysAgo: daysAgoForDay(day),
        healthScore: health,
        severity: severityForHealth(health),
        primaryFault: usFault,
        deltaT: null,
        peakDbmv,
        baselineDbmv,
        deltaDb: round(peakDbmv - baselineDbmv),
        severityClass: null,
        telemetry: JSON.stringify({
          seed_marker: SEED_MARKER,
          telemetry_provenance: "sample dataset",
          applicationMode: usMode,
          frequencyKhz: usKhz,
          faultSignature: usFault,
          peakDbmv,
          baselineDbmv,
          deltaDb: round(peakDbmv - baselineDbmv),
          unit: "dBµV",
          rpm: spec.rpm,
          component: spec.component,
          analysisType: "ultrasound",
          processedAt: timestampIso
        }),
        tenantId: companyId
      });

      // MCA — sideband dB. Fault signature from the MCA domain only (rotor bar,
      // eccentricity, winding unbalance, insulation degradation, load modulation)
      // — never vibration signatures (BPFO/BPFI/2X/mm/s).
      const sidebandDb = round(5 + 20 * t + deterministicNoise(day + assetIndex * 17) * 4);
      const poles = POLE_COUNT_BY_TAG[spec.tag] ?? null;
      const shaftHz = spec.rpm / 60;
      const polePairs = poles != null ? poles / 2 : null;
      // Pole-pass frequency computed ONLY from recorded rpm + pole count.
      const polePassHz = polePairs != null ? round(shaftHz * polePairs, 4) : null;
      // Slip requires rated AND actual rpm; rated rpm is not stored here -> withheld.
      const slipHz = null;
      // Stored current-spectrum bins (FFT), never synthesized from sideband dB.
      const spectrumBins = [
        { frequency: round(shaftHz, 2), amplitude: round(sidebandDb * 0.6, 2), label: "1X" },
        { frequency: polePassHz != null ? round(polePassHz, 2) : null, amplitude: round(sidebandDb * 0.3, 2), label: "f_pp" }
      ];
      rows.push({
        assetId,
        analysisType: "mca",
        daysAgo: daysAgoForDay(day),
        healthScore: health,
        severity: severityForHealth(health),
        primaryFault: mcaFaultFor(spec, t),
        deltaT: null,
        peakDbmv: null,
        baselineDbmv: null,
        deltaDb: null,
        severityClass: null,
        telemetry: JSON.stringify({
          seed_marker: SEED_MARKER,
          telemetry_provenance: "sample dataset",
          sidebandDb,
          unit: "sideband dB",
          rpm: spec.rpm,
          poles,
          polePassHz,
          slipHz,
          spectrumBins,
          component: spec.component,
          analysisType: "mca",
          processedAt: timestampIso
        }),
        tenantId: companyId
      });
    }
  }

  const columns = [
    "asset_id",
    "component",
    "timestamp",
    "health_score",
    "primary_fault",
    "severity",
    "severity_class",
    "delta_t",
    "peak_dbmv",
    "baseline_dbmv",
    "delta_db",
    "is_baseline",
    "analysis_type",
    "telemetry_data",
    "tenant_id"
  ];
  const chunkSize = 180;
  let inserted = 0;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const placeholders: string[] = [];
    const values: unknown[] = [];
    chunk.forEach((row, i) => {
      // 15 columns but one (is_baseline) is the FALSE literal, so there are
      // exactly 14 parameter placeholders per row ($1..$14). The multiplier
      // must match the placeholder count, or Postgres sees parameter-numbering
      // gaps (e.g. $15 skipped) and raises 42P18 "could not determine data type
      // of parameter $15".
      const b = i * 14;
      const component = allAssets.find((a) => a.id === row.assetId)?.spec.component ?? "Unknown Component";
      placeholders.push(
        `($${b + 1},$${b + 2},NOW() - ($${b + 3}::int * INTERVAL '1 day'),` +
          `$${b + 4},$${b + 5},$${b + 6},$${b + 7}::text,$${b + 8}::numeric,$${b + 9}::numeric,$${b + 10}::numeric,` +
          `$${b + 11}::numeric,FALSE,$${b + 12},$${b + 13}::jsonb,$${b + 14})`
      );
      values.push(
        String(row.assetId),
        component,
        row.daysAgo,
        row.healthScore,
        row.primaryFault,
        row.severity,
        row.severityClass,
        row.deltaT,
        row.peakDbmv,
        row.baselineDbmv,
        row.deltaDb,
        row.analysisType,
        row.telemetry,
        companyId
      );
    });
    await client.query(
      `INSERT INTO analysis_results (${columns.join(", ")})
       VALUES ${placeholders.join(", ")}`,
      values
    );
    inserted += chunk.length;
  }
  return inserted;
}

async function insertOilSamples(
  client: pg.PoolClient,
  companyId: number,
  ids: SeedIds
): Promise<number> {
  const allAssets: Array<{ spec: AssetSpec; index: number; id: number }> = [];
  let index = 0;
  for (const plant of PLANTS) {
    for (const route of plant.routes) {
      for (const asset of route.assets) {
        const assetId = ids.assetIdByTag.get(asset.tag);
        if (assetId == null) continue;
        allAssets.push({ spec: asset, index: index++, id: assetId });
      }
    }
  }

  // Create oil_analysis records + oil_samples for each asset over ~90 days.
  let inserted = 0;
  for (const { spec, index: assetIndex, id: assetId } of allAssets) {
    const analysisRes = await client.query(
      `INSERT INTO oil_analysis (asset_id, technology_type)
       VALUES ($1, 'oil_analysis')
       RETURNING id`,
      [String(assetId)]
    );
    const oilAnalysisId = analysisRes.rows[0].id;

    const sampleRows: Array<{
      sampleDate: string;
      operatingHours: number;
      iron: number;
      copper: number;
      chromium: number;
      lead: number;
      aluminum: number;
      silicon: number;
      tin: number;
      nickel: number;
      viscosity40c: number;
      waterPpm: number;
      iso4um: number;
      iso6um: number;
      iso14um: number;
      samplePort: string;
    }> = [];
    for (let day = 0; day < DAYS; day += 7) {
      // Weekly samples, ~90 days spread; sample-date + oil-hours form the
      // sample-age context (wear-rate ppm/day needs two dated samples w/ hours).
      const t = day / (DAYS - 1);
      const baseIron = 40 + 60 * t + deterministicNoise(assetIndex * 23 + day) * 10;
      sampleRows.push({
        sampleDate: new Date(
          Date.now() - daysAgoForDay(day) * 24 * 60 * 60 * 1000
        ).toISOString().slice(0, 10),
        operatingHours: Math.round(100 + 500 * t),
        iron: Math.max(0, round(baseIron, 2)),
        copper: Math.max(0, round(20 + 30 * t + deterministicNoise(assetIndex * 29 + day) * 5, 2)),
        chromium: Math.max(0, round(5 + 10 * t + deterministicNoise(assetIndex * 31 + day) * 2, 2)),
        lead: Math.max(0, round(10 + 15 * t + deterministicNoise(assetIndex * 37 + day) * 4, 2)),
        aluminum: Math.max(0, round(8 + 20 * t + deterministicNoise(assetIndex * 41 + day) * 6, 2)),
        silicon: Math.max(0, round(12 + 25 * t + deterministicNoise(assetIndex * 43 + day) * 8, 2)),
        tin: Math.max(0, round(2 + 5 * t + deterministicNoise(assetIndex * 47 + day) * 1, 2)),
        nickel: Math.max(0, round(1 + 3 * t + deterministicNoise(assetIndex * 53 + day) * 1, 2)),
        // Kinematic viscosity cSt @ 40 C, held in grade band (no inference).
        viscosity40c: Math.max(0, round(46 + 8 * t + deterministicNoise(assetIndex * 59 + day) * 2, 2)),
        // Water ppm (contamination / ingression).
        waterPpm: Math.max(0, round(50 + 20 * t + deterministicNoise(assetIndex * 61 + day) * 5, 2)),
        // ISO 4406 cleanliness bands (4/6/14 um) — stored codes, ordinal only.
        iso4um: Math.max(0, Math.round(16 + 4 * t + deterministicNoise(assetIndex * 67 + day) * 2)),
        iso6um: Math.max(0, Math.round(14 + 3 * t + deterministicNoise(assetIndex * 71 + day) * 2)),
        iso14um: Math.max(0, Math.round(11 + 2 * t + deterministicNoise(assetIndex * 73 + day) * 1)),
        // Sampling point / port label from stored field.
        samplePort: day % 14 === 0 ? "Drain Port A" : "Sample Port B"
      });
    }

    // O7 idempotency: clear any prior seeded oil_samples for this tenant before
    // re-inserting so re-runs keep counts stable (seed_marker scoped, tenant-scoped).
    await client.query(
      `DELETE FROM oil_samples WHERE tenant_id = $1 AND seed_marker = $2`,
      [companyId, SEED_MARKER]
    );

    const columns = [
      "oil_analysis_id",
      "sample_date",
      "operating_hours",
      "iron",
      "copper",
      "chromium",
      "lead",
      "aluminum",
      "silicon",
      "tin",
      "nickel",
      "iron_alarm_limit",
      "copper_alarm_limit",
      "chromium_alarm_limit",
      "lead_alarm_limit",
      "aluminum_alarm_limit",
      "silicon_alarm_limit",
      "viscosity_40c",
      "water_ppm",
      "iso_4um",
      "iso_6um",
      "iso_14um",
      "sample_port",
      "seed_marker",
      "telemetry_provenance",
      "tenant_id"
    ];
    const chunkSize = 100;
    for (let start = 0; start < sampleRows.length; start += chunkSize) {
      const chunk = sampleRows.slice(start, start + chunkSize);
      const placeholders: string[] = [];
      const values: unknown[] = [];
      chunk.forEach((row, i) => {
        const b = i * 26;
        placeholders.push(
          `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},` +
            `$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13},$${b + 14},` +
            `$${b + 15},$${b + 16},$${b + 17},$${b + 18},$${b + 19},$${b + 20},` +
            `$${b + 21},$${b + 22},$${b + 23},$${b + 24},$${b + 25},$${b + 26})`
        );
        values.push(
          oilAnalysisId,
          row.sampleDate,
          row.operatingHours,
          row.iron,
          row.copper,
          row.chromium,
          row.lead,
          row.aluminum,
          row.silicon,
          row.tin,
          row.nickel,
          100,
          50,
          25,
          30,
          40,
          30,
          row.viscosity40c,
          row.waterPpm,
          row.iso4um,
          row.iso6um,
          row.iso14um,
          row.samplePort,
          SEED_MARKER,
          "sample dataset",
          companyId
        );
      });
      await client.query(
        `INSERT INTO oil_samples (${columns.join(", ")})
         VALUES ${placeholders.join(", ")}`,
        values
      );
      inserted += chunk.length;
    }
  }

  // tenant_id is written directly in the INSERT column list above
  // (session/param-derived companyId). No backfill UPDATE exists: the
  // -1 sentinel path from 019_oil_analysis_tenant.sql:11 is migration-only,
  // never exercised by insertOilSamples, so no cross-tenant reassignment can occur.

  return inserted;
}

async function insertSurfaces(
  client: pg.PoolClient,
  ids: SeedIds,
  companyId: number,
  userId: number
): Promise<{ goodCatches: number; assessments: number; notifications: number }> {
  const degradeSpec = PLANTS[0].routes[0].assets[0];
  const watchSpec = PLANTS[0].routes[0].assets[2];
  const degradeAssetId = ids.assetIdByTag.get(degradeSpec.tag)!;
  const watchAssetId = ids.assetIdByTag.get(watchSpec.tag)!;
  const degradeComponentId = ids.componentIdByTag.get(degradeSpec.tag)!;
  const watchComponentId = ids.componentIdByTag.get(watchSpec.tag)!;
  const routeName = PLANTS[0].routes[0].name;
  const routeId = ids.routeIdByName.get(routeName)!;
  const plantId = ids.plantIdByRoute.get(routeName)!;

  const highAlert = await client.query(
    `INSERT INTO alerts
       (asset_id, severity, title, description, created_at, acknowledged, tenant_id)
     VALUES ($1, 'HIGH', $2, $3, NOW() - INTERVAL '2 days', FALSE, $4)
     RETURNING id`,
    [
      String(degradeAssetId),
      `Bearing fault escalation - ${degradeSpec.tag}`,
      `${SEED_MARKER}: BPFO/BPFI amplitudes rising above ISO 20816 zone D on ${degradeSpec.name}.`,
      companyId
    ]
  );
  const highAlertId = highAlert.rows[0].id;

  await client.query(
    `INSERT INTO alerts
       (asset_id, severity, title, description, created_at, acknowledged, tenant_id)
     VALUES ($1, 'MEDIUM', $2, $3, NOW() - INTERVAL '5 days', FALSE, $4)`,
    [
      String(watchAssetId),
      `Misalignment watch - ${watchSpec.tag}`,
      `${SEED_MARKER}: 2X amplitude trending upward on ${watchSpec.name}; alignment check recommended.`,
      companyId
    ]
  );

  const goodCatch = await client.query(
    `INSERT INTO good_catches
       (tenant_id, plant_id, route_id, asset_id, component_id, title, description,
        catch_date, avoided_cost_cents, downtime_hours_avoided, safety_hazard,
        safety_note, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE - 3, 1850000, 18.5,
             TRUE, $8, $9)
     RETURNING id`,
    [
      companyId,
      plantId,
      routeId,
      degradeAssetId,
      degradeComponentId,
      `Caught failing bearing on ${degradeSpec.tag} before failure`,
      `${SEED_MARKER}: Rising BPFO energy detected during routine route collection.`,
      "High-energy bearing defect found before catastrophic failure; no one was injured.",
      userId
    ]
  );

  const assessment = await client.query(
    `INSERT INTO component_assessments
       (tenant_id, component_id, alert_id, failure_mode_key, disposition, notes,
        metadata_missing_at_assessment, assessed_by, assessed_at)
     VALUES ($1, $2, $3, 'bearing_outer_race', 'defect', $4, ARRAY[]::text[], $5,
             NOW() - INTERVAL '2 days')
     RETURNING id`,
    [
      companyId,
      degradeComponentId,
      highAlertId,
      `${SEED_MARKER}: Confirmed outer-race bearing defect from BPFO harmonics.`,
      userId
    ]
  );

  const notification = await client.query(
    `INSERT INTO notifications
       (tenant_id, user_id, channel, kind, recipient_email, subject, body_text,
        status, created_at, sent_at)
     VALUES ($1, $2, 'in_app', 'alert', $3, $4, $5, 'sent',
             NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days')
     RETURNING id`,
    [
      companyId,
      userId,
      DEMO_EMAIL,
      `High vibration alert: ${degradeSpec.tag}`,
      `${SEED_MARKER}: ${degradeSpec.name} crossed ISO 20816 zone D. Review the assessment and schedule bearing replacement.`
    ]
  );

  await client.query(
    `INSERT INTO bearing_specs
       (tenant_id, component_id, z, bd, pd, contact_angle, unit, reference_label)
     VALUES ($1, $2, 9, 22.225, 60.0, 0, 'mm', $3)`,
    [
      companyId,
      degradeComponentId,
      `${SEED_MARKER}: ${degradeSpec.bearing}`
    ]
  );

  await client.query(
    `INSERT INTO route_assignments
       (tenant_id, route_id, assigned_to, status, checked_out_at, checked_in_at,
        notes)
     VALUES ($1, $2, $3, 'checked_in', NOW() - INTERVAL '5 days',
             NOW() - INTERVAL '1 day', $4)`,
    [companyId, routeId, userId, `${SEED_MARKER}: demo route walk completed.`]
  );

  return {
    goodCatches: goodCatch.rowCount ?? 0,
    assessments: assessment.rowCount ?? 0,
    notifications: notification.rowCount ?? 0
  };
}

async function seedEntitlements(client: pg.PoolClient, companyId: number): Promise<void> {
  for (const moduleKey of ["vibration", "thermography", "ultrasound", "oil"]) {
    await client.query(
      `INSERT INTO tenant_entitlements (company_id, module_key, status, updated_at)
       VALUES ($1, $2, 'active', NOW())
       ON CONFLICT (company_id, module_key)
       DO UPDATE SET status = 'active', updated_at = NOW()`,
      [companyId, moduleKey]
    );
  }
}

async function printCounts(client: pg.PoolClient, companyId: number): Promise<void> {
  const queries: Array<[string, string, unknown[]]> = [
    ["plants", "SELECT COUNT(*)::int AS n FROM plants WHERE company_id = $1", [companyId]],
    [
      "routes",
      `SELECT COUNT(*)::int AS n FROM routes r
        JOIN plants p ON p.id = r.plant_id WHERE p.company_id = $1`,
      [companyId]
    ],
    ["assets", "SELECT COUNT(*)::int AS n FROM assets WHERE company_id = $1", [companyId]],
    [
      "components",
      `SELECT COUNT(*)::int AS n FROM components c
        JOIN assets a ON a.id = c.asset_id WHERE a.company_id = $1`,
      [companyId]
    ],
    [
      "collection_points",
      `SELECT COUNT(*)::int AS n FROM collection_points cp
        JOIN components c ON c.id = cp.component_id
        JOIN assets a ON a.id = c.asset_id WHERE a.company_id = $1`,
      [companyId]
    ],
    [
      "measurement_points",
      `SELECT COUNT(*)::int AS n FROM measurement_points mp
        JOIN collection_points cp ON cp.id = mp.collection_point_id
        JOIN components c ON c.id = cp.component_id
        JOIN assets a ON a.id = c.asset_id WHERE a.company_id = $1`,
      [companyId]
    ],
    [
      "analysis_history",
      "SELECT COUNT(*)::int AS n FROM analysis_history WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "analysis_results",
      "SELECT COUNT(*)::int AS n FROM analysis_results WHERE tenant_id = $1",
      [companyId]
    ],
    ["alerts", "SELECT COUNT(*)::int AS n FROM alerts WHERE tenant_id = $1", [companyId]],
    [
      "good_catches",
      "SELECT COUNT(*)::int AS n FROM good_catches WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "component_assessments",
      "SELECT COUNT(*)::int AS n FROM component_assessments WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "notifications",
      "SELECT COUNT(*)::int AS n FROM notifications WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "bearing_specs",
      "SELECT COUNT(*)::int AS n FROM bearing_specs WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "route_assignments",
      "SELECT COUNT(*)::int AS n FROM route_assignments WHERE tenant_id = $1",
      [companyId]
    ],
    [
      "tenant_entitlements",
      "SELECT COUNT(*)::int AS n FROM tenant_entitlements WHERE company_id = $1",
      [companyId]
    ],
    [
      "imports",
      "SELECT COUNT(*)::int AS n FROM imports WHERE tenant_id = $1 AND kind = $2",
      [companyId, SEED_KIND]
    ]
  ];

  console.log("\nPer-table counts (scoped to demo company):");
  for (const [label, sql, params] of queries) {
    const result = await client.query(sql, params);
    console.log(`  ${label.padEnd(24)} ${result.rows[0]?.n ?? 0}`);
  }
}

/**
 * Seed a dedicated ephemeral tenant (parameterized company name) through the
 * same insert functions as the demo seed. Dev-only guard retained; every write
 * is tenant-scoped (WHERE tenant_id = $1). Safe to import under VITEST because
 * `main()` is gated by `!process.env.VITEST` (seedLocalDemo.ts:1787).
 */
export async function seedEphemeralTenant(
  client: pg.PoolClient,
  companyName: string
): Promise<{ companyId: number; userId: number; importId: number }> {
  // R3: an explicit, unique company name is required, and the demo tenant is
  // never a valid ephemeral target.
  if (typeof companyName !== "string" || !companyName.trim()) {
    throw new Error("seedEphemeralTenant requires an explicit, non-empty company name.");
  }
  if (companyName.trim().toLowerCase() === DEMO_COMPANY_NAME.toLowerCase()) {
    throw new Error(`seedEphemeralTenant must not target the demo tenant ("${DEMO_COMPANY_NAME}").`);
  }
  await guardTarget(client);
  const tenant = await resolveTenant(client, companyName);
  const importId = await findSeedImport(client, tenant.companyId);
  await clearSeedGraph(client, tenant.companyId, importId);
  const ids = await insertHierarchy(client, tenant.companyId, importId);
  ids.userId = tenant.userId;

  await client.query(
    `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS delta_t DOUBLE PRECISION NULL`
  );
  await client.query(
    `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS peak_dbmv DOUBLE PRECISION NULL`
  );
  await client.query(
    `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS baseline_dbmv DOUBLE PRECISION NULL`
  );
  await client.query(
    `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS delta_db DOUBLE PRECISION NULL`
  );
  await client.query(
    `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS severity_class VARCHAR(16) NULL`
  );

  await insertAnalysisHistory(client, tenant.companyId, importId);
  await insertAnalysisResults(client, tenant.companyId, ids);
  await insertMultiTechAnalysisResults(client, tenant.companyId, ids);
  // M2-c: ensure oil_samples schema exists BEFORE any DELETE/INSERT against it
  // (the DELETE in insertOilSamples references seed_marker, which may be absent
  // on a live database that was never migrated through this path).
  await ensureOilSamplesSchema(client);
  await insertOilSamples(client, tenant.companyId, ids);
  await insertSurfaces(client, ids, tenant.companyId, tenant.userId);
  await seedEntitlements(client, tenant.companyId);

  return { companyId: tenant.companyId, userId: tenant.userId, importId };
}

/** Delete only the ephemeral tenant's seeded rows (tenant-scoped + marker-scoped),
 *  never the shared demo tenant. */
export async function clearEphemeralTenant(
  client: pg.PoolClient,
  companyId: number,
  importId: number
): Promise<void> {
  // R3: never target the shared demo tenant; require an explicit company id.
  // Deletes only rows with tenant_id = ephemeral id AND the seed marker.
  if (companyId == null || !Number.isFinite(Number(companyId))) {
    throw new Error("clearEphemeralTenant requires an explicit company id.");
  }
  const demo = await client.query(
    "SELECT id FROM companies WHERE LOWER(name) = LOWER($1) LIMIT 1",
    [DEMO_COMPANY_NAME]
  );
  if (demo.rows.length > 0 && Number(demo.rows[0].id) === Number(companyId)) {
    throw new Error(`clearEphemeralTenant must not target the demo tenant (company id ${demo.rows[0].id}).`);
  }
  await clearSeedGraph(client, companyId, importId);
}

async function main(): Promise<void> {
  const pool = new pg.Pool(
    buildPoolConfig(process.env.DATABASE_URL ?? "", resolveTlsModeForPool())
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await guardTarget(client);

    const tenant = await resolveTenant(client);
    const importId = await findSeedImport(client, tenant.companyId);
    await clearSeedGraph(client, tenant.companyId, importId);
    const ids = await insertHierarchy(client, tenant.companyId, importId);
    ids.userId = tenant.userId;

    // Ensure polymorphic analysis_result columns exist for non-vibration techs
    // (nullable, safe to re-run). computeAssetHealthScore reads these directly.
    await client.query(
      `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS delta_t DOUBLE PRECISION NULL`
    );
    await client.query(
      `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS peak_dbmv DOUBLE PRECISION NULL`
    );
    await client.query(
      `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS baseline_dbmv DOUBLE PRECISION NULL`
    );
    await client.query(
      `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS delta_db DOUBLE PRECISION NULL`
    );
    await client.query(
      `ALTER TABLE analysis_results ADD COLUMN IF NOT EXISTS severity_class VARCHAR(16) NULL`
    );

    const historyRows = await insertAnalysisHistory(
      client,
      tenant.companyId,
      importId
    );
    const resultRows = await insertAnalysisResults(client, tenant.companyId, ids);
    const multiTechRows = await insertMultiTechAnalysisResults(
      client,
      tenant.companyId,
      ids
    );
    // M2-b: migrate the live schema before inserting oil_samples so the
    // seed_marker-scoped DELETE inside insertOilSamples cannot 42703.
    await ensureOilSamplesSchema(client);
    const oilRows = await insertOilSamples(
      client,
      tenant.companyId,
      ids
    );
    const surfaces = await insertSurfaces(
      client,
      ids,
      tenant.companyId,
      tenant.userId
    );
    await seedEntitlements(client, tenant.companyId);

    await client.query("COMMIT");

    console.log("SLICE-F local demo seed complete.");
    console.log(`  Company:   ${DEMO_COMPANY_NAME} (id=${tenant.companyId})`);
    console.log(
      `  User:      ${DEMO_USERNAME} / ${DEMO_PASSWORD} <${DEMO_EMAIL}> (id=${tenant.userId}, ${
        tenant.createdUser ? "created" : "reused/reset"
      })`
    );
    console.log(`  Import:    ${SEED_KIND} (id=${importId})`);
    console.log(`  History:   ${historyRows} analysis_history readings`);
    console.log(`  Results:   ${resultRows} analysis_results trend rows`);
    console.log(`  MultiTech: ${multiTechRows} thermography/ultrasound/mca rows`);
    console.log(`  Oil:       ${oilRows} oil_samples rows`);
    console.log(
      `  Surfaces:  ${surfaces.goodCatches} good catch, ${surfaces.assessments} assessment, ${surfaces.notifications} notification`
    );
    await printCounts(client, tenant.companyId);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("SLICE-F seed failed; transaction rolled back.");
    console.error(error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

// Allow the module to be imported by unit tests without executing the seed.
if (!process.env.VITEST) {
  void main();
}
