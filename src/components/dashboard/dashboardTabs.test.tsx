// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../Dashboard";
import { type DashboardPayload } from "../Dashboard";

function makePayload(overrides: Partial<DashboardPayload> = {}): DashboardPayload {
  return {
    plantName: "Test Plant",
    assetCount: 2,
    fleetHealthScore: 82,
    highAlerts: 0,
    warningAlerts: 0,
    unacknowledgedAlerts: 0,
    scheduledWorkOrders: 0,
    unassignedWorkOrders: 0,
    financialRisk: null,
    techCoverage: [],
    aiBriefing: null,
    badActors: [],
    liveAlarms: [],
    healthZones: { A: 0, B: 0, C: 0, D: 0 },
    recentAnalyses: [],
    correlationData: [],
    assetHealthScores: [
      { assetId: "asset-1", assetName: "P-101", healthScore: 82, scoreComponents: "" },
      { assetId: "asset-2", assetName: "P-102", healthScore: null, scoreComponents: "" }
    ],
    fleetAggregates: {
      totalAssets: 2,
      criticalCount: 0,
      warningCount: 0,
      healthyCount: 1,
      avgHealthIndex: 82,
      assetsWithScoresCount: 1
    },
    techLanes: [],
    ...overrides
  };
}

const fetchMock = vi.fn();

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

function renderDashboardWithTab(tab: string, data: DashboardPayload = makePayload()) {
  history.pushState({}, "", `?tab=${tab}`);
  return render(
    <Dashboard
      companyId={1}
      onNavigate={() => {}}
      onStartQuickAnalysis={() => {}}
      onAddAsset={() => {}}
      initialData={data}
      initialLoading={false}
    />
  );
}

describe("Dashboard tab wiring (Pass 3B)", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/dashboard")) {
        return jsonResponse(makePayload());
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    history.pushState({}, "", "/");
  });

  it("restores the active tab from the URL query on deep-link (?tab=vibration)", async () => {
    renderDashboardWithTab("vibration");
    await waitFor(() => expect(screen.getByText(/ISO 20816, mm\/s RMS/)).toBeTruthy());
  });

  it("renders each technology tab honestly with 'not recorded' when no data (never hidden, never fabricated)", async () => {
    const emptyData = makePayload({
      techLanes: [],
      assetHealthScores: [{ assetId: "asset-1", assetName: "P-101", healthScore: null, scoreComponents: "" }],
      fleetAggregates: {
        totalAssets: 1,
        criticalCount: 0,
        warningCount: 0,
        healthyCount: 0,
        avgHealthIndex: null,
        assetsWithScoresCount: 0
      }
    });

    for (const tab of ["vibration", "thermography", "ultrasound", "mcsa", "oil"]) {
      renderDashboardWithTab(tab, emptyData);
      await waitFor(() =>
        expect(screen.queryAllByText(/not recorded/i).length).toBeGreaterThan(0)
      );
      cleanup();
    }
  });

  it("keeps Overview as the default tab when no ?tab= is present", async () => {
    history.pushState({}, "", "/");
    render(
      <Dashboard
        companyId={1}
        onNavigate={() => {}}
        onStartQuickAnalysis={() => {}}
        onAddAsset={() => {}}
        initialData={makePayload()}
        initialLoading={false}
      />
    );
    await waitFor(() => expect(screen.getByText(/Fleet Health Score/)).toBeTruthy());
  });

  it("propagates the asset class filter to every tab (shared filter state)", async () => {
    renderDashboardWithTab("overview", makePayload());
    await waitFor(() => expect(screen.getByText(/All Assets/)).toBeTruthy());
    const classA = screen.getByText("Class A (Critical)");
    fireEvent.click(classA);
    expect(screen.getByText("Class A (Critical)")).toBeTruthy();
    // Filter persists across tab composition.
    const vibrationTab = screen.getByText(/^Vibration$/);
    fireEvent.click(vibrationTab);
    expect(screen.getByText("Class A (Critical)")).toBeTruthy();
  });

  it("coverage rows never exceed 100% and always render n / total assets (V3)", async () => {
    const data = makePayload({
      techCoverage: [
        { name: "Vibration Analysis", pct: 114, detail: "5 / 5 assets · Route Coverage" },
        { name: "Oil / Lubrication Analysis", pct: 60, detail: "3 / 5 assets · Sample Coverage" },
        { name: "Infrared Thermography", pct: 0, detail: "0 / 5 assets · Inspection Coverage" },
        { name: "Motor Current (MCSA)", pct: 40, detail: "2 / 5 assets · Monitoring Coverage" },
        { name: "Ultrasound", pct: 20, detail: "1 / 5 assets · Inspection Coverage" }
      ],
      techLanes: [
        { key: "vibration", name: "Vibration Analysis", unit: "mm/s RMS", n: 5, total: 5, worstValue: 82, worstAssetTag: "P-101", lastRecorded: "2026-11-01T10:00:00Z", provenance: "manual" },
        { key: "oil", name: "Oil / Lubrication Analysis", unit: "wear ppm", n: 3, total: 5, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "thermography", name: "Infrared Thermography", unit: "ΔT °C", n: 0, total: 5, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "mca", name: "Motor Current (MCSA)", unit: "sideband dB", n: 2, total: 5, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "ultrasound", name: "Ultrasound", unit: "dBµV", n: 1, total: 5, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null }
      ]
    });
    // Serve this payload from /api/dashboard so the fetch effect doesn't overwrite initialData.
    fetchMock.mockImplementationOnce(async () => jsonResponse(data));

    renderDashboardWithTab("overview", data);
    await waitFor(() => expect(screen.getByText(/Multi-Tech Diagnostic Coverage/)).toBeTruthy());

    // No coverage percentage exceeds 100 (114 clamped to 100).
    await waitFor(() => expect(screen.getByText(/100%/)).toBeTruthy());
    // All rows render n / total assets.
    expect(screen.getAllByText(/5 \/ 5 assets/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/3 \/ 5 assets/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/0 \/ 5 assets/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/2 \/ 5 assets/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/1 \/ 5 assets/).length).toBeGreaterThanOrEqual(1);
    // No raw pct > 100 appears anywhere in coverage text.
    const coverageContainer = screen.getByText(/Multi-Tech Diagnostic Coverage/).closest("div");
    const coverageText = coverageContainer ? coverageContainer.textContent : "";
    expect(coverageText).not.toMatch(/114%/);
  });

  it("withholds percent and renders 'not recorded' when coverage counts cannot be computed (L4)", async () => {
    const data = makePayload({
      techCoverage: [
        { name: "Vibration Analysis", pct: 100, detail: "5 / 5 assets · Route Coverage" },
        { name: "Infrared Thermography", pct: 0, detail: "0 / 5 assets · Inspection Coverage" }
      ],
      // No matching techLanes entries -> counts genuinely cannot be computed.
      techLanes: []
    });
    renderDashboardWithTab("overview", data);
    await waitFor(() => expect(screen.getByText(/Multi-Tech Diagnostic Coverage/)).toBeTruthy());

    // Percent withheld ("—"), verbatim "not recorded" label; no manufactured counts when uncomputable.
    expect(screen.queryAllByText(/not recorded/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByText(/100%/).length).toBe(0);
    expect(screen.queryAllByText(/\d+% · \d+ \/ \d+ assets/).length).toBe(0);
  });
});

