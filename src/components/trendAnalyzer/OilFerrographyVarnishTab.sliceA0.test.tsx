// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OilSample } from "../../types/oilAnalysis";
import OilFerrographyVarnishTab from "./OilFerrographyVarnishTab";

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
    iso_4um: 17,
    iso_6um: 16,
    iso_14um: 13,
    morph_cutting: "mild",
    ...overrides
  };
}

function body(): string {
  return document.body.textContent ?? "";
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("OilFerrographyVarnishTab SLICE-A0 executive summary strip", () => {
  it("reports all three groups as recorded when every reading is present and valid", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    expect(body()).toMatch(
      /Latest sample.*varnish & oxidation recorded.*ferrography morphology recorded.*cleanliness cross-check recorded/s
    );
  });

  it("reports varnish & oxidation as withheld when a reading is present but out of range", async () => {
    mockRows([baseRow({ mpc_delta_e: -1 })]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    expect(body()).toMatch(/varnish & oxidation withheld/);
    expect(body()).toMatch(/ferrography morphology recorded/);
    expect(body()).toMatch(/cleanliness cross-check recorded/);
  });

  it("reports ferrography morphology as not recorded when no morphology is present", async () => {
    mockRows([baseRow({ morph_cutting: undefined })]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    expect(body()).toMatch(/ferrography morphology not recorded/);
    expect(body()).toMatch(/varnish & oxidation recorded/);
  });

  it("reports cleanliness cross-check as not recorded when no ISO triplet exists", async () => {
    mockRows([
      baseRow({ iso_4um: undefined, iso_6um: undefined, iso_14um: undefined })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    expect(body()).toMatch(/cleanliness cross-check not recorded/);
    expect(body()).toMatch(/varnish & oxidation recorded/);
  });

  it("reports cleanliness cross-check as withheld when the ISO triplet fails the validity check", async () => {
    mockRows([baseRow({ iso_4um: 9, iso_6um: 16, iso_14um: 13 })]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    expect(body()).toMatch(/cleanliness cross-check withheld/);
  });

  it("keeps the summary strip states-only — no verdicts, scores, or severity words", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");
    const b = body();
    expect(b).not.toMatch(/(risk index|band badge|varnish risk|\bfail\b|\bpass\b)/i);
    expect(b).toMatch(/recorded|withheld|not recorded/);
  });

  it("keeps the summary strip state labels in the tab source (grep-level)", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "src/components/trendAnalyzer/OilFerrographyVarnishTab.tsx"
      ),
      "utf8"
    );
    expect(source).toContain("READING_STATE_LABEL");
    expect(source).toContain("varnish &amp; oxidation");
    expect(source).toContain("ferrography morphology");
    expect(source).toContain("cleanliness cross-check");
  });

  it("charts MPC ΔE / RULER with one plottable point and shows the single-sample note beneath", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");

    // Chart renders with one plottable point.
    expect(document.querySelectorAll('div.h-80').length).toBeGreaterThan(0);
    // Single-sample note appears directly beneath each chart.
    expect(
      screen.getAllByText("Single recorded sample — no trend implied.")
    ).toHaveLength(2);
  });

  it("shows the DR Densities chart with one plottable point and the note beneath", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");

    expect(document.querySelectorAll('div.h-80').length).toBeGreaterThan(0);
    // Single-sample note appears directly beneath each chart.
    expect(
      screen.getAllByText("Single recorded sample — no trend implied.")
    ).toHaveLength(2);
  });

  it("shows only the note with zero plottable points", async () => {
    mockRows([
      baseRow({
        mpc_delta_e: null,
        ruler_percent: null,
        dr_large: null,
        dr_small: null
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");

    // No chart: zero plottable points → note alone.
    expect(document.querySelectorAll('div.h-80').length).toBe(0);
    // Both charts show the note since each has zero plottable points.
    expect(
      screen.getAllByText("Single recorded sample — no trend implied.")
    ).toHaveLength(2);
  });

  it("collapses and expands the sample history section", async () => {
    mockRows([baseRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    await screen.findByText("Ferrography & Varnish");

    // Default open: toggle renders and table is visible.
    expect(screen.getByText(/Sample history \(1 samples\)/)).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();

    // Collapse.
    fireEvent.click(screen.getByText(/Sample history \(1 samples\)/));
    expect(screen.queryByRole("table")).toBeNull();

    // Expand again.
    fireEvent.click(screen.getByText(/Sample history \(1 samples\)/));
    expect(screen.getByRole("table")).toBeTruthy();
  });
});
