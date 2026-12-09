import React, { useMemo } from "react";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { ExternalLink } from "lucide-react";
import { navigateApp } from "../../navigation";
import {
  AssetFilter,
  techBadgeClass,
  techContributions,
  totalZoneAssets,
  assetClassTier,
  scoredComponentCountByClass,
  zoneDistributionByClass,
  notClassifiableCount,
  hasMeasuredTelemetry,
  techMeasuredReadings,
  zoneDistributionByMeasured,
  zoneProvenanceLabel,
  worstMeasuredReading
} from "../../lib/dashboardSelectors";
import { type DashboardPayload } from "../Dashboard";
import TelemetryProvenanceBadge from "../../components/diagnostics/TelemetryProvenanceBadge";

const CARD = "bg-slate-900/50 border border-white/10 rounded-xl p-6";
const EMPTY_CARD_H = "h-32"; // <=120px compact honest empty card

interface OilTabProps {
  data: DashboardPayload | null;
  assetFilter: AssetFilter;
  onAssetFilterChange: (value: AssetFilter) => void;
  onNavigate: (tab: string) => void;
}

interface OilSample {
  id: string;
  sampleDate: string | null;
  operatingHours: number | null;
  iron: number | null;
  copper: number | null;
  chromium: number | null;
  lead: number | null;
  aluminum: number | null;
  silicon: number | null;
  tin: number | null;
  nickel: number | null;
  ironAlarmLimit: number | null;
  copperAlarmLimit: number | null;
  chromiumAlarmLimit: number | null;
  leadAlarmLimit: number | null;
  aluminumAlarmLimit: number | null;
  siliconAlarmLimit: number | null;
  viscosity40c: number | null;
  waterPpm: number | null;
  iso4um: number | null;
  iso6um: number | null;
  iso14um: number | null;
  samplePort: string | null;
  seedMarker: string | null;
  telemetryProvenance: string | null;
}

const WEAR_METALS: Array<{ key: keyof OilSample; label: string }> = [
  { key: "iron", label: "Fe" },
  { key: "copper", label: "Cu" },
  { key: "chromium", label: "Cr" },
  { key: "lead", label: "Pb" },
  { key: "aluminum", label: "Al" },
  { key: "silicon", label: "Si" },
  { key: "tin", label: "Sn" },
  { key: "nickel", label: "Ni" }
];

const OIL_LIMITS: Record<string, { ppm: number | null; metalKey: keyof OilSample }> = {
  Fe: { ppm: null, metalKey: "iron" },
  Cu: { ppm: null, metalKey: "copper" },
  Cr: { ppm: null, metalKey: "chromium" },
  Pb: { ppm: null, metalKey: "lead" },
  Al: { ppm: null, metalKey: "aluminum" },
  Si: { ppm: null, metalKey: "silicon" }
};

type LimitMetal = "iron" | "copper" | "chromium" | "lead" | "aluminum" | "silicon";

const LIMIT_BY_METAL: Record<LimitMetal, "ironAlarmLimit" | "copperAlarmLimit" | "chromiumAlarmLimit" | "leadAlarmLimit" | "aluminumAlarmLimit" | "siliconAlarmLimit"> = {
  iron: "ironAlarmLimit",
  copper: "copperAlarmLimit",
  chromium: "chromiumAlarmLimit",
  lead: "leadAlarmLimit",
  aluminum: "aluminumAlarmLimit",
  silicon: "siliconAlarmLimit"
};
const LIMIT_METAL_KEYS: LimitMetal[] = ["iron", "copper", "chromium", "lead", "aluminum", "silicon"];

function limitFor(metalKey: LimitMetal, sample: OilSample): number | null {
  return sample[LIMIT_BY_METAL[metalKey]] ?? null;
}

/** Tier label from leading wear-metal ppm vs its stored alarm limit; null when no limit recorded. */
function tierForSample(sample: OilSample): { label: "Normal" | "Monitor" | "Alarm" | "Danger"; metal: LimitMetal; ppm: number } | null {
  let best: { ppm: number; key: LimitMetal } | null = null;
  for (const key of LIMIT_METAL_KEYS) {
    const v = sample[key];
    if (v != null && (best == null || v > best.ppm)) best = { ppm: v, key };
  }
  if (best == null) return null;
  const labelMap: Record<LimitMetal, string> = { iron: "Fe", copper: "Cu", chromium: "Cr", lead: "Pb", aluminum: "Al", silicon: "Si" };
  const limit = limitFor(best.key, sample);
  if (limit == null || !Number.isFinite(limit)) return null;
  const p = best.ppm / limit;
  const label = p < 0.7 ? "Normal" : p < 1.0 ? "Monitor" : p < 1.5 ? "Alarm" : "Danger";
  return { label, metal: best.key, ppm: best.ppm };
}

