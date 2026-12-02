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
import { saveEquipmentStore, type EquipmentStore } from "../data/equipmentDb";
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
                ...(voltage
                  ? { kinematics: { voltage } }
                  : { kinematics: {} })
              }
            ]
          }
        ]
      }
    ]
  };
}

type Row = Record<string, unknown>;

function mcaRow(groundwall: Row, overrides: Row = {}): Row {
  return {
    id: "mca-row-1",
    asset_id: "M-101",
    component: null,
    analysis_type: "mca",
    timestamp: NOW,
    health_score: 40,
    primary_fault: "Groundwall Insulation",
    recommendations: [],
    peaks: [
      {
        type: "mca",
        groundwall
      }
    ],
    ...overrides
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

async function openGroundwallTab() {
  render(<TrendAnalyzer selectedAssetId="asset-1" />);
  const cards = await screen.findByTestId("trend-tech-cards");
  fireEvent.click(
    within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
  );
  const tab = await screen.findByRole("button", {
    name: "Groundwall Insulation"
  });
  fireEvent.click(tab);
  await waitFor(() => {
    expect(screen.queryByText("Loading MCA trends…")).toBeNull();
  });
}

const INVALID_IR = {
  ir30sMOmega: 564,
  ir1mMOmega: 4,
  ir10mMOmega: 343,
  testVoltageV: 250,
  insulationClass: "F"
};

const VALID_IR = {
  ir30sMOmega: 2,
  ir1mMOmega: 4,
  ir10mMOmega: 8,
  testVoltageV: 250,
  insulationClass: "F"
};

describe("SLICE-AG Groundwall render honesty", () => {
  it("warns on non-monotonic IR and suppresses the CRITICAL energize verdict", async () => {
    rows = [mcaRow(INVALID_IR)];
    await openGroundwallTab();

    const warning = await screen.findByTestId("mca-gw-data-quality-warning");
    expect(warning.textContent).toContain("non-monotonic");
    expect(warning.textContent).toContain("564");
    expect(warning.textContent).toContain("343");
    expect(warning.textContent).toMatch(/30s \/ 1m \/ 10m entry order/i);

    expect(screen.queryByText(/Do not energize/i)).toBeNull();
    expect(screen.getByTestId("mca-gw-threshold-badge").textContent).toContain(
      "withheld"
    );

    const tempBasis = screen.getByTestId("mca-gw-temp-basis");
    expect(tempBasis.textContent).toContain("uncorrected");
    expect(tempBasis.textContent).toContain("kt=1");

    const leakage = screen.getByTestId("mca-gw-leakage-caveat");
    expect(leakage.textContent).toContain("1m IR");
    expect(leakage.textContent).toContain("Suppressed");
    expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe("---");

    // GW-3c: no nameplate voltage stored → cannot-verify banner; no kV figure in this output
    const guard = screen.getByTestId("mca-gw-voltage-guard");
    expect(guard.textContent).toContain("cannot verify - nameplate kV not stored");
    const body = document.body.textContent ?? "";
    expect(body).not.toContain("0.46 kV");
    expect(body).not.toContain("1.46 M");

    const drawer = screen.getByTestId("mca-gw-kt-drawer");
    expect(drawer.textContent).toContain("R40 = kt");
    expect(drawer.textContent).toContain("passthrough");
    expect(drawer.textContent).toContain("°C-locked");

    expect(screen.queryByText("Healthy Groundwall Insulation")).toBeNull();
    expect(screen.queryByText("IEEE 43 PASS")).toBeNull();
    expect(screen.queryByText("IEEE 43 FAIL")).toBeNull();
  });

  it("shows the voltage-ceiling guard when nameplate voltage is stored", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [mcaRow({ ...VALID_IR, testVoltageV: 1000 })];
    await openGroundwallTab();

    const guard = await screen.findByTestId("mca-gw-voltage-guard");
    expect(guard.textContent).toContain("exceeded");
    expect(guard.textContent).toContain("IEEE 43 maximum 500 V DC");
    expect(guard.textContent).toContain("0.46 kV");
    expect(guard.textContent).toContain("nameplate (stored: kinematics)");

    const badge = screen.getByTestId("mca-gw-threshold-badge");
    expect(badge.textContent).toContain("IEEE 43 PASS");
    expect(badge.textContent).toContain("1.46 MΩ");

    const leakage = screen.getByTestId("mca-gw-leakage-caveat");
    expect(leakage.textContent).toContain("Derived from 1m IR (V/R)");

    // The valid sequence + voltage-rated pass must not recommend de-energizing.
    expect(screen.queryByText(/Do not energize/i)).toBeNull();
  });

  it("renders 'cannot verify - nameplate kV not stored' when nameplate voltage is absent", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();

    const guard = await screen.findByTestId("mca-gw-voltage-guard");
    expect(guard.textContent).toContain("cannot verify - nameplate kV not stored");

    const badge = await screen.findByTestId("mca-gw-threshold-badge");
    expect(badge.textContent).toContain("No IEEE 43 verdict");
    expect(badge.textContent).toContain("nameplate voltage not stored");

    const provenance = screen.getByTestId("mca-gw-threshold-provenance");
    expect(provenance.textContent).toContain("No nameplate voltage stored");

    const body = document.body.textContent ?? "";
    expect(body).not.toContain("0.46 kV");
    expect(body).not.toContain("1.46 M");

    expect(screen.queryByText(/Do not energize/i)).toBeNull();
  });

  it("badges 'withheld - missing IR readings' (not 'nameplate voltage not stored') when kV is stored via kinematics but IR is absent", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [mcaRow({ insulationClass: "F", testVoltageV: 250 })];
    await openGroundwallTab();

    const guard = screen.getByTestId("mca-gw-voltage-guard");
    expect(guard.textContent).toContain("0.46 kV");
    expect(guard.textContent).toContain("nameplate (stored: kinematics)");

    const badge = screen.getByTestId("mca-gw-threshold-badge");
    expect(badge.textContent).toContain("withheld - missing IR readings");
    expect(badge.textContent).not.toContain("nameplate voltage not stored");
  });

  it("GW-3c consistency: no fixture state renders a kV figure together with 'nameplate voltage not stored'", async () => {
    const states: Array<{ store: EquipmentStore; row: Row }> = [
      { store: storeWithVoltage("460 V"), row: mcaRow({ insulationClass: "F", testVoltageV: 250 }) },
      { store: storeWithVoltage("460 V"), row: mcaRow(VALID_IR) },
      { store: storeWithVoltage(), row: mcaRow(VALID_IR) }
    ];
    for (const { store, row } of states) {
      saveEquipmentStore(store);
      rows = [row];
      cleanup();
      await openGroundwallTab();
      const body = document.body.textContent ?? "";
      expect(
        !(body.includes("0.46 kV") && body.includes("nameplate voltage not stored"))
      ).toBe(true);
    }
  });
});

