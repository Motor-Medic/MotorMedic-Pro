import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  BEARING_STAGE_RULE,
  SENSOR_BATTERY_LOW_PERCENT,
  axisTrend,
  availableMarkers,
  bearingStageFor,
  bearingStageSummary,
  buildWorkOrderPrefill,
  computeVibrationKpis,
  correctiveActionFor,
  faultCallout,
  filterOptions,
  filterVibrationPoints,
  nameplateFields,
  pointIsoZone,
  runsAscending,
  sidebandMarkers,
  storedFftUnits,
  triaxialSparklinePaths,
  vibrationTriageRows,
  type VibrationPoint,
  type VibrationPointRun
} from "./vibrationWorkspace";

function run(overrides: Partial<VibrationPointRun> = {}): VibrationPointRun {
  return {
    runId: "run-1",
    timestamp: "2026-12-01T10:00:00Z",
    rpm: 1800,
    rpmSource: "measured",
    axis: {
      x: { velocityMmS: 6.2, accelerationG: 0.8, temperatureC: 61 },
      y: { velocityMmS: 5.1, accelerationG: 0.6, temperatureC: 63 },
      z: { velocityMmS: 3.4, accelerationG: 0.4, temperatureC: 58 }
    },
    fft: {
      velocity: [
        { frequency: 30, amplitude: 1.2, label: "1X" },
        { frequency: 60, amplitude: 0.6, label: "2X" },
        { frequency: 107.4, amplitude: 0.4, label: "BPFO" }
      ]
    },
    waveform: [
      { time: 0, amplitude: 0.2 },
      { time: 1, amplitude: -0.4 }
    ],
    baselineSpectrum: null,
    ...overrides
  };
}

function point(overrides: Partial<VibrationPoint> = {}): VibrationPoint {
  return {
    pointId: "P-101-M-DE",
    assetId: "a-1",
    assetName: "Pump-1",
    location: "M-DE",
    machineClass: "II",
    driveType: "VFD",
    bearingType: "ball",
    faultCategory: "bearing defect",
    faultLabel: "Outer-race bearing defect (BPFO)",
    runningRpm: 1800,
    velocityMmS: 6.2,
    accelerationG: 0.68,
    crestFactor: 4.4,
    kurtosis: 5.2,
    bearingModel: "6308",
    envelopeG: 0.62,
    envelopeLimitG: 0.5,
    overallLimitMmS: 4.5,
    triaxial30d: [
      { timestamp: "2026-12-01T00:00:00Z", h: 6.1, v: 5.0, a: 3.2 },
      { timestamp: "2026-12-02T00:00:00Z", h: 6.3, v: 5.2, a: 3.3 }
    ],
    sensor: {
      status: "connected",
      batteryPercent: 12,
      missedReading: false,
      lastReadingAt: "2026-12-02T00:00:00Z",
      acknowledged: false
    },
    runs: [run()],
    nameplate: {
      motorHp: 60,
      motorKw: 45,
      rpm: 1800,
      bearingDeModel: "SKF 6308",
      bearingNdeModel: null,
      mountingOrientation: "horizontal"
    },
    kinematics: { poles: 4, gearTeeth: null, blades: null, orders: null },
    ...overrides
  };
}

describe("vibrationWorkspace — VB1 filter dimensions", () => {
  it("returns null (not recorded) for a dimension with no stored value and lists stored values otherwise", () => {
    const points = [
      point(),
      point({ pointId: "P-101-M-NDE", faultCategory: null, driveType: "fixed", machineClass: null })
    ];
    expect(filterOptions(points, "machineClass")).toEqual(["II"]);
    expect(filterOptions(points, "driveType")).toEqual(["VFD", "fixed"]);
    expect(filterOptions(points, "faultCategory")).toEqual(["bearing defect"]);
    expect(filterOptions(points, "bearingType")).toEqual(["ball"]);
    expect(filterOptions([point({ machineClass: null, driveType: null, bearingType: null, faultCategory: null })], "machineClass")).toBeNull();
  });

  it("filters only on stored values and never invents a match", () => {
    const points = [point(), point({ pointId: "P-101-M-NDE", driveType: "fixed" })];
    expect(filterVibrationPoints(points, { driveType: "VFD" })).toHaveLength(1);
    expect(filterVibrationPoints(points, { driveType: "belt" })).toHaveLength(0);
    expect(filterVibrationPoints(points, { driveType: null })).toHaveLength(2);
  });
});

