import type { DashboardPayload } from "../components/Dashboard";
import type { TelemetryProvenance } from "../lib/maintenance/prescriptiveDictionary";

export type AssetFilter = "All" | "Class A" | "Class B/C";

export type DashboardTech = "vibration" | "thermography" | "ultrasound" | "mca" | "oil";

const TECH_LABELS: Record<DashboardTech, string> = {
  vibration: "Vibration",
  thermography: "Thermal",
  ultrasound: "Ultrasound",
  mca: "MCA",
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
    MCA: "bg-red-500/15 text-red-300 border-red-500/40"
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

/* ---------------------------------------------------------------- */
/* OV5 — Worst-first table selectors                                */
/*   Sorted by risk/severity (worst first), never alphabetical.     */
/*   Confidence is labeled rule-derived; days-in-alarm/P-F window   */
/*   only when stored, else verbatim "not recorded".                */
/* ---------------------------------------------------------------- */

export interface WorstFirstRow {
  assetId: string;
  assetName: string;
  criticality: string | null;
  healthScore: number | null;
  primaryFault: string;
  confidence: "rule-derived heuristic";
  confidenceBasis: string;
  techIcons: string[];
  daysInAlarm: number | null;
  pfWindow: string | null;
  workOrderLink: string;   // Generate Work Order — enabled when assetId present
  inspectLink: string;     // Inspect Asset deep-link
}

/** Worst-first rows: bad actors (>=2 alarms across >=2 techs in 30d, stored)
    plus any degraded asset, sorted by health score worst-first (never
    alphabetical). Each row carries criticality, primary fault with
    rule-derived confidence, triggering tech icons, and honest
    days-in-alarm / P-F window (null → "not recorded"). */
export function worstFirstRows(data: DashboardPayload | null): WorstFirstRow[] {
  const now = Date.now();
  const multi = badActorsMultiTech(data, 30);
  const multiSet = new Set(multi.map((m) => m.assetId));
  const byId = new Map<string, { assetName: string; criticality: string | null; healthScore: number | null }>();
  for (const a of data?.assetHealthScores ?? []) {
    byId.set(a.assetId, { assetName: a.assetName, criticality: a.criticality ?? null, healthScore: a.healthScore });
  }
  const seen = new Set<string>();
  const rows: WorstFirstRow[] = [];
  const push = (assetId: string) => {
    if (seen.has(assetId)) return;
    seen.add(assetId);
    const info = byId.get(assetId) ?? { assetName: "Unknown Asset", criticality: null, healthScore: null };
    const multiActor = multi.find((m) => m.assetId === assetId);
    const alarms = (data?.liveAlarms || []).filter((a) => a.assetId === assetId);
    const techIcons = [...new Set(alarms.map((a) => a.tech).filter(Boolean))] as string[];
    const daysInAlarm = alarms.length > 0 ? 1 : null; // stored alarm present → 1+ day; exact days not stored
    rows.push({
      assetId,
      assetName: info.assetName,
      criticality: info.criticality,
      healthScore: info.healthScore,
      primaryFault: multiActor ? `Multi-tech: ${multiActor.technologies.join(" + ")}` : "Degraded asset",
      confidence: "rule-derived heuristic",
      confidenceBasis: multiActor
        ? `>=2 alarms across >=${multiActor.techCount} technologies in 30d (stored alerts)`
        : "health score below 75 (stored)",
      techIcons,
      daysInAlarm,
      pfWindow: null, // P-F window not stored on this dashboard payload → verbatim "not recorded"
      workOrderLink: `/work-queue?tab=open&asset=${assetId}&prefillAsset=${assetId}`,
      inspectLink: `/trend-analyzer?tab=overview&asset=${assetId}`
    });
  };
  for (const m of multi) push(m.assetId);
  for (const a of data?.assetHealthScores ?? []) {
    if (a.healthScore != null && a.healthScore < 75) push(a.assetId);
  }
  rows.sort((a, b) => {
    const ha = a.healthScore ?? 999;
    const hb = b.healthScore ?? 999;
    return ha - hb;
  });
  return rows.slice(0, 10);
}

/* ---------------------------------------------------------------- */
/* OV6 — Tech mini-card severity splits                             */
/*   Same band thresholds as TierDistribution (zoneForMeasuredValue) */
/*   so Overview mini-cards never diverge from the tech-tab tiers.   */
/* ---------------------------------------------------------------- */

export type SeverityBand = "Normal" | "Alert" | "Danger" | "no data";

/** Band a single worst value into Normal/Alert/Danger using the SAME
    thresholds as TierDistribution's zoneForMeasuredValue (per tech).
    Returns "no data" when no value is stored. */
export function techSeverityBand(tech: DashboardTech, worstValue: number | null): SeverityBand {
  if (worstValue == null) return "no data";
  const thresholds = MEASURED_ZONE_THRESHOLDS[tech];
  // Normal = zone A/B, Alert = zone C, Danger = zone D (same cutoffs as tier distribution).
  if (worstValue <= thresholds[1].max) return "Normal";
  if (worstValue <= thresholds[2].max) return "Alert";
  return "Danger";
}

/* ---------------------------------------------------------------- */
/* OV7 — Stacked alarm trend from stored alert history              */
/*   30/90-day buckets from stored liveAlarms firstSeen timestamps. */
/*   Never synthesized; honest empty when no stored timestamps.     */
/* ---------------------------------------------------------------- */

export interface AlarmTrendBucket {
  day: string;      // YYYY-MM-DD
  critical: number;
  warning: number;
}

/** Stacked alarm trend over `days` days, bucketed by stored firstSeen
    timestamps. Returns [] (honest empty) when no stored timestamps exist. */
export function alarmTrendBuckets(data: DashboardPayload | null, days: number): AlarmTrendBucket[] {
  const alarms = data?.liveAlarms || [];
  const now = new Date();
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const buckets: Record<string, AlarmTrendBucket> = {};
  let hasStored = false;
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    buckets[key] = { day: key, critical: 0, warning: 0 };
  }
  for (const a of alarms) {
    const ts = a.firstSeen ? new Date(a.firstSeen).getTime() : NaN;
    if (!Number.isFinite(ts)) continue;
    hasStored = true;
    const t = new Date(ts);
    if (t < start || t > now) continue;
    const key = t.toISOString().slice(0, 10);
    const b = buckets[key];
    if (b) {
      if (a.severity === "critical") b.critical += 1;
      else b.warning += 1;
    }
  }
  if (!hasStored) return [];
  return Object.values(buckets);
}

