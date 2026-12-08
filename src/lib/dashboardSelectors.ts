import type { DashboardPayload } from "../components/Dashboard";
import type { TelemetryProvenance } from "../lib/maintenance/prescriptiveDictionary";

export type AssetFilter = "All" | "Class A" | "Class B/C";

export type DashboardTech = "vibration" | "thermography" | "ultrasound" | "mca" | "oil";

const TECH_LABELS: Record<DashboardTech, string> = {
  vibration: "Vibration",
  thermography: "Thermal",
  ultrasound: "Ultrasound",
  mca: "MCSA",
  oil: "Oil/Lubrication"
};

const TECH_PREFIX_TO_KEY: Record<string, DashboardTech | null> = {
  vib: "vibration",
  oil: "oil",
  therm: "thermography",
  us: "ultrasound",
  mca: "mca"
};

/** Per-tech average contribution to the fleet composite score (equal weighting). */
export function techContributions(data: DashboardPayload | null): Record<DashboardTech, number | null> {
  const sums: Record<string, { sum: number; count: number }> = {};
  for (const a of data?.assetHealthScores ?? []) {
    const parts = String(a.scoreComponents || "").split(" + ");
    for (const part of parts) {
      const match = part.trim().match(/^(\w+)\s+(\d+)$/);
      if (!match) continue;
      const techKey = TECH_PREFIX_TO_KEY[match[1]];
      if (!techKey) continue;
      if (!sums[techKey]) sums[techKey] = { sum: 0, count: 0 };
      sums[techKey].sum += Number(match[2]);
      sums[techKey].count += 1;
    }
  }
  const result: Record<DashboardTech, number | null> = {
    vibration: null,
    thermography: null,
    ultrasound: null,
    mca: null,
    oil: null
  };
  for (const tech of ["vibration", "oil", "thermography", "ultrasound", "mca"] as DashboardTech[]) {
    const s = sums[tech];
    result[tech] = s && s.count > 0 ? Math.round(s.sum / s.count) : null;
  }
  return result;
}

/** Human-readable per-tech contribution line for the fleet KPI card. */
export function techContributionLine(data: DashboardPayload | null): string {
  const contributions = techContributions(data);
  const order: DashboardTech[] = ["vibration", "oil", "thermography", "ultrasound", "mca"];
  return order
    .map((t) => {
      const v = contributions[t];
      return `${TECH_LABELS[t]} ${v != null ? v : "not recorded"}`;
    })
    .join(" · ");
}

/** Map asset id -> its primary scoring tech label (first tech in scoreComponents). */
export function assetPrimaryTech(data: DashboardPayload | null): Map<string, string> {
  const map = new Map<string, string>();
  for (const a of data?.assetHealthScores ?? []) {
    const parts = String(a.scoreComponents || "").split(" + ");
    const first = parts[0]?.trim();
    if (!first) continue;
    const match = first.match(/^(\w+)\s/);
    if (match) {
      const label = TECH_PREFIX_TO_KEY[match[1]];
      if (label) map.set(a.assetId, TECH_LABELS[label]);
    }
  }
  return map;
}

/** Technology badge class names (shared presentation selector). */
export function techBadgeClass(tech: string | null): string {
  if (!tech) return "";
  const colors: Record<string, string> = {
    Vibration: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
    "Oil/Lubrication": "bg-orange-500/15 text-orange-300 border-orange-500/40",
    Thermal: "bg-yellow-500/15 text-yellow-300 border-yellow-500/40",
    Ultrasound: "bg-purple-500/15 text-purple-300 border-purple-500/40",
    MCSA: "bg-red-500/15 text-red-300 border-red-500/40"
  };
  return `shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${colors[tech] || "bg-slate-700/15 text-slate-300 border-slate-700/40"}`;
}

/** Bad actors filtered by the asset class filter (no healthy padding, nulls honest). */
export function filteredBadActors(data: DashboardPayload | null, assetFilter: AssetFilter) {
  const actors = data?.badActors || [];
  if (assetFilter === "Class A") return actors.filter((a) => a.classTier === "A");
  if (assetFilter === "Class B/C") return actors.filter((a) => a.classTier === "BC");
  return actors;
}

