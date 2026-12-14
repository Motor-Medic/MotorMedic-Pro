import React from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import type { VibrationPointRun } from "../../lib/vibration/vibrationWorkspace";

const CARD = "rounded-lg border border-white/10 bg-slate-950/40 p-3";

interface VibrationWaveformViewerProps {
  run: VibrationPointRun | null;
  demo: boolean;
}

/**
 * VB7 synchronized stored-sample waveform.
 * Renders the stored time waveform for the selected run only. Absent waveform
 * → honest empty card, never synthesized. Axis is shared with the FFT viewer
 * via the parent's selected-run state so both update together on trend click.
 */
export default function VibrationWaveformViewer({ run, demo }: VibrationWaveformViewerProps) {
  const waveform = run?.waveform ?? null;

  if (!waveform || waveform.length === 0) {
    return (
      <div className={`${CARD} mb-6`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-white">Time Waveform</h3>
        </div>
        <div className="rounded-lg border border-white/10 bg-slate-950/40 px-3 py-2 text-[10px] text-slate-400">
          No time waveform stored for this run — waveform withheld, never inferred.
        </div>
      </div>
    );
  }

  return (
    <div className={`${CARD} mb-6`}>
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-lg font-bold text-white">Time Waveform</h3>
          <p className="text-[9px] text-slate-400">
            {waveform.length} stored samples{demo ? " · sample dataset" : ""}{run.timestamp != null ? ` · ${new Date(run.timestamp).toLocaleString()}` : ""}
          </p>
        </div>
      </div>
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={waveform.map((p, i) => ({ ...p, i }))}>
            <CartesianGrid strokeDasharray="3 3" stroke="slate-700" />
            <XAxis
              dataKey="time"
              type="number"
              name="Time (ms)"
              tick={{ fontSize: 10, fill: "slate-500" }}
              label={{ value: "ms", position: "insideBottomRight", fontSize: 9, fill: "slate-500" }}
            />
            <YAxis
              dataKey="amplitude"
              type="number"
              name="Amplitude (g)"
              domain={waveform.some((p) => Math.abs(p.amplitude) > 3) ? ["dataMin", "dataMax"] : [-3, 3]}
              tick={{ fontSize: 10, fill: "slate-500" }}
              label={{ value: "g", angle: -90, position: "insideLeft", fontSize: 9, fill: "slate-500" }}
            />
            <Tooltip />
            <Line type="monotone" dataKey="amplitude" stroke="#22d3ee" strokeWidth="1.5" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