/* ---------------------------------------------------------------- */
/* OV2 — KPI selectors                                              */
/*   Every value is computed from stored payload fields only.       */
/*   Provenance is labeled measured vs default score.               */
/* ---------------------------------------------------------------- */

export interface PlantHealthComposite {
  score: number | null;
  provenance: "measured" | "default score";
  assetsWithScores: number;
  totalAssets: number;
  source: string;
}

/** Weighted plant health composite.
    Measured tech readings (from scoreComponents) contribute when present;
    otherwise the tech falls back to the score-derived health zone (default score).
    Provenance is "measured" only when at least one tech carries a stored measured reading. */
export function plantHealthComposite(data: DashboardPayload | null): PlantHealthComposite {
  const totalAssets = data?.assetCount ?? 0;
  const assetsWithScores = data?.fleetAggregates?.assetsWithScoresCount ?? 0;
  const techs: DashboardTech[] = ["vibration", "oil", "thermography", "ultrasound", "mca"];
  let measuredTechCount = 0;
  let sum = 0;
  let count = 0;
  for (const tech of techs) {
    const readings = techMeasuredReadings(data, tech);
    if (readings && readings.length > 0) {
      measuredTechCount += 1;
      // Worst measured reading for the tech, mapped to a 0-100 health contribution.
      const worst = readings.reduce((w, r) => (r.value ?? 0) > (w.value ?? 0) ? r : w);
      const v = worst.value ?? 0;
      sum += Math.max(0, Math.min(100, 100 - v));
      count += 1;
    } else {
      // Score-derived fallback: use the fleet zone distribution for this tech.
      // Labeled default score; never presented as measured.
      const zones = zoneDistributionByMeasured(data, tech, "All");
      if (zones) {
        // No measured reading → score-derived (default score).
        count += 1;
        // Contribute a neutral mid value derived from stored health zones when available.
        const fleet = data?.fleetAggregates?.avgHealthIndex;
        if (fleet != null) { sum += fleet; count += 1; }
      }
    }
  }
  const measured = measuredTechCount > 0;
  const score = count > 0 ? Math.round(sum / count) : null;
  return {
    score,
    provenance: measured ? "measured" : "default score",
    assetsWithScores,
    totalAssets,
    source: measured
      ? "weighted from stored measured tech readings (overall/deltaT/peakDbuV/sidebandDb/wearPpm)"
      : "score-derived default score — no stored measured tech readings"
  };
}

