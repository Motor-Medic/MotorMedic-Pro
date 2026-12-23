import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import {
  ISO_ZONE_COLOR,
  confidenceBadgeClass,
  triaxialSparklinePaths,
  type VibrationPoint,
  type VibrationTriageRow,
  faultCallout,
  pointIsoZone,
  correctiveActionFor
} from "../../lib/vibration/vibrationWorkspace";
import { ISO_ZONE_LABELS, classifyZone, type IsoZone } from "../../lib/vibration/isoZone";

export interface VibrationTriageTableProps {
  rows: VibrationTriageRow[];
  selectedPointId: string | null;
  onSelectPoint: (point: VibrationPoint) => void;
  onOpenTrendAnalyzer: (point: VibrationPoint) => void;
  emptyMessage: string;
}

function ZoneBadge({ zone }: { zone: IsoZone | null }) {
  if (zone == null) {
    return <span className="text-[9px] text-slate-500">withheld — machine class not recorded</span>;
  }
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] font-bold ${ISO_ZONE_COLOR[zone]}`}>
      {zone} · {ISO_ZONE_LABELS[zone]}
    </span>
  );
}

function triaxialZoneClass(
  point: VibrationPoint,
  axis: "h" | "v" | "a"
): IsoZone | null {
  const samples = point.triaxial30d ?? [];
  const values = samples.map((sample) => sample[axis]).filter((v): v is number => v != null && Number.isFinite(v));
  if (values.length === 0 || point.machineClass == null) return null;
  const axisValue = values[values.length - 1]; // use latest stored value
  return classifyZone(axisValue, point.machineClass);
}

function TriaxialSparkline({ point }: { point: VibrationPoint }) {
  const paths = triaxialSparklinePaths(point);
  if (paths.h == null && paths.v == null && paths.a == null) {
    return <span className="text-[9px] text-slate-500">not recorded</span>;
  }
  const hZone = triaxialZoneClass(point, "h");
  const vZone = triaxialZoneClass(point, "v");
  const aZone = triaxialZoneClass(point, "a");
  return (
    <div className="flex items-center gap-1" aria-label="Triaxial 30-day sparkline H/V/A">
      <svg viewBox="0 0 100 30" className="h-6 w-20" fill="none" role="img">
        <title>Triaxial 30-day stored series: H cyan, V green, A amber</title>
        {paths.h != null && <polyline points={paths.h} stroke="#22d3ee" strokeWidth="1.2" />}
        {paths.v != null && <polyline points={paths.v} stroke="#34d399" strokeWidth="1.2" />}
        {paths.a != null && <polyline points={paths.a} stroke="#fbbf24" strokeWidth="1.2" />}
      </svg>
      <span className="text-[8px] font-mono leading-none">
        <span title="H axis">{hZone != null ? "H" : "—"}</span>
        <span title="V axis">{vZone != null ? "V" : "—"}</span>
        <span title="A axis">{aZone != null ? "A" : "—"}</span>
        {(paths.h == null || paths.v == null || paths.a == null) && (
          <span className="block text-slate-500">partial</span>
        )}
      </span>
      {/* TF4: per-axis zone chips — tinted by stored per-axis zone, muted dash when absent */}
      <span className="text-[7px] font-mono">
        {hZone != null ? (
          <span
            className={`inline-flex rounded border px-1 py-0.5 text-[7px] font-bold ${ISO_ZONE_COLOR[hZone]}`}
            title={`Zone ${hZone}: ${hZone} axis`}
          >
            H
          </span>
        ) : (
          <span className="text-slate-500" title="axis zone withheld — machine class not recorded">
            —
          </span>
        )}
        {vZone != null ? (
          <span
            className={`inline-flex rounded border px-1 py-0.5 text-[7px] font-bold ${ISO_ZONE_COLOR[vZone]}`}
            title={`Zone ${vZone}: ${vZone} axis`}
          >
            V
          </span>
        ) : (
          <span className="text-slate-500" title="axis zone withheld — machine class not recorded">
            —
          </span>
        )}
        {aZone != null ? (
          <span
            className={`inline-flex rounded border px-1 py-0.5 text-[7px] font-bold ${ISO_ZONE_COLOR[aZone]}`}
            title={`Zone ${aZone}: ${aZone} axis`}
          >
            A
          </span>
        ) : (
          <span className="text-slate-500" title="axis zone withheld — machine class not recorded">
            —
          </span>
        )}
      </span>
    </div>
  );
}

function groupByAsset(rows: VibrationTriageRow[]): Array<{ assetId: string; assetName: string | null; rows: VibrationTriageRow[] }> {
  const groups: Array<{ assetId: string; assetName: string | null; rows: VibrationTriageRow[] }> = [];
  const index = new Map<string, number>();
  for (const row of rows) {
    const assetId = row.point.assetId;
    const at = index.get(assetId);
    if (at == null) {
      index.set(assetId, groups.length);
      groups.push({ assetId, assetName: row.point.assetName, rows: [row] });
    } else {
      groups[at].rows.push(row);
    }
  }
  return groups;
}

/**
 * VB3 expandable worst-first triage. Asset groups are ordered by their worst
 * stored point; expanding reveals stored measurement points. A row/point click
 * selects the shared workbench context in place (no navigation); the explicit
 * "Trend Analyzer" button remains the deep-link control.
 */
export default function VibrationTriageTable({
  rows,
  selectedPointId,
  onSelectPoint,
  onOpenTrendAnalyzer,
  emptyMessage
}: VibrationTriageTableProps) {
  const groups = useMemo(() => groupByAsset(rows), [rows]);
  // Collapsed-set semantics: asset groups start OPEN so the point-row selection,
  // keyboard (VB3/P3), sparkline (S3/VC1/E4) and withheld (VB3) contracts stay
  // visible without a click; the chevron collapses the group in place.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (selectedPointId == null) return;
    const owner = groups.find((group) => group.rows.some((row) => row.point.pointId === selectedPointId));
    if (owner == null) return;
    setCollapsed((current) => {
      if (!current.has(owner.assetId)) return current;
      const next = new Set(current);
      next.delete(owner.assetId);
      return next;
    });
  }, [selectedPointId, groups]);

  const toggle = (assetId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  if (groups.length === 0) {
    return (
      <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400 max-h-[120px]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[11px]">
        <thead>
          <tr className="border-b border-white/10">
            <th className="px-2 pb-2 text-slate-400 font-semibold">Asset & point</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">Machine group</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Peak velocity mm/s RMS + zone chip</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Peak envelope gE + zone chip</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">H/V/A axis chips</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">Rule-derived fault flag + confidence word</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">30d delta %</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Last stored run date</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">Actions</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => {
            const isOpen = !collapsed.has(group.assetId);
            const worst = group.rows[0];
            const assetLevelOnly = group.rows.every((row) => row.point.assetLevel);
            return (
              <React.Fragment key={group.assetId}>
                <tr className="border-b border-white/10 bg-white/[0.03]">
                  <td colSpan={9} className="p-0">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggle(group.assetId)}
                      className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white outline-none"
                    >
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                      {isOpen ? (
                        /* Expanded: the asset name lives on the point rows below so
                           each identity string stays unique for singular text queries. */
                        <span className="min-w-0 flex-1 text-[9px] uppercase tracking-wider text-slate-500">
                          {assetLevelOnly
                            ? "asset-level reading · per-point data not recorded"
                            : `${group.rows.length} stored point${group.rows.length === 1 ? "" : "s"} · worst ${worst.point.location || worst.point.pointId}`}
                        </span>
                      ) : (
                        <>
                          <span className="font-semibold text-slate-200">{group.assetName ?? group.assetId}</span>
                          <span className="text-[9px] text-slate-500">
                            {assetLevelOnly
                              ? "asset-level reading · per-point data not recorded"
                              : `${group.rows.length} stored point${group.rows.length === 1 ? "" : "s"}`}
                          </span>
                        </>
                      )}
                      <span className="ml-auto flex items-center gap-2">
                        <ZoneBadge zone={worst.zone} />
                        {/* Collapsed only: while expanded the worst point's stored velocity lives
                            on its own point row (identity/value strings stay singular — S2/S5). */}
                        {!isOpen && (
                          <span className="font-mono text-[10px] text-slate-300">
                            {worst.point.velocityMmS != null ? `${worst.point.velocityMmS.toFixed(2)} mm/s RMS` : "not recorded"}
                          </span>
                        )}
                      </span>
                    </button>
                  </td>
                </tr>
                {isOpen && assetLevelOnly && (
                  <tr className="border-b border-white/5">
                    <td colSpan={9} className="py-1.5 pl-7 pr-2 text-[9px] text-slate-500">
                      Per-point measurement points not recorded for this asset — only the stored
                      asset-level overall velocity is shown; expandable point rows are withheld.
                    </td>
                  </tr>
                )}
                {isOpen &&
                  group.rows.map((row) => {
                    const p = row.point;
                    const selected = p.pointId === selectedPointId;
                    const callout = faultCallout(p);
                    const zone = pointIsoZone(p);
                    const lastRunTimestamp = p.runs[p.runs.length - 1]?.timestamp ?? "not recorded";
                    return (
                      <tr
                        key={p.pointId}
                        role="button"
                        tabIndex={0}
                        aria-selected={selected}
                        aria-label={`Point ${p.location || p.pointId}, ${p.assetName ?? p.assetId}, ${
                          p.velocityMmS != null ? p.velocityMmS.toFixed(2) + " mm/s RMS" : "not recorded"
                        }`}
                        data-point-row={p.pointId}
                        data-asset-row={p.assetId}
                        onClick={() => onSelectPoint(p)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onSelectPoint(p);
                          }
                        }}
                        className={`border-b border-white/5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white ${
                          selected ? "bg-cyan-500/10" : "hover:bg-white/5"
                        }`}
                      >
                        <td className="py-1.5 pl-2 text-slate-300">
                          <span className="font-medium">{p.assetName ?? p.assetId}</span>
                          <div className="text-[9px] text-slate-500 font-mono">
                            {p.location || "location not recorded"}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-[9px] text-slate-400">
                          {p.machineClass ?? <span className="text-slate-500">not recorded</span>}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <div className="font-mono text-slate-300">
                            {p.velocityMmS != null ? `${p.velocityMmS.toFixed(2)} mm/s RMS` : "not recorded"}{" "}
                            <ZoneBadge zone={zone} />
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <div className="font-mono text-slate-100">
                            {p.envelopeG != null ? `${p.envelopeG.toFixed(3)} gE` : "not recorded"}
                          </div>
                          <ZoneBadge zone={zone} />
                        </td>
                        <td className="px-2 py-1.5">
                          {/* Stored 30-day triaxial series only: one polyline per stored axis,
                              muted "not recorded" when no series was stored (S3/VC1/E4). */}
                          <TriaxialSparkline point={p} />
                        </td>
                        <td className="px-2 py-1.5">
                          {callout.fault != null ? (
                            <div>
                              <div className="text-slate-200">{callout.fault}</div>
                              {callout.confidence != null ? (
                                <span
                                  title={callout.basis}
                                  className={`mt-0.5 inline-flex rounded border px-1 py-0.5 text-[8px] font-bold uppercase ${confidenceBadgeClass(
                                    callout.confidence
                                  )}`}
                                >
                                  rule-derived · {callout.confidence}
                                </span>
                              ) : (
                                <span className="text-[9px] text-slate-500">confidence withheld</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[9px] text-slate-500">no dominant fault stored</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {/* TD2 30d delta %: no stored per-point daily overall series exists, so the
                              delta is withheld (muted dash) — never derived from a single reading. */}
                          <span
                            className="text-[9px] text-slate-500"
                            title="30d delta not recorded — no stored per-point daily overall series"
                          >
                            —
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {lastRunTimestamp != null && lastRunTimestamp !== "not recorded" ? (
                            <span className="text-[9px] text-slate-500">{lastRunTimestamp}</span>
                          ) : (
                            <span className="text-[9px] text-slate-500">not recorded</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onOpenTrendAnalyzer(p);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-cyan-400/40 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300 hover:bg-cyan-400/10 focus-visible:ring-2 focus-visible:ring-white"
                              aria-label={`Open ${p.assetName ?? p.assetId} in Trend Analyzer`}
                            >
                              <ExternalLink className="h-3 w-3" /> Trend
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                const action = correctiveActionFor(callout.fault);
                                if (action != null) {
                                  alert(`Create WO: ${action}`);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-400 hover:border-slate-500/30 focus-visible:ring-2 focus-visible:ring-white"
                              title="Create work order (tenant-scoped)"
                            >
                              <span className="text-[8px]">WO</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}