/** Live alarms filtered by the asset class filter. */
export function filteredAlarms(data: DashboardPayload | null, assetFilter: AssetFilter) {
  const alarms = data?.liveAlarms || [];
  if (assetFilter === "Class A") return alarms.filter((a) => a.severity === "critical");
  if (assetFilter === "Class B/C") return alarms.filter((a) => a.severity === "warning");
  return alarms;
}

/* ---- Class filter (tenant-scoped selectors) ----
   Class is an asset attribute derived from the STORED registry criticality
   (Equipment DB `assets.criticality`), NEVER from the health score.
   Every selector below operates on the tenant-scoped `data` prop only;
   the server already binds each dashboard query to tenant_id from the session.
*/

/** Registry criticality -> dashboard class tier. The stored class is authoritative;
    health score never influences class. Legacy Low/Medium/High/Critical values are
    mapped to their class tier; anything absent/unrecorded -> null ("not recorded"). */
export function assetClassTier(criticality: string | null): "A" | "BC" | null {
  if (!criticality) return null;
  const c = String(criticality).trim();
  if (c === "A" || c === "Critical") return "A";
  if (c === "B" || c === "C" || c === "High" || c === "Medium" || c === "Low") return "BC";
  return null;
}

/** ISO 20816 zone derived from the stored health score (server bands: >=85 A, >=70 B, >=50 C, <50 D).
    Score-derived only; stays labeled "default score"; never used for class. */
export function healthScoreToZone(healthScore: number | null): "A" | "B" | "C" | "D" | null {
  if (healthScore == null) return null;
  if (healthScore >= 85) return "A";
  if (healthScore >= 70) return "B";
  if (healthScore >= 50) return "C";
  return "D";
}

/** Count of scored assets whose class is not recorded. These are excluded from
    Class A / Class B/C filtered views and surfaced as the reconciling note. */
export function notClassifiableCount(data: DashboardPayload | null): number {
  return (data?.assetHealthScores || []).filter(
    (a) => a.healthScore != null && assetClassTier(a.criticality) == null
  ).length;
}

/** Asset health scores filtered by class tier (tenant-scoped via the data prop).
    Assets with unrecorded class are excluded from Class A / Class B/C views. */
export function filteredAssetsByClass(data: DashboardPayload | null, assetFilter: AssetFilter) {
  const assets = data?.assetHealthScores || [];
  if (assetFilter === "All") return assets;
  return assets.filter((a) => {
    const tier = assetClassTier(a.criticality);
    return assetFilter === "Class A" ? tier === "A" : tier === "BC";
  });
}

/** Zone distribution filtered by class tier, computed from scored assets. */
export function zoneDistributionByClass(data: DashboardPayload | null, assetFilter: AssetFilter): ZoneCard[] {
  const base = zoneDistribution(data);
  const zones = { A: 0, B: 0, C: 0, D: 0 };
  for (const a of data?.assetHealthScores ?? []) {
    if (assetFilter !== "All") {
      const tier = assetClassTier(a.criticality);
      const want = assetFilter === "Class A" ? "A" : "BC";
      if (tier !== want) continue;
    }
    const z = healthScoreToZone(a.healthScore);
    if (z) zones[z] += 1;
  }
  return base.map((z) => ({ ...z, count: zones[z.key] }));
}

/** Count of scored components (assets with a health score), optionally filtered by class. */
export function scoredComponentCountByClass(data: DashboardPayload | null, assetFilter: AssetFilter): number {
  return filteredAssetsByClass(data, assetFilter).filter((a) => a.healthScore != null).length;
}

