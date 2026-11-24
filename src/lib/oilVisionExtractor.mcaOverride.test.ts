/**
 * SLICE-MCA-1 — deterministic MCA dispatch override tests.
 *
 * Mirrors the existing oil/mca/thermo slice test style. No network: parses
 * are constructed in-memory and passed directly to the finalizers.
 */
import { describe, expect, it } from "vitest";

import {
  finalizeOilFromParses,
  type MasterVisionParse
} from "./oilVisionExtractor";
import { finalizeMcaFromParses, passesMcaGate } from "./mcaVisionExtractor";
import { finalizeVibrationFromParses } from "./vibrationVisionExtractor";
import {
  MCA_BAR_CHART_TRUTH,
  MCA_GROUPED_BAR_VISION_FIXTURE
} from "../test/harness/fixtures/mcaGroupedBarFixture";

const EXTRA_INPUT = {
  imageBase64: "data:image/png;base64,AAAA",
  fileName: "test.png"
};

function makeParse(parsed: Record<string, unknown>): MasterVisionParse {
  return {
    provider: "test",
    providerId: "test",
    model: "test-model",
    parsed
  };
}

function expectSuccess(result: { success: boolean; detail?: string; message?: string }): void {
  expect(result.success).toBe(true);
  if (!result.success) {
    throw new Error(`expected success, got: ${result.detail ?? result.message ?? JSON.stringify(result)}`);
  }
}

/* ------------------------------------------------------------------ */
/* (a) MCA deterministic override: VIBRATION label + MCA markers      */
/* ------------------------------------------------------------------ */

describe("MCA deterministic override — VIBRATION label with MCA markers", () => {
  it("routes to MCA when label is VIBRATION but MCA-exclusive markers are present", () => {
    const parse = makeParse({
      detected_technology: "VIBRATION",
      data: { mca: {} },
      extra: {
        z_ohm: 4.1,
        l_mh: 1.7,
        rotor_deg: 0,
        phase_angle: 85
      },
      raw_table: [
        { header: "Frequency (Hz)", value: 60, unit_as_read: "Hz", operator: null },
        { header: "RPM", value: 1800, unit_as_read: "rpm", operator: null },
        { header: "Impedance Z", value: 4.1, unit_as_read: "Ω", operator: null }
      ]
    });

    const result = finalizeOilFromParses([parse], null, EXTRA_INPUT);
    expectSuccess(result);
    if (!result.success || !result.data) return;
    expect(result.data.detectedTechnology).toBe("MCA");
  });

  it("routes to MCA when label is UNKNOWN but MCA-exclusive markers are present", () => {
    const parse = makeParse({
      detected_technology: "UNKNOWN",
      data: { mca: {} },
      extra: {
        resistance_ab: 1.2,
        resistance_bc: 1.3,
        l_mh: 1.7,
        phase_angle: 85
      },
      raw_table: [
        { header: "Frequency (Hz)", value: 60, unit_as_read: "Hz", operator: null }
      ]
    });

    const result = finalizeOilFromParses([parse], null, EXTRA_INPUT);
    expectSuccess(result);
    if (!result.success || !result.data) return;
    expect(result.data.detectedTechnology).toBe("MCA");
  });

  it("MCA gate PASSES for a real MCA parse carrying hz/rpm sweep columns", () => {
    const parse = makeParse({
      detected_technology: "VIBRATION",
      data: { mca: {} },
      extra: {
        z_ohm: 4.1,
        l_mh: 1.7,
        rotor_deg: 0,
        phase_angle: 85
      },
      raw_table: [
        { header: "Frequency (Hz)", value: 60, unit_as_read: "Hz", operator: null },
        { header: "RPM", value: 1800, unit_as_read: "rpm", operator: null },
        { header: "Impedance Z", value: 4.1, unit_as_read: "Ω", operator: null },
        { header: "Inductance L", value: 1.7, unit_as_read: "mH", operator: null }
      ]
    });

    const gate = passesMcaGate(parse.parsed as Record<string, unknown>);
    console.info("[mca] gate details:", gate.details);
    expect(gate.pass, gate.details).toBe(true);
    expect(gate.positiveCount).toBeGreaterThanOrEqual(2);
  });
});

