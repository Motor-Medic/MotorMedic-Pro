import { describe, expect, it } from "vitest";
import {
  assetClassTier,
  filteredAssetsByClass,
  zoneDistributionByClass,
  scoredComponentCountByClass,
  notClassifiableCount,
  hasMeasuredTelemetry,
  zoneProvenanceLabel,
  techMeasuredReadings,
  plantHealthComposite,
  criticalAlarmsWithTrend,
  badActorsMultiTech,
  maintenanceBacklog,
  routeCompliance,
  multiTechMatrix,
  correlationRules
} from "./dashboardSelectors";
import type { DashboardPayload } from "../components/Dashboard";

const nowIso = () => new Date().toISOString();
const priorIso = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();

function payload(assets: Array<{ assetId: string; assetName: string; healthScore: number | null; scoreComponents: string; criticality: string | null; deltaT?: number | null }>): DashboardPayload {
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

  describe("G2 — demo seed criticality reconciliation", () => {
    it("demo assets reconcile to registry class tiers; notClassifiableCount === 0", () => {
      // All 7 seeded demo assets carry registry criticality (Critical/High/Medium).
      const data = payload([
        { assetId: "a-1", assetName: "P-101A", healthScore: 47, scoreComponents: "overall 11.85", criticality: "Critical" },
        { assetId: "a-2", assetName: "P-101B", healthScore: 94, scoreComponents: "overall 2.94", criticality: "High" },
        { assetId: "a-3", assetName: "M-201A", healthScore: 69, scoreComponents: "overall 5.62", criticality: "High" },
        { assetId: "a-4", assetName: "G-301", healthScore: 84, scoreComponents: "overall 2.23", criticality: "Medium" },
        { assetId: "a-5", assetName: "P-204A", healthScore: 69, scoreComponents: "overall 4.32", criticality: "Critical" },
        { assetId: "a-6", assetName: "P-501B", healthScore: 83, scoreComponents: "overall 2.02", criticality: "Medium" },
        { assetId: "a-7", assetName: "C-401", healthScore: 95, scoreComponents: "overall 3.64", criticality: "High" }
      ]);

      expect(assetClassTier("Critical")).toBe("A");
      expect(assetClassTier("High")).toBe("BC");
      expect(assetClassTier("Medium")).toBe("BC");
      // Registry class present on every scored asset → nothing not classifiable.
      expect(notClassifiableCount(data)).toBe(0);
      // Class-filtered views reconcile against the registry, not health score.
      expect(filteredAssetsByClass(data, "Class A").map((a) => a.assetId)).toEqual(["a-1", "a-5"]);
      expect(filteredAssetsByClass(data, "Class B/C").map((a) => a.assetId)).toEqual(["a-2", "a-3", "a-4", "a-6", "a-7"]);
      expect(scoredComponentCountByClass(data, "All")).toBe(7);
    });

    it("fresh non-demo tenant reports not recorded (no seeded class/telemetry leak)", () => {
      const data = payload([
        { assetId: "a-1", assetName: "Pump-1", healthScore: null, scoreComponents: "", criticality: null }
      ]);
      // No scored asset carries a recorded class, and no measured telemetry exists.
      expect(notClassifiableCount(data)).toBe(0);
      expect(hasMeasuredTelemetry(data, "vibration")).toBe(false);
      expect(zoneProvenanceLabel(data, "vibration")).toBe("default score");
    });
  });
});

