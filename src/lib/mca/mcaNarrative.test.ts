import { describe, expect, it } from "vitest";
import { buildMcaNarrative } from "./mcaNarrative";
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
function currentShapeRow(): SavedAnalysisResult {
  return row({
    created_at: "2026-11-20T12:00:00.000Z",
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

const CREATED_AT = "2026-11-20T12:00:00.000Z";

describe("buildMcaNarrative", () => {
  it("current-shape record: lists captured sections, withheld groundwall/RIC/surge, standards, confidence, not captured", () => {
    const rec = currentShapeRow();
    const joined = buildMcaNarrative(rec, rec.created_at).join(" ");
    expect(joined).toContain("captured sections -");
    expect(joined).toContain("Winding Balance:");
    expect(joined).toContain("withheld - no measured IR stored");
    expect(joined).toContain("its standards clauses cannot be evaluated.");
    expect(joined).toContain("Overall confidence");
    expect(joined).toContain("Not captured by current schema: operator identity, extraction timestamp.");
  });

  it("null record: narrative withheld", () => {
    expect(buildMcaNarrative(null, null)).toEqual(["No stored MCA data - narrative withheld."]);
  });

  it("over-voltage record: surge with test_voltage_v 5000 and nameplate kV is blocked", () => {
    const rec = currentShapeRow();
    const r = rec as any; r.nameplate_kv = 4.16;
    r.nameplate_voltage_v = 4160;
       r.peaks[0].groundwall.rated_voltage_v = 460;
    r.peaks[0].groundwall.ir1mMOmega = 50;
    r.peaks[0].surge = {
      waveform: [
        { time: 0, v12: 1, v23: 1, v31: 1 },
        { time: 1, v12: 1.02, v23: 0.98, v31: 1.01 }
      ],
      test_voltage_v: 5000,
      nameplate_kv: 4.16,
      nameplate_voltage_v: 4160,
      rated_voltage_kv: 4.16,
      kv: 4.16
    };
    const joined = buildMcaNarrative(rec, rec.created_at).join(" ");
    expect(joined).toContain("blocked");
  });

  it("determinism: same fixture object yields deep-equal narrative on two calls", () => {
    const rec = currentShapeRow();
    const ts = rec.created_at;
    expect(buildMcaNarrative(rec, ts)).toEqual(buildMcaNarrative(rec, ts));
  });
});