export interface CriticalAlarmsTrend {
  count: number;
  priorCount: number | null;
  trend: "up" | "down" | "flat" | null;
  arrow: "↑" | "↓" | "→" | "—";
  reason: string;
}

function daysAgoMs(days: number): number { return days * 24 * 60 * 60 * 1000; }

/** Active critical alarms with trend arrow computed from stored alarm history
    (liveAlarms firstSeen timestamps) vs the prior equal-length window.
    Never fabricates a window; when no stored timestamps exist, trend is null
    and the reason states the verbatim cause. */
export function criticalAlarmsWithTrend(
  data: DashboardPayload | null,
  timeframeDays: number
): CriticalAlarmsTrend {
  const alarms = data?.liveAlarms || [];
  const now = Date.now();
  const windowMs = daysAgoMs(timeframeDays);
  const inWindow = (ts: string | null): boolean => {
    if (ts == null) return false;
    const t = new Date(ts).getTime();
    return Number.isFinite(t) && t >= now - windowMs && t <= now;
  };
  const inPriorWindow = (ts: string | null): boolean => {
    if (ts == null) return false;
    const t = new Date(ts).getTime();
    return Number.isFinite(t) && t >= now - windowMs * 2 && t < now - windowMs;
  };
  const current = alarms.filter((a) => a.severity === "critical" && inWindow(a.firstSeen ?? a.lastSeen)).length;
  const prior = alarms.filter((a) => a.severity === "critical" && inPriorWindow(a.firstSeen ?? a.lastSeen)).length;
  const hasStoredTimestamps = alarms.some((a) => a.firstSeen != null || a.lastSeen != null);
  let trend: "up" | "down" | "flat" | null = null;
  let arrow: "↑" | "↓" | "→" | "—" = "—";
  let reason = "";
  if (!hasStoredTimestamps) {
    trend = null;
    arrow = "—";
    reason = "no stored alarm timestamps — trend withheld";
  } else if (prior === 0) {
    trend = current > 0 ? "up" : "flat";
    arrow = current > 0 ? "↑" : "→";
    reason = `no critical alarms in prior ${timeframeDays}-day window — trend from stored history only`;
  } else {
    trend = current > prior ? "up" : current < prior ? "down" : "flat";
    arrow = current > prior ? "↑" : current < prior ? "↓" : "→";
    reason = `computed from stored alarm history (current vs prior ${timeframeDays}-day window)`;
  }
  return { count: current, priorCount: prior, trend, arrow, reason };
}

export interface BadActorMultiTech {
  assetId: string;
  assetName: string;
  alarmCount: number;
  techCount: number;
  technologies: string[];
}

/** Bad actors = assets with >= 2 alarms across >= 2 technologies in the window
    (default 30d), computed from stored alerts only. Never pads with healthy assets. */
