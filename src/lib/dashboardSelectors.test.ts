import { describe, expect, it } from "vitest";
import {
  assetClassTier,
  filteredAssetsByClass,
  zoneDistributionByClass,
  scoredComponentCountByClass,
  notClassifiableCount
} from "./dashboardSelectors";
import type { DashboardPayload } from "../components/Dashboard";

function payload(assets: Array<{ assetId: string; assetName: string; healthScore: number | null; scoreComponents: string; criticality: string | null }>): DashboardPayload {
  return {
    plantName: "Test Plant",
    assetCount: assets.length,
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
    assetHealthScores: assets,
    fleetAggregates: {
      totalAssets: assets.length,
      criticalCount: 0,
      warningCount: 0,
      healthyCount: 0,
      avgHealthIndex: null,
      assetsWithScoresCount: assets.filter((a) => a.healthScore != null).length
    },
    techLanes: [],
    demoSeeded: false
  };
}

describe("dashboardSelectors — class is registry metadata, never health score", () => {
  describe("assetClassTier", () => {
    it("maps stored registry criticality to class tier", () => {
      expect(assetClassTier("Critical")).toBe("A");
      expect(assetClassTier("A")).toBe("A");
      expect(assetClassTier("High")).toBe("BC");
      expect(assetClassTier("B")).toBe("BC");
      expect(assetClassTier("Medium")).toBe("BC");
      expect(assetClassTier("Low")).toBe("BC");
      expect(assetClassTier("C")).toBe("BC");
    });

    it("returns null for unrecorded / absent class", () => {
      expect(assetClassTier(null)).toBeNull();
      expect(assetClassTier(undefined)).toBeNull();
      expect(assetClassTier("")).toBeNull();
      expect(assetClassTier("Unknown")).toBeNull();
    });
  });

  describe("filteredAssetsByClass excludes unrecorded-class assets", () => {
    it("Class A keeps a healthy Class A asset; Class B/C keeps a critical-health Class C asset", () => {
      const data = payload([
        { assetId: "a-1", assetName: "Healthy-Class-A", healthScore: 90, scoreComponents: "overall 1.0", criticality: "A" },
        { assetId: "a-2", assetName: "Critical-Health-Class-C", healthScore: 20, scoreComponents: "overall 9.0", criticality: "C" }
      ]);

      // Healthy Class A asset stays in Class A even though its score is healthy.
      expect(filteredAssetsByClass(data, "Class A").map((a) => a.assetId)).toEqual(["a-1"]);
      // Critical-health Class C asset stays in Class B/C; health score never promotes it to Class A.
      expect(filteredAssetsByClass(data, "Class B/C").map((a) => a.assetId)).toEqual(["a-2"]);
      expect(filteredAssetsByClass(data, "Class A").map((a) => a.assetId)).not.toContain("a-2");
    });

    it("excludes assets whose class is not recorded from class-filtered views", () => {
      const data = payload([
        { assetId: "a-1", assetName: "Recorded-A", healthScore: 30, scoreComponents: "overall 8.0", criticality: "A" },
        { assetId: "a-2", assetName: "Not-Recorded", healthScore: 20, scoreComponents: "overall 9.0", criticality: null }
      ]);

      expect(filteredAssetsByClass(data, "Class A").map((a) => a.assetId)).toEqual(["a-1"]);
      expect(filteredAssetsByClass(data, "Class B/C").map((a) => a.assetId)).toEqual([]);
      // "All" still returns both (not recorded is honest, not hidden).
      expect(filteredAssetsByClass(data, "All").map((a) => a.assetId)).toEqual(["a-1", "a-2"]);
    });
  });

  describe("reconciling note inputs", () => {
    it("notClassifiableCount counts scored assets with no recorded class", () => {
      const data = payload([
        { assetId: "a-1", assetName: "Rec", healthScore: 30, scoreComponents: "overall 8.0", criticality: "A" },
        { assetId: "a-2", assetName: "Unrec-scored", healthScore: 20, scoreComponents: "overall 9.0", criticality: null },
        { assetId: "a-3", assetName: "Unrec-unscored", healthScore: null, scoreComponents: "", criticality: null }
      ]);
      expect(notClassifiableCount(data)).toBe(1);
    });

    it("scoredComponentCountByClass and zoneDistributionByClass reconcile with the not-classifiable note", () => {
      const data = payload([
        { assetId: "a-1", assetName: "Rec-A", healthScore: 90, scoreComponents: "overall 1.0", criticality: "A" },
        { assetId: "a-2", assetName: "Rec-C", healthScore: 40, scoreComponents: "overall 8.0", criticality: "C" },
        { assetId: "a-3", assetName: "Unrec", healthScore: 30, scoreComponents: "overall 7.0", criticality: null }
      ]);

      expect(notClassifiableCount(data)).toBe(1);
      expect(scoredComponentCountByClass(data, "All")).toBe(3);
      expect(scoredComponentCountByClass(data, "Class A")).toBe(1);
      expect(scoredComponentCountByClass(data, "Class B/C")).toBe(1);
      // Class-filtered distribution excludes the not-recorded asset.
      const zones = zoneDistributionByClass(data, "Class A");
      expect(zones.find((z) => z.key === "A")!.count).toBe(1);
    });
  });
});
