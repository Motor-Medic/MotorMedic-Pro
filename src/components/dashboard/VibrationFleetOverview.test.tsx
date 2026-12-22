// @vitest-environment jsdom
// PASS 42A — fleet-overview locks for the vibration dashboard facility view.
//  - KPI values derive from the stored payload (never inferred)
//  - ISO zone bar: per-zone counts + stored-boundary ranges WITHOUT repeating
//    the per-point bar's verbatim labels/footnote (VW5 singular-text locks)
//  - worst-first grouped asset list: expand-in-place compact point rows keep
//    the data-point-row selection contract (P3/VB3/S3/E2/E4)
//  - badge honesty: demo => amber "DEMO DATASET · SEEDED FEED", live => green LIVE
//  - zero <table> tags (E2) and zero inner scroll containers (VE1)
//  - per-row drill navigates to /trend-analyzer?tab=vibration; the header
//    "Open in Trend Analyzer" stays the only exact-text link (VW3)
import React from "react";
import { readFileSync } from "fs";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  const React = (await import("react")).default;
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => children,
    LineChart: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", null, children),
    AreaChart: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", null, children),
    CartesianGrid: () => null,
    XAxis: ({ children, name }: { children: React.ReactNode; name?: string }) =>
      React.createElement("div", null, name ?? "", children),
    YAxis: ({ children, name }: { children: React.ReactNode; name?: string }) =>
      React.createElement("div", null, name ?? "", children),
    Tooltip: () => null,
    ReferenceLine: () => null,
    ReferenceArea: () => null,
    Line: () => null,
    Area: () => null
  };
});

import VibrationFleetOverview, {
  VibrationFleetAssetList,
  VibrationProvenanceBadge,
  fleetAlarmEntries,
  fleetDailyMaxSeries,
  fleetHfWatchlistCount,
  groupFleetAssets,
  FLEET_ZONE_RULE
} from "./VibrationFleetOverview";
import type { VibrationPoint } from "../../lib/vibration/vibrationWorkspace";
import type { DashboardPayload } from "../Dashboard";

function makePoint(overrides: Record<string, unknown> = {}): VibrationPoint {
  return {
    pointId: "a-1-M-DE",
    assetId: "a-1",
    assetName: "Asset 1",
    location: "M-DE",
    machineClass: "II",
    driveType: null,
    bearingType: null,
    faultCategory: null,
    faultLabel: "Outer-race bearing defect (BPFO)",
    runningRpm: 1780,
    velocityMmS: 8.0,
    accelerationG: 0.9,
    crestFactor: 4.2,
    kurtosis: 5.6,
    bearingModel: "6308",
    envelopeG: 0.7,
    envelopeLimitG: 0.5,
    overallLimitMmS: 4.5,
    triaxial30d: [
      { timestamp: "2026-12-01T00:00:00Z", h: 8.1, v: 6.0, a: 4.2 },
      { timestamp: "2026-12-02T00:00:00Z", h: 8.3, v: 6.2, a: 4.3 }
    ],
    sensor: null,
    runs: [],
    nameplate: null,
    kinematics: null,
    ...overrides
  } as unknown as VibrationPoint;
}

