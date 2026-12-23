import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ToastContext } from "../Toast";
import {
  faultCallout,
  type FaultCallout,
  type VibrationPoint
} from "../../lib/vibration/vibrationWorkspace";
import { WORKBENCH_NULL_CITATION, WORKBENCH_PROVENANCE_CITATION } from "./VibrationWorkbenchTab";

const CARD = "rounded-xl border border-slate-700/80 bg-slate-950/60 p-3";

/** TE6: the stored maintenance-log list renders at most 10 rows, then pages +10. */
export const MAINTENANCE_LOG_CAP = 10;

export const BREAKDOWN_CITATION =
  "docs/DOCTRINE.md §(b) B1 — Stored ≠ derived; every computed value names its inputs and provenance.";

export interface MaintenanceLogRow {
  id?: number | string;
  asset_id?: number | string | null;
  work_date: string | null;
  work_type: string | null;
  technician_name: string | null;
  notes: string | null;
}

export interface BreakdownExportPayload {
  assetId: string;
  pointId: string;
  breakdown: FaultCallout;
  verdict: BreakdownVerdict;
  exportedAt: string;
}

export type BreakdownVerdict =
  | { kind: "none" }
  | { kind: "agreed"; at: string }
  | { kind: "overridden"; at: string; note: string };

interface LedgerEntry {
  key: string;
  work_type: string;
  notes: string;
  work_date: string;
}

export interface VibrationCloseLoopProps {
  point: VibrationPoint;
  /** Saved diagnosis row id (analysis_results.id) when a run is selected. */
  diagnosisId?: string | null;
  /** Optional export sink — defaults to a local JSON download. */
  onExport?: (payload: BreakdownExportPayload) => void;
}

function mutedDash(title: string) {
  return (
    <span className="text-slate-500" title={title}>
      —
      <span className="sr-only"> {title}</span>
    </span>
  );
}

/**
 * TE2 close-loop panel (Trend Analyzer per-tab file).
 *
 * AI Breakdown (rule-derived, stored-only) with Agree / Override / Export,
 * plus Mark Repaired / Reset Baseline wired to the tenant-scoped
 * POST /api/maintenance-logs. The stored baseline-reset field is read back
 * from the tenant-scoped GET of the same route — never invented locally.
 *
 * Agree/Override are SESSION-ONLY analyst verdicts: they are never presented
 * as a persisted record (no engineer sign-off row is written from here).
 */