describe("vibrationWorkspace — VB3 ISO zone + triage", () => {
  it("requires a stored machine class before colouring a zone (no default class)", () => {
    expect(pointIsoZone(point())).toBe("C");
    expect(pointIsoZone(point({ machineClass: null }))).toBeNull();
  });

  it("sorts worst-first by zone then velocity", () => {
    const rows = vibrationTriageRows([
      point({ pointId: "a", velocityMmS: 2.0 }),
      point({ pointId: "b", velocityMmS: 8.0 }),
      point({ pointId: "c", velocityMmS: 4.8 })
    ]);
    expect(rows.map((r) => r.point.pointId)).toEqual(["b", "c", "a"]);
  });

  it("labels dominant-fault confidence as rule-derived from stored matching peaks", () => {
    const callout = faultCallout(point());
    expect(callout.fault).toMatch(/bearing/i);
    expect(callout.confidence).toBe("high");
    expect(callout.basis).toContain("Rule-derived confidence");
    expect(callout.basis).not.toMatch(/\d+%/);

    // One matching stored peak and no severity evidence -> medium band.
    const medium = faultCallout(
      point({ envelopeG: 0.2, envelopeLimitG: 0.5, velocityMmS: 3.0 })
    );
    expect(medium.confidence).toBe("medium");

    const evidenceTwo = faultCallout(
      point({
        runs: [
          run({
            fft: {
              velocity: [
                { frequency: 107.4, amplitude: 0.4, label: "BPFO" },
                { frequency: 162.1, amplitude: 0.3, label: "BPFI" }
              ]
            }
          })
        ]
      })
    );
    expect(evidenceTwo.confidence).toBe("high");

    const noEvidence = faultCallout(
      point({
        envelopeG: 0.2,
        envelopeLimitG: 0.5,
        velocityMmS: 3.0,
        runs: [run({ fft: { velocity: [{ frequency: 30, amplitude: 1, label: "1X" }] } })]
      })
    );
    expect(noEvidence.confidence).toBeNull();
    expect(noEvidence.basis).toContain("withheld");
  });

  it("builds a triaxial sparkline per stored axis and withholds a missing axis", () => {
    const paths = triaxialSparklinePaths(point());
    expect(paths.h).toContain(",");
    expect(paths.v).toContain(",");
    expect(paths.a).toContain(",");
    expect(triaxialSparklinePaths(point({ triaxial30d: [] }))).toEqual({ h: null, v: null, a: null });
  });
});

describe("vibrationWorkspace — VB2 KPI computation", () => {
  it("counts stored sensor status, battery-low flag, missed reading and ack flag", () => {
    const kpi = computeVibrationKpis([
      point(),
      point({
        pointId: "P-101-M-NDE",
        sensor: { status: "offline", batteryPercent: 65, missedReading: true, lastReadingAt: null, acknowledged: true }
      })
    ]);
    expect(SENSOR_BATTERY_LOW_PERCENT).toBe(20);
    expect(kpi.sensors.connected).toBe(1);
    expect(kpi.sensors.batteryLow).toBe(1);
    expect(kpi.sensors.missed).toBe(1);
    expect(kpi.unacknowledged.count).toBe(1);
  });

  it("counts ISO overall exceedances and envelope breaches from stored limits", () => {
    const kpi = computeVibrationKpis([point({ velocityMmS: 5.2, envelopeG: 0.7 })]);
    expect(kpi.alarms.overallExceedances).toBe(1);
    expect(kpi.alarms.envelopeBreaches).toBe(1);
    expect(kpi.alarms.limitsRecorded).toBe(true);
  });

  it("returns null counts when the stored evidence is absent (never invents zero)", () => {
    const bare = point({
      velocityMmS: null,
      accelerationG: null,
      envelopeG: null,
      envelopeLimitG: null,
      overallLimitMmS: null,
      kurtosis: null,
      sensor: null
    });
    const kpi = computeVibrationKpis([bare]);
    expect(kpi.sensors.connected).toBeNull();
    expect(kpi.sensors.batteryLow).toBeNull();
    expect(kpi.sensors.missed).toBeNull();
    expect(kpi.alarms.overallExceedances).toBeNull();
    expect(kpi.alarms.envelopeBreaches).toBeNull();
    expect(kpi.unacknowledged.count).toBeNull();
    expect(kpi.stages.counts).toEqual({ 1: null, 2: null, 3: null, 4: null });
  });

  it("assigns bearing stage 1-4 by documented rule bands only from stored evidence", () => {
    expect(bearingStageFor(point({ envelopeG: 0.3, kurtosis: null }))).toBe(1);
    expect(bearingStageFor(point({ envelopeG: 0.6, kurtosis: null }))).toBe(2);
    expect(bearingStageFor(point({ envelopeG: 1.2, kurtosis: null }))).toBe(3);
    expect(bearingStageFor(point({ envelopeG: 2.2, kurtosis: null }))).toBe(4);
    expect(bearingStageFor(point({ envelopeG: null, envelopeLimitG: null, kurtosis: 6.2 }))).toBe(3);
    expect(bearingStageFor(point({ envelopeG: null, envelopeLimitG: null, kurtosis: null }))).toBeNull();
    expect(BEARING_STAGE_RULE).toContain("Rule-derived stage");
    const summary = bearingStageSummary([point(), point({ pointId: "x", envelopeG: 2.2 })]);
    expect(summary.counts[2]).toBe(1);
    expect(summary.counts[4]).toBe(1);
    expect(summary.evidencePoints).toBe(2);
  });
});

