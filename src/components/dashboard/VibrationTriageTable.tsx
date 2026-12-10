import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import {
  ISO_ZONE_COLOR,
  confidenceBadgeClass,
  triaxialSparklinePaths,
  type VibrationPoint,
  type VibrationTriageRow
} from "../../lib/vibration/vibrationWorkspace";
import { ISO_ZONE_LABELS, type IsoZone } from "../../lib/vibration/isoZone";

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

function TriaxialSparkline({ point }: { point: VibrationPoint }) {
  const paths = triaxialSparklinePaths(point);
  if (paths.h == null && paths.v == null && paths.a == null) {
    return <span className="text-[9px] text-slate-500">not recorded</span>;
  }
  return (
    <div className="flex items-center gap-1" aria-label="Triaxial 30-day sparkline H/V/A">
      <svg viewBox="0 0 100 30" className="h-6 w-20" fill="none" role="img">
        <title>Triaxial 30-day stored series: H cyan, V green, A amber</title>
        {paths.h != null && <polyline points={paths.h} stroke="#22d3ee" strokeWidth="1.2" />}
        {paths.v != null && <polyline points={paths.v} stroke="#34d399" strokeWidth="1.2" />}
        {paths.a != null && <polyline points={paths.a} stroke="#fbbf24" strokeWidth="1.2" />}
      </svg>
      <span className="text-[8px] font-mono leading-none">
        <span className="text-cyan-400">H</span>
        <span className="text-emerald-400">V</span>
        <span className="text-amber-400">A</span>
        {(paths.h == null || paths.v == null || paths.a == null) && (
          <span className="block text-slate-500">partial</span>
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
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (selectedPointId == null) return;
    const owner = groups.find((group) => group.rows.some((row) => row.point.pointId === selectedPointId));
    if (owner == null) return;
    setExpanded((current) => {
      if (current.has(owner.assetId)) return current;
      const next = new Set(current);
      next.add(owner.assetId);
      return next;
    });
  }, [selectedPointId, groups]);

  const toggle = (assetId: string) => {
    setExpanded((current) => {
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
            <th className="px-2 pb-2 text-slate-400 font-semibold">Asset / point · RPM</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Overall mm/s RMS</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Accel g</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Crest / Kurtosis</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">Dominant fault</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold">Triaxial 30d</th>
            <th className="px-2 pb-2 text-slate-400 font-semibold text-right">Run</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => {
            const isOpen = expanded.has(group.assetId);
            const worst = group.rows[0];
            return (
              <React.Fragment key={group.assetId}>
                <tr className="border-b border-white/10 bg-white/[0.03]">
                  <td colSpan={7} className="p-0">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggle(group.assetId)}
                      className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white outline-none"
                    >
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                      <span className="font-semibold text-slate-200">{group.assetName ?? group.assetId}</span>
                      <span className="text-[9px] text-slate-500">
                        {group.rows.every((row) => row.point.assetLevel)
                          ? "asset-level reading · per-point data not recorded"
                          : `${group.rows.length} stored point${group.rows.length === 1 ? "" : "s"}`}
                      </span>
                      <span className="ml-auto flex items-center gap-2">
                        <ZoneBadge zone={worst.zone} />
                        <span className="font-mono text-[10px] text-slate-300">
                          {worst.point.velocityMmS != null ? `${worst.point.velocityMmS.toFixed(2)} mm/s RMS` : "not recorded"}
                        </span>
                      </span>
                    </button>
                  </td>
                </tr>
                {isOpen && group.rows.every((row) => row.point.assetLevel) && (
                  <tr className="border-b border-white/5">
                    <td colSpan={7} className="py-1.5 pl-7 pr-2 text-[9px] text-slate-500">
                      Per-point measurement points not recorded for this asset — only the stored
                      asset-level overall velocity is shown; expandable point rows are withheld.
                    </td>
                  </tr>
                )}
                {isOpen &&
                  !group.rows.every((row) => row.point.assetLevel) &&
                  group.rows.map((row) => {
                    const p = row.point;
                    const selected = p.pointId === selectedPointId;
                    const crest =
                      p.crestFactor == null && p.kurtosis == null
                        ? "withheld"
                        : `${p.crestFactor != null ? p.crestFactor.toFixed(2) : "not recorded"} / ${
                            p.kurtosis != null ? p.kurtosis.toFixed(2) : "not recorded"
                          }`;
                    return (
                      <tr
                        key={p.pointId}
                        tabIndex={0}
                        aria-selected={selected}
                        data-point-row={p.pointId}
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
                        <td className="py-1.5 pl-7 pr-2 text-slate-300">
                          <div className="font-medium">{p.location || "location not recorded"}</div>
                          <div className="text-[9px] text-slate-500 font-mono">
                            {p.runningRpm != null ? `${p.runningRpm} RPM` : "RPM not recorded"}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <div className="font-mono text-slate-100">
                            {p.velocityMmS != null ? p.velocityMmS.toFixed(2) : "not recorded"}
                          </div>
                          <ZoneBadge zone={row.zone} />
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono text-slate-200">
                          {p.accelerationG != null ? p.accelerationG.toFixed(2) : "not recorded"}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono text-[10px] text-slate-300">{crest}</td>
                        <td className="px-2 py-1.5">
                          {row.callout.fault != null ? (
                            <div>
                              <div className="text-slate-200">{row.callout.fault}</div>
                              {row.callout.confidence != null ? (
                                <span
                                  title={row.callout.basis}
                                  className={`mt-0.5 inline-flex rounded border px-1 py-0.5 text-[8px] font-bold uppercase ${confidenceBadgeClass(
                                    row.callout.confidence
                                  )}`}
                                >
                                  rule-derived · {row.callout.confidence}
                                </span>
                              ) : (
                                <span className="text-[9px] text-slate-500">confidence withheld</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[9px] text-slate-500">not recorded</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <TriaxialSparkline point={p} />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenTrendAnalyzer(p);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-cyan-400/40 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300 hover:bg-cyan-400/10 focus-visible:ring-2 focus-visible:ring-white"
                            aria-label={`Open ${p.assetName ?? p.assetId} ${p.location} in Trend Analyzer`}
                          >
                            <ExternalLink className="h-3 w-3" /> Trend
                          </button>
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