describe("SLICE-GW-2 layout + safety UX", () => {
  const REMINDER =
    "DC insulation tests charge the winding; after a timed test (especially a 10-minute PI test), discharge and ground the winding before handling or re-energizing per IEEE 43.";
  const FOOTNOTE =
    "When IR 1m is very high (clean, dry insulation), PI can be less informative and sensitive to small reading noise - context only, not a verdict.";

  const NO_TIMEPOINTS = {
    ir30sMOmega: 2,
    ir1mMOmega: 4,
    testVoltageV: 250,
    insulationClass: "F"
  };

  it("renders section headers in engineering-workflow order A/B/C", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();

    const body = document.body.textContent ?? "";
    const setup = body.indexOf("Setup & Safety");
    const ratios = body.indexOf("Time-Resistance & Ratios");
    const temp = body.indexOf("Temperature & Curve Audit");
    expect(setup).toBeGreaterThanOrEqual(0);
    expect(ratios).toBeGreaterThanOrEqual(0);
    expect(temp).toBeGreaterThanOrEqual(0);
    expect(setup < ratios && ratios < temp).toBe(true);
  });

  it("hides the static discharge reminder when no 10m/PI field is present", async () => {
    rows = [mcaRow(NO_TIMEPOINTS)];
    await openGroundwallTab();
    expect(screen.queryByText(REMINDER)).toBeNull();
  });

  it("shows the static discharge reminder when a 10m field is present", async () => {
    rows = [mcaRow({ ...VALID_IR, ir10mMOmega: 8 })];
    await openGroundwallTab();
    expect(screen.getByText(REMINDER)).toBeTruthy();
  });

  it("shows the static discharge reminder when a PI field is present", async () => {
    rows = [mcaRow({ ...NO_TIMEPOINTS, pi: 2 })];
    await openGroundwallTab();
    expect(screen.getByText(REMINDER)).toBeTruthy();
  });

  it("places DAR beside the 30s input and PI beside the 1m input in section B", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();

    const body = document.body.textContent ?? "";
    const ir30s = body.indexOf("IR 30s (MΩ)");
    const dar = body.indexOf("Dielectric Absorption (DAR)");
    const ir1m = body.indexOf("IR 1m (MΩ)");
    const pi = body.indexOf("Polarization Index (PI)");
    const ir10m = body.indexOf("IR 10m (MΩ)");
    expect(ir30s).toBeGreaterThanOrEqual(0);
    expect(dar).toBeGreaterThanOrEqual(0);
    expect(ir1m).toBeGreaterThanOrEqual(0);
    expect(pi).toBeGreaterThanOrEqual(0);
    expect(ir10m).toBeGreaterThanOrEqual(0);
    // All IR inputs render in section B before their consuming ratios, with
    // DAR (feeds on 30s+1m) before PI (feeds on 1m+10m) — input pairs colocated
    // with the ratio that consumes them.
    expect(ir30s < dar).toBe(true);
    expect(ir1m < dar).toBe(true);
    expect(ir1m < pi).toBe(true);
    expect(ir10m < pi).toBe(true);
    expect(dar < pi).toBe(true);
  });

  it("renders the static PI footnote in section B", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();
    expect(document.body.textContent).toContain(FOOTNOTE);
  });

  it("renders same-asset context links with correct targets and no composite score", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();

    const context = screen.getByTestId("mca-gw-same-asset-context");
    expect(
      within(context).getByRole("button", { name: "Winding & Phase Balance" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Rotor Influence Check" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Surge Waveforms" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Thermography Trend" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Vibration Trend" })
    ).toBeTruthy();

    const body = document.body.textContent ?? "";
    expect(body).not.toMatch(/composite score/i);
    expect(body).not.toMatch(/merged number/i);
  });
});