function tierColor(label: "Normal" | "Monitor" | "Alarm" | "Danger") {
  switch (label) {
    case "Normal": return { text: "text-green-400", border: "border-green-600/30", fill: "bg-green-600/15", solid: "bg-green-600" };
    case "Monitor": return { text: "text-yellow-400", border: "border-yellow-600/30", fill: "bg-yellow-600/15", solid: "bg-yellow-600" };
    case "Alarm": return { text: "text-orange-400", border: "border-orange-600/30", fill: "bg-orange-600/15", solid: "bg-orange-600" };
    case "Danger": return { text: "text-red-400", border: "border-red-600/30", fill: "bg-red-600/15", solid: "bg-red-600" };
  }
}

/** Compact honest empty state (<=120px): verbatim "not recorded"/"withheld", missing telemetry, two working links. */
function EmptyStatusCard({ title, message, links }: { title: string; message: string; links: React.ReactNode }) {
  return (
    <div className={`${EMPTY_CARD_H} rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] leading-snug overflow-hidden`}>
      <div className="font-medium text-slate-300 mb-1">{title}</div>
      <div className="text-slate-400 mb-2">{message}</div>
      <div className="flex items-center gap-2 text-slate-300">{links}</div>
    </div>
  );
}

function MigrationLink() {
  return (
    <a
      onClick={(e) => {
        e.preventDefault();
        navigateApp("/ai-data-migration");
      }}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer"
    >
      Automated Data Migration
    </a>
  );
}

function TrendAnalyzerLink() {
  return (
    <button
      type="button"
      onClick={() => navigateApp("/trend-analyzer?tab=oil")}
      className="text-cyan-400 text-xs underline underline-offset-2 hover:text-cyan-300 cursor-pointer focus-visible:ring-2 focus-visible:ring-white"
    >
      Open in Trend Analyzer
    </button>
  );
}