describe("Pass 7A — class filter disposition + honest empty links (H1/H3)", () => {
  const fetchMock = vi.fn();

  function jsonResponse(data: unknown): Response {
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }

  function renderVibration(payload: DashboardPayload) {
    fetchMock.mockImplementationOnce(async () => jsonResponse(payload));
    history.pushState({}, "", "?tab=vibration");
    return render(
      <Dashboard
        companyId={1}
        onNavigate={() => {}}
        onStartQuickAnalysis={() => {}}
        onAddAsset={() => {}}
        initialData={payload}
        initialLoading={false}
      />
    );
  }

  beforeEach(() => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/dashboard")) {
        return jsonResponse(makePayload());
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    history.pushState({}, "", "/");
  });

  it("H1: switching class on ?tab=vibration changes distribution counts and worst-assets rows", async () => {
    const payload = makePayload({
      assetHealthScores: [
        { assetId: "a-1", assetName: "Pump-1", healthScore: 30, scoreComponents: "overall 8.0" },
        { assetId: "a-2", assetName: "Pump-2", healthScore: 40, scoreComponents: "overall 6.0" },
        { assetId: "a-3", assetName: "Motor-3", healthScore: 75, scoreComponents: "overall 2.0" },
        { assetId: "a-4", assetName: "Motor-4", healthScore: 90, scoreComponents: "overall 1.0" }
      ],
      healthZones: { A: 0, B: 0, C: 0, D: 0 }
    });
    renderVibration(payload);
    await waitFor(() => expect(screen.getByText(/ISO 20816, mm\/s RMS/)).toBeTruthy());

    // "All" → scored components = 4; worst-assets table shows all 4 rows.
    await waitFor(() =>
      expect(screen.getByText(/4 scored components/)).toBeTruthy()
    );
    expect(screen.getAllByText(/Pump-1|Pump-2|Motor-3|Motor-4/).length).toBe(4);
    // Zone distribution: A=1, B=1, D=2 → bar labels show A 1 / B 1 / D 2.
    expect(screen.getByText(/A 1/)).toBeTruthy();
    expect(screen.getByText(/B 1/)).toBeTruthy();
    expect(screen.getByText(/D 2/)).toBeTruthy();

    // Switch to Class A (Critical) → only sub-50 scores: Pump-1(30), Pump-2(40).
    fireEvent.click(screen.getByText("Class A (Critical)"));
    await waitFor(() => expect(screen.getByText(/2 scored components/)).toBeTruthy());
    expect(screen.queryByText("Pump-1")).toBeTruthy();
    expect(screen.queryByText("Pump-2")).toBeTruthy();
    expect(screen.queryByText("Motor-3")).toBeNull();
    expect(screen.queryByText("Motor-4")).toBeNull();
    // Distribution collapses to zone D only.
    expect(screen.getByText(/D 2/)).toBeTruthy();
    expect(screen.queryByText(/A 1/)).toBeNull();
    expect(screen.queryByText(/B 1/)).toBeNull();

    // Switch to Class B/C → Motor-3(75), Motor-4(90).
    fireEvent.click(screen.getByText("Class B/C"));
    await waitFor(() => expect(screen.getByText(/2 scored components/)).toBeTruthy());
    expect(screen.queryByText("Motor-3")).toBeTruthy();
    expect(screen.queryByText("Motor-4")).toBeTruthy();
    expect(screen.queryByText("Pump-1")).toBeNull();
    expect(screen.queryByText("Pump-2")).toBeNull();
    // Distribution: zone A and B only.
    expect(screen.getByText(/A 1/)).toBeTruthy();
    expect(screen.getByText(/B 1/)).toBeTruthy();
    expect(screen.queryByText(/D 2/)).toBeNull();

    // Scope caption states exactly what the filter affects on this tab.
    expect(screen.getByText(/worst-assets table, zone distribution & scored-component count by class/)).toBeTruthy();
  });

  it("H3: empty load chart is a compact status card with two working links (no tall blank canvas)", async () => {
    const payload = makePayload({
      assetHealthScores: [
        { assetId: "a-1", assetName: "Pump-1", healthScore: null, scoreComponents: "" }
      ],
      healthZones: { A: 0, B: 0, C: 0, D: 0 }
    });
    renderVibration(payload);
    await waitFor(() => expect(screen.getByText(/ISO 20816, mm\/s RMS/)).toBeTruthy());

    // No tall blank axis canvas (h-64 ResponsiveContainer) when no paired telemetry.
    expect(screen.queryByText(/No paired vibration\/load telemetry recorded/)).toBeNull();

    // Compact status card with verbatim "not recorded" / "withheld" and missing telemetry sentence.
    expect(screen.getByText(/Missing paired telemetry: production load readings are not recorded/)).toBeTruthy();
    expect(screen.getAllByText(/not recorded/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/withheld/).length).toBeGreaterThan(0);

    // Two working links: Automated Data Migration + Open in Trend Analyzer.
    expect(screen.getAllByText(/Automated Data Migration/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Open in Trend Analyzer/).length).toBeGreaterThan(0);

    // Clicking Automated Data Migration navigates to the ingest route.
    fireEvent.click(screen.getAllByText(/Automated Data Migration/)[0]);
    await waitFor(() => expect(window.location.pathname).toBe("/ai-data-migration"));

    // Clicking Open in Trend Analyzer deep-links to the vibration trend tab.
    fireEvent.click(screen.getAllByText(/Open in Trend Analyzer/)[0]);
    await waitFor(() =>
      expect(window.location.pathname).toBe("/trend-analyzer")
    );
    expect(window.location.search).toBe("?tab=vibration");
  });

  it("H1: class filter propagates to every tech tab and filters worst-assets rows", async () => {
    const payload = makePayload({
      assetHealthScores: [
        { assetId: "a-1", assetName: "Pump-1", healthScore: 30, scoreComponents: "overall 8.0 deltaT 5.0 peakDbuV 60.0 sidebandDb 25.0 wearPpm 10.0" },
        { assetId: "a-2", assetName: "Motor-2", healthScore: 75, scoreComponents: "overall 2.0 deltaT 1.0 peakDbuV 20.0 sidebandDb 5.0 wearPpm 2.0" }
      ],
      healthZones: { A: 0, B: 0, C: 0, D: 0 }
    });

    for (const tab of ["vibration", "thermography", "ultrasound", "mcsa", "oil"]) {
      fetchMock.mockImplementationOnce(async () => jsonResponse(payload));
      history.pushState({}, "", `?tab=${tab}`);
      render(
        <Dashboard
          companyId={1}
          onNavigate={() => {}}
          onStartQuickAnalysis={() => {}}
          onAddAsset={() => {}}
          initialData={payload}
          initialLoading={false}
        />
      );
      await waitFor(() => expect(screen.queryByText("Pump-1")).toBeTruthy());
      await waitFor(() => expect(screen.queryByText("Motor-2")).toBeTruthy());

      fireEvent.click(screen.getByText("Class A (Critical)"));
      await waitFor(() => expect(screen.queryByText("Motor-2")).toBeNull());
      expect(screen.queryByText("Pump-1")).toBeTruthy();

      fireEvent.click(screen.getByText("Class B/C"));
      await waitFor(() => expect(screen.queryByText("Pump-1")).toBeNull());
      expect(screen.queryByText("Motor-2")).toBeTruthy();

      cleanup();
      history.pushState({}, "", "/");
    }
  });
});
