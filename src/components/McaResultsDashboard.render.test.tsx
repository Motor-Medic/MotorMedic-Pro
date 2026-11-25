// @vitest-environment jsdom
/**
 * Slice MCA-2 / MCA-3 — dashboard read-side wiring.
 *
 * The grouped-bar record carries the per-zone unbalance the Motor Health Matrix
 * renders; a winding-only record carries its phase triplets in
 * peaks[0].winding with no grouped-bar report. These DOM contracts prove the
 * sibling Automated Fault Algorithm cards, the Zone Status panel and the matrix
 * provenance badge read those stored records — and still withhold honestly
 * when neither exists.
 */
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import McaResultsDashboard, {
  MCA_SECTION_PROVENANCE_LABELS
} from "./McaResultsDashboard";
import {
  MCA_BAR_CHART_PROVENANCE,
  parseMcaBarChart,
  type McaBarChartRecord
} from "../lib/mca/mcaBarChart";
import type { SavedAnalysisResult } from "../lib/analysisPersistence";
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

/**
 * Winding-only saved row: peaks[0].winding carries the phase triplets and no
 * bar_chart exists. phaseR is the all-zero unmeasured sentinel.
 */
function windingOnlyRecord(): SavedAnalysisResult {
  return {
    id: "winding-only-1",
    asset_id: "M-101",
    component: "Motor",
    timestamp: "2026-11-20T12:00:00.000Z",
    health_score: null,
    primary_fault: null,
    fault_list: [],
    peaks: [
      {
        type: "mca",
        winding: {
          phaseZ: [4.17, 4, 4],
          phaseL: [1.67, 1.59, 1.59],
          phaseFi: [84, 83, 83],
          phaseR: [0, 0, 0]
        }
      }
    ],
    spectrum_image_url: null,
    recommendations: [],
    financial_impact: {},
    analysis_type: "mca"
  };
}

/** Every triplet is the all-zero unmeasured sentinel. */
function allZeroWindingRecord(): SavedAnalysisResult {
  const record = windingOnlyRecord();
  return {
    ...record,
    id: "winding-all-zero-1",
    peaks: [
      {
        type: "mca",
        winding: {
          phaseZ: [0, 0, 0],
          phaseL: [0, 0, 0],
          phaseFi: [0, 0, 0],
          phaseR: [0, 0, 0]
        }
      }
    ]
  };
}

function renderDashboard(
  barChart: McaBarChartRecord | null,
  selectedAnalysis: SavedAnalysisResult | null = null
) {
  return render(
    <McaResultsDashboard
      assetLabel="M-101"
      assetId=""
      barChart={barChart}
      selectedAnalysis={selectedAnalysis}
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

function algorithmsSection(): HTMLElement {
  const section = screen
    .getByText("Automated Fault Algorithms")
    .closest("section");
  if (!section) throw new Error("no algorithms section");
  return section as HTMLElement;
}

function badgeText(section: HTMLElement, expected: string): string {
  const el = within(section).getByText(expected);
  expect(el.textContent).toBe(expected);
  return el.textContent;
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
    const algorithms = algorithmsSection();
    // Both section badges agree on the vision-extracted bar-chart provenance.
    const matrixBadge = badgeText(matrix, MCA_SECTION_PROVENANCE_LABELS.vision);
    const algorithmsBadge = badgeText(
      algorithms,
      MCA_SECTION_PROVENANCE_LABELS.vision
    );
    expect(matrixBadge).toBe(algorithmsBadge);
    expect(within(matrix).queryByText(DIAGNOSE_SAMPLE_DATASET)).toBeNull();
    expect(
      within(algorithms).queryByText(DIAGNOSE_SAMPLE_DATASET)
    ).toBeNull();
    // The axis-read tolerance disclosure stays verbatim.
    expect(
      within(matrix).getByText(/Axis-read tolerance: half the printed minor division/)
    ).toBeTruthy();
  });
});

describe("MCA-2 dashboard — no-data / printed-table record still withholds", () => {
  it("keeps the cards, zone status and sample badge honest with no bar chart", () => {
    // A printed-table MCA run reaches this dashboard with barChart=null and no
    // saved winding row, so the dashboard must not fabricate a bar-chart or
    // winding verdict.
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
    const algorithms = algorithmsSection();
    // Both section badges agree on the sample dataset with no stored records.
    const matrixBadge = badgeText(matrix, MCA_SECTION_PROVENANCE_LABELS.sample);
    const algorithmsBadge = badgeText(
      algorithms,
      MCA_SECTION_PROVENANCE_LABELS.sample
    );
    expect(matrixBadge).toBe(algorithmsBadge);
    expect(within(matrix).queryByText(MCA_BAR_CHART_PROVENANCE)).toBeNull();
    expect(
      within(algorithms).queryByText(MCA_BAR_CHART_PROVENANCE)
    ).toBeNull();
    // No fabricated verdict leaks out of the empty record.
    expect(screen.queryByText(/Fault pattern present/)).toBeNull();
    expect(screen.queryByText(/Inductance imbalance/)).toBeNull();
  });
});