describe("SLICE-GW-4 sentinel presence + restore GW-1 curve checklist", () => {
  it("(a) sentinel record: dashes everywhere, no 0.0 MΩ / 0.00 µA / recorded, banner lists all four gaps, checklist all missing", async () => {
    rows = [mcaRow({})];
    await openGroundwallTab();

    const body = document.body.textContent ?? "";

    // Leakage value shows dashes
    expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe("---");

    // No "0.0 MΩ", no "0.00 µA" anywhere
    expect(body).not.toContain("0.0 MΩ");
    expect(body).not.toContain("0.00 µA");

    // The absent message is "withheld - not recorded" (not a "recorded" provenance label)
    expect(body).toContain("withheld - not recorded");

    // Banner lists all four gaps (30s/1m/10m + winding temp) + ceiling blocked
    expect(body).toContain("IR 30s not recorded — gap");
    expect(body).toContain("IR 1m not recorded — gap");
    expect(body).toContain("IR 10m not recorded — gap");
    expect(body).toContain("Winding temp not recorded — gap");
    expect(body).toContain("Ceiling: cannot verify");
    expect(body).toContain("Partial");

    // Curve checklist: all ticks missing
    expect(body).toContain("IR 30s");
    expect(body).toContain("IR 1m");
    expect(body).toContain("IR 10m");
    const missingCount = (body.match(/missing/g) ?? []).length;
    expect(missingCount).toBeGreaterThanOrEqual(3);
  });

  it("(b) genuine recorded-zero: IR card shows 0.0 'recorded', leakage 'blocked - division by zero'", async () => {
    rows = [
      mcaRow(
        { ir1mMOmega: 0, ir10mMOmega: 8, testVoltageV: 250, insulationClass: "F" },
        { telemetry_data: { recordedFields: { ir1m: true } } }
      )
    ];
    await openGroundwallTab();

    const body = document.body.textContent ?? "";
    expect(body).toContain("0.0 MΩ");
    expect(body).toContain("recorded");
    expect(screen.getByTestId("mca-gw-leakage-caveat").textContent).toContain(
      "blocked - division by zero (IR 1m recorded 0)"
    );
    expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe("---");
  });

  it("(c) positive-IR record: numeric derived leakage with derived label", async () => {
    rows = [
      mcaRow({
        ir30sMOmega: 2,
        ir1mMOmega: 4,
        ir10mMOmega: 8,
        testVoltageV: 250,
        insulationClass: "F"
      })
    ];
    await openGroundwallTab();

    expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe(
      "62.50 μA"
    );
    expect(screen.getByTestId("mca-gw-leakage-caveat").textContent).toContain(
      "Derived from 1m IR (V/R)"
    );
  });
});

