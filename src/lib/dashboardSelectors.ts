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
   Class is an asset attribute derived from the stored health score
   (server rule: health_score < 50 => Class A, else Class B/C).
   Every selector below operates on the tenant-scoped `data` prop only;
   the server already binds each dashboard query to tenant_id from the session.
*/

/** Derive asset class tier from the stored health score. Null score -> null tier. */
export function assetClassTier(healthScore: number | null): "A" | "BC" | null {
  if (healthScore == null) return null;
  return healthScore < 50 ? "A" : "BC";
}

/** ISO 20816 zone derived from the stored health score (server bands: >=85 A, >=70 B, >=50 C, <50 D). */
export function healthScoreToZone(healthScore: number | null): "A" | "B" | "C" | "D" | null {
  if (healthScore == null) return null;
  if (healthScore >= 85) return "A";
  if (healthScore >= 70) return "B";
  if (healthScore >= 50) return "C";
  return "D";
}

/** Asset health scores filtered by class tier (tenant-scoped via the data prop). */
export function filteredAssetsByClass(data: DashboardPayload | null, assetFilter: AssetFilter) {
  const assets = data?.assetHealthScores || [];
  if (assetFilter === "All") return assets;
  return assets.filter((a) => {
    const tier = assetClassTier(a.healthScore);
    return assetFilter === "Class A" ? tier === "A" : tier === "BC";
  });
}

/** Zone distribution filtered by class tier, computed from scored assets. */
export function zoneDistributionByClass(data: DashboardPayload | null, assetFilter: AssetFilter): ZoneCard[] {
  const base = zoneDistribution(data);
  const zones = { A: 0, B: 0, C: 0, D: 0 };
  for (const a of data?.assetHealthScores ?? []) {
    if (assetFilter !== "All") {
      const tier = assetClassTier(a.healthScore);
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