/* ------------------------------------------------------------------ */
/* (b) True vibration (no MCA markers) still dispatches VIBRATION     */
/* ------------------------------------------------------------------ */

describe("True vibration report — no MCA override", () => {
  it("dispatches VIBRATION when no MCA-exclusive markers are present", () => {
    const parse = makeParse({
      detected_technology: "VIBRATION",
      data: { vibration: {} },
      extra: {},
      raw_table: [
        { header: "Frequency (Hz)", value: 60, unit_as_read: "Hz", operator: null },
        { header: "Amplitude (mm/s)", value: 2.5, unit_as_read: "mm/s", operator: null },
        { header: "Spectrum Peak", value: 120, unit_as_read: "Hz", operator: null }
      ]
    });

    const result = finalizeVibrationFromParses([parse], null, EXTRA_INPUT);
    expectSuccess(result);
    if (!result.success || !result.data) return;
    expect(result.data.detectedTechnology).toBe("VIBRATION");
  });
});

/* ------------------------------------------------------------------ */
/* (c) Oil report still dispatches OIL via existing path              */
/* ------------------------------------------------------------------ */

describe("Oil report — existing path untouched", () => {
  it("dispatches OIL when detected_technology is OIL", () => {
    const parse = makeParse({
      detected_technology: "OIL",
      data: { oil: {} },
      extra: {},
      raw_table: [
        { header: "Iron (Fe)", value: 10, unit_as_read: "ppm", operator: null },
        { header: "Copper (Cu)", value: 5, unit_as_read: "ppm", operator: null },
        { header: "Viscosity @ 40 C", value: 46, unit_as_read: "cSt", operator: null }
      ]
    });

    const result = finalizeOilFromParses([parse], null, EXTRA_INPUT);
    expectSuccess(result);
    if (!result.success || !result.data) return;
    expect(result.data.detectedTechnology).toBe("OIL");
  });
});

/* ------------------------------------------------------------------ */
/* (d) Grouped-bar MCA report still reaches MCA                       */
/* ------------------------------------------------------------------ */

describe("Grouped-bar MCA report", () => {
  it("reaches MCA via mca_bar_chart (no numeric table needed)", () => {
    const parse = makeParse({
      ...MCA_GROUPED_BAR_VISION_FIXTURE,
      raw_table: []
    });

    const result = finalizeMcaFromParses([parse], null, EXTRA_INPUT);
    expectSuccess(result);
    if (!result.success || !result.data) return;
    expect(result.data.detectedTechnology).toBe("MCA");
    expect(result.data.barChart).toBeTruthy();
    expect(result.data.impedanceAb).toBe(MCA_BAR_CHART_TRUTH.z0[0]);
  });
});

/* ------------------------------------------------------------------ */
/* Single stray MCA token must NOT trigger override                   */
/* ------------------------------------------------------------------ */

describe("rawTableLooksLikeMca marker detection", () => {
  it("does not trigger on a single stray MCA token", () => {
    const parse = makeParse({
      detected_technology: "VIBRATION",
      data: { vibration: {} },
      extra: { z_ohm: 4.1 },
      raw_table: [
        { header: "Frequency (Hz)", value: 60, unit_as_read: "Hz", operator: null }
      ]
    });

    const result = finalizeOilFromParses([parse], null, EXTRA_INPUT);
    // Only one MCA marker -> no override -> oil finalizer rejects non-OIL.
    expect(result.success).toBe(false);
    if (!result.success) {
      expect((result as { error?: string }).error).toBe("TECHNOLOGY_NOT_OIL");
    }
  });
});