describe("vibrationWorkspace — VB5/VB6 workbench selectors", () => {
  it("orders runs and exposes stored per-axis trend values", () => {
    const ordered = runsAscending(
      point({
        runs: [
          run({ runId: "late", timestamp: "2026-12-05T00:00:00Z" }),
          run({ runId: "early", timestamp: "2026-12-01T00:00:00Z" })
        ]
      })
    );
    expect(ordered.map((r) => r.runId)).toEqual(["early", "late"]);
    const trend = axisTrend(point(), "x");
    expect(trend[0]).toMatchObject({ runId: "run-1", velocityMmS: 6.2, accelerationG: 0.8, temperatureC: 61 });
  });

  it("only lists units with stored FFT bins", () => {
    expect(storedFftUnits(run())).toEqual(["velocity"]);
    const both = run({
      fft: {
        velocity: [{ frequency: 30, amplitude: 1, label: "1X" }],
        enveloped: [{ frequency: 107, amplitude: 0.4, label: "BPFO" }]
      }
    });
    expect(storedFftUnits(both)).toEqual(["velocity", "enveloped"]);
    expect(storedFftUnits(null)).toEqual([]);
  });

  it("builds 1X-10X + bearing markers only from recorded rpm + bearing model", () => {
    const { markers, withheld } = availableMarkers(point(), run());
    expect(markers.filter((m) => m.kind === "harmonic")).toHaveLength(10);
    expect(markers.find((m) => m.id === "1X")?.hz).toBe(30);
    expect(markers.find((m) => m.id === "BPFO")?.hz).toBeGreaterThan(0);
    expect(withheld.join(" ")).toContain("GMF");
    expect(withheld.join(" ")).toContain("BPF");
  });

  it("disables every frequency marker with a WITHHELD reason when rpm is not recorded", () => {
    const { markers, withheld } = availableMarkers(point({ runningRpm: null }), run({ rpm: null }));
    expect(markers).toHaveLength(0);
    expect(withheld[0]).toContain("not recorded");
  });

  it("withholds bearing markers when the model has no stored geometry", () => {
    const { withheld } = availableMarkers(
      point({ bearingModel: "SKF 32216", kinematics: { poles: null, gearTeeth: null, blades: null, orders: null } }),
      run()
    );
    expect(withheld.join(" ")).toContain("BPFO/BPFI/BSF/FTF");
  });

  it("produces sidebands only from a stored peak + recorded rpm", () => {
    const dominant = run({
      fft: {
        velocity: [
          { frequency: 30, amplitude: 0.4, label: "1X" },
          { frequency: 107.4, amplitude: 1.9, label: "BPFO" }
        ]
      }
    });
    const ok = sidebandMarkers(dominant, "velocity");
    expect(ok.markers).toHaveLength(2);
    expect(ok.markers[0].hz).toBeCloseTo(77.4, 1);
    expect(sidebandMarkers(run({ rpm: null }), "velocity").withheldReason).toContain("RPM");
    expect(sidebandMarkers(run({ fft: {} }), "velocity").withheldReason).toContain("no stored spectrum");
  });
});

