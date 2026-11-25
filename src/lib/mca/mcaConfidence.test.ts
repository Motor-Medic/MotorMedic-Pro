import { describe, expect, it } from "vitest";

import {
  completeness,
  healthIndex,
  MCA_CONFIDENCE_LABEL,
  worstZoneClass,
  type McaConfidenceRecord
} from "./mcaConfidence";
import { EMPTY_MCA_SSOT, type McaSsotRecord } from "./mcaSsot";

function healthyRecord(): McaSsotRecord {
  return {
    phase_balance: {
      resistance: [1, 1, 1],
      inductance: [2, 2, 2],
      impedance: [3, 3, 3],
      phase_angle: [4, 4, 4],
      if_ratio: [5, 5, 5]
    },
    groundwall: {
      rated_voltage_v: 460,
      test_voltage: 500,
      ir_30s: 100,
      ir_1m: 200,
      ir_10m: 300,
      winding_temp_c: 40
    },
    rotor_influence: {
      series: [
        { angle: 0, l12: 1.1, l23: 1.2, l31: 1.3 },
        { angle: 90, l12: 1.2, l23: 1.3, l31: 1.4 }
      ]
    },
    surge: {
      waveform: [
        { time: 0, v12: 100, v23: 100, v31: 100 },
        { time: 1, v12: 101, v23: 101, v31: 101 }
      ],
      test_voltage_v: 500,
      ear: 1.5
    },
    meta: { source: "manual" }
  };
}

function class3WithMissingIrRecord(): McaConfidenceRecord {
  const base = healthyRecord();
  return {
    ...base,
    phase_balance: {
      ...base.phase_balance,
      // 3.92 % impedance unbalance -> Class 3 - Minor.
      impedance: [100, 106, 100]
    },
    groundwall: {
      rated_voltage_v: 460,
      test_voltage: 500,
      winding_temp_c: 40
    }
  };
}

describe("MCA confidence helpers", () => {
  it("(a) Class 3 zones + missing IR fields stay under 100 with a non-zero band", () => {
    const record = class3WithMissingIrRecord();
    const c = completeness(record);
    const health = healthIndex(record);

    expect(worstZoneClass(record)).toBe(3);
    expect(c.groundwall.missing).toEqual(["IR 30s", "IR 1m", "IR 10m"]);
    expect(c.groundwall.present).toBe(3);
    expect(c.groundwall.required).toBe(6);
    expect(c.overallRatio).toBeLessThan(1);
    expect(health).not.toBeNull();
    expect(health!.value).toBeLessThan(100);
    expect(health!.band).toBeGreaterThan(0);
    expect(health!.label).toBe(MCA_CONFIDENCE_LABEL);
  });

  it("(b) a complete healthy record scores 100 with band 0", () => {
    const record = healthyRecord();
    const c = completeness(record);
    const health = healthIndex(record);

    expect(c.overallRatio).toBe(1);
    expect(c.totalPresent).toBe(c.totalRequired);
    expect(worstZoneClass(record)).toBe(0);
    expect(health).toEqual({
      value: 100,
      band: 0,
      label: MCA_CONFIDENCE_LABEL
    });
    expect(health!.label).toBe(
      "derived - completeness-weighted from stored classes; not a measured score"
    );
  });

  it("(c) an empty record is null and fully missing", () => {
    const c = completeness(EMPTY_MCA_SSOT);

    expect(healthIndex(EMPTY_MCA_SSOT)).toBeNull();
    expect(c.totalPresent).toBe(0);
    expect(c.overallRatio).toBe(0);
    expect(c.groundwall).toEqual({
      present: 0,
      required: 6,
      missing: ["kV", "testV", "IR 30s", "IR 1m", "IR 10m", "windingTemp"]
    });
    expect(c.winding.missing).toHaveLength(5);
    expect(c.ric.missing).toEqual(["angle", "L12", "L23", "L31"]);
    expect(c.surge.missing).toHaveLength(1);
  });

  it("(d) worstZoneClass is null on empty and 3 on the Class-3 fixture", () => {
    expect(worstZoneClass(EMPTY_MCA_SSOT)).toBeNull();
    expect(worstZoneClass(class3WithMissingIrRecord())).toBe(3);
  });
});