/** 7 assets × 4 stored points = 28 points (demo-shape parity for the locks). */
function makeFleetPoints(): VibrationPoint[] {
  const velocityPlan: number[][] = [
    [8.0, 5.0, 3.0, 2.0],
    [5.2, 4.4, 3.0, 2.0],
    [3.8, 3.4, 2.0, 1.5],
    [1.8, 1.6, 1.4, 1.2],
    [1.7, 1.5, 1.3, 1.1],
    [1.6, 1.4, 1.2, 1.0],
    [1.5, 1.3, 1.1, 0.9]
  ];
  const points: VibrationPoint[] = [];
  for (let asset = 1; asset <= 7; asset += 1) {
    for (let p = 0; p < 4; p += 1) {
      const velocity = velocityPlan[asset - 1][p];
      points.push(
        makePoint({
          pointId: `a-${asset}-P${p}`,
          assetId: `a-${asset}`,
          assetName: `Asset ${asset}`,
          location: `M-${p}`,
          velocityMmS: velocity,
          overallLimitMmS: 6.0,
          envelopeG: asset <= 2 && p === 0 ? (asset === 1 ? 0.7 : 0.5) : 0.1,
          envelopeLimitG: 0.5,
          faultLabel: asset === 1 ? "Outer-race bearing defect (BPFO)" : null,
          triaxial30d: [
            { timestamp: "2026-12-01T00:00:00Z", h: velocity, v: velocity * 0.75, a: velocity * 0.5 },
            { timestamp: "2026-12-02T00:00:00Z", h: velocity * 1.02, v: velocity * 0.77, a: velocity * 0.52 }
          ]
        })
      );
    }
  }
  return points;
}

/** zone counts implied by makeFleetPoints (velocity vs class II 2.3/4.5/7.1). */
function expectedZoneCounts(points: VibrationPoint[]): Record<string, number> {
  const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  for (const p of points) {
    const v = p.velocityMmS ?? 0;
    counts[v > 7.1 ? "D" : v > 4.5 ? "C" : v > 2.3 ? "B" : "A"] += 1;
  }
  return counts;
}

function makeData(overrides: Record<string, unknown> = {}): DashboardPayload {
  return {
    assetCount: 7,
    assetHealthScores: [],
    vibrationLatestRun: {
      runId: "run-latest",
      assetId: "a-1",
      component: null,
      timestamp: "2026-12-02T00:00:00Z",
      overallVelocityMmS: 8.0,
      envelopeEnergyG: 0.12,
      crestFactor: 4.2,
      operatingState: "steady",
      loadFactorPercent: 85,
      rpm: 1780,
      rpmSource: "measured",
      machineGroup: "II",
      supportStiffness: "rigid",
      sensorLabel: null,
      bearingLabel: null,
      peaks: [],
      waveform: []
    },
    vibrationTrendSeries: [
      { runId: "r1", assetId: "a-1", timestamp: "2026-12-01T10:00:00Z", overallVelocityMmS: 6.0, envelopeEnergyG: 0.1 },
      { runId: "r2", assetId: "a-1", timestamp: "2026-12-02T10:00:00Z", overallVelocityMmS: 8.0, envelopeEnergyG: 0.12 },
      { runId: "r3", assetId: "a-2", timestamp: "2026-12-02T11:00:00Z", overallVelocityMmS: 5.2, envelopeEnergyG: 0.09 }
    ],
    ...overrides
  } as unknown as DashboardPayload;
}

function renderOverview(
  points: VibrationPoint[] = makeFleetPoints(),
  data: DashboardPayload = makeData(),
  props: Record<string, unknown> = {}
) {
  const entries = fleetAlarmEntries(points);
  return render(
    <VibrationFleetOverview
      data={data}
      demo={true}
      points={points}
      zoneCounts={expectedZoneCounts(points)}
      criticalAlarms={entries.filter((e) => e.level === "critical").length}
      warningAlarms={entries.filter((e) => e.level === "warning").length}
      {...props}
    />
  );
}

function renderList(
  points: VibrationPoint[] = makeFleetPoints(),
  props: Record<string, unknown> = {}
) {
  const onSelectPoint = vi.fn();
  const utils = render(
    <VibrationFleetAssetList
      points={points}
      selectedPointId={null}
      onSelectPoint={onSelectPoint}
      {...props}
    />
  );
  return { ...utils, onSelectPoint };
}

afterEach(() => {
  cleanup();
});