describe("vibrationWorkspace — VB9/VB10 metadata + work order", () => {
  it("returns null per absent nameplate field (rendered as not recorded)", () => {
    const fields = nameplateFields(point());
    expect(fields.motorHp).toBe(60);
    expect(fields.bearingNdeModel).toBeNull();
    expect(nameplateFields(point({ nameplate: null }))).toEqual({
      motorHp: null,
      motorKw: null,
      rpm: null,
      bearingDeModel: null,
      bearingNdeModel: null,
      mountingOrientation: null
    });
  });

  it("maps stored fault categories to a corrective action and withholds unknown faults", () => {
    expect(correctiveActionFor("Outer-race bearing defect (BPFO)")).toMatch(/bearing/i);
    expect(correctiveActionFor("Shaft misalignment (2X)")).toMatch(/align/i);
    expect(correctiveActionFor("Unbalance")).toMatch(/balance/i);
    expect(correctiveActionFor(null)).toBeNull();
    expect(correctiveActionFor("Cavitation")).toBeNull();
  });

  it("prefills fault + rule-mapped action and serializes the current FFT viewer state", () => {
    const prefill = buildWorkOrderPrefill({
      point: point(),
      run: run(),
      axis: "x",
      unit: "velocity",
      markers: availableMarkers(point(), run()).markers,
      demo: true
    });
    expect(prefill).not.toBeNull();
    expect(prefill!.fault).toContain("bearing");
    expect(prefill!.action).toMatch(/bearing/i);
    expect(prefill!.attachmentRef).toBe("vibration:fft-snapshot:run-1");
    expect(prefill!.snapshotSvg).toContain("run-1");
    expect(prefill!.snapshotSvg).toContain("sample dataset");
    expect(prefill!.snapshotSvg).toContain("axis X");
    expect(prefill!.snapshotSvg).toContain("BPFO");
    expect(prefill!.snapshotSvg.startsWith("<svg")).toBe(true);
  });

  it("refuses to prefill without a selected run or a stored fault mapping", () => {
    expect(
      buildWorkOrderPrefill({ point: point(), run: null, axis: "x", unit: "velocity", markers: [], demo: false })
    ).toBeNull();
    expect(
      buildWorkOrderPrefill({
        point: point({ faultLabel: "Cavitation", faultCategory: null }),
        run: run(),
        axis: "x",
        unit: "velocity",
        markers: [],
        demo: false
      })
    ).toBeNull();
  });
});

describe("32A seed parity (source lock)", () => {
  const seedSrc = readFileSync(
    fileURLToPath(new URL("../../../scripts/seedLocalDemo.ts", import.meta.url)),
    "utf8"
  );

  it("stores per-point triage rows with acceleration, crest/kurtosis, bearing model and kinematics", () => {
    expect(seedSrc).toContain("vibration_workspace");
    expect(seedSrc).toContain("pointId:");
    expect(seedSrc).toContain("triaxial30d:");
    expect(seedSrc).toContain("accelerationG:");
    expect(seedSrc).toContain("crestFactor:");
    expect(seedSrc).toContain("kurtosis:");
    expect(seedSrc).toContain("bearingModel:");
    expect(seedSrc).toContain("kinematics:");
    expect(seedSrc).toContain("baselineSpectrum:");
    expect(seedSrc).toContain("waveform:");
    expect(seedSrc).toContain("acknowledged:");
    expect(seedSrc).toContain("missedReading:");
    expect(seedSrc).toContain("nameplateFor(");
    expect(seedSrc).toContain("      nameplate,");
  });

  it("writes the workspace into the latest stored run only (not every day)", () => {
    expect(seedSrc).toContain("day === DAYS - 1");
  });
});

describe("pointIsoZone / triaxialSparklinePaths edge cases (pure, no DOM)", () => {
  it("pointIsoZone returns null when machine class is not recorded (no invented zone)", () => {
    expect(pointIsoZone(point({ machineClass: null }))).toBeNull();
    expect(pointIsoZone(point({ machineClass: "II", velocityMmS: null }))).toBeNull();
  });

  it("triaxialSparklinePaths returns null per axis when fewer than 2 stored samples", () => {
    const p = point({
      triaxial30d: [
        { timestamp: "2026-12-01T00:00:00Z", h: 8.0, v: 6.0, a: 4.0 },
        { timestamp: "2026-12-02T00:00:00Z", h: null, v: null, a: null }
      ]
    });
    const paths = triaxialSparklinePaths(p);
    expect(paths.h).toBeNull();
    expect(paths.v).toBeNull();
    expect(paths.a).toBeNull();
  });

  it("triaxialSparklinePaths renders a polyline when >= 2 stored samples exist per axis", () => {
    const p = point({
      triaxial30d: [
        { timestamp: "2026-12-01T00:00:00Z", h: 8.0, v: 6.0, a: 4.0 },
        { timestamp: "2026-12-02T00:00:00Z", h: 9.0, v: 7.0, a: 5.0 }
      ]
    });
    const paths = triaxialSparklinePaths(p);
    expect(paths.h).not.toBeNull();
    expect(paths.v).not.toBeNull();
    expect(paths.a).not.toBeNull();
  });
});
