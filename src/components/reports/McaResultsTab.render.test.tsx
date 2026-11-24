// @vitest-environment jsdom
/**
 * Slice MCA-2 — tab read-side wiring.
 *
 * effectiveImbalance = storedImbalance ?? computedImbalance ?? barChartImbalance.
 * The grouped-bar fallback is additive: a printed-table run keeps the winding
 * path byte-for-byte, and a record with no data still withholds every verdict.
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import McaResultsTab from "./McaResultsTab";
import { parseMcaBarChart } from "../../lib/mca/mcaBarChart";
import type { SavedAnalysisResult } from "../../lib/analysisPersistence";
import { MCA_GROUPED_BAR_VISION_FIXTURE } from "../../test/harness/fixtures/mcaGroupedBarFixture";

afterEach(cleanup);

function baseRow(peaks: unknown[]): SavedAnalysisResult {
  return {
    id: "mca-mca2-test",
    asset_id: "M-101",
    component: null,
    timestamp: "2026-11-24T00:00:00.000Z",
    health_score: null,
    primary_fault: null,
    fault_list: [],
    peaks,
    spectrum_image_url: null,
    recommendations: [],
    financial_impact: {},
    analysis_type: "mca",
    telemetry_data: {}
  };
}

function groupedBarRecord() {
  const record = parseMcaBarChart(
    MCA_GROUPED_BAR_VISION_FIXTURE.mca_bar_chart
  );
  if (!record) throw new Error("fixture did not produce a bar-chart record");
  return record;
}

function imbalanceCell(): HTMLElement {
  const cell = screen.getByText("Imbalance").closest("div");
  if (!cell) throw new Error("no imbalance cell");
  return cell as HTMLElement;
}

describe("MCA-2 tab — grouped-bar fallback fills the empty winding path", () => {
  it("derives the imbalance, audit and severity class from barChartZones", () => {
    render(
      <McaResultsTab
        selectedAnalysis={baseRow([
          { type: "mca", bar_chart: groupedBarRecord() }
        ])}
      />
    );

    expect(within(imbalanceCell()).getByText("3.3%")).toBeTruthy();
    expect(
      screen.getByText("derived from grouped-bar zones (3.3%)")
    ).toBeTruthy();
    expect(screen.getAllByText(/Class 3/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/per-phase values not recorded/)).toBeNull();
  });
});

describe("MCA-2 tab — printed-table winding path is unchanged", () => {
  it("computes from the stored phase triplets without using the bar-chart fallback", () => {
    render(
      <McaResultsTab
        selectedAnalysis={baseRow([
          {
            type: "mca",
            phase_r: [1, 1, 1.02],
            phase_l: [10, 10, 10],
            phase_z: [2, 2, 2]
          }
        ])}
      />
    );

    expect(within(imbalanceCell()).getByText("1.3%")).toBeTruthy();
    expect(screen.getByText("derived from phase values (1.3%)")).toBeTruthy();
    expect(screen.getByText("Satisfactory")).toBeTruthy();
    expect(screen.queryByText(/derived from grouped-bar zones/)).toBeNull();
  });

  it("prefers the winding path when both a table and a bar chart are stored", () => {
    render(
      <McaResultsTab
        selectedAnalysis={baseRow([
          {
            type: "mca",
            phase_r: [1, 1, 1.02],
            phase_l: [10, 10, 10],
            phase_z: [2, 2, 2],
            bar_chart: groupedBarRecord()
          }
        ])}
      />
    );

    expect(within(imbalanceCell()).getByText("1.3%")).toBeTruthy();
    expect(screen.getByText("derived from phase values (1.3%)")).toBeTruthy();
    expect(screen.queryByText(/derived from grouped-bar zones/)).toBeNull();
  });
});

describe("MCA-2 tab — no-data record still withholds", () => {
  it("never zero-fills or claims a severity class without a source", () => {
    render(<McaResultsTab selectedAnalysis={baseRow([])} />);

    expect(within(imbalanceCell()).getByText("not recorded")).toBeTruthy();
    expect(
      screen.getAllByText(/imbalance unavailable - per-phase values not recorded/)
        .length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/derived from grouped-bar zones/)).toBeNull();
    expect(screen.queryByText(/Class \d/)).toBeNull();
    expect(screen.queryByText("0.0%")).toBeNull();
  });
});
