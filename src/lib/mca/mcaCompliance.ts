/**
 * MCA Standards Compliance Scorecard — pure helper (SLICE TA-C1).
 *
 * Derives per-subtest compliance clauses ONLY from stored MCA SSOT fields
 * and the existing voltage guards (mcaGwVoltageGuard / surgeVoltageGuard /
 * groundwall data-quality presence). Never infers a satisfied clause from
 * missing data. Additive: no computation, persistence, extractor, or
 * routing changes.
 */

import { evaluateGroundwallTestVoltage } from "./groundwallCalculator";
import { evaluateSurgeTestVoltage } from "./surgeCalculator";
import { MCA_RIC_VARIATION_SOURCE } from "../maintenance/prescriptiveDictionary";
import type { McaSsotRecord } from "./mcaSsot";

export type McaComplianceStatus =
  | "satisfied"
  | "withheld"
  | "blocked"
  | "no-stored-standard";

export type McaComplianceClause = {
  clause: string;
  standard: string;
  status: McaComplianceStatus;
  evidence: string;
};

/**
 * Build per-subtest compliance clauses for Groundwall / Surge / RIC.
 * Status is derived from stored fields + the existing guards only.
 */
export function buildMcaComplianceScorecard(
  record: McaSsotRecord
): McaComplianceClause[] {
  const clauses: McaComplianceClause[] = [];

  const gw = record.groundwall;
  const sg = record.surge;

  // ── Groundwall (IEEE 43-2013) ──────────────────────────────────────

  const gwGuard = evaluateGroundwallTestVoltage({
    testVoltageV: gw.test_voltage ?? null,
    ratedVoltageV: gw.rated_voltage_v ?? null
  });

  // IEEE 43-2013 test-voltage-within-ceiling (satisfied/blocked via guard)
  if (gwGuard.applicable) {
    clauses.push({
      clause: "Test voltage within DC test-voltage ceiling",
      standard: "IEEE 43-2013",
      status: gwGuard.overVoltage ? "blocked" : "satisfied",
      evidence:
        gwGuard.message ??
        `Test voltage ${gw.test_voltage ?? "—"} V within ceiling ${
          gwGuard.maxDcTestVoltageV ?? "—"
        } V`
    });
  } else {
    clauses.push({
      clause: "Test voltage within DC test-voltage ceiling",
      standard: "IEEE 43-2013",
      status: "withheld",
      evidence:
        gw.rated_voltage_v == null
          ? "nameplate voltage not stored — IEEE 43 ceiling cannot be derived"
          : "test voltage not stored — ceiling cannot be evaluated"
    });
  }

  // IEEE 43-2013 IR 30s / 1m / 10m recorded (satisfied/withheld via presence)
  const ir30 = gw.ir_30s != null;
  const ir1 = gw.ir_1m != null;
  const ir10 = gw.ir_10m != null;
  const irAll = ir30 && ir1 && ir10;
  clauses.push({
    clause: "IR 30s / 1m / 10m recorded",
    standard: "IEEE 43-2013",
    status: irAll ? "satisfied" : "withheld",
    evidence: irAll
      ? `IR 30s ${gw.ir_30s} MΩ · 1m ${gw.ir_1m} MΩ · 10m ${gw.ir_10m} MΩ`
      : `missing: ${
          [!ir30 && "IR 30s", !ir1 && "IR 1m", !ir10 && "IR 10m"]
            .filter(Boolean)
            .join(", ") || "none"
        }`
  });

  // IEEE 43-2013 winding temperature recorded for kT (satisfied/withheld)
  clauses.push({
    clause: "Winding temperature recorded for kT correction",
    standard: "IEEE 43-2013",
    status: gw.winding_temp_c != null ? "satisfied" : "withheld",
    evidence:
      gw.winding_temp_c != null
        ? `winding temperature ${gw.winding_temp_c} °C recorded (kT applied)`
        : "winding temperature not recorded — kT = 1 (IR shown uncorrected)"
  });

  // ── Surge (IEEE 522-2023) ──────────────────────────────────────────

  const surgeGuard = evaluateSurgeTestVoltage({
    testVoltageV: sg.test_voltage_v ?? null,
    ratedVoltageV: gw.rated_voltage_v ?? null
  });

  // IEEE 522-2023 test-voltage-within-form-wound-ceiling (satisfied/blocked)
  if (surgeGuard.applicable) {
    clauses.push({
      clause: "Surge test voltage within form-wound maintenance ceiling",
      standard: "IEEE 522-2023",
      status: surgeGuard.overVoltage ? "blocked" : "satisfied",
      evidence:
        surgeGuard.message ??
        `Surge test voltage ${sg.test_voltage_v ?? "—"} V within ceiling ${
          surgeGuard.maxSurgeTestVoltageV ?? "—"
        } V`
    });
  } else {
    clauses.push({
      clause: "Surge test voltage within form-wound maintenance ceiling",
      standard: "IEEE 522-2023",
      status: "withheld",
      evidence:
        gw.rated_voltage_v == null
          ? "nameplate voltage not stored — IEEE 522 ceiling cannot be derived"
          : "surge test voltage not stored — ceiling cannot be evaluated"
    });
  }

  // IEEE 522 multi-point waveform stored (satisfied/withheld)
  const hasWaveform = sg.waveform.length > 0;
  clauses.push({
    clause: "Multi-point surge waveform stored",
    standard: "IEEE 522-2023",
    status: hasWaveform ? "satisfied" : "withheld",
    evidence: hasWaveform
      ? `${sg.waveform.length} surge samples stored (V12 / V23 / V31)`
      : "no surge waveform stored"
  });

  // ── RIC (no IEEE / NEMA / vendor severity standard stored) ─────────

  clauses.push({
    clause: "Rotor Influence Check severity standard",
    standard: "RIC — no IEEE/NEMA/vendor severity standard stored",
    status: "no-stored-standard",
    evidence: MCA_RIC_VARIATION_SOURCE
  });

  return clauses;
}
