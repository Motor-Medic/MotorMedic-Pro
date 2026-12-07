// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../Dashboard";
import { type DashboardPayload } from "../Dashboard";

const basePayload: DashboardPayload = {
  plantName: "Test Plant",
  assetCount: 1,
  fleetHealthScore: 82,
  highAlerts: 0,
  warningAlerts: 0,
  unacknowledgedAlerts: 1,
  scheduledWorkOrders: 0,
  unassignedWorkOrders: 0,
  financialRisk: null,
  techCoverage: [],
  aiBriefing: null,
  badActors: [],
  liveAlarms: [
    {
      id: "alarm-1",
      name: "P-101",
      zone: "Zone A",
      detail: "High vibration",
      severity: "warning",
      acknowledged: false,
      assetId: "asset-1",
      tech: null,
      firstSeen: "2026-01-01T00:00:00Z",
      lastSeen: "2026-01-01T00:00:00Z"
    }
  ],
  healthZones: { A: 1, B: 0, C: 0, D: 0 },
  recentAnalyses: [],
  correlationData: [],
  assetHealthScores: [
    { assetId: "asset-1", assetName: "P-101", healthScore: 82, scoreComponents: "vibration", criticality: null }
  ],
  fleetAggregates: {
    totalAssets: 1,
    criticalCount: 0,
    warningCount: 0,
    healthyCount: 1,
    avgHealthIndex: 82,
    assetsWithScoresCount: 1
  },
  techLanes: []
};

const fetchMock = vi.fn();

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("Alarm acknowledge wiring (Pass 4)", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/dashboard")) {
        return jsonResponse(basePayload);
      }
      if (/^\/api\/alerts\/.+\/acknowledge$/.test(url)) {
        return jsonResponse({ success: true, alert: { id: "alarm-1", acknowledged: true } });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("acknowledges an alarm via tenant-scoped POST /api/alerts/:id/acknowledge and flips the row to Acknowledged", async () => {
    render(
      <Dashboard
        companyId={1}
        onNavigate={() => {}}
        onStartQuickAnalysis={() => {}}
        onAddAsset={() => {}}
        initialData={basePayload}
        initialLoading={false}
      />
    );

    // Live Alarm Feed renders with an unacknowledged row.
    await waitFor(() => expect(screen.getByText(/Live Alarm Feed/)).toBeTruthy());
    const unacked = screen.getByRole("button", { name: /^Unacknowledged$/ });

    fireEvent.click(unacked);

    // After the acknowledge round trip, the row shows Acknowledged.
    await waitFor(() => expect(screen.getByText(/Acknowledged/)).toBeTruthy());

    // The tenant-scoped acknowledge endpoint was invoked with POST.
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/alerts\/alarm-1\/acknowledge$/),
      expect.objectContaining({ method: "POST" })
    );
  });
});
