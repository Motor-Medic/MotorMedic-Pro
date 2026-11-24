// @vitest-environment jsdom
/**
 * Slice MCA-2 — dashboard read-side wiring.
 *
 * The grouped-bar record already carries the per-zone unbalance the Motor
 * Health Matrix renders. These DOM contracts prove the sibling Automated Fault
 * Algorithm cards, the Zone Status panel and the matrix provenance badge read
 * that same stored record — and still withhold honestly when no record exists.
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import McaResultsDashboard from "./McaResultsDashboard";
import {
  MCA_BAR_CHART_PROVENANCE,
  parseMcaBarChart,
  type McaBarChartRecord
} from "../lib/mca/mcaBarChart";
import { DIAGNOSE_SAMPLE_DATASET } from "../lib/maintenance/prescriptiveDictionary";
import { MCA_GROUPED_BAR_VISION_FIXTURE } from "../test/harness/fixtures/mcaGroupedBarFixture";

afterEach(cleanup);

function groupedBarRecord(): McaBarChartRecord {
  const record = parseMcaBarChart(
    MCA_GROUPED_BAR_VISION_FIXTURE.mca_bar_chart
  );
  if (!record) throw new Error("fixture did not produce a bar-chart record");
  return record;
}

function renderDashboard(barChart: McaBarChartRecord | null) {
  return render(
    <McaResultsDashboard
      assetLabel="M-101"
      assetId=""
      barChart={barChart}
      onNewAnalysis={() => {}}
      onSaveWorkOrder={() => {}}
    />
  );
}

function cardFor(label: string): HTMLElement {
  const card = screen.getByText(label).closest("div");
  if (!card) throw new Error(`no card container for ${label}`);
  return card as HTMLElement;
}

function matrixSection(): HTMLElement {
  const section = screen
    .getByText("Motor Health Matrix (Six Fault Zones)")
    .closest("section");
  if (!section) throw new Error("no matrix section");
  return section as HTMLElement;
}

function zoneStatusPanel(): HTMLElement {
  const panel = screen.getByText("Zone Status").closest("div");
  if (!panel) throw new Error("no zone status panel");
  return panel as HTMLElement;
}

describe("MCA-2 dashboard — grouped-bar record drives the fault cards", () => {
  it("renders computed Stator Winding Health and Rotor Bar verdicts, not 'not recorded'", () => {
    renderDashboard(groupedBarRecord());

    const stator = cardFor("Stator Winding Health");
    expect(
      within(stator).getByText(/No stator winding fault pattern/)
    ).toBeTruthy();
    expect(within(stator).getByText(/impedance imbalance 2\.8%/)).toBeTruthy();
    expect(within(stator).queryByText(/not recorded/)).toBeNull();

    const rotor = cardFor("Rotor Bar Integrity");
    expect(within(rotor).getByText(/Inductance imbalance 3\.3%/)).toBeTruthy();
    expect(within(rotor).getByText(/Class 3/)).toBeTruthy();
    expect(within(rotor).queryByText(/not recorded/)).toBeNull();

    // Out of scope this slice: nameplate/HP-gated card stays withheld.
    const contamination = cardFor("Winding Contamination");
    expect(within(contamination).getByText("not recorded for this asset")).toBeTruthy();
  });

  it("populates Zone Status from the stored six-zone derivation", () => {
    renderDashboard(groupedBarRecord());

    const panel = zoneStatusPanel();
    expect(within(panel).queryByText(/No zone status recorded/)).toBeNull();
    expect(within(panel).getByText(/Fault Zone 1/)).toBeTruthy();
    expect(within(panel).getByText(/Fault Zone 6/)).toBeTruthy();
    expect(within(panel).getByText(/2\.79%/)).toBeTruthy();
    expect(within(panel).getAllByText(/Class 3/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/descriptive/).length).toBeGreaterThan(0);
  });

  it("shows the recorded bar-chart provenance in the matrix header, not the sample badge", () => {
    renderDashboard(groupedBarRecord());

    const matrix = matrixSection();
    // Both the header badge and the matrix footnote name the stored provenance.
    expect(
      within(matrix).getAllByText(MCA_BAR_CHART_PROVENANCE).length
    ).toBeGreaterThan(0);
    expect(within(matrix).queryByText(DIAGNOSE_SAMPLE_DATASET)).toBeNull();
    // The axis-read tolerance disclosure stays verbatim.
    expect(
      within(matrix).getByText(/Axis-read tolerance: half the printed minor division/)
    ).toBeTruthy();
  });
});

describe("MCA-2 dashboard — no-data / printed-table record still withholds", () => {
  it("keeps the cards, zone status and sample badge honest with no bar chart", () => {
    // A printed-table MCA run reaches this dashboard with barChart=null. HEAD
    // had no winding/telemetry path here (the cards were hardcoded to the same
    // withhold), so the dashboard must not fabricate a bar-chart verdict.
    renderDashboard(null);

    expect(
      within(cardFor("Stator Winding Health")).getByText(
        "not recorded for this asset"
      )
    ).toBeTruthy();
    expect(
      within(cardFor("Rotor Bar Integrity")).getByText(
        "not recorded for this asset"
      )
    ).toBeTruthy();

    const panel = zoneStatusPanel();
    expect(within(panel).getByText(/No zone status recorded/)).toBeTruthy();
    expect(within(panel).queryByText(/Fault Zone 1/)).toBeNull();

    const matrix = matrixSection();
    expect(within(matrix).getByText(DIAGNOSE_SAMPLE_DATASET)).toBeTruthy();
    expect(within(matrix).queryByText(MCA_BAR_CHART_PROVENANCE)).toBeNull();
    // No fabricated verdict leaks out of the empty record.
    expect(screen.queryByText(/Fault pattern present/)).toBeNull();
    expect(screen.queryByText(/Inductance imbalance/)).toBeNull();
  });
});
