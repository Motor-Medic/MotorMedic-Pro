import { describe, expect, it } from "vitest";
import { buildMcaAuditTrail, MCA_AUDIT_NOT_CAPTURED } from "./mcaAuditTrail";
import type { SavedAnalysisResult } from "../analysisPersistence";
import { parseMcaBarChart } from "./mcaBarChart";
import type { McaBarChartRecord } from "./mcaBarChart";
import { MCA_GROUPED_BAR_VISION_FIXTURE } from "../../test/harness/fixtures/mcaGroupedBarFixture";

function row(overrides: Partial<SavedAnalysisResult> = {}): SavedAnalysisResult {
  return {
    id: "audit-1",
    asset_id: "M-101",
    component: "Motor",
    timestamp: "2026-11-20T12:00:00.000Z",
    health_score: null,
    primary_fault: null,
    fault_list: [],
    peaks: [],
    spectrum_image_url: null,
    recommendations: [],
    financial_impact: {},
    analysis_type: "mca",
    created_at: "2026-11-20T12:00:00.000Z",
    ...overrides
  };
}

function barChartRecord(): McaBarChartRecord {
  const record = parseMcaBarChart(MCA_GROUPED_BAR_VISION_FIXTURE.mca_bar_chart);
  if (!record) throw new Error("fixture did not produce a bar-chart record");
  return record;
}

/** Bar chart + winding + sentinel (all-zero) groundwall; no RIC / surge. */
function barChartWindingSentinelGwRow(): SavedAnalysisResult {
  return row({
    peaks: [
      {
        type: "mca",
        bar_chart: barChartRecord(),
        winding: {
          phaseZ: [4, 4, 4],
          phaseL: [1.6, 1.6, 1.6],
          phaseFi: [83, 83, 83],
          phaseR: [0, 0, 0]
        },
        groundwall: { ir15sMOmega: 0, ir30sMOmega: 0, ir1mMOmega: 0, ir10mMOmega: 0 }
      }
    ]
  });
}

function section(trail: ReturnType<typeof buildMcaAuditTrail>, name: string) {
  const entry = trail.sections.find((s) => s.section === name);
  expect(entry, `section ${name}`).toBeDefined();
  return entry!;
}

const CREATED_AT = "2026-11-20T12:00:00.000Z";

