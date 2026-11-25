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
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs", () => ({
  default: ""
}));

import TrendAnalyzer from "./TrendAnalyzer";
import {
  saveEquipmentStore,
  type EquipmentStore
} from "../data/equipmentDb";
import type { SurgeDataPoint } from "../lib/mca/surgeCalculator";

const NOW = new Date().toISOString();

function storeWithVoltage(voltage?: string): EquipmentStore {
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
            components: [
              {
                id: "comp-1",
                name: "Drive-End Motor",
                ...(voltage ? { kinematics: { voltage } } : { kinematics: {} })
              }
            ]
          }
        ]
      }
    ]
  };
}

type Row = Record<string, unknown>;

function surgeRow(
  waveform: SurgeDataPoint[] | null,
  testVoltageV: number | null,
  ear: number | null = null
): Row {
  return {
    id: "mca-surge-row",
    asset_id: "M-101",
    component: null,
    analysis_type: "mca",
    timestamp: NOW,
    health_score: 70,
    primary_fault: "Surge",
    recommendations: [],
    peaks: [
      {
        type: "mca",
        surge: {
          waveform,
          test_voltage_v: testVoltageV,
          ear,
          peak_error_ratio: null
        }
      }
    ]
  };
}

/** Alternating peaks with troughs: a genuine stored decaying envelope. */
function decayingWaveform(): SurgeDataPoint[] {
  const peaks = [1000, 700, 490, 343, 240, 168, 118, 82];
  const out: SurgeDataPoint[] = [];
  let t = 0;
  for (const peak of peaks) {
    out.push({ time: t, v12: peak, v23: peak * 0.99, v31: peak * 0.98 });
    t += 1;
    out.push({ time: t, v12: 0, v23: 0, v31: 0 });
    t += 1;
  }
  return out;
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
  saveEquipmentStore(storeWithVoltage());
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

async function openSurgeTab() {
  render(<TrendAnalyzer selectedAssetId="asset-1" />);
  const cards = await screen.findByTestId("trend-tech-cards");
  fireEvent.click(
    within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
  );
  const tab = await screen.findByRole("button", { name: "Surge Waveforms" });
  fireEvent.click(tab);
  await waitFor(() => {
    expect(screen.queryByText("Loading MCA trends…")).toBeNull();
  });
}

describe("SLICE-SW-1 Surge provenance + ceiling gating", () => {
  it("(a) empty state: withheld labels, no verdict", async () => {
    await openSurgeTab();

    const badge = screen.getByTestId("mca-surge-header-badge");
    expect(badge.textContent).toContain("withheld - no surge series stored");
    expect(screen.queryByText(/^\d+\.\d+%$/)).toBeNull();
    expect(screen.queryByTestId("mca-surge-damping")).toBeNull();
  });

  it("(b) manualEar-only: assumed labels on EAR + health, no waveform-derived claim", async () => {
    rows = [];
    await openSurgeTab();

    const manualInput = screen.getByLabelText(/Manual Area Difference \(%\)/i);
    fireEvent.change(manualInput, { target: { value: "3.2" } });
    await waitFor(() => expect(screen.getByText(/3\.20%/)).toBeTruthy());

    expect(screen.getByTestId("mca-surge-header-badge").textContent).toContain(
      "withheld - no surge series stored"
    );
    expect(
      screen.getByText(
        "assumed - manual Area Difference (%) entry, no stored waveform"
      )
    ).toBeTruthy();
    expect(screen.queryByText(/multi-point samples/)).toBeNull();
    expect(screen.queryByText(/derived from stored waveform/)).toBeNull();
  });

  it("(c) waveform present: derived labels incl. damping", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [surgeRow(decayingWaveform(), null)];
    await openSurgeTab();

    expect(screen.getByTestId("mca-surge-header-badge").textContent).toContain(
      "recorded"
    );
    expect(screen.getByText(/derived from stored waveform \(multi-point samples\)/)).toBeTruthy();
    expect(screen.getByText(/derived - log decrement from stored samples/)).toBeTruthy();
  });

  it("(d) guard applicable: blocked strings replace verdicts and no EAR percent renders", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [surgeRow(decayingWaveform(), 2500)];
    await openSurgeTab();

    const guard = await screen.findByTestId("mca-surge-voltage-guard");
    expect(guard.textContent).toContain("exceeded");

    expect(screen.queryByText(/\d+\.\d+%/)).toBeNull();
    expect(
      screen.getAllByText("blocked - IEEE 522 test-voltage ceiling exceeded")
    ).toHaveLength(6);
  });
});