describe("MCA-3 dashboard — winding-only stored phases drive the fault cards", () => {
  it("renders verdicts computed from stored phase triplets when no bar chart exists", () => {
    renderDashboard(null, windingOnlyRecord());

    const stator = cardFor("Stator Winding Health");
    expect(
      within(stator).getByText(/No stator winding fault pattern/)
    ).toBeTruthy();
    expect(within(stator).getByText(/impedance imbalance 2\.8%/)).toBeTruthy();
    expect(
      within(stator).getByText(/phase-angle unbalance 0\.8%/)
    ).toBeTruthy();
    expect(within(stator).queryByText(/not recorded/)).toBeNull();

    const rotor = cardFor("Rotor Bar Integrity");
    expect(within(rotor).getByText(/Inductance imbalance 3\.3%/)).toBeTruthy();
    expect(within(rotor).getByText(/Class 3/)).toBeTruthy();
    expect(within(rotor).queryByText(/not recorded/)).toBeNull();

    // Out of scope this slice: nameplate/HP-gated card stays withheld.
    expect(
      within(cardFor("Winding Contamination")).getByText(
        "not recorded for this asset"
      )
    ).toBeTruthy();
  });

  it("lists Z / L / angle unbalance in Zone Status and withholds the all-zero R triplet", () => {
    renderDashboard(null, windingOnlyRecord());

    const panel = zoneStatusPanel();
    expect(within(panel).queryByText(/No zone status recorded/)).toBeNull();
    expect(
      within(panel).getByText("Impedance (Z) unbalance")
    ).toBeTruthy();
    expect(
      within(panel).getByText("Inductance (L) unbalance")
    ).toBeTruthy();
    expect(within(panel).getByText("Phase-angle unbalance")).toBeTruthy();
    expect(
      within(panel).getByText("Phase resistance (R) unbalance")
    ).toBeTruthy();

    // Z and L come from their stored triplets; R is the all-zero sentinel and
    // must read "not recorded", never 0%.
    expect(within(panel).getByText(/2\.79% · Class 3/)).toBeTruthy();
    expect(within(panel).getByText(/3\.3% · Class 3/)).toBeTruthy();
    expect(within(panel).getByText("0.8%")).toBeTruthy();
    expect(within(panel).getByText("not recorded")).toBeTruthy();
    expect(within(panel).queryByText(/^0%$/)).toBeNull();
    expect(within(panel).queryByText(/^0\.0+%$/)).toBeNull();
    // Bar-chart zone labels never appear on the winding path.
    expect(within(panel).queryByText(/Fault Zone 1/)).toBeNull();
  });

  it("badges stored phase provenance and states the grouped-bar report is missing", () => {
    renderDashboard(null, windingOnlyRecord());

    const matrix = matrixSection();
    const algorithms = algorithmsSection();
    // Both section badges agree on the stored winding provenance.
    const matrixBadge = badgeText(
      matrix,
      MCA_SECTION_PROVENANCE_LABELS.stored
    );
    const algorithmsBadge = badgeText(
      algorithms,
      MCA_SECTION_PROVENANCE_LABELS.stored
    );
    expect(matrixBadge).toBe(algorithmsBadge);
    expect(within(matrix).queryByText(DIAGNOSE_SAMPLE_DATASET)).toBeNull();
    expect(
      within(algorithms).queryByText(DIAGNOSE_SAMPLE_DATASET)
    ).toBeNull();
    expect(
      within(matrix).getByText(/no grouped-bar report was stored/)
    ).toBeTruthy();
    expect(within(matrix).queryByText(/run an MCA analysis/)).toBeNull();
  });
});

describe("MCA-3 dashboard — all-zero triplets are absent, never 0%", () => {
  it("withholds the cards, zone rows and sample badge for an all-zero winding row", () => {
    renderDashboard(null, allZeroWindingRecord());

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
    expect(within(panel).queryByText(/^0%$/)).toBeNull();

    const matrix = matrixSection();
    const algorithms = algorithmsSection();
    // Both section badges agree on the sample dataset with no usable stored data.
    const matrixBadge = badgeText(matrix, MCA_SECTION_PROVENANCE_LABELS.sample);
    const algorithmsBadge = badgeText(
      algorithms,
      MCA_SECTION_PROVENANCE_LABELS.sample
    );
    expect(matrixBadge).toBe(algorithmsBadge);
    expect(
      within(matrix).queryByText(MCA_SECTION_PROVENANCE_LABELS.stored)
    ).toBeNull();
    expect(
      within(algorithms).queryByText(MCA_SECTION_PROVENANCE_LABELS.stored)
    ).toBeNull();
    expect(screen.queryByText(/Fault pattern present/)).toBeNull();
    expect(screen.queryByText(/Inductance imbalance/)).toBeNull();
  });
});
