// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOilSampleSavePayload } from "../../lib/oilDiagnosticSave";
import OilFerrographyVarnishTab from "./OilFerrographyVarnishTab";

type Row = Record<string, unknown>;

const fetchMock = vi.fn();

function mockRows(rows: Row[]) {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ samples: rows })
  });
}

/** A row with every ferrography / varnish / cleanliness field absent. */
function emptyRow(overrides: Row = {}): Row {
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
    dr_large: null,
    dr_small: null,
    mpc_delta_e: null,
    ruler_percent: null,
    uc_rating: null,
    iso_4um: null,
    iso_6um: null,
    iso_14um: null,
    morph_rubbing: null,
    morph_cutting: null,
    morph_spherical: null,
    morph_fatigue_chunk: null,
    morph_severe_sliding: null,
    morph_corrosive: null,
    morph_nonmetallic: null,
    morph_fibers: null,
    ...overrides
  };
}

function rowFromPayload(
  payload: NonNullable<ReturnType<typeof buildOilSampleSavePayload>>,
  overrides: Row = {}
): Row {
  return {
    id: "sample-1",
    asset_id: payload.assetId,
    sample_date: payload.sampleDate,
    operating_hours: payload.operatingHours,
    iron: payload.iron,
    copper: payload.copper,
    chromium: payload.chromium,
    lead: payload.lead,
    aluminum: payload.aluminum,
    silicon: payload.silicon,
    mpc_delta_e: payload.mpcDeltaE ?? null,
    ruler_percent: payload.rulerPercent ?? null,
    dr_large: payload.drLarge ?? null,
    dr_small: payload.drSmall ?? null,
    uc_rating: payload.ucRating ?? null,
    morph_rubbing: payload.morphology?.rubbing ?? null,
    morph_cutting: payload.morphology?.cutting ?? null,
    morph_spherical: payload.morphology?.spherical ?? null,
    morph_fatigue_chunk: payload.morphology?.fatigue_chunk ?? null,
    morph_severe_sliding: payload.morphology?.severe_sliding ?? null,
    morph_corrosive: payload.morphology?.corrosive ?? null,
    morph_nonmetallic: payload.morphology?.nonmetallic ?? null,
    morph_fibers: payload.morphology?.fibers ?? null,
    ...overrides
  };
}

