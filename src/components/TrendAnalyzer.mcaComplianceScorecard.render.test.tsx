// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn()
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: ""
}));

import TrendAnalyzer from "./TrendAnalyzer";
import {
  buildMcaComplianceScorecard,
  type McaComplianceClause,
  type McaComplianceStatus
} from "../lib/mca/mcaCompliance";
import { EMPTY_MCA_SSOT, type McaSsotRecord } from "../lib/mca/mcaSsot";
import { MCA_RIC_VARIATION_SOURCE } from "../lib/maintenance/prescriptiveDictionary";
import {
  saveEquipmentStore,
  type EquipmentStore
} from "../data/equipmentDb";

type Row = Record<string, unknown>;

function store(): EquipmentStore {
  return {
    plants: [
      {
        id: "plant-1",
        name: "Test Plant",
        location: "Test Plant",
        facilityType: "Power Plant"
      }
    ],
    units: [],
    routes: [
      {
        id: "route-1",
        name: "Test Route",
        location: "Test Plant",
        assets: [
          {
            id: "asset-1",
            tag: "M-101",
            name: "Motor 101",
            location: "Test Plant",
            components: [{ id: "comp-1", name: "Drive-End Motor" }]
          }
        ]
      }
    ]
  };
}

function jsonResponse(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let rows: Row[] = [];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  saveEquipmentStore(store());
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
      if (url.startsWith("/api/analysis-results")) {
        return jsonResponse({ results: rows });
      }
      return jsonResponse({});
    })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  rows = [];
});

function fullRecord(): McaSsotRecord {
  return {
    phase_balance: {
      resistance: [0, 0, 0],
      inductance: [0, 0, 0],
      impedance: [0, 0, 0],
      phase_angle: [0, 0, 0],
      if_ratio: [0, 0, 0]
    },
    groundwall: {
      ir_30s: 2,
      ir_1m: 4,
      ir_10m: 8,
      test_voltage: 250,
      rated_voltage_v: 460,
      winding_temp_c: 75
    },
    rotor_influence: { series: [] },
    surge: {
      waveform: [
        { time: 0, v12: 100, v23: 100, v31: 100 },
        { time: 1, v12: 90, v23: 90, v31: 90 }
      ],
      test_voltage_v: 900
    },
    meta: { source: "telemetry" }
  };
}

function overVoltageRecord(): McaSsotRecord {
  return {
    ...fullRecord(),
    groundwall: {
      ...fullRecord().groundwall,
      test_voltage: 2500
    }
  };
}

function clause(
  rows: McaComplianceClause[],
  clause: string
): McaComplianceClause | undefined {
  return rows.find((c) => c.clause === clause);
}

describe("buildMcaComplianceScorecard (pure)", () => {
  it("full-data record => all applicable clauses satisfied with evidence", () => {
    const out = buildMcaComplianceScorecard(fullRecord());
    expect(out.length).toBeGreaterThanOrEqual(6);

    const gwVoltage = clause(out, "Test voltage within DC test-voltage ceiling");
    expect(gwVoltage?.status).toBe("satisfied");
    expect(gwVoltage?.evidence).toContain("250 V");
    expect(gwVoltage?.standard).toBe("IEEE 43-2013");

    const ir = clause(out, "IR 30s / 1m / 10m recorded");
    expect(ir?.status).toBe("satisfied");
    expect(ir?.evidence).toContain("IR 30s 2 MΩ");

    const temp = clause(out, "Winding temperature recorded for kT correction");
    expect(temp?.status).toBe("satisfied");
    expect(temp?.evidence).toContain("75 °C");

    const surgeVoltage = clause(
      out,
      "Surge test voltage within form-wound maintenance ceiling"
    );
    expect(surgeVoltage?.status).toBe("satisfied");
    expect(surgeVoltage?.standard).toBe("IEEE 522-2023");

    const waveform = clause(out, "Multi-point surge waveform stored");
    expect(waveform?.status).toBe("satisfied");
    expect(waveform?.evidence).toContain("2 surge samples stored");

    const ric = clause(out, "Rotor Influence Check severity standard");
    expect(ric?.status).toBe("no-stored-standard");
    expect(ric?.evidence).toBe(MCA_RIC_VARIATION_SOURCE);

    // No clause is satisfied-by-default; every status is an explicit verdict.
    const satisfied = out.filter((c) => c.status === "satisfied");
    expect(satisfied.length).toBe(5);
  });

  it("sentinel/absent record => clauses listed as withheld, none satisfied-by-default", () => {
    const out = buildMcaComplianceScorecard(EMPTY_MCA_SSOT);

    for (const c of out) {
      expect(c.status).not.toBe("satisfied");
      expect(c.status).not.toBe("blocked");
      expect(["withheld", "no-stored-standard"]).toContain(c.status);
    }

    expect(clause(out, "Test voltage within DC test-voltage ceiling")?.status).toBe(
      "withheld"
    );
    expect(clause(out, "IR 30s / 1m / 10m recorded")?.status).toBe("withheld");
    expect(
      clause(out, "Winding temperature recorded for kT correction")?.status
    ).toBe("withheld");
    expect(
      clause(out, "Surge test voltage within form-wound maintenance ceiling")
        ?.status
    ).toBe("withheld");
    expect(clause(out, "Multi-point surge waveform stored")?.status).toBe(
      "withheld"
    );
    expect(clause(out, "Rotor Influence Check severity standard")?.status).toBe(
      "no-stored-standard"
    );
  });

  it("over-voltage record => the voltage clause blocked", () => {
    const out = buildMcaComplianceScorecard(overVoltageRecord());

    const gwVoltage = clause(out, "Test voltage within DC test-voltage ceiling");
    expect(gwVoltage?.status).toBe("blocked");
    expect(gwVoltage?.evidence).toContain("IEEE 43");
    expect(gwVoltage?.evidence).toContain("exceeds");

    // Only the voltage clause flips to blocked; presence-based clauses
    // (IR / temp) still carry their stored verdicts, never satisfied-by-default.
    expect(clause(out, "IR 30s / 1m / 10m recorded")?.status).toBe("satisfied");
    expect(
      clause(out, "Winding temperature recorded for kT correction")?.status
    ).toBe("satisfied");
  });

  it("RIC => no-stored-standard chip carrying the dictionary string", () => {
    const out = buildMcaComplianceScorecard(fullRecord());

    const ric = clause(out, "Rotor Influence Check severity standard");
    expect(ric).toBeDefined();
    expect(ric!.status).toBe("no-stored-standard");
    expect(ric!.standard).toContain("no IEEE/NEMA/vendor severity standard stored");
    expect(ric!.evidence).toBe(MCA_RIC_VARIATION_SOURCE);
    expect(ric!.evidence).toContain("no IEEE/NEMA/vendor rotor-influence severity standard is stored");
  });
});