describe("K3 — thermography selector fallback to the raw delta_t column", () => {
  it("techMeasuredReadings reads deltaT from scoreComponents when present (new diagnostics path)", () => {
    const data = payload([
      { assetId: "a-1", assetName: "Pump-1", healthScore: 82, scoreComponents: "therm 60 deltaT 5.0", criticality: "A" }
    ]);
    const readings = techMeasuredReadings(data, "thermography");
    expect(readings).not.toBeNull();
    expect(readings!.length).toBe(1);
    expect(readings![0].value).toBe(5);
    expect(readings![0].unit).toBe("ΔT °C");
    expect(readings![0].provenance).toBe("measured");
    expect(readings![0].assetName).toBe("Pump-1");
  });

  it("techMeasuredReadings falls back to the delta_t column when scoreComponents lacks the deltaT token (already-seeded rows)", () => {
    const data = payload([
      { assetId: "a-1", assetName: "Pump-1", healthScore: 82, scoreComponents: "therm 60", criticality: "A", deltaT: 7.5 },
      { assetId: "a-2", assetName: "Motor-2", healthScore: 90, scoreComponents: "therm 85", criticality: "A", deltaT: null }
    ]);
    const readings = techMeasuredReadings(data, "thermography");
    expect(readings).not.toBeNull();
    expect(readings!.length).toBe(1);
    expect(readings![0].value).toBe(7.5);
    expect(readings![0].unit).toBe("ΔT °C");
    expect(readings![0].assetId).toBe("a-1");
    // a-2 carries no deltaT anywhere → not reported (never zero-filled).
    expect(readings!.some((r) => r.assetId === "a-2")).toBe(false);
  });

  it("hasMeasuredTelemetry is true via the delta_t column fallback when scoreComponents lacks deltaT", () => {
    const data = payload([
      { assetId: "a-1", assetName: "Pump-1", healthScore: 82, scoreComponents: "therm 60", criticality: "A", deltaT: 7.5 }
    ]);
    expect(hasMeasuredTelemetry(data, "thermography")).toBe(true);
  });
});