describe("SLICE-GW-5c Groundwall paste CTA", () => {
  const CLIPBOARD_OK = "IR @ 30s: 450 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 180 MΩ";

  function stubClipboard(text: string) {
    const readText = vi.fn().mockResolvedValue(text);
    vi.stubGlobal("navigator", { clipboard: { readText } });
    return readText;
  }

  it("renders the amber 'No IR readings stored' CTA with a Paste from Clipboard button when no IR is stored", async () => {
    rows = [];
    await openGroundwallTab();

    const cta = screen.getByText(/No IR readings stored/);
    expect(cta).toBeTruthy();
    expect((cta as HTMLElement).className).toContain("text-amber-400");
    expect(screen.getByRole("button", { name: "Paste from Clipboard" })).toBeTruthy();
  });

  it("pastes parsed megger IR values into the grid and marks the source manual", async () => {
    stubClipboard(CLIPBOARD_OK);
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      const ir30s = screen.getByLabelText("IR 30s (MΩ)") as any;
      const ir1m = screen.getByLabelText("IR 1m (MΩ)") as any;
      const ir10m = screen.getByLabelText("IR 10m (MΩ)") as any;
      expect(ir30s.value).toBe("450");
      expect(ir1m.value).toBe("320");
      expect(ir10m.value).toBe("180");
    });
    await waitFor(() => {
      expect(screen.getByText("Manual entry")).toBeTruthy();
    });
  });

  it("shows inline error and leaves grid unchanged when clipboard has no parseable IR", async () => {
    stubClipboard("hello world");
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect(screen.getByText("No IR readings found in clipboard text")).toBeTruthy();
    });
    const ir30s = screen.getByLabelText("IR 30s (MΩ)") as any;
    const ir1m = screen.getByLabelText("IR 1m (MΩ)") as any;
    expect(ir30s.value).toBe("");
    expect(ir1m.value).toBe("");
  });

  it("GW-5d3 (i): partial-IR record shows 30s only, withholds missing 1m/10m, no energize verdict", async () => {
    rows = [
      mcaRow(
        {
          ir30sMOmega: 450,
          ir1mMOmega: 0,
          ir10mMOmega: 0,
          testVoltageV: 250,
          insulationClass: "F"
        },
        { telemetry_data: { recordedFields: { ir30s: true } } }
      )
    ];
    await openGroundwallTab();

    const body = document.body.textContent ?? "";

    // IR raw card: only 30s is real; 1m/10m sentinel 0 withheld
    expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe("---");
    expect(body).toContain("---");
    expect(screen.getByTestId("mca-gw-leakage-caveat").textContent).toContain(
      "withheld - missing IR 1m"
    );

    // No de-energize verdict and no CRITICAL badge
    expect(screen.queryByText(/Do not energize/i)).toBeNull();
    expect(body).not.toContain("CRITICAL");

    // Readiness lists IR 1m and IR 10m gaps (30s present)
    expect(body).toContain("IR 1m not recorded — gap");
    expect(body).toContain("IR 10m not recorded — gap");
    expect(body).not.toContain("IR 30s not recorded — gap");

    // Polarization curve contains only the 30s point; 1m/10m stay withheld
    expect(body).toContain("IR 30s");
    expect(screen.getByText(/IR 1m not recorded/)).toBeTruthy();
    expect(screen.getByText(/IR 10m not recorded/)).toBeTruthy();
  });

  it("GW-5d3 (ii): paste computes DAR 1.78 and PI 1.41 with no withheld chips", async () => {
    stubClipboard("IR @ 30s: 180 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 450 MΩ");
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
      expect((screen.getByLabelText("IR 1m (MΩ)") as any).value).toBe("320");
      expect((screen.getByLabelText("IR 10m (MΩ)") as any).value).toBe("450");
    });

    const body = document.body.textContent ?? "";
    expect(body).toContain("1.78");
    expect(body).toContain("1.41");
    expect(body).not.toContain("withheld");
    expect(screen.queryByText(/Do not energize/i)).toBeNull();
  });

  it("GW-5f (i): rejected readText shows the blocked message, not the empty-parse message", async () => {
    const readText = vi.fn().mockRejectedValue(new Error("clipboard blocked"));
    vi.stubGlobal("navigator", { clipboard: { readText } });
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Clipboard access blocked - close DevTools or other focused windows and retry"
        )
      ).toBeTruthy();
    });
    expect(screen.queryByText("No IR readings found in clipboard text")).toBeNull();
  });

  it("GW-5f (ii): header labels the run being edited with its timestamp", async () => {
    rows = [mcaRow(VALID_IR)];
    await openGroundwallTab();

    const label = screen.getByText(/Editing run:/);
    expect(label.textContent).toContain(`Editing run: ${NOW}`);
  });
});