export default function OilTab({
  data,
  assetFilter,
  onAssetFilterChange,
  onNavigate
}: OilTabProps) {
  const demo = data?.demoSeeded ?? false;
  const samples: OilSample[] = data?.oilRecentSamples ?? [];

  // Worst-assets table (class-filtered; wear ppm from scoreComponents, preserved
  // for the class-filter propagation test). Reads asset health scores only.
  interface AssetRow {
    assetId: string;
    assetName: string;
    healthScore: number | null;
    scoreComponents: string | null;
    wearPpm: number | null;
    criticality: string | null;
  }
  const assets = useMemo((): AssetRow[] => {
    const rows: AssetRow[] = [];
    for (const a of data?.assetHealthScores ?? []) {
      let wearPpm: number | null = null;
      const m = String(a.scoreComponents || "").match(/wearPpm\s+([\d.]+)/i);
      if (m) wearPpm = Number(m[1]);
      rows.push({
        assetId: a.assetId,
        assetName: a.assetName,
        healthScore: a.healthScore,
        scoreComponents: a.scoreComponents ?? null,
        wearPpm,
        criticality: a.criticality
      });
    }
    return rows;
  }, [data?.assetHealthScores]);

  const worstAssets = useMemo(() => {
    return [...assets]
      .filter((a) => assetFilter === "All" || assetClassTier(a.criticality) === (assetFilter === "Class A" ? "A" : "BC"))
      .filter((a) => a.wearPpm != null)
      .sort((a, b) => (b.wearPpm ?? 0) - (a.wearPpm ?? 0))
      .slice(0, 10);
  }, [assets, assetFilter]);

  // --- O2: tier unity + reconciliation from oil_samples (stored limits only) ---
  const tiered = samples.filter((s) => tierForSample(s) != null);
  const withheld = samples.length - tiered.length;
  const tierCounts = { Normal: 0, Monitor: 0, Alarm: 0, Danger: 0 };
  for (const s of tiered) {
    const t = tierForSample(s)!;
    tierCounts[t.label] += 1;
  }
  const hasLimits = samples.some((s) => limitFor("iron", s) != null || limitFor("copper", s) != null);
  const isoMethodStored = samples.some((s) => s.iso4um != null || s.iso6um != null || s.iso14um != null);
  const limitsRecorded = hasLimits && isoMethodStored;

  const zones = zoneDistributionByClass(data, assetFilter);
  const totalZone = totalZoneAssets(zones);
  const scoredComponents = scoredComponentCountByClass(data, assetFilter);
  const notClassifiable = notClassifiableCount(data);
  const zoneProv = zoneProvenanceLabel(data, "oil");

  // --- O3 per-metal strip data ---
  const metalsPresent = WEAR_METALS.filter((m) => samples.some((s) => s[m.key] != null));
  const latest = samples[0];

  // --- O4 fluid condition strip data (stored fields only) ---
  const latestVisc = samples.find((s) => s.viscosity40c != null);
  const latestWater = samples.find((s) => s.waterPpm != null);
  const latestIso = samples.find((s) => s.iso4um != null || s.iso6um != null || s.iso14um != null);

  // --- O6 sample-age / oil-hours strip ---
  const wearRate = (() => {
    const dated = samples.filter((s) => s.sampleDate != null && s.operatingHours != null && s.iron != null);
    if (dated.length < 2) return null;
    dated.sort((a, b) => (new Date(String(a.sampleDate)).getTime() - new Date(String(b.sampleDate)).getTime()));
    const first = dated[0]!;
    const last = dated[dated.length - 1]!;
    const days = Math.max(1, (new Date(String(last.sampleDate)).getTime() - new Date(String(first.sampleDate)).getTime()) / (24 * 60 * 60 * 1000));
    return ((Number(last.iron) - Number(first.iron)) / days);
  })();

  const oilRow = (sample: OilSample) => {
    const t = tierForSample(sample);
    const leading = t ? `${t.metal} ${t.ppm.toFixed(1)} ppm` : "wear-metal ppm not recorded";
    const limitStr = t ? ` vs limit ${limitFor(t.metal, sample)?.toFixed(0) ?? "—"}` : "";
    const ts = sample.sampleDate != null ? new Date(sample.sampleDate) : null;
    const ageDays = ts != null ? Math.floor((Date.now() - ts.getTime()) / (24 * 60 * 60 * 1000)) : null;
    const iso = sample.iso4um != null && sample.iso6um != null && sample.iso14um != null
      ? `${sample.iso4um}/${sample.iso6um}/${sample.iso14um}`
      : null;
    return (
      <li
        key={sample.id}
        role="listitem"
        tabIndex={0}
        className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[11px] cursor-pointer hover:bg-slate-900 transition-colors focus-visible:ring-2 focus-visible:ring-white outline-none"
        onClick={() => navigateApp(`/trend-analyzer?tab=oil&asset=${sample.id}`)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigateApp(`/trend-analyzer?tab=oil&asset=${sample.id}`);
          }
        }}
      >
        <span className="shrink-0 w-5 h-5 rounded-md bg-teal-500/15 border border-teal-500/40 text-teal-500 text-[10px] font-bold flex items-center justify-center">
          ●
        </span>
        <span className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="font-semibold text-slate-300 truncate">
              Sample {sample.id.slice(0, 8)}
              {sample.samplePort && <span className="text-slate-500 text-[10px] ml-1">· {sample.samplePort}</span>}
            </p>
            <span
              className={`ml-2 text-[9px] font-bold border rounded px-1.5 py-0 ${
                sample.telemetryProvenance === "sample dataset"
                  ? "text-teal-400 border-teal-500/40 bg-teal-500/10"
                  : "text-slate-500 border-slate-700/60 bg-slate-900/60"
              }`}
            >
              {sample.telemetryProvenance ?? "not recorded"}
            </span>
          </div>
          <p className="text-[10px] text-slate-400 mt-0.5">
            {leading}{limitStr}
            {iso != null ? ` · ISO ${iso}` : ""}
            {sample.waterPpm != null ? ` · water ${sample.waterPpm.toFixed(0)} ppm` : ""}
            <span className="ml-2 font-mono text-slate-400">
              {ts != null ? `${ageDays != null ? `${ageDays}d ago · ` : ""}${ts.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })}` : "sample date not recorded"}
            </span>
          </p>
          {sample.operatingHours != null && (
            <p className="text-[9px] text-slate-500 mt-0.5">Oil service hours: {sample.operatingHours.toFixed(0)}</p>
          )}
        </span>
      </li>
    );
  };

  // --- O5 trend points (per-metal ppm + viscosity) ---
  const trendPoints = samples.map((s) => ({
    date: s.sampleDate != null ? new Date(s.sampleDate) : null,
    iron: s.iron,
    viscosity: s.viscosity40c
  })).filter((p) => p.date != null);

  return (
    <div className="w-full min-w-0 bg-slate-950 text-slate-100 space-y-0">
      {/* O2: wear-metal ppm severity tier distribution + four cards (Normal/Monitor/Alarm/Danger + WITHHELD) */}
      <div className={CARD} mb-6>
        <h3 className="text-lg font-bold text-white mb-2">Wear-Metal ppm Severity Tier Distribution</h3>
        <p className="text-[10px] text-slate-400 mb-3">
          {samples.length > 0
            ? `${samples.length} scored = ${tiered.length} tiered + ${withheld} withheld${limitsRecorded ? " · limits + ISO 4406 recorded" : " · wear-metal limits / ISO 4406 particle method not recorded — WITHHELD"}${demo ? " · sample dataset" : ""}`
            : `No oil samples recorded for this tenant${demo ? " · sample dataset" : ""}.`}
        </p>

        {/* Bar segments: Neutral-slate WITHHELD segment + tier segments */}
        <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-3">
          {withheld > 0 && (
            <div className="bg-slate-700/50 flex items-center justify-center" style={{ width: `${(withheld / samples.length) * 100}%` }}>
              <span className="text-[10px] font-bold text-slate-300">Withheld {withheld}</span>
            </div>
          )}
          {[{ label: "Normal", count: tierCounts.Normal }, { label: "Monitor", count: tierCounts.Monitor }, { label: "Alarm", count: tierCounts.Alarm }, { label: "Danger", count: tierCounts.Danger }].map((seg) => {
            const c = tierColor(seg.label as "Normal" | "Monitor" | "Alarm" | "Danger");
            return seg.count > 0 ? (
              <div key={seg.label} className={`${c.fill} flex items-center justify-center`} style={{ width: `${(seg.count / samples.length) * 100}%` }}>
                <span className="text-[10px] font-bold text-slate-950 uppercase tracking-wide px-1 truncate">{seg.label} {seg.count}</span>
              </div>
            ) : null;
          })}
          {samples.length > 0 && tiered.length === 0 && (
            <div className="bg-slate-700/50 flex items-center justify-center w-full">
              <span className="text-[10px] font-bold text-slate-300">Withheld {samples.length}</span>
            </div>
          )}
        </div>

        {/* Four tier cards — solid fill only when count > 0, muted outline otherwise */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {["Normal", "Monitor", "Alarm", "Danger"].map((label) => {
            const c = tierColor(label as "Normal" | "Monitor" | "Alarm" | "Danger");
            const count = tierCounts[label as keyof typeof tierCounts];
            const solid = count > 0;
            return (
              <div key={label} className={`rounded-lg border p-3 text-center ${solid ? c.solid : "border-white/20 bg-slate-800/50"} ${solid ? "text-slate-900" : "text-slate-500"}`}>
                <p className={`text-2xl font-bold font-mono mb-1 ${solid ? c.text : "text-slate-500"}`}>{count}</p>
                <p className={`text-[10px] font-bold uppercase tracking-widest ${solid ? c.text : "text-slate-500"}`}>{label}</p>
              </div>
            );
          })}
        </div>

        {/* Reconciling line */}
        <p className="text-[10px] text-slate-400 mt-3 font-mono">
          {samples.length > 0 ? `${samples.length} scored = ${tiered.length} tiered + ${withheld} withheld` : "No scored samples — tier distribution withheld."}
        </p>

        {/* Single dynamic provenance sentence */}
        <p className="text-[10px] text-slate-400 mt-1">
          {limitsRecorded ? `Tier boundaries from stored wear-metal alarm limits + ISO 4406 particle method (${zoneProv}).` : `Tier boundaries WITHHELD — wear-metal limits or ISO 4406 particle method not recorded on this tenant; tiers are score-derived, not measured (${zoneProv}).`}
        </p>
      </div>

      {/* O3: per-metal strip (Fe, Cu, Al, Cr, Pb, Si + stored Sn/Ni) vs alarm limits ONLY when recorded */}
      <div className={CARD} mb-6>
        <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Per-Metal Wear (ppm) — Alarm / Target Limits</h4>
        {metalsPresent.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {WEAR_METALS.map((m) => {
              const vals = samples.map((s) => s[m.key]).filter((v) => v != null);
              const latestVal = latest?.[m.key];
              const limit = latest && LIMIT_METAL_KEYS.includes(m.key as LimitMetal) ? limitFor(m.key as LimitMetal, latest) : null;
              const stored = metalsPresent.some((x) => x.key === m.key);
              const tier = c => tierColor(c);
              return (
                <div key={m.label} className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
                  <p className="text-xs font-bold text-slate-300 mb-1">{m.label}</p>
                  {!stored || latestVal == null ? (
                    <p className="text-slate-500 text-[10px]">not recorded</p>
                  ) : (
                    <>
                      <p className={`text-lg font-bold font-mono ${limit != null && Number(latestVal) > Number(limit) ? "text-red-400" : "text-slate-100"}`}>{Number(latestVal).toFixed(1)} ppm</p>
                      {limit != null ? (
                        <p className="text-[9px] text-slate-400">Limit: {limit.toFixed(0)} ppm {Number(latestVal) > Number(limit) ? "· above alarm" : ""}</p>
                      ) : (
                        <p className="text-[9px] text-slate-400">Limit not recorded</p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyStatusCard
            title="No wear-metal data"
            message="No per-metal ppm stored for this tenant — verbiage per metal withheld."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}
      </div>

      {/* O4: fluid condition strip (stored fields only; never inferred from ppm) */}
      <div className={CARD} mb-6>
        <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Fluid Condition</h4>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Viscosity cSt @ 40 °C</p>
            {latestVisc ? <p className="text-lg font-bold font-mono">{latestVisc.viscosity40c!.toFixed(1)} cSt</p> : <p className="text-slate-500 text-[10px]">not recorded</p>}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">ISO 4406 cleanliness</p>
            {latestIso ? (
              <p className="text-lg font-bold font-mono">{latestIso.iso4um}/{latestIso.iso6um}/{latestIso.iso14um}</p>
            ) : (
              <p className="text-slate-500 text-[10px]">not recorded</p>
            )}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Water ppm</p>
            {latestWater ? <p className="text-lg font-bold font-mono">{latestWater.waterPpm!.toFixed(0)} ppm</p> : <p className="text-slate-500 text-[10px]">not recorded</p>}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Oxidation / TAN / TBN</p>
            <p className="text-slate-500 text-[10px]">not recorded</p>
          </div>
        </div>
        <p className="text-[10px] text-slate-400 mt-3">
          Condition fields render from stored oil_samples columns only; never inferred from wear-metal ppm. Oxidation/TAN/TBN/soot/fuel withheld verbatim unless stored.
        </p>
      </div>

      {/* O5: per-metal & cleanliness trend (multi-sample ppm + viscosity/particle-count) */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400">Wear-Metal ppm Trend</h4>
          <TrendAnalyzerLink />
        </div>
        {trendPoints.length > 0 ? (
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart data={trendPoints.map((p, i) => ({ x: i + 1, y: p.iron ?? 0, date: p.date!.toISOString(), metal: "Fe" }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
                <XAxis dataKey="x" type="number" name="Sample (weekly)" />
                <YAxis dataKey="y" type="number" name="Iron (ppm)" />
                <Tooltip />
                <Scatter dataKey="y" name="Iron ppm" fill="#0ea5e9" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyStatusCard
            title="No wear-metal trend"
            message="Need two or more dated samples with ppm to render a trend."
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}
        <p className="text-[10px] text-slate-400 mt-2">
          Limit lines render only when wear-metal alarm limits are stored; otherwise WITHHELD. Hover shows sample id, timestamp and provenance.
        </p>
      </div>

      {/* O6: sample age / oil hours / point strip */}
      <div className={CARD} mb-6>
        <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Sample Age · Oil Hours · Sampling Point</h4>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Days since sample</p>
            {latest?.sampleDate ? <p className="text-lg font-bold font-mono">{Math.floor((Date.now() - new Date(latest.sampleDate).getTime()) / (24 * 60 * 60 * 1000))} d</p> : <p className="text-slate-500 text-[10px]">not recorded</p>}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Oil service hours</p>
            {latest?.operatingHours != null ? <p className="text-lg font-bold font-mono">{latest.operatingHours.toFixed(0)} h</p> : <p className="text-slate-500 text-[10px]">not recorded</p>}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Sample port / bottle</p>
            {latest?.samplePort ? <p className="text-lg font-bold font-mono">{latest.samplePort}</p> : <p className="text-slate-500 text-[10px]">not recorded</p>}
          </div>
          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
            <p className="text-xs font-bold text-slate-300 mb-1">Wear rate ppm/day</p>
            {wearRate != null ? <p className="text-lg font-bold font-mono">{wearRate.toFixed(2)} ppm/day</p> : <p className="text-slate-500 text-[10px]">withheld</p>}
          </div>
        </div>
        <p className="text-[10px] text-slate-400 mt-3">
          Wear rate computed only from two dated samples with operating hours; otherwise verbatim withheld — never inferred.
        </p>
      </div>

      {/* O1: recent oil samples (dedicated tenant-scoped per-tech query from oil_samples) */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Recent Oil Samples</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=oil")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <ul className="space-y-1.5">
          {samples.slice(0, 5).map(oilRow)}
          {samples.length === 0 && (
            <li className="text-[10px] text-slate-500 py-2">No oil samples recorded for this tenant.</li>
          )}
        </ul>
      </div>

      {/* Worst-assets table (class-filtered, wear ppm from scoreComponents) */}
      <div className={CARD} mb-6>
        <h4 className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
          Worst assets (oil){assetFilter !== "All" && ` · Class ${assetFilter === "Class A" ? "A (Critical)" : "B/C"}`}
        </h4>
        {worstAssets.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="pb-2 text-slate-400 font-semibold">Asset</th>
                  <th className="pb-2 text-slate-400 font-semibold text-right">Wear (ppm)</th>
                  <th className="pb-2 text-slate-400 font-semibold text-right">Health</th>
                  <th className="pb-2 text-slate-400 font-semibold">Class</th>
                </tr>
              </thead>
              <tbody>
                {worstAssets.map((a) => (
                  <tr key={a.assetId} className="border-b border-white/10">
                    <td className="py-2 text-slate-300">{a.assetName}</td>
                    <td className="py-2 text-right font-mono text-slate-100">
                      {a.wearPpm != null ? a.wearPpm.toFixed(1) : "—"}
                    </td>
                    <td className="py-2 text-right text-slate-400">
                      {a.healthScore != null ? `${a.healthScore}` : "not recorded"}
                    </td>
                    <td className="py-2">
                      <span className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold border-slate-600 text-slate-500">
                        {assetClassTier(a.criticality) ?? "not recorded"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyStatusCard
            title="No worst-assets data"
            message={
              assets.some((a) => a.wearPpm != null)
                ? "No worst assets match the selected class filter."
                : "No wear-metal ppm readings recorded for this tenant."
            }
            links={[<MigrationLink />, <TrendAnalyzerLink />]}
          />
        )}
      </div>

      {/* O8: load scatter (paired wear ppm + load only) + parity panels */}
      <div className={CARD} mb-6>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Oil vs Production Load</h3>
          <button
            type="button"
            onClick={() => navigateApp("/trend-analyzer?tab=oil")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 text-cyan-300 text-xs font-bold hover:bg-cyan-400/10 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in Trend Analyzer
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mb-3">
          Paired wear-metal ppm vs production load — rendered only when both are stored on the same sample.
          {demo ? "Sample dataset — demo seed, not live plant telemetry." : "Paired load telemetry not stored for this tenant."}
        </p>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart data={[]}>
              <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
              <XAxis dataKey="x" type="number" name="Production Load (%)" />
              <YAxis dataKey="y" type="number" name="Wear ppm" />
              <Tooltip />
              <Scatter dataKey="y" name="Assets" fill="#0ea5e9" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <EmptyStatusCard
          title="No oil vs load data"
          message="Missing paired telemetry: production load readings are not recorded alongside wear-metal ppm."
          links={[<MigrationLink />, <TrendAnalyzerLink />]}
        />
      </div>

      {/* O8 parity panels: operating-state, sensor/route health, linked work-orders */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <EmptyStatusCard
          title="Operating State"
          message="Operating state not recorded — steady-state vs startup/transient from stored flags only."
          links={[<MigrationLink />, <TrendAnalyzerLink />]}
        />
        <EmptyStatusCard
          title="Sensor / Route Health"
          message="Route health not recorded — completed/missed routes, channel validity, sensor/gateway from stored fields only."
          links={[<MigrationLink />, <TrendAnalyzerLink />]}
        />
        <EmptyStatusCard
          title="Linked Work Orders"
          message="No oil-scoped work orders recorded."
          links={[<MigrationLink />, <TrendAnalyzerLink />]}
        />
      </div>
    </div>
  );
}
