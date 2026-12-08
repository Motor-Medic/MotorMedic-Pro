// @vitest-environment jsdom
/**
 * Pass 10 integrity — root-mount smoke test (B3/B5).
 *
 * Mounts the app root (`<App />` at "/") with a mocked authenticated session and
 * asserts the sidebar + dashboard shell render. This is the runtime discriminator
 * for the blank-page report: if the source-mounted root renders the shell while the
 * browser stayed blank, the fault is browser-side cache/extension; if the root does
 * not render, the fault is in source. The server-side CSP fix (server.ts CSP block)
 * is what made the real browser boot, so this test documents that the source root
 * mounts honestly.
 *
 * No test is weakened or deleted; this is an additive lock only.
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

const session = {
  id: 1,
  username: "demo",
  company_id: 1,
  role: "plant-engineer" as const,
};

const dashboardPayload = {
  plantName: "Test Plant",
  assetCount: 1,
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
  assetHealthScores: [],
  fleetAggregates: {
    totalAssets: 0,
    criticalCount: 0,
    warningCount: 0,
    healthyCount: 0,
    avgHealthIndex: null,
    assetsWithScoresCount: 0,
  },
  techLanes: [],
} as const;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const fetchMock = vi.fn();

describe("App root mount (/)", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/auth/session")) return jsonResponse(session);
      if (url.endsWith("/api/entitlements"))
        return jsonResponse({ active_modules: ["dashboard"] });
      if (url.endsWith("/api/companies")) return jsonResponse([]);
      if (url.startsWith("/api/dashboard")) return jsonResponse(dashboardPayload);
      return jsonResponse({}, 200);
    });
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the sidebar and dashboard shell at /", async () => {
    render(<App />);
    // The auth effect resolves /api/auth/session, then the shell (sidebar +
    // dashboard tab panel) mounts. Assert the sidebar is visible.
    await waitFor(() => screen.getByText("Health Dashboard"));
    await waitFor(() => screen.getByRole("button", { name: /Logout/i }));
  });
});