describe("SLICE-GW-5e Groundwall honesty residuals", () => {
  const CLIPBOARD_OK = "IR @ 30s: 180 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 450 MΩ";

  function stubClipboard(text: string) {
    const readText = vi.fn().mockResolvedValue(text);
    vi.stubGlobal("navigator", { clipboard: { readText } });
    return readText;
  }

  it("GW-5e (i): partial-IR record WITH nameplate stored shows only the withheld chip, no IEEE 43 PASS/FAIL", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [
      mcaRow(
        {
          ir30sMOmega: 450,
          ir1mMOmega: 0,
          ir10mMOmega: 0,
          testVoltageV: 250,
          insulationClass: "F"
        },
        { telemetry_data: { recordedFields: { ir30s: true } } }
      )
    ];
    await openGroundwallTab();

    expect(screen.queryByText("IEEE 43 PASS")).toBeNull();
    expect(screen.queryByText("IEEE 43 FAIL")).toBeNull();

    const badge = screen.getByTestId("mca-gw-threshold-badge");
    expect(badge.textContent).toContain("withheld - missing IR readings");
  });

  it("GW-5e (ii): paste persists the record's nameplate_voltage_v / rated_voltage_v", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    let savedPayload: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/save-analysis-result")) {
          savedPayload = init?.body ? JSON.parse(String(init.body)) : null;
          return jsonResponse({});
        }
        if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
        if (url.startsWith("/api/analysis-results")) {
          return jsonResponse({ results: rows });
        }
        return jsonResponse({});
      })
    );
    stubClipboard(CLIPBOARD_OK);
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
    });
    await waitFor(() => expect(savedPayload).not.toBeNull());

    const telemetry = (savedPayload as Record<string, unknown> | null)?.telemetry_data as
      | Record<string, unknown>
      | undefined;
    const gw = telemetry?.groundwall as Record<string, unknown> | undefined;
    expect(gw?.rated_voltage_v).toBe(460);
    expect(gw?.ratedVoltageV).toBe(460);
  });

  it("GW-5g: paste save body carries ir_1m and ir_10m in telemetry_data.groundwall", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    let savedPayload: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/save-analysis-result")) {
          savedPayload = init?.body ? JSON.parse(String(init.body)) : null;
          return jsonResponse({});
        }
        if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
        if (url.startsWith("/api/analysis-results")) {
          return jsonResponse({ results: rows });
        }
        return jsonResponse({});
      })
    );
    stubClipboard("IR @ 30s: 180 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 450 MΩ");
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
    });
    await waitFor(() => expect(savedPayload).not.toBeNull());

    const telemetry = (savedPayload as Record<string, unknown> | null)?.telemetry_data as
      | Record<string, unknown>
      | undefined;
    const gw = telemetry?.groundwall as Record<string, unknown> | undefined;
    expect(gw?.ir_1m).toBe(320);
    expect(gw?.ir_10m).toBe(450);
    expect(gw?.ir_30s).toBe(180);
    expect(gw?.test_voltage).toBe(0);
  });
});

describe("GW-5i paste -> save -> reload survival", () => {
  function stubClipboard(text: string) {
    const readText = vi.fn().mockResolvedValue(text);
    vi.stubGlobal("navigator", { clipboard: { readText } });
    return readText;
  }

  it("GW-5i: one paste reloads as the same grid values and DAR/PI", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    let savedPayload: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/save-analysis-result")) {
          savedPayload = init?.body
            ? (JSON.parse(String(init.body)) as Record<string, unknown>)
            : null;
          return jsonResponse({});
        }
        if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
        if (url.startsWith("/api/analysis-results")) {
          // Serve back exactly what the paste save wrote.
          const saved = savedPayload as Record<string, unknown> | null;
          const telemetry = saved?.telemetry_data as
            | Record<string, unknown>
            | undefined;
          if (!telemetry) return jsonResponse({ results: [] });
          return jsonResponse({
            results: [
              mcaRow((telemetry.groundwall ?? {}) as Row, {
                telemetry_data: telemetry
              })
            ]
          });
        }
        return jsonResponse({});
      })
    );
    stubClipboard("IR @ 30s: 180 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 450 MΩ");
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: "Paste from Clipboard" }));
    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
    });
    await waitFor(() => expect(savedPayload).not.toBeNull());

    // Reload: unmount, then rebuild from the row the save produced.
    cleanup();
    await openGroundwallTab();

    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
    });
    const gridValues = screen
      .getAllByRole("spinbutton")
      .map((el) => (el as HTMLInputElement).value);
    expect(gridValues).toEqual(expect.arrayContaining(["180", "320", "450"]));
    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("1.78");
    expect(bodyText).toContain("1.41");
  });
});