function historyTable(): HTMLElement {
  const tables = screen.getAllByRole("table");
  return tables[tables.length - 1];
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("OilFerrographyVarnishTab SLICE-AO", () => {
  it("renders the saved facts with per-card provenance and no severity label", async () => {
    const payload = buildOilSampleSavePayload(
      {
        mpcDeltaE: 28.4,
        rulerPercent: 42,
        drLarge: 12.5,
        drSmall: 4.2,
        morphology: { cutting: "moderate" }
      },
      "asset-1",
      "2026-03-01"
    );
    expect(payload).not.toBeNull();
    mockRows([rowFromPayload(payload!)]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getAllByText("28.4").length).toBeGreaterThan(0);
    expect(screen.getAllByText("42%").length).toBeGreaterThan(0);
    expect(screen.getAllByText("12.5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("4.2").length).toBeGreaterThan(0);
    // Raw facts carry a provenance line, never a band/severity verdict.
    expect(screen.getAllByText("Lab-reported").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^(good|monitor|abnormal|critical|healthy|warning)$/i)).toBeNull();
    expect(screen.queryByText(/Varnish Risk Index/)).toBeNull();
    expect(screen.queryByText("WPC")).toBeNull();

    expect(screen.getAllByText("Cutting Wear").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Observed · Moderate").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Operator-observed").length).toBeGreaterThan(0);
    // Categories the operator did not report stay "Not reported", not
    // "Not detected" (absence is not a measured negative).
    expect(screen.getAllByText("Not reported").length).toBeGreaterThan(0);
    expect(screen.getByText(/Operator Observation/)).toBeTruthy();
    expect(screen.queryByText(/none include MPC/)).toBeNull();
  });

  it("flips the empty state honestly once a sample carries section 5 data", async () => {
    mockRows([]);
    const empty = render(<OilFerrographyVarnishTab assetId="asset-1" />);
    expect(await screen.findByText("No Oil Analysis Data")).toBeTruthy();
    empty.unmount();

    mockRows([emptyRow({ id: "iron-only", dr_large: null })]);
    const partial = render(<OilFerrographyVarnishTab assetId="asset-1" />);
    expect(
      await screen.findByText("No Ferrography or Varnish Data")
    ).toBeTruthy();
    expect(
      screen.getByText(/none include MPC, RULER, DR ferrography/)
    ).toBeTruthy();
    partial.unmount();

    const payload = buildOilSampleSavePayload(
      { mpcDeltaE: 19.5, morphology: { fatigue_chunk: "mild" } },
      "asset-1",
      "2026-03-01"
    );
    mockRows([rowFromPayload(payload!, { id: "ferro" })]);
    render(<OilFerrographyVarnishTab assetId="asset-1" />);
    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.queryByText("No Ferrography or Varnish Data")).toBeNull();
    expect(screen.getAllByText("19.5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Observed · Mild").length).toBeGreaterThan(0);
  });

  it("renders no synthetic zero for an all-empty sample", async () => {
    mockRows([emptyRow()]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    // Not enough ferrography facts to draw the panel at all.
    expect(
      await screen.findByText("No Ferrography or Varnish Data")
    ).toBeTruthy();
    expect(screen.queryByText("0.0")).toBeNull();
    expect(screen.queryByText("0%")).toBeNull();
    expect(screen.queryByText("0.00")).toBeNull();
  });

  it("renders a partial sample as recorded value plus 'not recorded' hints", async () => {
    mockRows([emptyRow({ id: "mpc-only", mpc_delta_e: "22.1" })]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getAllByText("22.1").length).toBeGreaterThan(0);
    expect(
      screen.queryByText(/MPC ΔE not recorded on latest sample/)
    ).toBeNull();
    expect(
      screen.getByText(/RULER % not recorded on latest sample — enter via Run/)
    ).toBeTruthy();
    expect(
      screen.getByText(/UC rating not recorded on latest sample — enter via Run/)
    ).toBeTruthy();
    expect(
      screen.getByText(/DR densities not recorded on latest sample/)
    ).toBeTruthy();
    expect(screen.queryByText("0%")).toBeNull();
    expect(screen.queryByText("0.0")).toBeNull();
  });

  it("withholds the cross-signal pairing when the ISO code fails validity", async () => {
    mockRows([
      emptyRow({
        id: "bad-iso",
        iso_4um: 18,
        iso_6um: 22,
        iso_14um: 13,
        mpc_delta_e: 12
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getByText("Cross-Signal Context")).toBeTruthy();
    expect(
      screen.getByText("Withheld — ISO 4406 code failed the validity check")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Withheld — cleanliness side failed the validity check"
      )
    ).toBeTruthy();
    expect(screen.queryByText("Both sides recorded")).toBeNull();
  });

  it("shows the cross-signal pairing when one row carries both sides", async () => {
    mockRows([
      emptyRow({
        id: "both-sides",
        iso_4um: 18,
        iso_6um: 16,
        iso_14um: 13,
        mpc_delta_e: 12,
        ruler_percent: 55
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    expect(screen.getByText("Both sides recorded")).toBeTruthy();
    expect(screen.getAllByText("18/16/13").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Both readings come from this row, not an earlier sample")
    ).toBeTruthy();
    expect(
      screen.queryByText(/Needs ISO 4406 and a varnish or wear reading/)
    ).toBeNull();
    // The paired varnish card repeats the same row's facts.
    expect(screen.getAllByText("MPC ΔE 12.0").length).toBeGreaterThan(0);
    expect(screen.getAllByText("RULER 55%").length).toBeGreaterThan(0);
  });

  it("renders '—' as the paired-card provenance when every numeric wear reading is absent", async () => {
    mockRows([
      emptyRow({
        id: "morph-only",
        iso_4um: 18,
        iso_6um: 16,
        iso_14um: 13,
        morph_cutting: "mild"
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    const card = screen.getByText("Varnish / Wear (Same Sample)")
      .parentElement as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText("—")).toBeTruthy();
    expect(
      within(card).queryByText("Lab-reported / operator-observed")
    ).toBeNull();
  });

  it("keeps the lab/operator provenance when at least one numeric wear reading is present", async () => {
    mockRows([
      emptyRow({
        id: "mpc-only",
        iso_4um: 18,
        iso_6um: 16,
        iso_14um: 13,
        mpc_delta_e: 12,
        morph_cutting: "mild"
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    const card = screen.getByText("Varnish / Wear (Same Sample)")
      .parentElement as HTMLElement;
    expect(
      within(card).getByText("Lab-reported / operator-observed")
    ).toBeTruthy();
  });

  it("tags every history cell with its own provenance", async () => {
    mockRows([
      emptyRow({
        id: "valid-row",
        sample_date: "2026-02-01",
        operating_hours: 200,
        mpc_delta_e: 20,
        ruler_percent: 40,
        dr_large: 3,
        dr_small: 1,
        iso_4um: 17,
        iso_6um: 15,
        iso_14um: 12,
        morph_cutting: "mild"
      }),
      emptyRow({
        id: "bad-row",
        sample_date: "2026-03-01",
        operating_hours: 300,
        mpc_delta_e: -1,
        dr_small: -2
      })
    ]);

    render(<OilFerrographyVarnishTab assetId="asset-1" />);

    expect(await screen.findByText("Ferrography & Varnish")).toBeTruthy();
    const table = within(historyTable());

    // Row 1: lab values with lab provenance, morphology with operator provenance.
    expect(table.getAllByText("Lab-reported").length).toBeGreaterThan(0);
    expect(table.getAllByText("Operator-observed").length).toBeGreaterThan(0);
    expect(table.getByText("Cutting Wear")).toBeTruthy();

    // Row 2: recorded-but-invalid readings keep the raw value and are Withheld.
    expect(table.getByText("-1.0")).toBeTruthy();
    expect(table.getByText("-2.0")).toBeTruthy();
    expect(table.getAllByText("Withheld").length).toBeGreaterThanOrEqual(2);
    // Absent fields stay "—", never "0" or "Lab-reported".
    expect(table.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("does not add new ASTM strings outside the tab's pre-existing citations", () => {
    const tabSource = readFileSync(
      join(
        process.cwd(),
        "src/components/trendAnalyzer/OilFerrographyVarnishTab.tsx"
      ),
      "utf8"
    );
    const inputSource = readFileSync(
      join(process.cwd(), "src/components/OilInputAccordions.tsx"),
      "utf8"
    );
    const modalSource = readFileSync(
      join(process.cwd(), "src/components/trendAnalyzer/AddOilSampleModal.tsx"),
      "utf8"
    );

    // Pre-existing, in-repo citations on this tab are the only ASTM strings.
    expect(tabSource).toContain("ASTM D7843");
    expect(tabSource).toContain("ASTM D6971");

    // Section 5 adds unit labels only — no new standards citations.
    const section5Start = inputSource.indexOf(
      "SECTION 5 — Ferrography & Varnish"
    );
    expect(section5Start).toBeGreaterThan(-1);
    expect(inputSource.slice(section5Start)).not.toContain("ASTM");
    expect(modalSource).not.toContain("ASTM");
  });
});