describe("render (SLICE TA-C1)", () => {
  async function openMcaTab() {
    render(<TrendAnalyzer selectedAssetId="asset-1" />);
    const cards = await screen.findByTestId("trend-tech-cards");
    fireEvent.click(
      within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
    );
    await waitFor(() => {
      expect(screen.queryByText("Loading MCA trends…")).toBeNull();
    });
  }

  function mcaRow(peaks: Row[]): Row {
    return {
      id: "mca-row-1",
      asset_id: "M-101",
      component: null,
      analysis_type: "mca",
      timestamp: "2026-11-13T09:00:00.000Z",
      health_score: 80,
      primary_fault: "Groundwall Insulation",
      recommendations: [],
      peaks
    };
  }

  it("renders a collapsed Standards Compliance card in each MCA sub-tab", async () => {
    rows = [
      mcaRow([
        {
          type: "mca",
          groundwall: {
            ir30sMOmega: 2,
            ir1mMOmega: 4,
            ir10mMOmega: 8,
            testVoltageV: 250,
            ratedVoltageV: 460,
            windingTempC: 75
          },
          ricData: [
            { angle: 0, l12: 10, l23: 11, l31: 12 },
            { angle: 15, l12: 10, l23: 11, l31: 12 }
          ],
          surge: {
            waveform: [
              { time: 0, v12: 100, v23: 100, v31: 100 },
              { time: 1, v12: 90, v23: 90, v31: 90 }
            ],
            test_voltage_v: 900
          }
        }
      ])
    ];
    await openMcaTab();

    for (const label of ["Groundwall Insulation", "Rotor Influence Check", "Surge Waveforms"]) {
      const buttons = screen.getAllByRole("button", { name: label });
      expect(buttons.length).toBeGreaterThan(0);
      fireEvent.click(buttons[0]);
      await waitFor(() =>
        expect(screen.getByText("Standards Compliance")).toBeTruthy()
      );

      // The Standards Compliance card toggles expansion: clause rows render only when expanded.
      const toggle = screen.getByRole("button", { name: /Standards Compliance/ });
      expect(toggle).toBeTruthy();
      expect(screen.queryAllByText("IR 30s / 1m / 10m recorded").length).toBe(0);
      fireEvent.click(toggle);
      await waitFor(() =>
        expect(
          screen.queryAllByText("IR 30s / 1m / 10m recorded").length
        ).toBeGreaterThan(0)
      );
      expect(
        screen.getByRole("button", { name: /Standards Compliance/ }).getAttribute(
          "aria-expanded"
        )
      ).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: /Standards Compliance/ }));
      await waitFor(() =>
        expect(screen.queryAllByText("IR 30s / 1m / 10m recorded").length).toBe(0)
      );
      expect(
        screen.getByRole("button", { name: /Standards Compliance/ }).getAttribute(
          "aria-expanded"
        )
      ).toBe("false");
    }
  });
});