/** Group repeated same-asset+same-fault alarms into one row (ISA-18.2). */
export function groupedAlarms(data: DashboardPayload | null) {
  const alarms = data?.liveAlarms || [];
  const groups = new Map<string, typeof alarms[0][]>();
  for (const alarm of alarms) {
    const key = `${alarm.assetId || "unknown"}|${alarm.detail}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(alarm);
  }
  return Array.from(groups.entries()).map(([, alarms]) => {
    const sorted = [...alarms].sort(
      (a, b) => (a.firstSeen || "").localeCompare(b.firstSeen || "")
    );
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    return {
      assetId: first.assetId,
      detail: first.detail,
      severity: first.severity,
      zone: first.zone,
      tech: first.tech,
      count: alarms.length,
      firstSeen: first.firstSeen,
      lastSeen: last.lastSeen,
      acknowledged: alarms.every((a) => a.acknowledged),
      ids: alarms.map((a) => a.id)
    };
  });
}

/** Dedup repeated briefing entries by asset + fault (existing behavior). */
export function deduplicateBriefingEntries(entries: DashboardPayload["recentAnalyses"]) {
  if (!entries || entries.length === 0) return [];
  const result: Array<{
    assetId: string | null;
    component: string | null;
    primaryFault: string | null;
    severity: string | null;
    summary: string | null;
    healthScore: number | null;
    timestamp: string | null;
    telemetryProvenance: TelemetryProvenance | null;
    count: number;
  }> = [];
  let currentGroup: typeof result[number] | null = null;
  for (const entry of entries) {
    const assetKey = entry.assetId || "unknown";
    const faultKey = entry.primaryFault || entry.summary || "unknown";
    const groupKey = `${assetKey}|${faultKey}`;
    if (
      currentGroup &&
      `${currentGroup.assetId || "unknown"}|${currentGroup.primaryFault || currentGroup.summary || "unknown"}` ===
        groupKey
    ) {
      currentGroup.count += 1;
    } else {
      if (currentGroup) result.push(currentGroup);
      currentGroup = {
        assetId: entry.assetId,
        component: entry.component,
        primaryFault: entry.primaryFault,
        severity: entry.severity,
        summary: entry.summary,
        healthScore: entry.healthScore,
        timestamp: entry.timestamp,
        telemetryProvenance: entry.telemetryProvenance,
        count: 1
      };
    }
  }
  if (currentGroup) result.push(currentGroup);
  return result;
}

export interface ZoneCard {
  key: "A" | "B" | "C" | "D";
  zone: string;
  color: string;
  text: string;
  border: string;
  count: number;
}

const ZONE_META: ZoneCard[] = [
  { key: "A", zone: "Zone A", color: "bg-green-500", text: "text-green-400", border: "border-green-500/40", count: 0 },
  { key: "B", zone: "Zone B", color: "bg-yellow-500", text: "text-yellow-500", border: "border-yellow-500/40", count: 0 },
  { key: "C", zone: "Zone C", color: "bg-orange-500", text: "text-orange-400", border: "border-orange-500/40", count: 0 },
  { key: "D", zone: "Zone D", color: "bg-red-500", text: "text-red-500", border: "border-red-500/40", count: 0 }
];

/** Health zone distribution (ISO 20816 score-derived zones). */
export function zoneDistribution(data: DashboardPayload | null): ZoneCard[] {
  const zones = data?.healthZones || { A: 0, B: 0, C: 0, D: 0 };
  return ZONE_META.map((z) => ({ ...z, count: zones[z.key] || 0 }));
}

export function totalZoneAssets(zones: ZoneCard[]): number {
  return zones.reduce((s, z) => s + z.count, 0);
}

/** Fleet composite health score (aggregates -> index). */
export function fleetHealth(data: DashboardPayload | null): number | null {
  return data?.fleetAggregates?.avgHealthIndex ?? data?.fleetHealthScore ?? null;
}

/* ---------------------------------------------------------------- */
/* Measured-vs-derived telemetry selectors (Pass 9A / S2)           */
/*   Measured values are raw telemetry parsed from scoreComponents    */
/*   (overall/deltaT/peakDbuV/sidebandDb/wearPpm) with provenance     */
/*   "measured". Score-derived fallback uses the health score zone    */
/*   with provenance "default score". Never labels a caller-supplied  */
/*   value as "stored"; provenance follows the data, not the call.    */
/* ---------------------------------------------------------------- */

export interface TechReading {
  value: number | null;
  unit: string;
  timestamp: string | null;
  provenance: "measured" | "default score";
  assetId: string | null;
  assetName: string | null;
}

const TECH_MEASURED_PATTERNS: Record<DashboardTech, { regex: RegExp; unit: string }> = {
  vibration: { regex: /overall\s+([\d.]+)/i, unit: "mm/s RMS" },
  thermography: { regex: /deltaT\s+([\d.]+)/i, unit: "ΔT °C" },
  ultrasound: { regex: /peakDbuV\s+([\d.]+)/i, unit: "dBµV" },
  mca: { regex: /sidebandDb\s+([\d.]+)/i, unit: "sideband dB" },
  oil: { regex: /wearPpm\s+([\d.]+)/i, unit: "wear ppm" }
};

/** Tech-specific zone thresholds for measured values (ISO 20816-style bands).
    Used only to distribute measured readings into zones A-D; never used for class. */
const MEASURED_ZONE_THRESHOLDS: Record<DashboardTech, Array<{ max: number; zone: "A" | "B" | "C" | "D" }>> = {
  vibration: [
    { max: 1.0, zone: "A" },
    { max: 2.0, zone: "B" },
    { max: 4.0, zone: "C" },
    { max: Infinity, zone: "D" }
  ],
  thermography: [
    { max: 5, zone: "A" },
    { max: 10, zone: "B" },
    { max: 20, zone: "C" },
    { max: Infinity, zone: "D" }
  ],
  ultrasound: [
    { max: 20, zone: "A" },
    { max: 40, zone: "B" },
    { max: 60, zone: "C" },
    { max: Infinity, zone: "D" }
  ],
  mca: [
    { max: 10, zone: "A" },
    { max: 20, zone: "B" },
    { max: 30, zone: "C" },
    { max: Infinity, zone: "D" }
  ],
  oil: [
    { max: 50, zone: "A" },
    { max: 100, zone: "B" },
    { max: 200, zone: "C" },
    { max: Infinity, zone: "D" }
  ]
};

function zoneForMeasuredValue(tech: DashboardTech, value: number): "A" | "B" | "C" | "D" {
  const thresholds = MEASURED_ZONE_THRESHOLDS[tech];
  for (const t of thresholds) {
    if (value <= t.max) return t.zone;
  }
  return "D";
}

/** Extract measured per-asset readings for a tech from scoreComponents.
    Returns null when no measured readings exist (never fabricates). */
export function techMeasuredReadings(
  data: DashboardPayload | null,
  tech: DashboardTech
): TechReading[] | null {
  const pattern = TECH_MEASURED_PATTERNS[tech];
  if (!pattern) return null;

  const lane = data?.techLanes?.find((l) => l.key === tech);
  const readings: TechReading[] = [];

  for (const a of data?.assetHealthScores ?? []) {
    const m = String(a.scoreComponents || "").match(pattern.regex);
    if (m) {
      readings.push({
        value: Number(m[1]),
        unit: pattern.unit,
        timestamp: lane?.lastRecorded ?? null,
        provenance: "measured",
        assetId: a.assetId,
        assetName: a.assetName
      });
      continue;
    }
    // K3 fallback: read the raw delta_t column directly when scoreComponents
    // lacks the deltaT token, so already-seeded rows render without a re-seed.
    // scoreComponents path stays authoritative for new diagnostics.
    if (tech === "thermography" && a.deltaT != null && Number.isFinite(a.deltaT)) {
      readings.push({
        value: a.deltaT,
        unit: pattern.unit,
        timestamp: lane?.lastRecorded ?? null,
        provenance: "measured",
        assetId: a.assetId,
        assetName: a.assetName
      });
    }
    // U3 fallback: ultrasound reads the stored peak_dbmv column directly when
    // scoreComponents lacks the peakDbuV token, so already-seeded ultrasound
    // rows render peak dBµV without a re-seed. scoreComponents path stays
    // authoritative for new diagnostics.
    if (tech === "ultrasound" && a.peakDbmv != null && Number.isFinite(a.peakDbmv)) {
      readings.push({
        value: a.peakDbmv,
        unit: pattern.unit,
        timestamp: lane?.lastRecorded ?? null,
        provenance: "measured",
        assetId: a.assetId,
        assetName: a.assetName
      });
    }
  }

  return readings.length > 0 ? readings : null;
}

/** True when measured telemetry exists for a tech on this tenant. */
export function hasMeasuredTelemetry(data: DashboardPayload | null, tech: DashboardTech): boolean {
  const readings = techMeasuredReadings(data, tech);
  return readings != null && readings.length > 0;
}

/** Zone distribution computed from MEASURED values (labeled "measured").
    Returns null when no measured readings exist; caller falls back to
    score-derived zoneDistributionByClass (labeled "default score"). */
export function zoneDistributionByMeasured(
  data: DashboardPayload | null,
  tech: DashboardTech,
  assetFilter: AssetFilter
): ZoneCard[] | null {
  const readings = techMeasuredReadings(data, tech);
  if (!readings) return null;

  const zones = { A: 0, B: 0, C: 0, D: 0 };
  for (const r of readings) {
    if (assetFilter !== "All") {
      const asset = data?.assetHealthScores?.find((a) => a.assetId === r.assetId);
      const tier = asset ? assetClassTier(asset.criticality) : null;
      const want = assetFilter === "Class A" ? "A" : "BC";
      if (tier !== want) continue;
    }
    const z = zoneForMeasuredValue(tech, r.value!);
    zones[z] += 1;
  }
  return ZONE_META.map((z) => ({ ...z, count: zones[z.key] }));
}

/** Provenance label for a tech's zone distribution: "measured" when measured
    telemetry exists, otherwise "default score" (score-derived fallback). */
export function zoneProvenanceLabel(data: DashboardPayload | null, tech: DashboardTech): "measured" | "default score" {
  return hasMeasuredTelemetry(data, tech) ? "measured" : "default score";
}

/** Worst measured reading for a tech (highest value), with unit, timestamp,
    provenance badge, and asset link data. Returns null when none measured. */
export function worstMeasuredReading(
  data: DashboardPayload | null,
  tech: DashboardTech
): TechReading | null {
  const readings = techMeasuredReadings(data, tech);
  if (!readings || readings.length === 0) return null;
  return readings.reduce((worst, r) =>
    (r.value ?? 0) > (worst.value ?? 0) ? r : worst
  );
}

/* ---------------------------------------------------------------- */
/* H3: thermography hotspot summary strip selectors                  */
/*   Active hotspot count + peak ΔT vs reference, derived ONLY from */
/*   stored thermography ΔT readings (techMeasuredReadings). A stored */
/*   reference temperature is not a field on this dashboard payload,  */
/*   so reference is null ("not recorded"/withheld) — never inferred. */
/* ---------------------------------------------------------------- */

/** Active hotspot count for thermography: assets carrying a stored ΔT reading. */
export function thermographyHotspotCount(data: DashboardPayload | null): number {
  const readings = techMeasuredReadings(data, "thermography");
  return readings ? readings.length : 0;
}

/** Peak ΔT vs reference for thermography. Reference ΔT is not a stored field
    on this dashboard payload, so it is null (withheld verbatim) — never
    inferred or synthesized. Peak ΔT is the worst stored ΔT reading. */
export function thermographyPeakDeltaT(data: DashboardPayload | null): {
  peakDeltaT: number | null;
  referenceDeltaT: number | null;
} {
  const readings = techMeasuredReadings(data, "thermography");
  if (!readings || readings.length === 0) return { peakDeltaT: null, referenceDeltaT: null };
  const worst = readings.reduce((w, r) => (r.value ?? 0) > (w.value ?? 0) ? r : w);
  return { peakDeltaT: worst.value ?? null, referenceDeltaT: null };
}