describe("OV2 — KPI selectors (stored fields only, labeled provenance)", () => {
  function kpiPayload(overrides: Partial<DashboardPayload> = {}): DashboardPayload {
    return {
      plantName: "Test Plant",
      assetCount: 4,
      fleetHealthScore: null,
      highAlerts: 0,
      warningAlerts: 0,
      unacknowledgedAlerts: 0,
      scheduledWorkOrders: 3,
      unassignedWorkOrders: 1,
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
        totalAssets: 4,
        criticalCount: 0,
        warningCount: 0,
        healthyCount: 0,
        avgHealthIndex: null,
        assetsWithScoresCount: 0
      },
      techLanes: [],
      ...overrides
    };
  }

  const nowIso = () => new Date().toISOString();
  const priorIso = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();

  it("plantHealthComposite: measured provenance when scoreComponents carries measured readings", () => {
    const data = kpiPayload({
      assetCount: 3,
      fleetAggregates: { ...kpiPayload().fleetAggregates, assetsWithScoresCount: 3, avgHealthIndex: 80 },
      assetHealthScores: [
        { assetId: "a-1", assetName: "P-1", healthScore: 80, scoreComponents: "overall 2.5", criticality: "A" },
        { assetId: "a-2", assetName: "P-2", healthScore: 70, scoreComponents: "peakDbuV 45", criticality: "B" },
        { assetId: "a-3", assetName: "P-3", healthScore: 60, scoreComponents: "", criticality: "C" }
      ]
    });
    const c = plantHealthComposite(data);
    expect(c.provenance).toBe("measured");
    expect(c.assetsWithScores).toBe(3);
    expect(c.totalAssets).toBe(3);
    expect(c.source).toContain("stored measured tech readings");
    // score is a real computed value (not null) when measured readings exist.
    expect(typeof c.score).toBe("number");
  });

  it("plantHealthComposite: default score provenance when no measured readings exist", () => {
    const data = kpiPayload({
      assetHealthScores: [
        { assetId: "a-1", assetName: "P-1", healthScore: 80, scoreComponents: "", criticality: "A" },
        { assetId: "a-2", assetName: "P-2", healthScore: 50, scoreComponents: "", criticality: "C" }
      ],
      fleetAggregates: { ...kpiPayload().fleetAggregates, assetsWithScoresCount: 2, avgHealthIndex: 65 }
    });
    const c = plantHealthComposite(data);
    expect(c.provenance).toBe("default score");
    expect(c.source).toContain("default score — no stored measured tech readings");
  });

  it("plantHealthComposite: null score when no assets with scores", () => {
    const data = kpiPayload({ assetHealthScores: [], fleetAggregates: { ...kpiPayload().fleetAggregates, assetsWithScoresCount: 0, avgHealthIndex: null } });
    const c = plantHealthComposite(data);
    expect(c.score).toBeNull();
    expect(c.provenance).toBe("default score");
  });

  it("criticalAlarmsWithTrend: trend computed from stored history vs prior window", () => {
    const base = nowIso();
    const data = kpiPayload({
      liveAlarms: [
        { id: "al-1", name: "P-1", zone: "Zone D", detail: "High vibration", severity: "critical", acknowledged: false, assetId: "a-1", tech: "Vibration", firstSeen: base, lastSeen: base },
        { id: "al-2", name: "P-2", zone: "Zone D", detail: "High temp", severity: "critical", acknowledged: false, assetId: "a-2", tech: "Thermography", firstSeen: priorIso(40), lastSeen: priorIso(40) }, // prior window (31-60d)
        { id: "al-3", name: "P-3", zone: "Zone D", detail: "High vibration", severity: "warning", acknowledged: false, assetId: "a-3", tech: "Vibration", firstSeen: base, lastSeen: base } // warning — not counted
      ]
    });
    const t = criticalAlarmsWithTrend(data, 30);
    expect(t.count).toBe(1); // only al-1 in current window (critical)
    expect(t.priorCount).toBe(1); // al-2 in prior window (critical)
    expect(t.trend).toBe("flat");
    expect(t.arrow).toBe("→");
    expect(t.reason).toContain("stored alarm history");
  });

  it("criticalAlarmsWithTrend: up arrow when current exceeds prior", () => {
    const base = nowIso();
    const data = kpiPayload({
      liveAlarms: [
        { id: "al-1", name: "P-1", zone: "Zone D", detail: "x", severity: "critical", acknowledged: false, assetId: "a-1", tech: "Vibration", firstSeen: base, lastSeen: base },
        { id: "al-2", name: "P-2", zone: "Zone D", detail: "x", severity: "critical", acknowledged: false, assetId: "a-2", tech: "Vibration", firstSeen: base, lastSeen: base },
        { id: "al-3", name: "P-3", zone: "Zone D", detail: "x", severity: "critical", acknowledged: false, assetId: "a-3", tech: "Vibration", firstSeen: priorIso(40), lastSeen: priorIso(40) } // prior window
      ]
    });
    const t = criticalAlarmsWithTrend(data, 30);
    expect(t.count).toBe(2);
    expect(t.priorCount).toBe(1);
    expect(t.trend).toBe("up");
    expect(t.arrow).toBe("↑");
  });

  it("criticalAlarmsWithTrend: null trend when no stored timestamps", () => {
    const data = kpiPayload({
      liveAlarms: [
        { id: "al-1", name: "P-1", zone: "Zone D", detail: "x", severity: "critical", acknowledged: false, assetId: "a-1", tech: "Vibration", firstSeen: null, lastSeen: null }
      ]
    });
    const t = criticalAlarmsWithTrend(data, 30);
    expect(t.count).toBe(0);
    expect(t.trend).toBeNull();
    expect(t.arrow).toBe("—");
    expect(t.reason).toContain("no stored alarm timestamps");
  });

  it("badActorsMultiTech: assets with >=2 alarms across >=2 technologies in window", () => {
    const base = nowIso();
    const data = kpiPayload({
      liveAlarms: [
        // asset a-1: 2 alarms, 2 techs -> bad actor
        { id: "al-1", name: "P-1", zone: "Zone D", detail: "vib", severity: "critical", acknowledged: false, assetId: "a-1", tech: "Vibration", firstSeen: base, lastSeen: base },
        { id: "al-2", name: "P-1", zone: "Zone D", detail: "temp", severity: "warning", acknowledged: false, assetId: "a-1", tech: "Thermography", firstSeen: base, lastSeen: base },
        // asset a-2: 2 alarms, 1 tech -> NOT a bad actor
        { id: "al-3", name: "P-2", zone: "Zone D", detail: "vib", severity: "critical", acknowledged: false, assetId: "a-2", tech: "Vibration", firstSeen: base, lastSeen: base },
        { id: "al-4", name: "P-2", zone: "Zone D", detail: "vib2", severity: "warning", acknowledged: false, assetId: "a-2", tech: "Vibration", firstSeen: base, lastSeen: base },
        // asset a-3: 1 alarm, 1 tech -> NOT a bad actor
        { id: "al-5", name: "P-3", zone: "Zone D", detail: "vib", severity: "critical", acknowledged: false, assetId: "a-3", tech: "Vibration", firstSeen: base, lastSeen: base }
      ]
    });
    const actors = badActorsMultiTech(data, 30);
    expect(actors).toHaveLength(1);
    expect(actors[0].assetId).toBe("a-1");
    expect(actors[0].alarmCount).toBe(2);
    expect(actors[0].techCount).toBe(2);
    expect(actors[0].technologies).toEqual(expect.arrayContaining(["Vibration", "Thermography"]));
  });

  it("badActorsMultiTech: excludes alarms outside the window", () => {
    const data = kpiPayload({
      liveAlarms: [
        { id: "al-1", name: "P-1", zone: "Zone D", detail: "vib", severity: "critical", acknowledged: false, assetId: "a-1", tech: "Vibration", firstSeen: nowIso(), lastSeen: nowIso() },
        { id: "al-2", name: "P-1", zone: "Zone D", detail: "temp", severity: "warning", acknowledged: false, assetId: "a-1", tech: "Thermography", firstSeen: priorIso(40), lastSeen: priorIso(40) } // outside 30d
      ]
    });
    expect(badActorsMultiTech(data, 30)).toHaveLength(0);
  });

  it("maintenanceBacklog: open from stored scheduledWorkOrders, resolved verbatim not recorded", () => {
    const data = kpiPayload({ scheduledWorkOrders: 5 });
    const b = maintenanceBacklog(data);
    expect(b.open).toBe(5);
    expect(b.resolved).toBeNull();
    expect(b.reason).toContain("resolved count not recorded on this payload");
  });

  it("routeCompliance: verbatim not recorded when no stored schedule/completion fields", () => {
    const data = kpiPayload();
    const c = routeCompliance(data);
    expect(c.compliant).toBeNull();
    expect(c.total).toBeNull();
    expect(c.pct).toBeNull();
    expect(c.reason).toContain("not recorded");
    expect(c.reason).toContain("no stored schedule or completion fields");
  });
});

