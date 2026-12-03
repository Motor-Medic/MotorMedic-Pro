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
  saveEquipmentStore,
  type EquipmentStore
} from "../data/equipmentDb";
import type { RicDataPoint } from "../lib/mca/rotorInfluenceCalculator";
import {
  MCA_RIC_VARIATION_SOURCE
} from "../lib/maintenance/prescriptiveDictionary";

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

type Row = Record<string, unknown>;

function fullRotation(offset = 0): RicDataPoint[] {
  const out: RicDataPoint[] = [];
  for (let angle = 0; angle <= 360; angle += 15) {
    const theta = (angle * Math.PI) / 180;
    out.push({
      angle,
      l12: 10 + offset + 2 * Math.cos(2 * theta),
      l23: 11 + offset,
      l31: 12 + offset
    });
  }
  return out;
}

function mcaRow(
  id: string,
  timestamp: string,
  ricData: RicDataPoint[] | null
): Row {
  return {
    id,
    asset_id: "M-101",
    component: null,
    analysis_type: "mca",
    timestamp,
    health_score: 80,
    primary_fault: "Rotor Influence Check",
    recommendations: [],
    peaks: ricData ? [{ type: "mca", ricData }] : [{ type: "mca" }]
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

async function openRotorTab() {
  render(<TrendAnalyzer selectedAssetId="asset-1" />);
  const cards = await screen.findByTestId("trend-tech-cards");
  fireEvent.click(
    within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
  );
  const tab = await screen.findByRole("button", {
    name: "Rotor Influence Check"
  });
  fireEvent.click(tab);
  await waitFor(() => {
    expect(screen.queryByText("Loading MCA trends…")).toBeNull();
  });
}

describe("SLICE-RIC-1 provenance + disclosure render", () => {
  it("absent series renders withheld labels, no verdict, no percent values", async () => {
    rows = [];
    await openRotorTab();

    // Header provenance badge: withheld when no RIC series stored.
    expect(screen.getAllByText("withheld - no RIC series stored").length).toBeGreaterThan(0);

    // Cards 1-3 carry the withheld label (value and verdict), plus baseline
    // degradation value; all RIC metrics are withheld when no series is stored.
    expect(
      screen.getAllByText("withheld - missing RIC series").length
    ).toBe(7);
    // Baseline card: withheld string, not a percent.
    expect(screen.getByText("No historical RIC baseline stored")).toBeTruthy();

    // No verdict qualification rendered.
    expect(screen.queryByTestId("mca-ric-threshold-provenance")).toBeNull();
    // No percent values: the KPI cells render the withheld label, never a fabricated percent.
    expect(screen.queryAllByText(/\d+\.\d+%/).length).toBe(0);
  });

  it("present series renders derived labels on all six cards, verdict with heuristic qualification, smoothed legend", async () => {
    rows = [
      mcaRow(
        "row-1",
        new Date(Date.now() - 5 * 86400000).toISOString(),
        fullRotation()
      )
    ];
    await openRotorTab();

    // Header provenance badge: recorded (saved MCA telemetry).
    expect(screen.getByText("recorded")).toBeTruthy();

    // Derived labels on cards 1-3.
    expect(
      screen.getByText(
        "derived from stored series (peak-to-peak inductance variation %)"
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        "derived from stored series (mean phase peak-to-peak variation)"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("derived from stored series (peak variance)")
    ).toBeTruthy();

    // Derived labels on cards 5-6 (rendered only when computed).
    expect(
      screen.getByText(
        "derived from stored series (inductance ratio Lmax/Lmin)"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("derived from stored series (spatial 2nd harmonic)")
    ).toBeTruthy();

    // Baseline card: no baseline compared yet -> withheld string.
    expect(screen.getByText("No historical RIC baseline stored")).toBeTruthy();

    // Verdict renders WITH its heuristic qualification (always visible).
    const threshold = screen.getByTestId("mca-ric-threshold-provenance");
    expect(threshold.textContent).toMatch(/in-repo heuristic/i);
    expect(threshold.textContent).toMatch(/4 %/);
    expect(threshold.textContent).toMatch(/7 %/);
    expect(threshold.textContent).toMatch(
      /no IEEE\/NEMA\/vendor rotor-influence severity standard is stored/i
    );

    // Smoothing On (default): smoothed legend.
    expect(
      screen.getByText(/Linear RIC Trace.*smoothed \(derived from stored angles\)/)
    ).toBeTruthy();
  });

  it("toggling smoothing Off flips the trace legend to raw stored angles", async () => {
    rows = [
      mcaRow(
        "row-1",
        new Date(Date.now() - 5 * 86400000).toISOString(),
        fullRotation()
      )
    ];
    await openRotorTab();

    expect(
      screen.getByText(/Linear RIC Trace.*smoothed \(derived from stored angles\)/)
    ).toBeTruthy();

    const toggle = screen.getByRole("button", { name: /3-Pt Smoothing/ });
    expect(toggle).not.toBeNull();
    fireEvent.click(toggle);

    expect(
      screen.getByText(/Linear RIC Trace.*raw stored angles/)
    ).toBeTruthy();
    expect(
      screen.queryByText(/Linear RIC Trace.*smoothed \(derived from stored angles\)/)
    ).toBeNull();
  });

  it("baseline card shows oldest stored trace date when baseline exists", async () => {
    const oldest = new Date(Date.now() - 60 * 86400000).toISOString();
    const newest = new Date(Date.now() - 5 * 86400000).toISOString();
    rows = [
      mcaRow("row-new", newest, fullRotation(0)),
      mcaRow("row-old", oldest, fullRotation(1))
    ];
    await openRotorTab();

    const toggle = screen.getByRole("button", { name: /Compare to Baseline/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    const expectedDate = new Date(oldest).toLocaleDateString();
    expect(
      screen.getByText(`derived vs oldest stored trace (${expectedDate})`)
    ).toBeTruthy();
  });
});
