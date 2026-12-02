/**
 * Shared primitives for the Multi-Tech Fusion honesty surface.
 *
 * MissingRow — one-line honest row (icon + label + exact missing
 *   technologies/fields or the honest zero-fusion statement).
 * RecordedChip — n/m completeness tag carried by section headers.
 * ValueCard — dense per-technology value / units / verdict hierarchy with
 *   clear asset and timestamp tags.
 */

import React from "react";
import { AlertCircle, Clock, Database, Minus, Save } from "lucide-react";

export interface MissingRowProps {
  label: string;
  /** Exact missing technologies / fields, or the honest zero-fusion statement. */
  missing: string[];
  honestStatement?: string;
}

export function MissingRow({ label, missing, honestStatement }: MissingRowProps) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-900/50 px-3 py-2 text-sm text-slate-400">
      <Minus className="h-4 w-4 shrink-0" />
      <span className="font-semibold truncate">{label}</span>
      <span className="ml-auto shrink-0 text-xs">
        {honestStatement ?? missing.join(", ")}
      </span>
    </div>
  );
}

export interface RecordedChipProps {
  n: number;
  m: number;
  label?: string;
}

export function RecordedChip({ n, m, label = "recorded" }: RecordedChipProps) {
  return (
    <span className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-950/50 px-2 py-0.5 text-[10px] font-bold text-slate-400">
      {n}/{m} {label}
    </span>
  );
}

export interface ValueReading {
  label: string;
  value: string;
  unit?: string;
  verdict?: "ok" | "over" | null;
}

export interface ValueCardProps {
  technology: string;
  label: string;
  readings: ValueReading[];
  recordedAt: string | null;
  assetId: string;
  severity?: string | null;
  healthScore?: number | null;
}

export function ValueCard({
  technology,
  label,
  readings,
  recordedAt,
  assetId,
  severity,
  healthScore
}: ValueCardProps) {
  const hasReadings = readings.length > 0;
  const over = readings.some((r) => r.verdict === "over");

  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-bold text-white truncate">{label}</p>
          <p className="text-[10px] text-slate-500">{technology}</p>
        </div>
        <span className={`flex items-center gap-1.5 shrink-0 ${severity ? "rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" : ""}`}>
          {severity ? (
            <span className={`border-slate-600 text-slate-400`}>{severity}</span>
          ) : null}
        </span>
      </div>
      {hasReadings ? (
        <div className="space-y-1.5">
          {readings.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-3">
              <span className="text-[11px] text-slate-400 truncate">{r.label}</span>
              <span className="flex items-baseline gap-2 shrink-0">
                <span className={`text-xs font-mono font-bold ${r.verdict === "over" ? "text-red-400" : "text-slate-100"}`}>
                  {r.value}{r.unit ?? ""}
                </span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-slate-700/60 bg-slate-900/50 px-3 py-2.5 text-xs text-slate-400">
          No recorded values for {label.toLowerCase()}
        </p>
      )}
      {healthScore != null && (
        <p className="text-[10px] text-slate-500 pt-1 border-t border-white/5 flex items-center gap-1.5">
          Health score: {healthScore}/100
        </p>
      )}
      <div className="flex items-center gap-2 pt-1 border-t border-white/5">
        <span className="text-[10px] text-slate-500">
          {assetId} • {recordedAt ? new Date(recordedAt).toLocaleString() : "not recorded"}
        </span>
      </div>
    </div>
  );
}