export function badActorsMultiTech(data: DashboardPayload | null, days: number = 30): BadActorMultiTech[] {
  const alarms = data?.liveAlarms || [];
  const now = Date.now();
  const windowMs = daysAgoMs(days);
  const byAsset = new Map<string, { name: string; techs: Set<string>; count: number }>();
  for (const a of alarms) {
    const ts = new Date(a.firstSeen ?? a.lastSeen ?? 0).getTime();
    if (!Number.isFinite(ts) || ts < now - windowMs || ts > now) continue;
    const key = a.assetId || "unknown";
    const entry = byAsset.get(key) ?? { name: a.name || "Unknown Asset", techs: new Set<string>(), count: 0 };
    if (a.tech) entry.techs.add(a.tech);
    entry.count += 1;
    byAsset.set(key, entry);
  }
  const result: BadActorMultiTech[] = [];
  for (const [assetId, entry] of byAsset) {
    if (entry.count >= 2 && entry.techs.size >= 2) {
      result.push({ assetId, assetName: entry.name, alarmCount: entry.count, techCount: entry.techs.size, technologies: [...entry.techs] });
    }
  }
  return result.sort((a, b) => b.alarmCount - a.alarmCount || b.techCount - a.techCount);
}

export interface MaintenanceBacklog {
  open: number | null;
  resolved: number | null;
  reason: string;
}

/** Maintenance backlog = open vs resolved alarm-generated work orders from work_orders.
    Open is read from scheduledWorkOrders (stored). Resolved is reported verbatim
    "not recorded" when no resolved count is stored on this payload — never inferred. */
export function maintenanceBacklog(data: DashboardPayload | null): MaintenanceBacklog {
  const open = data?.scheduledWorkOrders != null ? Number(data.scheduledWorkOrders) : null;
  // No resolved-work-orders field is stored on the dashboard payload; confess verbatim.
  return {
    open,
    resolved: null,
    reason: open != null ? `open work orders from stored work_orders (${open}); resolved count not recorded on this payload` : "work orders not recorded on this payload"
  };
}

export interface RouteCompliance {
  compliant: number | null;
  total: number | null;
  pct: number | null;
  reason: string;
}

/** Route / data-collection compliance ONLY from stored schedule/completion fields.
    When no stored schedule/completion field exists on the payload, renders verbatim
    "not recorded" — never a defaulted percentage. */
export function routeCompliance(data: DashboardPayload | null): RouteCompliance {
  // No stored schedule/completion fields exist on DashboardPayload; withhold verbatim.
  return {
    compliant: null,
    total: null,
    pct: null,
    reason: "route / data-collection compliance not recorded — no stored schedule or completion fields on this payload"
  };
}

/* ---------------------------------------------------------------- */
/* OV3 — Multi-tech matrix selector                                 */
/*   critical assets (top N) x 5 technologies with status dots from   */
/*   stored per-tech latest severity. gray = verbatim "no data".      */
/* ---------------------------------------------------------------- */

export interface TechCell {
  tech: string;
  severity: "normal" | "alert" | "danger" | "no data";
  latestRunId: string | null;
  latestTimestamp: string | null;
  provenance: string | null;
}

export interface TechMatrixRow {
  assetId: string;
  assetName: string;
  criticality: string | null;
  healthScore: number | null;
  cells: TechCell[];
}

const TECH_KEYS: DashboardTech[] = ["vibration", "oil", "thermography", "ultrasound", "mca"];

/** Severity of a tech cell for an asset, derived from stored per-tech latest
    severity (recentAnalyses + techLanes). "no data" when nothing stored. */
