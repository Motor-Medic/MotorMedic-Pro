// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FERROGRAPHY_DATA_QUALITY_WARNING,
  distinctDatePoints,
  validateFerrographyReadings,
  validateFerrographySample
} from "../../lib/oilAnalysisMetrics";
import {
  buildOilSampleSavePayload,
  ferrographySaveWarnings
} from "../../lib/oilDiagnosticSave";
import type { OilSample } from "../../types/oilAnalysis";
import OilFerrographyVarnishTab from "./OilFerrographyVarnishTab";
import OilWearMetalsTab from "./OilWearMetalsTab";

type Row = Record<string, unknown>;

function sample(overrides: Partial<OilSample> = {}): OilSample {
  return {
    assetId: "a",
    sampleDate: "2026-01-01",
    operatingHours: 0,
    ironAlarmLimit: 100,
    copperAlarmLimit: 50,
    chromiumAlarmLimit: 25,
    leadAlarmLimit: 30,
    aluminumAlarmLimit: 40,
    siliconAlarmLimit: 30,
    ...overrides
  };
}

const fetchMock = vi.fn();

function mockRows(rows: Row[]) {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ samples: rows })
  });
}

function baseRow(overrides: Row = {}): Row {
  return {
    id: "sample-1",
    asset_id: "asset-1",
    sample_date: "2026-03-01",
    operating_hours: 300,
    iron: 20,
    copper: 5,
    chromium: 1,
    lead: 2,
    aluminum: 3,
    silicon: 8,
    dr_large: 12.5,
    dr_small: 4.2,
    mpc_delta_e: 28.4,
    ruler_percent: 42,
    uc_rating: 3,
    ...overrides
  };
}

function kpiCount(): number | null {
  const text = document.body.textContent ?? "";
  const match = text.match(/(\d+) of (\d+) samples in range/);
  return match ? Number(match[1]) : null;
}

