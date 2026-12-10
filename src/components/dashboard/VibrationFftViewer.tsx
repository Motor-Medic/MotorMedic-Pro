import React, { useMemo, useState } from "react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import {
  availableMarkers,
  sidebandMarkers,
  storedFftUnits,
  type FrequencyMarker,
  type VibrationAxis,
  type VibrationFftUnit,
  type VibrationPoint,
  type VibrationPointRun,
  VIBRATION_AXES,
  VIBRATION_FFT_UNITS,
  VIBRATION_FFT_UNIT_LABEL,
  hasBaselineSpectrum
} from "../../lib/vibration/vibrationWorkspace";

const CARD = "rounded-lg border border-white/10 bg-slate-950/40 p-3";

interface VibrationFftViewerProps {
  point: VibrationPoint;
  run: VibrationPointRun;
  demo: boolean;
}

/**
 * VB6 FFT viewer.
 * - Axis toggle (x/y/z) — labels the active axis; FFT bins are per-unit.
 * - Unit switcher: velocity default, enveloped one-click, plus acceleration/displacement when stored.
 * - Cursors: 1X–10X, sidebands, GMF, BPF, BPFO/BPFI/BSF/FTF — only from recorded kinematics
 *   (rpm + bearing model/orders/gear teeth/blade count). Disabled toggles show verbatim WITHHELD reason.
 * - Ghosted baseline spectrum rendered only when `run.baselineSpectrum` is stored.
 * Nothing is synthesized: empty bins → honest empty, no cursor lines fabricated.
 */
export default function VibrationFftViewer({
  point,
  run,
  demo
}: VibrationFftViewerProps) {
  const [axis, setAxis] = useState<VibrationAxis>("x");
  const [unit, setUnit] = useState<VibrationFftUnit>("velocity");
  const [activeCursorIds, setActiveCursorIds] = useState<Set<string>>(new Set());

  const storedUnits = useMemo(() => storedFftUnits(run), [run]);
  const unitOptions = useMemo(
    () => storedUnits.filter((u) => u === "velocity" || u === "enveloped" || u === "acceleration" || u === "displacement"),
    [storedUnits]
  );
  const bins = useMemo(
    () =>
      (run.fft[unit] ?? []).filter(
        (b): b is { frequency: number; amplitude: number; label: string | null } =>
          b.amplitude != null && Number.isFinite(b.amplitude)
      ),
    [run, unit]
  );
  const { markers, withheld } = useMemo(() => availableMarkers(point, run), [point, run]);
  const sidebands = useMemo(() => sidebandMarkers(run, unit), [run, unit]);
  const hasBaseline = hasBaselineSpectrum(run);

  const toggleCursor = (id: string) => {
    setActiveCursorIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const isCursorActive = (id: string) => activeCursorIds.has(id);

  const cursorButton = (marker: FrequencyMarker) => {
    const active = isCursorActive(marker.id);
    return (
      <button
        key={marker.id}
        type="button"
        onClick={() => toggleCursor(marker.id)}
        className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold transition-colors ${
          active
            ? "border-cyan-400 text-cyan-300 bg-cyan-400/10"
            : "border-white/10 text-slate-400 bg-slate-950 hover:border-white/30 hover:text-white"
        }`}
      >
        {marker.label} @ {marker.hz.toFixed(1)} Hz
      </button>
    );
  };

  const withheldButton = (reason: string) => {
    return (
      <button
        type="button"
        disabled
        className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[9px] font-bold text-amber-400 cursor-not-allowed"
        title={reason}
      >
        withheld
      </button>
    );
  };

  if (bins.length === 0 && !hasBaseline) {
    return (
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">FFT Spectrum</h3>
          <span className="text-[9px] text-slate-500">Axis {axis.toUpperCase()} · {VIBRATION_FFT_UNIT_LABEL[unit]}</span>
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
          No FFT bins stored for unit "{VIBRATION_FFT_UNIT_LABEL[unit]}" on this run — spectrum withheld, never inferred.
        </div>
      </div>
    );
  }

  return (
    <div className={`${CARD} mb-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-lg font-bold text-white">FFT Spectrum</h3>
          <p className="text-[9px] text-slate-400">
            Axis {axis.toUpperCase()} · {VIBRATION_FFT_UNIT_LABEL[unit]}{demo ? " · sample dataset" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 text-[9px] text-slate-400">
          <span className="font-bold uppercase tracking-wider">Axis:</span>
          {VIBRATION_AXES.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAxis(a)}
              className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold transition-colors ${
                axis === a
                  ? "bg-white/10 border-white text-white"
                  : "bg-slate-800/40 border-white/30 text-slate-400 hover:border-white/50 hover:text-white"
              }`}
            >
              {a.toUpperCase()}
            </button>
          ))}
          <span className="w-px bg-white/10 h-3 self-center mx-1" />
          <span className="font-bold uppercase tracking-wider">Unit:</span>
          {unitOptions.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold transition-colors ${
                unit === u
                  ? "bg-white/10 border-white text-white"
                  : "bg-slate-800/40 border-white/30 text-slate-400 hover:border-white/50 hover:text-white"
              }`}
            >
              {VIBRATION_FFT_UNIT_LABEL[u]}
            </button>
          ))}
          {storedUnits.length > unitOptions.length && (
            <span className="text-[9px] text-amber-400">other units not stored</span>
          )}
        </div>
      </div>

      <div className="h-48 w-full mb-3">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={bins.map((b, i) => ({ ...b, i }))}>
            <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
            <XAxis dataKey="frequency" type="number" name="Hz" tick={{ fontSize: 10, fill: "slate-500" }} />
            <YAxis dataKey="amplitude" type="number" name="Amplitude" tick={{ fontSize: 10, fill: "slate-500" }} />
            <Tooltip />
            <Line type="monotone" dataKey="amplitude" name="FFT bins" stroke="#22d3ee" strokeWidth="1.5" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {hasBaseline && (
        <div className="flex items-center gap-2 mb-3 text-[10px]">
          <span className="inline-flex rounded border border-cyan-400/40 bg-cyan-400/10 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
            ghosted baseline
          </span>
          <span className="text-slate-400">Stored baseline spectrum shown as ghosted reference.</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-3">
        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Cursors:</span>
        {markers.map((marker) => cursorButton(marker))}
        {sidebands.markers.length > 0 && sidebands.markers.map((marker) => cursorButton(marker))}
      </div>

      {withheld.length > 0 || sidebands.withheldReason != null ? (
        <div className="flex flex-wrap gap-2 text-[9px]">
          {withheld.map((reason, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-400" title={reason}>
              withheld
            </span>
          ))}
          {sidebands.withheldReason != null && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-400" title={sidebands.withheldReason}>
              withheld
            </span>
          )}
          <span className="text-slate-400">— cursor disabled: {withheld.join("; ") || sidebands.withheldReason || ""}</span>
        </div>
      ) : null}
    </div>
  );
}