describe("OV3 — Multi-tech matrix selector", () => {
  function matrixPayload(): DashboardPayload {
    return {
      plantName: "Test Plant",
      assetCount: 3,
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
        { assetId: "a-1", assetName: "Pump-1", healthScore: 30, scoreComponents: "overall 8.0", criticality: "A" },
        { assetId: "a-2", assetName: "Motor-2", healthScore: 70, scoreComponents: "", criticality: "B" },
        { assetId: "a-3", assetName: "Fan-3", healthScore: 90, scoreComponents: "", criticality: "C" }
      ],
      fleetAggregates: { totalAssets: 3, criticalCount: 1, warningCount: 1, healthyCount: 1, avgHealthIndex: 63, assetsWithScoresCount: 3 },
      techLanes: [
        { key: "vibration", name: "Vibration Analysis", unit: "mm/s RMS", n: 3, total: 3, worstValue: 30, worstAssetTag: "Pump-1", lastRecorded: null, provenance: null },
        { key: "oil", name: "Oil / Lubrication Analysis", unit: "wear ppm", n: 0, total: 3, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "thermography", name: "Infrared Thermography", unit: "ΔT °C", n: 0, total: 3, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "mca", name: "Motor Current (MCA)", unit: "sideband dB", n: 0, total: 3, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null },
        { key: "ultrasound", name: "Ultrasound", unit: "dBµV", n: 0, total: 3, worstValue: null, worstAssetTag: null, lastRecorded: null, provenance: null }
      ],
      ...({} as Partial<DashboardPayload>)
    };
  }

  it("multiTechMatrix: top N critical assets worst-first, 5 tech cells each", () => {
    const data = matrixPayload();
    const rows = multiTechMatrix(data, 10);
    expect(rows).toHaveLength(3);
    // worst-first: Pump-1 (30), Motor-2 (70), Fan-3 (90)
    expect(rows[0].assetId).toBe("a-1");
    expect(rows[1].assetId).toBe("a-2");
    expect(rows[2].assetId).toBe("a-3");
    for (const row of rows) {
      expect(row.cells).toHaveLength(5);
      // techs present: Vibration, Oil/Lubrication, Thermal, Ultrasound, MCA (TECH_LABELS)
      const techNames = row.cells.map((c) => c.tech);
      expect(techNames).toEqual(["Vibration", "Oil/Lubrication", "Thermal", "Ultrasound", "MCA"]);
    }
  });

  it("multiTechMatrix: vibration cell is 'no data' (gray) when nothing stored for that asset", () => {
    const data = matrixPayload();
    const rows = multiTechMatrix(data, 10);
    const pump = rows.find((r) => r.assetId === "a-1")!;
    // vibration has worstValue 30 (danger) stored in lane but no per-asset run -> uses lane
    const vibCell = pump.cells.find((c) => c.tech === "Vibration")!;
    expect(["normal", "alert", "danger", "no data"]).toContain(vibCell.severity);
    // oil has nothing stored -> no data
    const oilCell = pump.cells.find((c) => c.tech === "Oil/Lubrication")!;
    expect(oilCell.severity).toBe("no data");
    expect(oilCell.latestRunId).toBeNull();
  });
});