describe("GW-5j manual groundwall edits persist", () => {
  it("changing the IR 1m input fires a debounced save whose body carries the new ir_1m", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    let savedPayload: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/save-analysis-result")) {
          savedPayload = init?.body ? JSON.parse(String(init.body)) : null;
          return jsonResponse({});
        }
        if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
        if (url.startsWith("/api/analysis-results")) {
          return jsonResponse({ results: rows });
        }
        return jsonResponse({});
      })
    );
    rows = [];
    await openGroundwallTab();

    const ir1m = screen.getByLabelText("IR 1m (MΩ)") as HTMLInputElement;
    fireEvent.change(ir1m, { target: { value: "777" } });

    await waitFor(() => expect(savedPayload).not.toBeNull(), { timeout: 5000 });

    const telemetry = (savedPayload as Record<string, unknown> | null)?.telemetry_data as
      | Record<string, unknown>
      | undefined;
    const gw = telemetry?.groundwall as Record<string, unknown> | undefined;
    expect(gw?.ir_1m).toBe(777);
  });

  it("TA-C6c: textarea apply fills grid and fires save carrying ir_1m and ir_10m", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    let savedPayload: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/save-analysis-result")) {
          savedPayload = init?.body ? JSON.parse(String(init.body)) : null;
          return jsonResponse({});
        }
        if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
        if (url.startsWith("/api/analysis-results")) {
          return jsonResponse({ results: rows });
        }
        return jsonResponse({});
      })
    );
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: /Type\/Paste/ }));
    const textarea = screen.getByPlaceholderText(/IR @ 30s:/);
    fireEvent.change(textarea, {
      target: {
        value: "IR @ 30s: 180 MΩ\nIR @ 1 min: 320 MΩ\nIR @ 10 min: 450 MΩ"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
    });
    await waitFor(() => expect(savedPayload).not.toBeNull());

    const telemetry = (savedPayload as Record<string, unknown> | null)?.telemetry_data as
      | Record<string, unknown>
      | undefined;
    const gw = telemetry?.groundwall as Record<string, unknown> | undefined;
    expect(gw?.ir_1m).toBe(320);
    expect(gw?.ir_10m).toBe(450);
  });
});

describe("SLICE-TA-C6b analysis run selector", () => {
  const OLDER_RUN = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const SECOND_IR = {
    ir30sMOmega: 1,
    ir1mMOmega: 8,
    ir10mMOmega: 16,
    testVoltageV: 250,
    insulationClass: "F"
  };

  it("switching SELECT RUN re-renders the Groundwall values from that saved run", async () => {
    rows = [
      mcaRow(VALID_IR, {
        id: "run-newest",
        timestamp: NOW,
        telemetry_data: { source: "vision" }
      }),
      mcaRow(SECOND_IR, {
        id: "run-older",
        timestamp: OLDER_RUN,
        telemetry_data: { source: "manual" }
      })
    ];
    await openGroundwallTab();

    // Default = newest saved run: 1m IR 4 MΩ → 250 V / 4 MΩ = 62.50 μA
    await waitFor(() => {
      expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe(
        "62.50 μA"
      );
    });

    const select = screen.getByLabelText("Select Run") as HTMLSelectElement;
    expect(select.value).toBe("run-newest");

    const options = Array.from(select.options);
    expect(options).toHaveLength(2);
    expect(options[0].textContent).toContain("vision");
    expect(options[1].textContent).toContain("manual");

    fireEvent.change(select, { target: { value: "run-older" } });

    // Same tab, other stored run: 1m IR 8 MΩ → 31.25 μA
    await waitFor(() => {
      expect(screen.getByTestId("mca-gw-leakage-value").textContent).toBe(
        "31.25 μA"
      );
    });
    expect(screen.getByText(/Editing run:/).textContent).toContain(OLDER_RUN);
  });
});