function bodyRowCount(): number {
  return document.querySelectorAll("tbody tr").length;
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("Ferrography validity gate SLICE-AP (pure)", () => {
  it("rejects the demo negatives and accepts measured zeros", () => {
    const dsNegative = validateFerrographyReadings({ drSmall: -3.0 });
    expect(dsNegative.present).toBe(true);
    expect(dsNegative.valid).toBe(false);
    expect(dsNegative.issues.join(" ")).toContain("DR Small (DS)");
    expect(dsNegative.issues.join(" ")).toContain("-3");

    const rulerNegative = validateFerrographyReadings({ rulerPercent: -5 });
    expect(rulerNegative.valid).toBe(false);
    expect(rulerNegative.issues.join(" ")).toContain("RULER %");

    expect(validateFerrographyReadings({ drLarge: 0, drSmall: 0 }).valid).toBe(
      true
    );
    expect(validateFerrographyReadings({ mpcDeltaE: 0 }).valid).toBe(true);
    expect(validateFerrographyReadings({ rulerPercent: 0 }).valid).toBe(true);
    expect(validateFerrographyReadings({ ucRating: 0 }).valid).toBe(true);
  });

  it("enforces RULER 0-100, MPC >= 0, UC 0-8 and non-negative densities", () => {
    expect(validateFerrographyReadings({ rulerPercent: 101 }).valid).toBe(false);
    expect(validateFerrographyReadings({ mpcDeltaE: -0.1 }).valid).toBe(false);
    expect(validateFerrographyReadings({ ucRating: 9 }).valid).toBe(false);
    expect(validateFerrographyReadings({ drLarge: -1 }).valid).toBe(false);
    expect(validateFerrographyReadings({ ucRating: 8 }).valid).toBe(true);
  });

  it("treats an absent reading as not measured, not invalid", () => {
    expect(validateFerrographyReadings({})).toEqual({
      present: false,
      valid: false,
      issues: [],
      fieldIssues: []
    });
    expect(
      validateFerrographySample(
        sample({ assetId: "a", sampleDate: "2026-01-01", operatingHours: 1 })
      ).present
    ).toBe(false);
  });

  it("carries the same warning through the save path without dropping raw data", () => {
    const warnings = ferrographySaveWarnings({ drSmall: -3, rulerPercent: -5 });
    expect(warnings.length).toBe(2);

    const payload = buildOilSampleSavePayload(
      { drLarge: 4, drSmall: -3, rulerPercent: -5 },
      "asset-1",
      "2026-03-01"
    );
    expect(payload?.drSmall).toBe(-3);
    expect(payload?.rulerPercent).toBe(-5);
  });

  it("dedupes projection points by date and requires three distinct dates", () => {
    const samples = [
      sample({
        sampleDate: "2026-01-01",
        operatingHours: 100,
        mpcDeltaE: 10
      }),
      sample({
        sampleDate: "2026-01-01",
        operatingHours: 110,
        mpcDeltaE: 12
      }),
      sample({
        sampleDate: "2026-02-01",
        operatingHours: 200,
        mpcDeltaE: 20
      })
    ];
    const points = distinctDatePoints(samples, (s) => s.mpcDeltaE);
    expect(points).toHaveLength(2);
    expect(points[0].value).toBe(12);
  });
});

describe("OilFerrographyVarnishTab SLICE-AP validity gate", () => {
  it("warns on DS=-3.0, keeps the raw value and withholds every derived index", async () => {
    mockRows([
      baseRow({ id: "bad-ds", dr_large: 4, dr_small: -3, mpc_delta_e: 19.5 })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      FERROGRAPHY_DATA_QUALITY_WARNING
    );
    expect(screen.getByText(/DR Small \(DS\) cannot be negative/)).toBeTruthy();
    // Raw lab entry stays visible in the table.
    expect(screen.getAllByText("-3.0").length).toBeGreaterThan(0);
    // Pre-fix this sample rendered PLP 400% and a WSI from squared negatives.
    expect(screen.queryByText("400%")).toBeNull();
    expect(screen.queryByText("WPC")).toBeNull();
    expect(
      screen.getByText(
        "Withheld — reading outside the physical range (DR densities ≥ 0)"
      )
    ).toBeTruthy();
    expect(screen.queryByText("Needs both DL and DS densities")).toBeNull();
  });

  it("warns on RULER=-5% and withholds the band badge and risk index", async () => {
    mockRows([
      baseRow({ id: "bad-ruler", ruler_percent: -5, mpc_delta_e: 12 })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getByText(/RULER % must sit between 0 and 100/)).toBeTruthy();
    expect(screen.getAllByText("-5%").length).toBeGreaterThan(0);
    // rulerBand(-5) would have been "critical"; no band or risk index exists.
    expect(screen.queryByText(/^critical$/i)).toBeNull();
    expect(screen.queryByText(/Varnish Risk Index/)).toBeNull();
    expect(screen.queryByText("/ 100")).toBeNull();
    expect(
      screen.getByText(
        "Withheld — reading outside the physical range (RULER 0–100%)"
      )
    ).toBeTruthy();
    // SLICE-AQ: the hours-to-onset projection family is parked, so no
    // projection copy renders at all.
    expect(screen.queryByText(/cannot project/i)).toBeNull();
    expect(screen.queryByText(/projected to cross/i)).toBeNull();
  });

  it("renders recorded values normally for in-range values", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getAllByText("28.4").length).toBeGreaterThan(0);
    expect(screen.getAllByText("42%").length).toBeGreaterThan(0);
    expect(screen.getAllByText("12.5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("4.2").length).toBeGreaterThan(0);
    expect(screen.getByText("/ 8")).toBeTruthy();
    expect(screen.getAllByText("Lab-reported").length).toBeGreaterThan(0);
    // Derived indices stay out of the panel; only the arithmetic definition
    // is cited, tagged as reference.
    expect(screen.queryByText("16.7")).toBeNull();
    expect(screen.queryByText("139")).toBeNull();
    expect(screen.queryByText("50%")).toBeNull();
    expect(screen.getByText(/WPC = DL \+ DS/)).toBeTruthy();
    expect(
      screen.getAllByText(/Reference — not this asset's verdict/).length
    ).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("OilFerrographyVarnishTab SLICE-AQ projection parked", () => {
  it("renders KPIs and trends but no onset-projection copy on a three-date history", async () => {
    mockRows([
      baseRow({
        id: "a",
        sample_date: "2026-01-01",
        operating_hours: 100,
        mpc_delta_e: 10
      }),
      baseRow({
        id: "b",
        sample_date: "2026-02-01",
        operating_hours: 200,
        mpc_delta_e: 20
      }),
      baseRow({
        id: "c",
        sample_date: "2026-03-01",
        operating_hours: 300,
        mpc_delta_e: 28
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    // Descriptive readings and trends still render.
    expect(screen.getAllByText("28.0").length).toBeGreaterThan(0);
    expect(screen.getByText("Recorded Values Over Time")).toBeTruthy();
    expect(screen.getByText("DR Densities Over Time")).toBeTruthy();

    // No projection / onset-hours / runway copy anywhere in the tab.
    expect(screen.queryByText("Varnish Onset Projection")).toBeNull();
    expect(screen.queryByText(/projected to cross/i)).toBeNull();
    expect(screen.queryByText(/cannot project/i)).toBeNull();
    expect(screen.queryByText(/planning estimate/i)).toBeNull();
    expect(screen.queryByText(/operating hours \(in ~/)).toBeNull();
    expect(screen.queryByText(/runway/i)).toBeNull();
  });

  it("keeps the parked projection family out of the tab source (grep-level)", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "src/components/trendAnalyzer/OilFerrographyVarnishTab.tsx"
      ),
      "utf8"
    );
    expect(source).not.toContain("projectHoursToThreshold");
    expect(source).not.toContain("distinctDatePoints");
    expect(source).not.toContain("linearRatePerHour");
    expect(source).not.toContain("Varnish Onset Projection");
    expect(source).not.toContain("cannot project");
    expect(source).not.toContain("projected to cross");
    expect(source).not.toMatch(/runway/i);
  });
});

describe("OilFerrographyVarnishTab SLICE-AP windowing lockstep", () => {
  it("keeps the in-range KPI equal to the rendered rows and filters cards", async () => {
    mockRows([
      baseRow({ id: "jan", sample_date: "2026-01-15", mpc_delta_e: 10 }),
      baseRow({ id: "feb", sample_date: "2026-02-15", mpc_delta_e: 18 }),
      baseRow({ id: "mar", sample_date: "2026-03-15", mpc_delta_e: 26 })
    ]);

    render(
      <OilFerrographyVarnishTab
        assetId="asset-1"
        windowStart="2026-02-01"
        windowEnd="2026-03-31"
      />
    );

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(kpiCount()).toBe(2);
    expect(bodyRowCount()).toBe(2);
    // Latest in-window sample drives the summary card.
    expect(screen.getAllByText("26.0").length).toBeGreaterThan(0);
  });

  it("shows an honest empty state when the window contains no samples", async () => {
    mockRows([baseRow({ sample_date: "2026-01-15" })]);

    render(
      <OilFerrographyVarnishTab assetId="asset-1" windowStart="2027-01-01" />
    );

    expect(
      await screen.findByText("No oil samples in the selected date range")
    ).toBeTruthy();
    expect(screen.queryByText("Ferrography & Varnish")).toBeNull();
  });
});

describe("OilFerrographyVarnishTab morphology presence list", () => {
  it("lists observed categories per sample without ranking or transition alerts", async () => {
    mockRows([
      baseRow({ id: "jan", sample_date: "2026-01-01", morph_cutting: "mild" }),
      baseRow({
        id: "feb",
        sample_date: "2026-02-01",
        dr_small: -3,
        morph_cutting: "severe"
      }),
      baseRow({ id: "mar", sample_date: "2026-03-01", morph_cutting: "severe" })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(
      screen.getByText("Morphology by Sample (presence only)")
    ).toBeTruthy();
    // Every recorded sample contributes a presence line; nothing is escalated.
    expect(screen.getAllByText("Cutting Wear").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/escalated/i)).toBeNull();
    expect(screen.queryByText(/NEW Cutting Wear detected/)).toBeNull();
    expect(screen.queryByText(/No morphology recorded for this sample/)).toBeNull();
  });

  it("numbers samples by deterministic sequence, not fetch order", async () => {
    mockRows([
      baseRow({ id: "later", sample_date: "2026-03-01", operating_hours: 300 }),
      baseRow({
        id: "earlier",
        sample_date: "2026-01-01",
        operating_hours: 100
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getAllByText(/sample #2/).length).toBeGreaterThan(0);
  });

  it("keeps the ranked-severity machinery out of the tab source (grep-level)", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "src/components/trendAnalyzer/OilFerrographyVarnishTab.tsx"
      ),
      "utf8"
    );
    expect(source).toContain("orderOilSamplesBySequence");
    expect(source).not.toContain("detectMorphologyTransitions");
    expect(source).not.toContain("primaryMorphology");
    expect(source).not.toContain("varnishRiskIndex");
    expect(source).not.toContain("mpcBand");
    expect(source).not.toContain("rulerBand");
    expect(source).not.toContain("MPC_BAND_STYLES");
    expect(source).not.toContain("RULER_BAND_STYLES");
    expect(source).not.toContain("SEVERITY_STYLES");
  });
});

describe("OilWearMetalsTab SLICE-AP windowing lockstep", () => {
  it("keeps the in-range KPI equal to the rendered rows", async () => {
    mockRows([
      baseRow({ id: "jan", sample_date: "2026-01-15", iron: 10 }),
      baseRow({ id: "feb", sample_date: "2026-02-15", iron: 18 }),
      baseRow({ id: "mar", sample_date: "2026-03-15", iron: 26 })
    ]);

    render(
      <OilWearMetalsTab
        assetId="asset-1"
        windowStart="2026-02-01"
        windowEnd="2026-03-31"
      />
    );

    expect(await screen.findByText("Wear Metals & Debris")).toBeTruthy();
    expect(kpiCount()).toBe(2);
    expect(bodyRowCount()).toBe(2);
  });

  it("shows an honest empty state when the window contains no samples", async () => {
    mockRows([baseRow({ sample_date: "2026-01-15" })]);

    render(<OilWearMetalsTab assetId="asset-1" windowStart="2027-01-01" />);

    expect(
      await screen.findByText("No oil samples in the selected date range")
    ).toBeTruthy();
    expect(screen.queryByText("Wear Metals & Debris")).toBeNull();
  });
});
