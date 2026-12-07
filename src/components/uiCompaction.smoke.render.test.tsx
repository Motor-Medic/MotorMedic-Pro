// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "./Toast";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn()
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: ""
}));

import Dashboard from "./Dashboard";
import DiagnosisLogs from "./DiagnosisLogs";
import WorkQueue from "./WorkQueue";
import AlertsControl from "./AlertsControl";
import AnomalyBoard from "./AnomalyBoard";
import EquipmentExplorer from "./EquipmentExplorer";
import { saveEquipmentStore, type EquipmentStore } from "../data/equipmentDb";

function emptyStore(): EquipmentStore {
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
    routes: []
  };
}

function noReadingsPayload() {
  return {
    plantName: "Test Plant",
    assetCount: 2,
    fleetHealthScore: null,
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
      { assetId: "asset-1", assetName: "P-101", healthScore: null, scoreComponents: "", criticality: null },
      { assetId: "asset-2", assetName: "P-102", healthScore: null, scoreComponents: "", criticality: null }
    ],
    fleetAggregates: {
      totalAssets: 2,
      criticalCount: 0,
      warningCount: 0,
      healthyCount: 0,
      avgHealthIndex: null,
      assetsWithScoresCount: 0
    },
    techLanes: []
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

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  saveEquipmentStore(emptyStore());
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/dashboard")) return jsonResponse(noReadingsPayload());
      if (url.startsWith("/api/diagnosis-logs")) return jsonResponse({ logs: [] });
      if (url.startsWith("/api/route-queue"))
        return jsonResponse({
          queue: { active: [], awaiting_review: [], closed: [], unassigned: [] },
          counts: { active: 0, awaiting_review: 0, closed: 0, unassigned: 0 },
          empty: true
        });
      if (url.startsWith("/api/alerts")) return jsonResponse({ alerts: [] });
      if (url.startsWith("/api/anomaly-board"))
        return jsonResponse({
          board: {
            items: [],
            counts: { HIGH: 0, MEDIUM: 0, LOW: 0 },
            openCount: 0,
            totalRiskIndex: 0,
            modules: [],
            empty: true
          },
          empty: true
        });
      if (url.startsWith("/api/hierarchy"))
        return jsonResponse({
          plants: [],
          units: [],
          routes: [],
          collection_points: [],
          assets: [],
          components: []
        });
      if (url.startsWith("/api/tenant-settings")) return jsonResponse({});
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
});

function renderWithToast(ui: React.ReactElement) {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

function expectNoTallDashedVoid() {
  const tallSizes = ["h-64", "h-80", "h-96"];
  const voids = Array.from(document.querySelectorAll("*")).filter((el) => {
    const cls = el.getAttribute("class") || "";
    return /border-dashed/.test(cls) && tallSizes.some((s) => cls.includes(s));
  });
  expect(voids).toHaveLength(0);
}

function expectNoConsoleError() {
  expect(console.error).not.toHaveBeenCalled();
}

describe("TA-C26 compaction regression guard", () => {
  it("Dashboard: compact empty-state rows, no tall dashed void, no console.error", async () => {
    renderWithToast(
      <Dashboard
        companyId={1}
        onNavigate={() => {}}
        onStartQuickAnalysis={() => {}}
        onAddAsset={() => {}}
        initialData={noReadingsPayload()}
        initialLoading={false}
      />
    );
    await waitFor(() => {
      expect(screen.getByText("No risk estimate yet")).toBeTruthy();
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });

  it("DiagnosisLogs: compact empty-state row, no tall dashed void, no console.error", async () => {
    renderWithToast(<DiagnosisLogs />);
    await waitFor(() => {
      expect(screen.getByText("No diagnosis logs recorded")).toBeTruthy();
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });

  it("WorkQueue: compact empty-state row, no tall dashed void, no console.error", async () => {
    renderWithToast(<WorkQueue />);
    await waitFor(() => {
      expect(screen.getByText(/No routes are checked out right now/)).toBeTruthy();
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });

  it("AlertsControl: compact empty-state row, no tall dashed void, no console.error", async () => {
    renderWithToast(<AlertsControl />);
    await waitFor(() => {
      expect(screen.getByText(/none recorded/)).toBeTruthy();
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });

  it("AnomalyBoard: compact empty-state row, no tall dashed void, no console.error", async () => {
    renderWithToast(<AnomalyBoard />);
    await waitFor(() => {
      expect(
        screen.getByText(/No open anomalies recorded for this tenant yet/)
      ).toBeTruthy();
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });

  it("EquipmentExplorer: compact empty-state row, no tall dashed void, no console.error", async () => {
    renderWithToast(<EquipmentExplorer />);
    await waitFor(() => {
      expect(screen.getAllByText(/No assets in Equipment DB/).length).toBeGreaterThan(0);
    });
    expectNoTallDashedVoid();
    expectNoConsoleError();
  });
});