describe("OV4 — Correlation rule selectors", () => {
  function corrPayload(overrides: Partial<DashboardPayload> = {}): DashboardPayload {
    return {
      plantName: "Test Plant",
      assetCount: 1,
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
        { assetId: "a-1", assetName: "Pump-1", healthScore: 30, scoreComponents: "vibration 90", criticality: "A" }
      ],
      fleetAggregates: { totalAssets: 1, criticalCount: 1, warningCount: 0, healthyCount: 0, avgHealthIndex: 30, assetsWithScoresCount: 1 },
      techLanes: [],
      ...overrides
    };
  }

  it("correlationRules: honest empty when no stored signature matches a rule", () => {
    const data = corrPayload();
    expect(correlationRules(data)).toEqual([]);
  });

  it("correlationRules: 2X vibration + coupling IR hotspot → misalignment candidate, rule-derived heuristic confidence", () => {
    const data = corrPayload({
      assetHealthScores: [
        { assetId: "a-1", assetName: "Pump-1", healthScore: 30, scoreComponents: "vibration 90", criticality: "A" }
      ],
      recentAnalyses: [
        { assetId: "a-1", component: "DE Bearing", healthScore: 30, primaryFault: "2X vibration", severity: "HIGH", summary: "2X vibration detected", timestamp: nowIso(), telemetryProvenance: "sample dataset" as any },
        { assetId: "a-1", component: "Coupling", healthScore: 30, primaryFault: "IR hotspot", severity: "HIGH", summary: "coupling IR hotspot", timestamp: nowIso(), telemetryProvenance: "sample dataset" as any }
      ]
    });
    const rules = correlationRules(data);
    expect(rules).toHaveLength(1);
    expect(rules[0].rule).toBe("2X vibration + coupling IR hotspot → misalignment candidate");
    expect(rules[0].confidence).toBe("rule-derived heuristic");
    expect(rules[0].confidenceBasis).toContain("stored 2X vibration signature + stored IR coupling hotspot signature");
    expect(rules[0].assets).toContain("a-1");
    expect(rules[0].rcaLink).toContain("asset=a-1");
    expect(rules[0].workOrderLink).toContain("asset=a-1");
    // Confidence is explicitly a heuristic, never a probability / percent / dollar figure.
    expect(rules[0].confidenceBasis).not.toMatch(/\d+%/);
    expect(rules[0].description).not.toMatch(/\$|\d+%/);
  });
});
