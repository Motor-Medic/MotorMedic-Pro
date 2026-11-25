/**
 * RP-1b: restore barChart on server-side MCA snapshot restore.
 *
 * buildMcaSnapshotFromPeak (Diagnose.tsx) reads the grouped-bar record from the
 * saved peak/telemetry and passes it through sanitizeMcaBarChartRecord;
 * mcaPayloadForSave (lib/mca/mcaPersistence.ts) re-emits bar_chart into both
 * peak and telemetry_data, keys omitted entirely when absent.
 */
import { describe, expect, it } from "vitest";

import { buildMcaSnapshotFromPeak } from "./Diagnose";
import {
  extractMcaBarChartFromSaved,
  mcaPeakBlob,
  mcaPayloadForSave
} from "../lib/mca/mcaPersistence";
import { parseMcaBarChart, type McaBarChartRecord } from "../lib/mca/mcaBarChart";
import type { SavedAnalysisResult } from "../lib/analysisPersistence";
import { MCA_GROUPED_BAR_VISION_FIXTURE } from "../test/harness/fixtures/mcaGroupedBarFixture";

const barChart = parseMcaBarChart(
  MCA_GROUPED_BAR_VISION_FIXTURE.mca_bar_chart
) as McaBarChartRecord;

function rowWith(peak: Record<string, unknown>): SavedAnalysisResult {
  return {
    id: "rp1b-restore",
    peaks: [peak],
    telemetry_data: {}
  } as unknown as SavedAnalysisResult;
}

describe("RP-1b restore barChart on server-side snapshot restore", () => {
  it("(a) peak bar_chart (with tolerance disclosure) restores non-null; save re-emits bar_chart in peak + telemetry_data", () => {
    const row = rowWith({ type: "mca", bar_chart: barChart });
    expect(extractMcaBarChartFromSaved(row)).toEqual(barChart);

    const snap = buildMcaSnapshotFromPeak(mcaPeakBlob(row));
    expect(snap.barChart).toBeTruthy();
    expect(snap.barChart?.tolerance_disclosure).toContain("Axis-read tolerance");
    expect(snap.barChart?.tolerance_disclosure).toContain("±0.25 Ω");

    const payload = mcaPayloadForSave(snap);
    const peak = payload.peaks[0] as Record<string, unknown>;
    expect(peak.bar_chart).toEqual(barChart);
    expect(peak.barChart).toEqual(barChart);
    expect(payload.telemetry_data.bar_chart).toEqual(barChart);
  });

  it("(b) row without bar_chart restores null; payload omits both keys entirely", () => {
    const row = rowWith({ type: "mca" });
    expect(extractMcaBarChartFromSaved(row)).toBeNull();

    const snap = buildMcaSnapshotFromPeak(mcaPeakBlob(row));
    expect(snap.barChart).toBeNull();

    const payload = mcaPayloadForSave(snap);
    const peak = payload.peaks[0] as Record<string, unknown>;
    expect("bar_chart" in peak).toBe(false);
    expect("barChart" in peak).toBe(false);
    expect("bar_chart" in payload.telemetry_data).toBe(false);
    expect("barChart" in payload.telemetry_data).toBe(false);
  });

  it("(c) round-trip save -> restore -> save preserves bar_chart deep-equal", () => {
    const snap = { mode: "mca", barChart } as Parameters<typeof mcaPayloadForSave>[0];
    const first = mcaPayloadForSave(snap);
    expect((first.peaks[0] as Record<string, unknown>).bar_chart).toEqual(barChart);

    const restored = buildMcaSnapshotFromPeak(first.peaks[0]);
    expect(restored.barChart).toEqual(barChart);

    const second = mcaPayloadForSave(restored);
    expect((second.peaks[0] as Record<string, unknown>).bar_chart).toEqual(
      (first.peaks[0] as Record<string, unknown>).bar_chart
    );
    expect(second.telemetry_data.bar_chart).toEqual(first.telemetry_data.bar_chart);
    expect((second.peaks[0] as Record<string, unknown>).bar_chart).toEqual(
      second.telemetry_data.bar_chart
    );
  });
});
