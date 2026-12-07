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
      await waitFor(() => expect(screen.getByText(/not recorded/i)).toBeTruthy());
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