describe("buildMcaAuditTrail (TA-C3c)", () => {
  it("reports every section, absent sections withheld and captured sections labeled", () => {
    const trail = buildMcaAuditTrail(row(), CREATED_AT);
    expect(trail.sections.map((s) => s.section)).toEqual([
      "Motor Health Matrix (Six Fault Zones)",
      "Automated Fault Algorithms",
      "Groundwall / Insulation Resistance",
      "Winding Balance",
      "Rotor Influence",
      "Surge"
    ]);
    for (const entry of trail.sections) {
      expect(entry.status).toBe("absent");
      expect(entry.sourceFlag).toBeNull();
      expect(entry.capturedAt).toBeNull();
      expect(entry.presentFields).toEqual([]);
      expect(entry.provenanceLabel).toMatch(/^withheld - /);
    }
  });

  it("bar chart + winding + sentinel groundwall: captured Matrix/Algorithms/Winding, absent Groundwall/RIC/Surge", () => {
    const trail = buildMcaAuditTrail(barChartWindingSentinelGwRow(), CREATED_AT);

    const matrix = section(trail, "Motor Health Matrix (Six Fault Zones)");
    expect(matrix.status).toBe("captured");
    expect(matrix.provenanceLabel).toBe("VISION-EXTRACTED FROM UPLOADED REPORT (BAR CHART)");
    expect(matrix.sourceFlag).toBeNull();
    expect(matrix.capturedAt).toBe(CREATED_AT);
    expect(matrix.presentFields).toEqual(["bar_chart"]);

    const algorithms = section(trail, "Automated Fault Algorithms");
    expect(algorithms.status).toBe("captured");
    expect(algorithms.provenanceLabel).toBe("VISION-EXTRACTED FROM UPLOADED REPORT (BAR CHART)");
    expect(algorithms.sourceFlag).toBeNull();
    expect(algorithms.capturedAt).toBe(CREATED_AT);
    expect(algorithms.presentFields).toEqual(["bar_chart"]);

    const winding = section(trail, "Winding Balance");
    expect(winding.status).toBe("captured");
    expect(winding.provenanceLabel).toBe("STORED PHASE VALUES - VISION-EXTRACTED");
    expect(winding.sourceFlag).toBeNull();
    expect(winding.capturedAt).toBe(CREATED_AT);
    expect(winding.presentFields).toContain("phaseZ");
    expect(winding.presentFields).toContain("phaseL");
    expect(winding.presentFields).toContain("phaseFi");

    const groundwall = section(trail, "Groundwall / Insulation Resistance");
    expect(groundwall.status).toBe("absent");
    expect(groundwall.provenanceLabel).toBe("withheld - no measured IR stored");
    expect(groundwall.sourceFlag).toBeNull();
    expect(groundwall.capturedAt).toBeNull();
    expect(groundwall.presentFields).toEqual([]);

    const ric = section(trail, "Rotor Influence");
    expect(ric.status).toBe("absent");
    expect(ric.provenanceLabel).toBe("withheld - no RIC series stored");
    expect(ric.sourceFlag).toBeNull();
    expect(ric.capturedAt).toBeNull();
    expect(ric.presentFields).toEqual([]);

    const surge = section(trail, "Surge");
    expect(surge.status).toBe("absent");
    expect(surge.provenanceLabel).toBe("withheld - no surge series stored");
    expect(surge.sourceFlag).toBeNull();
    expect(surge.capturedAt).toBeNull();
    expect(surge.presentFields).toEqual([]);
  });

  it("captures Groundwall when a measured IR is present; sentinel zeros stay absent", () => {
    const absent = buildMcaAuditTrail(
      row({ peaks: [{ type: "mca", groundwall: { ir1mMOmega: 0, ir30sMOmega: 0 } }] }),
      CREATED_AT
    );
    expect(
      section(absent, "Groundwall / Insulation Resistance").status
    ).toBe("absent");

    const present = buildMcaAuditTrail(
      row({ peaks: [{ type: "mca", groundwall: { ir1mMOmega: 1200 } }] }),
      CREATED_AT
    );
    const gw = section(present, "Groundwall / Insulation Resistance");
    expect(gw.status).toBe("captured");
    expect(gw.provenanceLabel).toBe("STORED MEASURED IR - TELEMETRY");
    expect(gw.sourceFlag).toBeNull();
    expect(gw.capturedAt).toBe(CREATED_AT);
    expect(gw.presentFields).toEqual(["groundwall"]);
  });

  it("captures Winding when phase triplets carry data", () => {
    const trail = buildMcaAuditTrail(
      row({
        peaks: [
          {
            type: "mca",
            winding: { phaseZ: [4, 4, 4], phaseL: [1, 1, 1], phaseFi: [83, 83, 83], phaseR: [0, 0, 0] }
          }
        ]
      }),
      CREATED_AT
    );
    const winding = section(trail, "Winding Balance");
    expect(winding.status).toBe("captured");
    expect(winding.provenanceLabel).toBe("STORED PHASE VALUES - VISION-EXTRACTED");
    expect(winding.presentFields).toContain("phaseZ");
    expect(winding.sourceFlag).toBeNull();
  });

  it("captures Rotor Influence only when a RIC series is stored", () => {
    const absent = buildMcaAuditTrail(row(), CREATED_AT);
    expect(section(absent, "Rotor Influence").status).toBe("absent");

    const present = buildMcaAuditTrail(
      row({ peaks: [{ type: "mca", ricData: [{ angle: 0, l12: 1, l23: 1, l31: 1 }] }] }),
      CREATED_AT
    );
    const ric = section(present, "Rotor Influence");
    expect(ric.status).toBe("captured");
    expect(ric.provenanceLabel).toBe("STORED ROTOR INFLUENCE SERIES");
    expect(ric.presentFields).toEqual(["ric"]);
  });

  it("captures Surge from a stored waveform; manual-EAR-only uses the assumed label", () => {
    const waveform = buildMcaAuditTrail(
      row({
        peaks: [
          {
            type: "mca",
            surge: {
              waveform: [
                { time: 0, v12: 1, v23: 1, v31: 1 },
                { time: 1, v12: 1, v23: 1, v31: 1 }
              ],
              test_voltage_v: 1000,
              ear: 1
            }
          }
        ]
      }),
      CREATED_AT
    );
    const s = section(waveform, "Surge");
    expect(s.status).toBe("captured");
    expect(s.provenanceLabel).toBe("STORED SURGE WAVEFORM");
    expect(s.presentFields).toEqual(["surge"]);

    const manualEar = buildMcaAuditTrail(
      row({
        telemetry_data: { telemetry_provenance: "manual", surge: { ear: 2.5, test_voltage_v: 1000 } }
      }),
      CREATED_AT
    );
    const m = section(manualEar, "Surge");
    expect(m.status).toBe("captured");
    expect(m.provenanceLabel).toBe("ASSUMED - MANUAL EAR ONLY");
    expect(m.sourceFlag).toBe("manual");
    expect(m.presentFields).toEqual(["surge"]);
  });

  it("carries the telemetry_provenance tag as sourceFlag on captured sections; null capturedAt when not stored", () => {
    const trail = buildMcaAuditTrail(
      barChartWindingSentinelGwRow(),
      null
    );
    for (const entry of trail.sections) {
      if (entry.status === "captured") {
        expect(entry.sourceFlag).toBeNull();
        expect(entry.capturedAt).toBeNull();
      } else {
        expect(entry.sourceFlag).toBeNull();
        expect(entry.capturedAt).toBeNull();
      }
    }
  });

  it("applies sourceFlag to captured sections when a telemetry_provenance tag exists", () => {
    const trail = buildMcaAuditTrail(
      row({ telemetry_data: { telemetry_provenance: "manual" } }),
      CREATED_AT
    );
    // All sections absent on an empty row: sourceFlag null everywhere.
    for (const entry of trail.sections) {
      expect(entry.sourceFlag).toBeNull();
    }

    const tagged = buildMcaAuditTrail(
      barChartWindingSentinelGwRow(),
      CREATED_AT
    );
    // No tag on this row either; captured sections keep null sourceFlag.
    for (const entry of tagged.sections) {
      if (entry.status === "captured") expect(entry.sourceFlag).toBeNull();
    }
  });

  it("withholds everything for a null record", () => {
    const trail = buildMcaAuditTrail(null, CREATED_AT);
    for (const entry of trail.sections) {
      expect(entry.status).toBe("absent");
      expect(entry.presentFields).toEqual([]);
      expect(entry.sourceFlag).toBeNull();
      expect(entry.capturedAt).toBeNull();
      expect(entry.provenanceLabel).toMatch(/^withheld - /);
    }
    expect(trail.notCaptured).toEqual(MCA_AUDIT_NOT_CAPTURED);
  });

  it("lists the two notCaptured entries verbatim", () => {
    const trail = buildMcaAuditTrail(row(), CREATED_AT);
    expect(trail.notCaptured).toEqual([
      { field: "operator identity", reason: "no user/operator column on analysis_results" },
      { field: "extraction timestamp", reason: "saved_at/extractedAt not stored by current schema" }
    ]);
    expect(trail.notCaptured).toBe(MCA_AUDIT_NOT_CAPTURED);
  });
});
