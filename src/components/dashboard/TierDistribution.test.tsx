// @vitest-environment jsdom
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(() => cleanup());
import TierDistribution from "./TierDistribution";

const baseTiers = [
  { name: "Normal", count: 3, hue: "bg-green-600 border-green-600/60" },
  { name: "Monitor", count: 1, hue: "bg-yellow-500 border-yellow-500/60" },
  { name: "Alarm", count: 0, hue: "bg-orange-600 border-orange-600/60" },
  { name: "Danger", count: 0, hue: "bg-red-600 border-red-600/60" }
];

function renderDist(overrides: Partial<Parameters<typeof TierDistribution>[0]> = {}) {
  return render(
    <TierDistribution
      tiers={baseTiers}
      withheldCount={2}
      scoredCount={6}
      provenance="measured"
      boundariesText={null}
      unitLabel="dBµV"
      {...overrides}
    />
  );
}

const segmentCount = (name: string): number => {
  const el = screen.getByText(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\d+$`));
  return Number(el.textContent!.match(/\d+$/)![0]);
};

describe("TierDistribution (shared S1/S2/S3 component)", () => {
  it("nonzero tier cards are solid full-chroma fill + dark text; zero-count cards are muted outline + bright text", () => {
    renderDist();
    const normalCard = screen.getByText("Normal").parentElement as HTMLElement;
    expect(normalCard.className).toContain("bg-green-600");
    expect(normalCard.className).toContain("text-slate-900");
    expect(normalCard.className).not.toMatch(/text-(yellow|green|orange|red)-400/);

    const alarmCard = screen.getByText("Alarm").parentElement as HTMLElement;
    expect(alarmCard.className).toContain("bg-slate-800/50");
    expect(alarmCard.className).toContain("border-white/20");
    expect(alarmCard.className).toContain("text-slate-500");
    expect(alarmCard.className).not.toContain("bg-orange-600");
  });

  it("bar segment counts (tier segments + WITHHELD) sum to scoredCount", () => {
    renderDist();
    const sum = ["Normal", "Monitor", "Alarm", "Danger", "Withheld"].map((n) => {
      try {
        return segmentCount(n);
      } catch {
        return 0;
      }
    });
    expect(sum.reduce((a, b) => a + b, 0)).toBe(6); // scoredCount
  });

  it("provenance chip is uniform MEASURED / DEFAULT SCORE / WITHHELD at the right end of the bar", () => {
    renderDist({ provenance: "measured" });
    expect(screen.getByText("MEASURED")).toBeTruthy();
    renderDist({ provenance: "default score" });
    expect(screen.getByText("DEFAULT SCORE")).toBeTruthy();
    renderDist({ provenance: "withheld", withheldCount: 4, scoredCount: 4 });
    expect(screen.getByText("WITHHELD")).toBeTruthy();
  });

  it("reconciling line 'N scored = T tiered + W withheld' is present", () => {
    renderDist();
    expect(screen.getByText(/6 scored = 4 tiered \+ 2 withheld/)).toBeTruthy();
  });

  it("zero-scored tenant renders a labeled slate 'WITHHELD — no scored samples' segment, never an empty rectangle", () => {
    renderDist({ tiers: [], withheldCount: 0, scoredCount: 0, provenance: "withheld" });
    expect(screen.getByText(/WITHHELD — no scored samples/)).toBeTruthy();
    // no unlabeled empty rect: the segment carries the label
    const seg = screen.getByText(/WITHHELD — no scored samples/);
    expect(seg.closest("div")?.className).toContain("bg-slate-600");
  });

  it("vibration zone names (Zone A-D) render as tier cards without ISO 20816 zone language leaking to other tabs", () => {
    const vibeTiers = ["Zone A", "Zone B", "Zone C", "Zone D"].map((name, i) => ({
      name,
      count: i === 0 ? 2 : 0,
      hue: i === 0 ? "bg-green-600 border-green-600/60" : "bg-slate-800/50 border border-white/20"
    }));
    render(<TierDistribution tiers={vibeTiers} withheldCount={0} scoredCount={2} provenance="default score" boundariesText={null} unitLabel="mm/s RMS" />);
    const zoneACard = screen.getByText("Zone A").parentElement as HTMLElement;
    expect(zoneACard.className).toContain("bg-green-600");
    expect(screen.queryByText(/ISO 20816/i)).toBeNull();
  });

  it("thermal tier wording uses Normal / Monitor / Alarm / Danger (tiers, not zones)", () => {
    const thermoTiers = ["Normal", "Monitor", "Alarm", "Danger"].map((name, i) => ({
      name,
      count: i === 0 ? 3 : 0,
      hue: i === 0 ? "bg-green-600 border-green-600/60" : "bg-slate-800/50 border border-white/20"
    }));
    render(<TierDistribution tiers={thermoTiers} withheldCount={0} scoredCount={3} provenance="default score" boundariesText={null} unitLabel="ΔT °C" />);
    ["Normal", "Monitor", "Alarm", "Danger"].forEach((t) => expect(screen.getByText(t)).toBeTruthy());
    expect(screen.queryByText(/zone/i)).toBeNull();
    expect(screen.queryByText(/ISO 20816/i)).toBeNull();
  });
});