describe("TA-C6d accept separator-style megger text", () => {
  it("parses single-line ' / '-separated IR text into all three timepoints", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [];
    await openGroundwallTab();

    fireEvent.click(screen.getByRole("button", { name: /Type\/Paste/ }));
    const textarea = screen.getByPlaceholderText(/IR @ 30s:/);
    fireEvent.change(textarea, {
      target: {
        value: "IR @ 30s: 180 MΩ / IR @ 1 min: 320 MΩ / IR @ 10 min: 450 MΩ"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect((screen.getByLabelText("IR 30s (MΩ)") as any).value).toBe("180");
      expect((screen.getByLabelText("IR 1m (MΩ)") as any).value).toBe("320");
      expect((screen.getByLabelText("IR 10m (MΩ)") as any).value).toBe("450");
    });
  });
});

describe("TA-C5 degradation vs prior run", () => {
  const OLDER = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  it("renders WARNING verdict when IR drops 20%+ vs prior run", async () => {
    rows = [
      mcaRow(VALID_IR, { id: "run-newest", timestamp: NOW }),
      mcaRow({ ...VALID_IR, ir1mMOmega: 5 }, { id: "run-older", timestamp: OLDER })
    ];
    await openGroundwallTab();

    const panel = await screen.findByTestId("mca-gw-degradation-vs-prior");
    expect(panel.textContent).toContain("Significant degradation");
    expect(panel.textContent).toContain("schedule inspection");
  });

  it("renders the no-prior-run empty state with a single saved run", async () => {
    rows = [mcaRow(VALID_IR, { id: "run-only", timestamp: NOW })];
    await openGroundwallTab();

    const empty = await screen.findByTestId("mca-gw-degradation-empty");
    expect(empty.textContent).toContain(
      "No prior run to compare - trend appears after the next measured test."
    );
    expect(screen.queryByTestId("mca-gw-degradation-vs-prior")).toBeNull();
  });
});

describe("SLICE-SW surge waveform readiness", () => {
  it("shows exactly one empty-state element and banner lists all four columns with no surge series", async () => {
    rows = [];
    render(<TrendAnalyzer selectedAssetId="asset-1" />);
    const cards = await screen.findByTestId("trend-tech-cards");
    fireEvent.click(
      within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
    );
    await waitFor(() => {
      expect(screen.queryByText("Loading MCA trends…")).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Surge Waveforms" }));
    await waitFor(() => {
      expect(screen.getByText(/Surge readiness/m)).toBeTruthy();
    });

    const banner = await screen.findByText(
      /Surge readiness — missing prerequisites/
    );
    const bannerContainer = banner.closest("div");
    expect(bannerContainer?.textContent).toContain("Time");
    expect(bannerContainer?.textContent).toContain("V12");
    expect(bannerContainer?.textContent).toContain("V23");
    expect(bannerContainer?.textContent).toContain("V31");

    const emptyStates = screen.getAllByText("Comparative Surge Waveforms");
    expect(emptyStates).toHaveLength(1);
  });
});

describe("SW-2 surge test-voltage adequacy", () => {
  async function openSurgeTab() {
    render(<TrendAnalyzer selectedAssetId="asset-1" />);
    const cards = await screen.findByTestId("trend-tech-cards");
    fireEvent.click(
      within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
    );
    await waitFor(() => {
      expect(screen.queryByText("Loading MCA trends…")).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Surge Waveforms" }));
    await screen.findByTestId("mca-surge-voltage-adequacy");
  }

  it("warns when the entered test voltage is below peak operating voltage", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [];
    await openSurgeTab();

    const testV = screen.getByLabelText("Test Voltage (V)");
    fireEvent.change(testV, { target: { value: "250" } });

    await waitFor(() => {
      expect(
        screen.getByTestId("mca-surge-voltage-adequacy").textContent
      ).toContain("below peak operating voltage - insufficient stress");
    });
  });

  it("shows the unverified chip and no numeric verdict when nameplate voltage is not stored", async () => {
    saveEquipmentStore(storeWithVoltage());
    rows = [];
    await openSurgeTab();

    const card = screen.getByTestId("mca-surge-voltage-adequacy");
    expect(card.textContent).toContain(
      "unverified - nameplate voltage not stored"
    );
    expect(card.textContent).not.toMatch(/\bNORMAL\b|\bWARNING\b/);
  });
});

describe("SW-3 pairwise surge audit", () => {
  function surgeRow(
    waveform: SurgeDataPoint[],
    testVoltageV: number | null = null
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
          surge: { waveform, test_voltage_v: testVoltageV, ear: 3.2 }
        }
      ]
    };
  }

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

  it("renders the %WD for a synthetic series with a known area difference", async () => {
    // V12 = 100, V23 = 50, V31 = 50 constant -> pair V12-V23 area difference = 50%
    const waveform: SurgeDataPoint[] = [];
    for (let t = 0; t <= 1000; t += 10) {
      waveform.push({ time: t, v12: 100, v23: 50, v31: 50 });
    }
    rows = [surgeRow(waveform)];
    await openSurgeTab();
    await waitFor(() => {
      expect(screen.getByText(/Pairwise Surge Audit/)).toBeTruthy();
    });
    expect(screen.getByText(/50\.00/)).toBeTruthy();
  });

  it("renders the WARNING turn-to-turn suspect for a frequency-shifted series", async () => {
    // Frequency-shifted series: V12 runs at 1000 Hz with double amplitude while
    // V23 / V31 run at 1100 Hz. Pair V12-V23 has ~45% area difference (>10% WD)
    // and the pairs are frequency-shifted -> WARNING turn-to-turn suspect.
    const waveform: SurgeDataPoint[] = [];
    const twoPi = 2 * Math.PI;
    for (let t = 0; t <= 5000; t += 10) {
      const s = t / 1e6;
      waveform.push({
        time: t,
        v12: 2 * Math.sin(twoPi * 1000 * s),
        v23: Math.sin(twoPi * 1100 * s),
        v31: Math.sin(twoPi * 1100 * s)
      });
    }
    rows = [surgeRow(waveform)];
    await openSurgeTab();
    await waitFor(() => {
      expect(screen.getAllByText(/turn-to-turn suspect/).length).toBeGreaterThan(0);
    });
  });
});