describe("VibrationFleetOverview (Pass 42A facility overview)", () => {
  it("FA-K1: KPI row renders the six fleet tiles from payload values", () => {
    renderOverview();
    expect(screen.getByTestId("fleet-kpi-assets").textContent).toBe("7");
    expect(screen.getByTestId("fleet-kpi-points").textContent).toContain("28");
    const zones = screen.getByTestId("fleet-kpi-zones").textContent ?? "";
    expect(zones).toContain("A: 20");
    expect(zones).toContain("B: 5");
    expect(zones).toContain("C: 2");
    expect(zones).toContain("D: 1");
    expect(screen.getByTestId("fleet-kpi-max-velocity").textContent).toContain("8.00");
    expect(screen.getByTestId("fleet-kpi-hf-watchlist").textContent).toBe("2");
    expect(screen.getByTestId("fleet-kpi-alarms").textContent).toContain("1 crit");
    expect(screen.getByTestId("fleet-kpi-alarms").textContent).toContain("3 warn");
  });

  it("FA-K2: fleet-max tile never re-matches whole-tab velocity text queries", () => {
    // The point row velocity is the single getByText(/8\.00/) match on the tab
    // (S3 lock); the KPI tile splits its digits so no direct text node matches.
    const { container } = renderOverview();
    expect(container.textContent).toContain("8.00");
    const directMatches = Array.from(container.querySelectorAll("*")).filter((el) =>
      /^8\.00/.test((el.textContent ?? "").trim()) &&
      Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && /8\.00/.test(n.textContent ?? "")
      )
    );
    expect(directMatches).toHaveLength(0);
  });

  it("FA-K3: HF watchlist counts only stored envelope values vs the 80% stored-limit rule", () => {
    const points = makeFleetPoints();
    expect(fleetHfWatchlistCount(points)).toEqual({ count: 2, limitsStored: true });
    const noLimits = points.map((p) => ({ ...p, envelopeLimitG: null, envelopeG: null }));
    expect(fleetHfWatchlistCount(noLimits)).toEqual({ count: 0, limitsStored: false });
  });

  it("FA-K4: alarm rule derives critical/warning from stored velocity vs stored limit", () => {
    const points = makeFleetPoints();
    const entries = fleetAlarmEntries(points);
    // critical: a-1-P0 (8.0 > 6.0). warning (>70% of 6.0): 5.0, 5.2, 4.4
    expect(entries.filter((e) => e.level === "critical")).toHaveLength(1);
    expect(entries.filter((e) => e.level === "warning")).toHaveLength(3);
  });

  it("FA-Z1: fleet zone bar shows numeric range labels WITHOUT the per-point bar's verbatim strings", () => {
    renderOverview();
    const bar = screen.getByTestId("fleet-zone-bar");
    // Numeric-only labels (the per-point ISO bar owns "A 0.0–2.3" — VW5 lock).
    expect(bar.textContent).toContain("0.0–2.3");
    expect(bar.textContent).toContain("≥7.1");
    expect(bar.textContent).toContain("II");
    // No element in the fleet bar may match the per-point label regex.
    const perPointLabel = bar.ownerDocument.querySelectorAll("*");
    const colliding = Array.from(perPointLabel).filter(
      (el) => bar.contains(el) && /A\s*0\.0–2\.3/.test(el.textContent ?? "")
    );
    expect(colliding).toHaveLength(0);
  });

  it("FA-Z2: zone bar withheld footnote is distinct from the per-point footnote text", () => {
    renderOverview(makeFleetPoints(), makeData({ vibrationLatestRun: null }));
    const note = screen.getByTestId("fleet-zone-ranges-withheld");
    expect(note.textContent).toContain("withheld");
    expect(note.textContent).not.toContain("zone ranges withheld");
    expect(screen.queryByText(/0\.0–2\.3/)).toBeNull();
  });

  it("FA-T1: grouped asset list groups worst-first, one group per asset (7 rows)", () => {
    renderList();
    const rows = screen.getAllByTestId("fleet-asset-row");
    expect(rows).toHaveLength(7);
    expect(rows[0].getAttribute("data-asset-id")).toBe("a-1");
    expect(rows[1].getAttribute("data-asset-id")).toBe("a-2");
  });

  it("FA-T2: expand-in-place compact point rows keep the selection contract; 28 rows total", () => {
    const points = makeFleetPoints();
    renderList(points);
    // Groups default OPEN: the P3/VB3/S3 selection contract needs visible rows.
    expect(screen.getAllByTestId("fleet-point-row")).toHaveLength(28);
    const expands = screen.getAllByTestId("fleet-asset-expand");
    expect(expands).toHaveLength(7);
    expect(expands[0].getAttribute("aria-expanded")).toBe("true");
    // Collapse the first group, then re-expand it in place.
    fireEvent.click(expands[0]);
    expect(screen.getAllByTestId("fleet-point-row")).toHaveLength(24);
    fireEvent.click(screen.getAllByTestId("fleet-asset-expand")[0]);
    const rows = screen.getAllByTestId("fleet-point-row");
    expect(rows).toHaveLength(28);
    for (const row of rows) {
      expect(row.className).toContain("h-8");
      expect(row.getAttribute("role")).toBe("button");
      expect(row.getAttribute("tabindex")).toBe("0");
    }
    expect(rows[0].getAttribute("data-point-row")).toBe("a-1-P0");
  });

  it("FA-T3: point rows carry name + velocity + zone + fault; worst-first ordering holds", () => {
    renderList();
    const first = screen
      .getAllByTestId("fleet-asset-row")[0]
      .querySelector('[data-point-row="a-1-P0"]') as HTMLElement;
    expect(first.textContent).toContain("Asset 1");
    expect(first.textContent).toContain("8.00 mm/s");
    expect(first.textContent).toContain("D");
    expect(first.textContent).toContain("Outer-race bearing defect");
    // Stored triaxial renders a polyline; nothing is fabricated for the rest.
    expect(first.querySelectorAll("svg polyline").length).toBeGreaterThan(0);
    const second = screen
      .getAllByTestId("fleet-asset-row")[1]
      .querySelector('[data-point-row="a-2-P0"]') as HTMLElement;
    expect(second.textContent).toContain("C");
  });

  it("FA-T4: clicking a point row selects it (optimistic callback, no navigation)", () => {
    const points = makeFleetPoints();
    const { onSelectPoint } = renderList(points, { selectedPointId: "a-1-P1" });
    const row = screen
      .getAllByTestId("fleet-asset-row")[0]
      .querySelector('[data-point-row="a-1-P1"]') as HTMLElement;
    expect(row.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(row);
    expect(onSelectPoint).toHaveBeenCalledWith("a-1-P1");
    fireEvent.keyDown(row, { key: "Enter" });
    expect(onSelectPoint).toHaveBeenCalledTimes(2);
  });

  it("FA-T5: per-row drill navigates to the Trend Analyzer vibration deep-dive", () => {
    renderList();
    const drill = screen.getAllByTestId("fleet-asset-drill")[0];
    expect(drill.getAttribute("aria-label")).toMatch(/Drill into Asset 1 in Trend Analyzer/);
    fireEvent.click(drill);
    expect(window.location.pathname).toBe("/trend-analyzer");
    expect(window.location.search).toBe("?tab=vibration");
  });

  it("FA-T6: zero <table> tags and zero inner scroll containers (E2 + VE1 contracts)", () => {
    const { container } = renderList();
    expect(container.querySelectorAll("table")).toHaveLength(0);
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
    let inner = 0;
    while (walker.nextNode()) {
      const el = walker.currentNode as HTMLElement;
      const style = window.getComputedStyle(el);
      const overflow = `${style.overflowY}`;
      if ((overflow === "auto" || overflow === "scroll") && el.scrollHeight > el.clientHeight) {
        inner += 1;
      }
    }
    expect(inner).toBe(0);
  });

  it("FA-T7: asset-level fallback renders one selectable row per asset (E2/E4/H1 contract)", () => {
    const points: VibrationPoint[] = [
      makePoint({
        pointId: "asset:a-1",
        assetId: "a-1",
        assetName: "Pump-1",
        location: "",
        machineClass: null,
        velocityMmS: 8.0,
        overallLimitMmS: null,
        envelopeG: null,
        envelopeLimitG: null,
        faultLabel: null,
        triaxial30d: null,
        assetLevel: true
      }),
      makePoint({
        pointId: "asset:a-2",
        assetId: "a-2",
        assetName: "Pump-2",
        location: "",
        machineClass: null,
        velocityMmS: 6.0,
        overallLimitMmS: null,
        envelopeG: null,
        envelopeLimitG: null,
        faultLabel: null,
        triaxial30d: null,
        assetLevel: true
      })
    ];
    const { onSelectPoint } = renderList(points);
    const rows = screen.getAllByTestId("fleet-point-row");
    expect(rows).toHaveLength(2);
    const pump = document.querySelector('[data-point-row="asset:a-1"]') as HTMLElement;
    expect(pump).toBeTruthy();
    expect(pump.textContent).toContain("Pump-1");
    expect(pump.textContent).toContain("8.00 mm/s");
    expect(pump.textContent).toContain("no dominant fault stored");
    // Zone withheld (machine class not recorded) and no fabricated sparkline.
    expect(pump.textContent).toContain("—");
    expect(pump.querySelector("svg polyline")).toBeNull();
    fireEvent.click(pump);
    expect(onSelectPoint).toHaveBeenCalledWith("asset:a-1");
  });

  it("FA-M1: methodology '?' tooltips open a popover and carry sr-only verbatim citations", () => {
    const { container } = renderOverview();
    const infos = screen.getAllByTestId("fleet-methodology-info");
    expect(infos.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(infos[0]);
    expect(screen.getAllByTestId("fleet-methodology-popover").length).toBeGreaterThanOrEqual(1);
    const srOnly = container.querySelectorAll(".sr-only");
    expect(srOnly.length).toBeGreaterThanOrEqual(4);
    expect(Array.from(srOnly).some((el) => (el.textContent ?? "").includes("Source:"))).toBe(true);
    expect(FLEET_ZONE_RULE).toContain("never invented");
  });

  it("FA-G1: fleet daily-peak trend renders from stored series with the mean baseline note", () => {
    renderOverview();
    const chart = screen.getByTestId("fleet-trend-chart");
    expect(chart.textContent).toContain("mean of stored daily peaks");
  });

  it("FA-G2: fleet trend is honestly empty when no series is stored (never synthesized)", () => {
    renderOverview(makeFleetPoints(), makeData({ vibrationTrendSeries: [] }));
    expect(screen.getByText(/No vibration trend series recorded for this window/)).toBeTruthy();
  });

  it("FA-G3: fleetDailyMaxSeries keeps one point per day at the stored daily peak", () => {
    const rows = [
      { timestamp: "2026-12-01T08:00:00Z", overallVelocityMmS: 5.0 },
      { timestamp: "2026-12-01T17:00:00Z", overallVelocityMmS: 7.5 },
      { timestamp: "2026-12-02T09:00:00Z", overallVelocityMmS: 4.0 },
      { timestamp: null, overallVelocityMmS: 9.9 },
      { timestamp: "2026-12-03T09:00:00Z", overallVelocityMmS: null }
    ];
    const series = fleetDailyMaxSeries(rows);
    expect(series).toHaveLength(2);
    expect(series[0].overallVelocityMmS).toBe(7.5);
    expect(series[1].overallVelocityMmS).toBe(4.0);
  });

  it("FA-G4: fleet wording never duplicates the per-point trend card's 'daily max' string (VC8 lock)", () => {
    const source = readFileSync("src/components/dashboard/VibrationFleetOverview.tsx", "utf8");
    expect(source).not.toMatch(/daily max/);
    expect(source).toContain("daily peak");
  });

  it("FA-A1: alarm strip renders top entries with the total count chip", () => {
    renderOverview();
    const strip = screen.getByTestId("fleet-alarm-strip");
    expect(within(strip).getByTestId("fleet-alarm-total").textContent).toContain("4 active");
    expect(within(strip).getAllByTestId("fleet-alarm-item")).toHaveLength(4);
    expect(strip.textContent).toContain("critical");
  });

  it("FA-A2: alarm strip confesses when no velocity limits are stored (never derived)", () => {
    const points = makeFleetPoints().map((p) => ({ ...p, overallLimitMmS: null }));
    renderOverview(points, makeData(), { criticalAlarms: 0, warningAlarms: 0 });
    const strip = screen.getByTestId("fleet-alarm-strip");
    expect(strip.textContent).toContain("No stored velocity limits");
    expect(strip.textContent).toContain("limits not recorded");
  });

  it("FA-A3: groupFleetAssets orders by worst zone then velocity (worst-first contract)", () => {
    const groups = groupFleetAssets(makeFleetPoints());
    expect(groups).toHaveLength(7);
    expect(groups[0].assetId).toBe("a-1");
    expect(groups[0].worstZone).toBe("D");
    expect(groups[1].assetId).toBe("a-2");
    expect(groups[6].assetId).toBe("a-7");
  });

  it("FA-T8: source contract — VibrationTab wires the overview, the grouped list and the badge", () => {
    const tabSource = readFileSync("src/components/dashboard/VibrationTab.tsx", "utf8");
    expect(tabSource).toContain("VibrationFleetOverview");
    expect(tabSource).toContain("VibrationFleetAssetList");
    expect(tabSource).toContain("VibrationProvenanceBadge");
    const overviewSource = readFileSync("src/components/dashboard/VibrationFleetOverview.tsx", "utf8");
    expect(overviewSource).toContain('data-point-row={point.pointId}');
    expect(overviewSource).toContain('data-testid="fleet-asset-drill"');
    // No exact-text "Open in Trend Analyzer" duplicates: the header button keeps
    // that exact string (VW3 count==1) and the drill uses an aria-label instead.
    expect(overviewSource).not.toContain("Open in Trend Analyzer");
  });
});

describe("VibrationProvenanceBadge (W3 badge honesty)", () => {
  it("FA-B1: demo provenance renders the amber seeded-feed badge, never green live", () => {
    const { container } = render(<VibrationProvenanceBadge demo={true} sensorStatus="connected" />);
    const chip = screen.getByTestId("vibration-live-chip");
    expect(chip.textContent).toContain("DEMO DATASET · SEEDED FEED");
    expect(chip.className).toContain("text-amber-400");
    expect(chip.className).not.toContain("text-emerald-400");
    expect(container.textContent).not.toMatch(/live telemetry/i);
  });

  it("FA-B2: live provenance with a stored sensor status renders the green live telemetry chip", () => {
    render(<VibrationProvenanceBadge demo={false} sensorStatus="connected" />);
    const chip = screen.getByTestId("vibration-live-chip");
    expect(chip.textContent).toContain("Live telemetry · connected");
    expect(chip.className).toContain("text-emerald-400");
    expect(chip.textContent).not.toContain("DEMO DATASET");
  });

  it("FA-B3: live provenance without a stored sensor status stays muted with the not-recorded dash", () => {
    render(<VibrationProvenanceBadge demo={false} sensorStatus={null} />);
    const chip = screen.getByTestId("vibration-live-chip");
    expect(chip.textContent).toContain("Live telemetry");
    expect(chip.className).not.toContain("text-emerald-400");
    expect(chip.querySelector('span[title="sensor status not recorded"]')).toBeTruthy();
  });
});