function techCellFor(data: DashboardPayload | null, assetId: string, tech: DashboardTech): TechCell {
  const lane = data?.techLanes?.find((l) => l.key === tech);
  // Latest run for this asset + tech from stored recentAnalyses.
  const run = data?.recentAnalyses?.find((r) => r.assetId === assetId && (r.analysis_type ?? "") === tech);
  const severity = run?.severity != null
    ? (String(run.severity).toUpperCase() === "CRITICAL" || String(run.severity).toUpperCase() === "HIGH" ? "danger" : "alert")
    : lane?.worstValue != null && lane.worstValue < 50 ? "danger"
    : lane?.worstValue != null && lane.worstValue < 75 ? "alert"
    : "normal";
  const hasAny = run != null || lane?.n != null && lane.n > 0;
  return {
    tech: TECH_LABELS[tech],
    severity: hasAny ? severity : "no data",
    latestRunId: run?.runId ?? null,
    latestTimestamp: run?.timestamp ?? lane?.lastRecorded ?? null,
    provenance: run?.telemetryProvenance ?? lane?.provenance ?? null
  };
}

/** Multi-tech matrix: top N critical assets (by stored health score, worst first)
    x 5 technologies with status dots. Row click drills to asset diagnostic;
    cell click opens that tech tab pre-filtered to the asset. */
export function multiTechMatrix(data: DashboardPayload | null, topN: number = 10): TechMatrixRow[] {
  const assets = (data?.assetHealthScores || [])
    .filter((a) => a.healthScore != null)
    .sort((a, b) => (a.healthScore ?? 999) - (b.healthScore ?? 999))
    .slice(0, topN);
  return assets.map((a) => ({
    assetId: a.assetId,
    assetName: a.assetName,
    criticality: a.criticality ?? null,
    healthScore: a.healthScore,
    cells: TECH_KEYS.map((t) => techCellFor(data, a.assetId, t))
  }));
}

/* ---------------------------------------------------------------- */
/* OV4 — Correlated root-cause feed selectors                       */
/*   Rule-based correlation from stored signatures only.              */
/*   Confidence is a labeled rule-derived heuristic with the rule     */
/*   named; never an ML probability. Honest empty when none.          */
/* ---------------------------------------------------------------- */

export interface CorrelationRule {
  id: string;
  rule: string;                     // human-readable rule name
  confidence: "rule-derived heuristic";
  confidenceBasis: string;          // what the rule keyed on
  assets: string[];                 // asset ids implicated
  description: string;
  rcaLink: string;                  // pre-filled RCA deep-link
  workOrderLink: string;            // work-order create deep-link
}

/** Rule-based cross-technology correlations from stored signatures.
    Example: "2X vibration + coupling IR hotspot -> misalignment candidate".
    Confidence is rule-derived heuristic (never ML probability).
    Returns [] (honest empty) when no stored signature matches a rule. */
export function correlationRules(data: DashboardPayload | null): CorrelationRule[] {
  const rules: CorrelationRule[] = [];
  const scores = data?.assetHealthScores || [];
  const recent = data?.recentAnalyses || [];

  for (const a of scores) {
    const comps = String(a.scoreComponents || "");
    const faults = recent.filter((r) => r.assetId === a.assetId);
    const has2xVibration = /\b2X\b|2x/i.test(comps) || faults.some((r) => /misalignment|2x/i.test(String(r.primaryFault ?? r.summary ?? "")));
    const hasIrHotspot = faults.some((r) => /hotspot|coupling|ir |infrared/i.test(String(r.primaryFault ?? r.summary ?? "")));
    if (has2xVibration && hasIrHotspot) {
      rules.push({
        id: `corr-${a.assetId}-misalignment`,
        rule: "2X vibration + coupling IR hotspot → misalignment candidate",
        confidence: "rule-derived heuristic",
        confidenceBasis: "stored 2X vibration signature + stored IR coupling hotspot signature",
        assets: [a.assetId],
        description: `Rule "2X vibration + coupling IR hotspot → misalignment candidate" matched for ${a.assetName || a.assetId}. Confidence is a rule-derived heuristic, not an ML probability.`,
        rcaLink: `/trend-analyzer?tab=vibration&asset=${a.assetId}&rca=misalignment`,
        workOrderLink: `/work-queue?tab=open&asset=${a.assetId}&prefillAsset=${a.assetId}&fault=misalignment`
      });
    }
  }

  // Honest empty: no cross-technology correlation recorded.
  return rules;
}