export default function VibrationCloseLoop({
  point,
  diagnosisId = null,
  onExport
}: VibrationCloseLoopProps) {
  const toastCtx = useContext(ToastContext);
  const toast = useCallback(
    (message: string, type: "success" | "error" | "info" | "warning" = "info") =>
      toastCtx?.toast(message, type),
    [toastCtx]
  );

  const [verdict, setVerdict] = useState<BreakdownVerdict>({ kind: "none" });
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideNote, setOverrideNote] = useState("");
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [storedLogs, setStoredLogs] = useState<MaintenanceLogRow[]>([]);
  const [logsVisible, setLogsVisible] = useState(MAINTENANCE_LOG_CAP);
  const [logsError, setLogsError] = useState<string | null>(null);

  const callout = useMemo(() => faultCallout(point), [point]);
  const assetId = point.assetId;

  const loadLogs = useCallback(async () => {
    if (!assetId) return;
    const res = await fetch(
      `/api/maintenance-logs?asset_id=${encodeURIComponent(assetId)}`
    ).catch(() => null);
    if (!res) {
      setLogsError("Maintenance log list unavailable.");
      return;
    }
    if (!res.ok) {
      setLogsError(
        res.status === 404
          ? "Asset not found or not accessible to your tenant."
          : "Maintenance log list unavailable."
      );
      return;
    }
    const data = await res.json().catch(() => null);
    if (Array.isArray(data)) {
      setStoredLogs(data as MaintenanceLogRow[]);
      setLogsError(null);
    }
  }, [assetId]);

  useEffect(() => {
    setStoredLogs([]);
    setLogsVisible(MAINTENANCE_LOG_CAP);
    void loadLogs();
  }, [loadLogs]);

  const resetEntry = useMemo(
    () =>
      storedLogs.find(
        (row) => String(row.work_type ?? "").toLowerCase() === "baseline reset"
      ) ?? null,
    [storedLogs]
  );

  async function logWork(workType: string, notes: string) {
    if (!assetId) return;
    const entry: LedgerEntry = {
      key: `${workType}-${Date.now()}`,
      work_type: workType,
      notes,
      work_date: new Date().toISOString().slice(0, 10)
    };
    // Optimistic: the entry shows immediately, then the scoped POST confirms it.
    setLedger((prev) => [entry, ...prev]);
    setLogsVisible(MAINTENANCE_LOG_CAP);
    toast(`Logged ${workType.toLowerCase()}`, "success");

    const res = await fetch("/api/maintenance-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        asset_id: assetId,
        work_date: entry.work_date,
        work_type: entry.work_type,
        technician_name: "Vibration Workbench",
        notes: entry.notes,
        parts_used: null
      })
    }).catch(() => null);

    if (!res || !res.ok) {
      // Cross-tenant / failed write: revert the optimistic entry, never claim a store.
      setLedger((prev) => prev.filter((row) => row.key !== entry.key));
      toast(
        res && res.status === 404
          ? "Failed to log — asset not accessible to your tenant, nothing was recorded"
          : `Failed to log ${workType.toLowerCase()} — nothing was recorded`,
        "error"
      );
      return;
    }
    await loadLogs();
  }

  function undoEntry(key: string) {
    setLedger((prev) => prev.filter((row) => row.key !== key));
    toast(
      "Entry hidden from this session — a stored maintenance-log row is never deleted here (no delete route).",
      "info"
    );
  }

  function exportBreakdown() {
    const payload: BreakdownExportPayload = {
      assetId: point.assetId,
      pointId: point.pointId,
      breakdown: callout,
      verdict,
      exportedAt: new Date().toISOString()
    };
    if (onExport) {
      onExport(payload);
      toast("Breakdown exported", "success");
      return;
    }
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `breakdown-${point.pointId}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast("Breakdown exported", "success");
      return;
    }
    toast("Export unavailable in this environment", "error");
  }

  const visibleLogs = storedLogs.slice(0, logsVisible);
  const hiddenLogs = Math.max(0, storedLogs.length - logsVisible);

  return (
    <div data-testid="vibration-close-loop" className="mb-6 space-y-4">
      <div className={CARD}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">AI Breakdown — Stored Evidence</h3>
            <p className="text-[11px] text-slate-400">
              {callout.fault != null ? (
                <>
                  <span className="font-semibold text-slate-200">{callout.fault}</span>
                  {" · "}
                  {callout.confidence != null ? (
                    <span className="uppercase tracking-wider text-slate-300">
                      {callout.confidence} confidence
                    </span>
                  ) : (
                    mutedDash("confidence withheld")
                  )}
                </>
              ) : (
                <>
                  {mutedDash("no dominant fault stored")} {callout.basis}
                </>
              )}
            </p>
            <p className="mt-1 text-[10px] text-slate-500">{callout.basis}</p>
            <p className="mt-1 text-[10px] text-slate-500">
              {BREAKDOWN_CITATION}
              <span className="sr-only"> {WORKBENCH_PROVENANCE_CITATION}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="breakdown-agree"
              onClick={() => {
                setVerdict({ kind: "agreed", at: new Date().toISOString() });
                toast("Breakdown agreed (session only)", "success");
              }}
              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20"
            >
              Agree
            </button>
            <button
              type="button"
              data-testid="breakdown-override"
              onClick={() => setOverrideOpen((open) => !open)}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-300 hover:bg-amber-500/20"
            >
              Override
            </button>
            <button
              type="button"
              data-testid="breakdown-export"
              onClick={exportBreakdown}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1 text-[10px] font-bold text-cyan-300 hover:border-white/30"
            >
              Export
            </button>
          </div>
        </div>

        <p className="text-[10px] text-slate-500" data-testid="breakdown-verdict">
          {verdict.kind === "agreed"
            ? `Agreed at ${verdict.at} — session-only, not written to a record.`
            : verdict.kind === "overridden"
              ? `Overridden at ${verdict.at} — session-only, not written to a record. Note: ${verdict.note}`
              : "No analyst verdict recorded yet — session-only, not written to a record."}
        </p>

        {overrideOpen ? (
          <div className="mt-2">
            <label
              className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-slate-500"
              htmlFor="breakdown-override-note"
            >
              Override note
            </label>
            <textarea
              id="breakdown-override-note"
              data-testid="breakdown-override-note"
              value={overrideNote}
              onChange={(event) => setOverrideNote(event.target.value)}
              rows={2}
              className="w-full rounded border border-white/10 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-yellow-500"
              placeholder="Why the stored rule-derived callout is being modified"
            />
            <button
              type="button"
              data-testid="breakdown-override-save"
              disabled={overrideNote.trim().length === 0}
              onClick={() => {
                setVerdict({
                  kind: "overridden",
                  at: new Date().toISOString(),
                  note: overrideNote.trim()
                });
                setOverrideOpen(false);
                setOverrideNote("");
                toast("Override recorded (session only)", "success");
              }}
              className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Save override
            </button>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="close-loop-mark-repaired"
            disabled={!assetId}
            onClick={() => void logWork("Repair", "Marked repaired from the vibration workbench.")}
            className="rounded border border-white/15 bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:border-white/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Mark Repaired
          </button>
          <button
            type="button"
            data-testid="close-loop-reset-baseline"
            disabled={!assetId}
            onClick={() =>
              void logWork("Baseline Reset", "Baseline reset from the vibration workbench.")
            }
            className="rounded border border-white/15 bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:border-white/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Reset Baseline
          </button>
          <span className="self-center text-[10px] text-slate-500">
            {diagnosisId
              ? `Diagnosis ${diagnosisId}`
              : "No saved diagnosis run selected for sign-off."}
          </span>
        </div>

        {ledger.length > 0 ? (
          <ul className="mt-3 space-y-1" data-testid="close-loop-session-ledger">
            {ledger.map((entry) => (
              <li
                key={entry.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-slate-950/60 px-2 py-1 text-[10px] text-slate-300"
              >
                <span>
                  Logged this session — {entry.work_type} · {entry.work_date}
                </span>
                <button
                  type="button"
                  data-testid="close-loop-undo"
                  onClick={() => undoEntry(entry.key)}
                  className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300 hover:border-white/30"
                >
                  Undo
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Stored baseline-reset field — read back from the tenant-scoped list. */}
      <div className={CARD} data-testid="baseline-reset-field">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Stored baseline reset
        </p>
        <p className="mt-1 text-xs text-slate-300">
          {resetEntry ? (
            <>
              <span className="font-mono text-cyan-300">{resetEntry.work_date ?? "—"}</span>
              {" · "}
              {resetEntry.technician_name ?? mutedDash("technician not recorded")}
            </>
          ) : (
            <>
              {mutedDash("no stored baseline reset for this asset")}
              <span className="ml-1 text-[10px] text-slate-500">
                Reset Baseline writes a maintenance-log row; nothing is inferred here.
              </span>
            </>
          )}
          <span className="sr-only"> {WORKBENCH_NULL_CITATION}</span>
        </p>
      </div>

      {/* Tenant-scoped maintenance-log list — capped at 10, then pages +10. */}
      <div className={CARD} data-testid="maintenance-log-list">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white">Maintenance log — this asset</h4>
          <p className="text-[10px] text-slate-500">
            showing {Math.min(logsVisible, storedLogs.length)} of {storedLogs.length}
          </p>
        </div>
        {logsError ? (
          <p className="text-[10px] text-amber-300">{logsError}</p>
        ) : null}
        {storedLogs.length === 0 ? (
          <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-3 text-[10px] text-slate-400">
            No stored maintenance log for this asset.
          </p>
        ) : (
          <>
            <ul className="space-y-1">
              {visibleLogs.map((row, index) => (
                <li
                  key={String(row.id ?? `${row.work_date}-${index}`)}
                  data-testid="maintenance-log-row"
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 py-1.5 text-[11px]"
                >
                  <span className="font-mono text-slate-300">{row.work_date ?? "—"}</span>
                  <span className="font-semibold text-slate-200">
                    {row.work_type ?? mutedDash("work type not recorded")}
                  </span>
                  <span className="text-slate-400">
                    {row.technician_name ?? mutedDash("technician not recorded")}
                  </span>
                  <span className="max-w-[40%] truncate text-slate-400">
                    {row.notes ?? ""}
                  </span>
                </li>
              ))}
            </ul>
            {hiddenLogs > 0 ? (
              <button
                type="button"
                data-testid="maintenance-log-older"
                onClick={() =>
                  setLogsVisible((current) => current + MAINTENANCE_LOG_CAP)
                }
                className="mt-2 rounded border border-white/10 bg-slate-900 px-2 py-1 text-[10px] font-bold text-cyan-300 hover:border-white/30 hover:bg-white/5"
              >
                +{hiddenLogs} older — show {Math.min(MAINTENANCE_LOG_CAP, hiddenLogs)} more
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
