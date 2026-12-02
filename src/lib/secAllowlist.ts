/**
 * SEC-4 boundary hardening — explicit allowlist for `/api/save-analysis-result`.
 *
 * Derived from the client `SaveAnalysisPayload` type plus the existing
 * `analysis_results` INSERT columns. Unknown client keys are stripped and
 * logged, never persisted. Every allowed value is type-checked before storage:
 * numbers must be finite, strings bounded, objects plain.
 */
import type { SaveAnalysisPayload } from "./analysisPersistence";

const MAX_STRING = 4096;

/** A plain object: non-null, not an array, typeof "object". */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isBoundedString(v: unknown): v is string {
  return typeof v === "string" && v.length <= MAX_STRING;
}

function isPlainArray(v: unknown): v is unknown[] {
  return Array.isArray(v) && v.every((e) => e == null || typeof e !== "object");
}

/**
 * Allowlist of top-level client keys derived from SaveAnalysisPayload plus the
 * INSERT columns. Anything not listed here is stripped and logged.
 */
const ALLOWLIST = new Set([
  "asset_id",
  "component",
  "health_score",
  "primary_fault",
  "fault_list",
  "peaks",
  "spectrum_image_url",
  "recommendations",
  "financial_impact",
  "severity",
  "summary",
  "consensus_details",
  "analysis_type",
  "started_at",
  "create_alerts_for_high",
  "asset_type",
  "phase_a_temp",
  "phase_b_temp",
  "phase_c_temp",
  "measured_amps",
  "rated_amps",
  "de_bearing_temp",
  "ode_bearing_temp",
  "refractory_skin_temp",
  "max_allowable_limit",
  "i2r_normalized_delta_t",
  "telemetry_data",
  "telemetry_provenance",
  "waveform_peak_to_peak",
  "waveform_crest_factor",
  "waveform_impact_count",
  "waveform_symmetry",
  "waveform_modulation",
  "envelope_peak_amplitude",
  "envelope_dominant_frequency",
  "envelope_energy",
]);

/** Coerce a single allowed value to a storage-safe type, or null if invalid. */
export function coerceAllowedValue(
  key: string,
  v: unknown
): string | number | null | boolean | unknown[] | Record<string, unknown> | undefined {
  switch (key) {
    case "health_score":
    case "phase_a_temp":
    case "phase_b_temp":
    case "phase_c_temp":
    case "measured_amps":
    case "rated_amps":
    case "de_bearing_temp":
    case "ode_bearing_temp":
    case "refractory_skin_temp":
    case "max_allowable_limit":
    case "i2r_normalized_delta_t":
    case "waveform_peak_to_peak":
    case "waveform_crest_factor":
    case "waveform_impact_count":
    case "envelope_peak_amplitude":
    case "envelope_dominant_frequency":
    case "envelope_energy":
      return isFiniteNumber(v) ? v : null;
    case "asset_id":
    case "component":
    case "primary_fault":
    case "spectrum_image_url":
    case "severity":
    case "summary":
    case "analysis_type":
    case "asset_type":
    case "waveform_symmetry":
    case "waveform_modulation":
      return isBoundedString(v) ? v : null;
    case "started_at": {
      if (v == null) return null;
      const d = new Date(v as string | number);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    case "create_alerts_for_high":
      return typeof v === "boolean" ? v : null;
    case "fault_list":
    case "peaks":
    case "recommendations":
      return isPlainArray(v) ? v : [];
    case "financial_impact":
    case "consensus_details":
    case "telemetry_data":
      return isPlainObject(v) ? v : {};
    case "telemetry_provenance":
      return v === "manual" || v === "default" || v === "prefilled-run" ? v : null;
    default:
      return undefined;
  }
}

/**
 * Strip unknown keys from a client body, log them, and type-check every
 * allowed value before storage. Returns the allowlisted, coerced payload.
 */
export function allowlistSaveAnalysisBody(
  body: unknown
): { payload: Record<string, unknown>; stripped: string[] } {
  const stripped: string[] = [];
  const out: Record<string, unknown> = {};

  const src = isPlainObject(body) ? body : {};
  for (const [key, value] of Object.entries(src)) {
    if (!ALLOWLIST.has(key)) {
      stripped.push(key);
      continue;
    }
    const coerced = coerceAllowedValue(key, value);
    if (coerced !== undefined) {
      out[key] = coerced;
    }
  }

  if (stripped.length > 0) {
    console.warn("[secAllowlist] stripped unknown save-analysis keys:", stripped);
  }

  return { payload: out, stripped };
}

/** Type-safe helper for callers expecting SaveAnalysisPayload shape. */
export function toSaveAnalysisPayload(
  body: unknown
): Partial<SaveAnalysisPayload> {
  return allowlistSaveAnalysisBody(body).payload as Partial<SaveAnalysisPayload>;
}