describe("SW-4 pulse-to-pulse / stepped-voltage withheld row", () => {
  it("withholds pulse-to-pulse with no stepped series stored and keeps same-asset cross-links", async () => {
    saveEquipmentStore(storeWithVoltage("460 V"));
    rows = [];
    render(<TrendAnalyzer selectedAssetId="asset-1" />);
    const cards = await screen.findByTestId("trend-tech-cards");
    fireEvent.click(
      within(cards).getByRole("button", { name: /Motor Circuit Analysis/ })
    );
    const tab = await screen.findByRole("button", { name: "Surge Waveforms" });
    fireEvent.click(tab);

    const row = await screen.findByText("Pulse-to-Pulse / Stepped-Voltage");
    const rowText = row.closest("div")?.parentElement?.textContent ?? "";
    expect(rowText).toContain("withheld - no stepped-voltage series stored");
    expect(rowText).toContain("stepped-voltage series");
    expect(rowText).toContain("per-step peak voltages");
    expect(rowText).toContain("step count");
    expect(rowText).toContain(
      "Phase pairs are not a stepped-voltage sweep and are never used to infer pulse-to-pulse rise."
    );

    const context = screen.getByTestId("mca-surge-same-asset-context");
    expect(
      screen.getByTestId("mca-surge-same-asset-caption").textContent
    ).toBe("cross-tab presence only - no merged score");
    expect(
      within(context).getByRole("button", { name: "Winding & Phase Balance" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Groundwall Insulation" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Thermography Trend" })
    ).toBeTruthy();
    expect(
      within(context).getByRole("button", { name: "Vibration Trend" })
    ).toBeTruthy();
  });
});

describe("TA-C17 Export CSV wired to stored run data", () => {
  it("yields a CSV containing a real stored value from the selected run and not the sample placeholder", async () => {
    rows = [mcaRow(VALID_IR, { id: "run-csv-1", timestamp: NOW })];
    await openGroundwallTab();

    let capturedBlob: Blob | null = null;
    const createObjectURL = vi.spyOn(URL, "createObjectURL");
    createObjectURL.mockImplementation((blob: Blob) => {
      capturedBlob = blob;
      return "mock-url";
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
      void this;
    });

    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));

    expect(capturedBlob).not.toBeNull();
    const csv = await (capturedBlob as Blob).text();
    expect(csv).toContain("M-101");
    expect(csv).toContain("4");
    expect(csv).not.toContain("Sample CSV export data");
  });
});
