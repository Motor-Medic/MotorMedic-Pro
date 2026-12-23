import React, { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import {
  VIBRATION_AXES,
  VIBRATION_FFT_UNIT_LABEL,
  availableMarkers,
  axisTrend,
  faultCallout,
  hasBaselineSpectrum,
  runsAscending,
  sidebandMarkers,
  storedFftUnits,
  type FrequencyMarker,
  type VibrationAxis,
  type VibrationFftUnit,
  type VibrationPoint,
  type VibrationPointRun,
  type VibrationSpectrumPoint
} from "../../lib/vibration/vibrationWorkspace";
import {
  filterTrendByTimeRange,
  isSparseTrendSeries,
  SPARSE_TREND_HELPER_TEXT,
  type TrendTimeRange
} from "../../lib/vibration/trendSeries";
import {
  ISO_ZONE_LABELS,
  classifyZone,
  isoZoneBands,
  isoZoneProvenance,
  type IsoZone
} from "../../lib/vibration/isoZone";
import {
  velocityUnitLabel,
  velocityValueForDisplay,
  type VelocityDisplayUnit
} from "../../lib/vibration/units";
import type { VelocityThresholdResolution } from "../../lib/vibration/velocityThresholds";
import { VibrationIsoMatrix } from "./VibrationSeverityPanels";

const CARD = "rounded-xl border border-slate-700/80 bg-slate-950/60 p-3";

/** TE6: a time-growing run list renders at most this many rows, then pages +10. */
export const WORKBENCH_RUNS_CAP = 10;

/** Family colours for the dashed cursor markers (harmonic / bearing / machine). */
export const CURSOR_FAMILY_COLOR: Record<FrequencyMarker["kind"], string> = {
  harmonic: "#22d3ee",
  bearing: "#f59e0b",
  machine: "#22c55e"
};

const ZONE_FILL: Record<IsoZone, string> = {
  A: "#22c55e",
  B: "#84cc16",
  C: "#f59e0b",
  D: "#ef4444"
};

/**
 * Verbatim honesty citations rendered beside every muted dash on this tab.
 * Copied from docs/DOCTRINE.md — never paraphrased in the render path.
 */
export const WORKBENCH_NULL_CITATION =
  "docs/DOCTRINE.md §(a) A1 — Absent/unreadable cells render null, never a default or estimate.";
export const WORKBENCH_PROVENANCE_CITATION =
  "docs/DOCTRINE.md §(b) B1 — Stored ≠ derived; every computed value names its inputs and provenance.";
export const WORKBENCH_RULE_CONFIDENCE_CITATION =
  "Rule-derived confidence (not an ML probability).";

/**
 * Stored acquisition parameters on a run record (Fmax / lines of resolution /
 * window). Read ONLY when a record actually carries them — the widening type
 * lives here so the shared `VibrationPointRun` contract stays untouched and no
 * value is ever synthesized at the call site.
 */
export interface StoredRunParams {
  fmaxHz?: number | null;
  lines?: number | null;
  window?: string | null;
}

/** Stored high-frequency envelope metrics (gSE / HFD) + their stored series. */
export interface StoredHfMetrics {
  gse?: number | null;
  hfd?: number | null;
}

export interface StoredHfSeriesPoint {
  timestamp: string | null;
  gse?: number | null;
  hfd?: number | null;
}

type RunWithStoredParams = VibrationPointRun & {
  params?: StoredRunParams;
  hf?: StoredHfMetrics;
};

type PointWithStoredHf = VibrationPoint & {
  hfSeries?: StoredHfSeriesPoint[] | null;
};

export interface EnvelopeTrendPoint {
  /** ISO timestamp from the stored analysis row — never a display label. */
  timestamp: string | null;
  peakGe: number | null;
}

export interface VibrationWorkbenchTabProps {
  /** Stored per-point rows for the selected asset — never synthesized. */
  points: VibrationPoint[];
  selectedPointId: string | null;
  onSelectPoint: (pointId: string) => void;
  /** Asset title the compact machine-spec strip sits under. */
  assetTitle: string;
  /** Stored machine-spec pills (kinematics / nameplate) from the selector. */
  machineSpecsPills: string[];
  velocityUnit: VelocityDisplayUnit;
  machineClass: string | null;
  thresholds: VelocityThresholdResolution | null;
  timeRange: TrendTimeRange;
  /** Stored velocity baseline (analysis row flagged is_baseline) or null. */
  baselineVelocityMmS: number | null;
  /** Stored envelope baseline record (Set as Baseline) or null. */
  baselineEnvelopeGe: number | null;
  /** Asset-level stored envelope series (gE per saved date). */
  envelopeSeries?: EnvelopeTrendPoint[];
}

function mutedDash(title: string) {
  return (
    <span className="text-slate-500" title={title}>
      —
      <span className="sr-only"> {title}</span>
    </span>
  );
}

function shortDate(timestamp: string | null): string {
  if (!timestamp) return "—";
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return "—";
  return new Date(parsed).toISOString().slice(0, 10);
}

function cursorLabel(marker: FrequencyMarker): string {
  return `${marker.label} @ ${marker.hz.toFixed(1)} Hz`;
}

/**
 * TE1 per-tab vibration workbench.
 *
 * FFT + time waveform side-by-side (axis/unit toggles, ghosted stored
 * baseline), cursor pills that draw dashed family-coloured markers at STORED
 * frequencies (GMF/BPF withheld + verbatim reason), the stored acquisition
 * metadata line, the ISO 20816 bar, the velocity + envelope trend with the
 * shared 7D/30D/90D/1Y window, and the gSE/HFD KPI card.
 *
 * Nothing is synthesized: absent stored values render a muted dash with a
 * tooltip and a verbatim sr-only citation (honesty doctrine AS RECONCILED).
 */
export default function VibrationWorkbenchTab({
  points,
  selectedPointId,
  onSelectPoint,
  assetTitle,
  machineSpecsPills,
  velocityUnit,
  machineClass,
  thresholds,
  timeRange,
  baselineVelocityMmS,
  baselineEnvelopeGe,
  envelopeSeries = []
}: VibrationWorkbenchTabProps) {
  const [axis, setAxis] = useState<VibrationAxis>("x");
  const [unit, setUnit] = useState<VibrationFftUnit>("velocity");
  /**
   * Per-point session state: the enabled cursor set is remembered for each
   * point, so switching points never silently drops or invents a marker.
   */
  const [enabledByPoint, setEnabledByPoint] = useState<
    Record<string, string[]>
  >({});
  const [runsVisible, setRunsVisible] = useState(WORKBENCH_RUNS_CAP);

  const point = useMemo(() => {
    if (points.length === 0) return null;
    const match = points.find((p) => p.pointId === selectedPointId);
    return match ?? points[0];
  }, [points, selectedPointId]);

  const run = useMemo(() => {
    if (!point) return null;
    const ascending = runsAscending(point);
    return ascending.length > 0 ? ascending[ascending.length - 1] : null;
  }, [point]);

  const storedUnits = useMemo(() => storedFftUnits(run), [run]);
  const bins = useMemo(() => {
    if (!run) return [] as VibrationSpectrumPoint[];
    return (run.fft[unit] ?? []).filter(
      (b): b is VibrationSpectrumPoint =>
        b.amplitude != null && Number.isFinite(b.amplitude)
    );
  }, [run, unit]);

  const baselineBins = useMemo(() => {
    if (!hasBaselineSpectrum(run)) return [] as VibrationSpectrumPoint[];
    return (run?.baselineSpectrum ?? []).filter(
      (b): b is VibrationSpectrumPoint =>
        b.amplitude != null && Number.isFinite(b.amplitude)
    );
  }, [run]);

  const { markers, withheld } = useMemo(
    () => (point ? availableMarkers(point, run) : { markers: [], withheld: [] }),
    [point, run]
  );
  const sidebands = useMemo(
    () => (unit && run ? sidebandMarkers(run, unit) : { markers: [], withheldReason: null }),
    [run, unit]
  );

  const activeIds = point ? (enabledByPoint[point.pointId] ?? []) : [];
  const enabledMarkers = useMemo(
    () =>
      [...markers, ...sidebands.markers].filter((m) => activeIds.includes(m.id)),
    [markers, sidebands.markers, activeIds]
  );

  const toggleCursor = (id: string) => {
    if (!point) return;
    setEnabledByPoint((current) => {
      const list = current[point.pointId] ?? [];
      const next = list.includes(id)
        ? list.filter((entry) => entry !== id)
        : [...list, id];
      return { ...current, [point.pointId]: next };
    });
  };

  const runParams = (run as RunWithStoredParams | null)?.params ?? null;
  const hfMetrics = (run as RunWithStoredParams | null)?.hf ?? null;
  const hfSeries = ((point as PointWithStoredHf | null)?.hfSeries ?? []).filter(
    (row) => row != null
  );

  const velocitySeries = useMemo(() => {
    if (!point) return [] as Array<{ date: string; value: number | null }>;
    const windowed = filterTrendByTimeRange(axisTrend(point, axis), timeRange);
    return windowed.map((row) => ({
      date: shortDate(row.timestamp),
      value:
        row.velocityMmS != null && Number.isFinite(row.velocityMmS)
          ? velocityValueForDisplay(row.velocityMmS, velocityUnit)
          : null
    }));
  }, [point, axis, timeRange, velocityUnit]);

  const velocitySparse = isSparseTrendSeries(velocitySeries);

  const envelopeWindow = useMemo(
    () => filterTrendByTimeRange(envelopeSeries, timeRange),
    [envelopeSeries, timeRange]
  );

  const runsDescending = useMemo(
    () => (point ? [...runsAscending(point)].reverse() : []),
    [point]
  );
  const hiddenRuns = Math.max(0, runsDescending.length - runsVisible);
  const visibleRuns = runsDescending.slice(0, runsVisible);

  if (points.length === 0 || !point) {
    return (
      <div data-testid="vibration-workbench" className={`${CARD} mb-6`}>
        <h3 className="text-base font-bold text-white mb-1">
          Per-point Vibration Workbench
        </h3>
        <p className="text-xs text-slate-400">
          No stored per-point workspace for this asset — spectrum, cursors and
          per-point trends are withheld, never inferred.
        </p>
        <p className="text-[10px] text-slate-500 mt-2">
          {WORKBENCH_NULL_CITATION}
        </p>
      </div>
    );
  }

  const callout = faultCallout(point);
  const pointZone =
    point.velocityMmS != null
      ? classifyZone(point.velocityMmS, machineClass)
      : null;

  const cursorButton = (marker: FrequencyMarker) => {
    const active = activeIds.includes(marker.id);
    return (
      <button
        key={marker.id}
        type="button"
        data-testid={`cursor-pill-${marker.id}`}
        aria-pressed={active}
        onClick={() => toggleCursor(marker.id)}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
          active
            ? "border-cyan-400 bg-cyan-400/10 text-cyan-300"
            : "border-white/10 bg-slate-950 text-slate-400 hover:border-white/30 hover:text-white"
        }`}
        title={`${cursorLabel(marker)} — stored frequency marker`}
      >
        <span
          className="inline-block h-2 w-2 rounded-sm"
          style={{ background: CURSOR_FAMILY_COLOR[marker.kind] }}
        />
        {cursorLabel(marker)}
      </button>
    );
  };

  /**
   * Withheld toggles stay DISABLED and carry the verbatim withheld reason as
   * their tooltip — GMF/BPF never light up without stored kinematics.
   */
  const withheldButton = (reason: string, key: string) => {
    const label = reason.split(" — ")[0];
    return (
      <button
        key={key}
        type="button"
        disabled
        data-testid={`cursor-withheld-${label}`}
        className="inline-flex cursor-not-allowed items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-400"
        title={reason}
      >
        {label} withheld
      </button>
    );
  };

  const acquisitionValue = (value: number | string | null | undefined, suffix = "") =>
    value != null && value !== "" ? (
      <span className="font-mono text-slate-200">
        {value}
        {suffix}
      </span>
    ) : (
      mutedDash("not recorded — stored run parameter absent")
    );

  const specStrip = machineSpecsPills.length > 0 ? (
    <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="workbench-machine-specs">
      {machineSpecsPills.map((pill) => (
        <span
          key={pill}
          className="rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-300"
        >
          {pill}
        </span>
      ))}
    </div>
  ) : (
    <p className="mt-1.5 text-[10px] text-slate-500" data-testid="workbench-machine-specs-empty">
      Machine specs not recorded — {mutedDash("machine specs not recorded")}
    </p>
  );

  return (
    <div data-testid="vibration-workbench" className="mb-6 space-y-6">
      {/* Asset/point title with the compact machine-spec strip directly under it. */}
      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white" data-testid="workbench-title">
              {assetTitle} · {point.location}
            </h3>
            <p className="text-[11px] text-slate-400">
              Point {point.pointId} · {point.assetId}
              {point.velocityMmS != null ? (
                <>
                  {" · "}
                  <span className="font-mono text-slate-200">
                    {point.velocityMmS.toFixed(2)} mm/s RMS
                  </span>
                  {pointZone ? ` · ISO zone ${pointZone} — ${ISO_ZONE_LABELS[pointZone]}` : ""}
                </>
              ) : (
                <> · {mutedDash("overall velocity not recorded")}</>
              )}
            </p>
          </div>
          <p className="max-w-md text-[10px] leading-relaxed text-slate-500">
            {callout.fault != null ? (
              <>
                <span className="font-semibold text-slate-300">{callout.fault}</span>
                {" · "}
                {callout.confidence != null ? (
                  <span className="uppercase tracking-wider text-slate-300">
                    {callout.confidence} confidence
                  </span>
                ) : (
                  mutedDash("confidence withheld")
                )}
                {" · "}
                {callout.basis}
              </>
            ) : (
              <>
                {mutedDash("no dominant fault stored")} {callout.basis}
              </>
            )}
            <span className="sr-only"> {WORKBENCH_RULE_CONFIDENCE_CITATION}</span>
          </p>
        </div>
        {specStrip}
      </div>

      {/* Point switcher — per-point selection, session-scoped. */}
      {points.length > 1 && (
        <div className="flex flex-wrap gap-2" data-testid="workbench-point-switcher">
          {points.map((candidate) => {
            const active = candidate.pointId === point.pointId;
            return (
              <button
                key={candidate.pointId}
                type="button"
                data-testid={`workbench-point-${candidate.pointId}`}
                aria-pressed={active}
                onClick={() => onSelectPoint(candidate.pointId)}
                className={`rounded border px-2 py-1 text-[10px] font-semibold ${
                  active
                    ? "border-cyan-400 bg-cyan-400/10 text-cyan-300"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:border-white/30"
                }`}
              >
                {candidate.location || candidate.pointId}
              </button>
            );
          })}
        </div>
      )}

      {/* FFT spectrum + time waveform side-by-side with axis/unit toggles. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={CARD} data-testid="workbench-fft-card">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white">FFT Spectrum</h4>
              <p className="text-[10px] text-slate-500">
                Axis {axis.toUpperCase()} · {VIBRATION_FFT_UNIT_LABEL[unit]} · bins stored
                per unit (axis label only — never re-derived per axis)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 text-[9px]">
              <span className="font-bold uppercase tracking-wider text-slate-500">Axis:</span>
              {VIBRATION_AXES.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  data-testid={`workbench-axis-${candidate}`}
                  aria-pressed={axis === candidate}
                  onClick={() => setAxis(candidate)}
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    axis === candidate
                      ? "border-white bg-white/10 text-white"
                      : "border-white/30 bg-slate-800/40 text-slate-400 hover:border-white/50"
                  }`}
                >
                  {candidate.toUpperCase()}
                </button>
              ))}
              <span className="mx-1 h-3 w-px bg-white/10" />
              <span className="font-bold uppercase tracking-wider text-slate-500">Unit:</span>
              {storedUnits.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  data-testid={`workbench-unit-${candidate}`}
                  aria-pressed={unit === candidate}
                  onClick={() => setUnit(candidate)}
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    unit === candidate
                      ? "border-white bg-white/10 text-white"
                      : "border-white/30 bg-slate-800/40 text-slate-400 hover:border-white/50"
                  }`}
                >
                  {VIBRATION_FFT_UNIT_LABEL[candidate]}
                </button>
              ))}
            </div>
          </div>

          {bins.length === 0 ? (
            <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-4 text-[10px] text-slate-400">
              No FFT bins stored for {VIBRATION_FFT_UNIT_LABEL[unit]} on this run — spectrum
              withheld, never inferred.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={bins.map((b) => ({ ...b }))}
                  margin={{ top: 16, right: 12, bottom: 8, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis
                    dataKey="frequency"
                    type="number"
                    domain={[0, "dataMax"]}
                    stroke="#94a3b8"
                    tick={{ fontSize: 10 }}
                    label={{ value: "Frequency (Hz)", position: "insideBottom", offset: -4, fill: "#64748b", fontSize: 10 }}
                  />
                  <YAxis stroke="#38bdf8" tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                    formatter={(value: number) => [`${value} ${VIBRATION_FFT_UNIT_LABEL[unit]}`, "Amplitude"]}
                    labelFormatter={(label) => `${label} Hz`}
                  />
                  {/* Ghosted stored baseline — rendered only when a baseline spectrum exists. */}
                  {baselineBins.length > 0 && (
                    <Line
                      type="monotone"
                      dataKey="amplitude"
                      data={baselineBins.map((b) => ({ ...b }))}
                      stroke="#94a3b8"
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                      dot={false}
                      name="Stored baseline"
                      isAnimationActive={false}
                    />
                  )}
                  {enabledMarkers.map((marker) => (
                    <ReferenceLine
                      key={marker.id}
                      x={marker.hz}
                      stroke={CURSOR_FAMILY_COLOR[marker.kind]}
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      ifOverflow="extendDomain"
                      label={
                        <text
                          data-testid="cursor-marker"
                          data-marker-id={marker.id}
                          fill={CURSOR_FAMILY_COLOR[marker.kind]}
                          fontSize={9}
                          fontWeight={700}
                          y={12}
                          x={4}
                        >
                          {marker.label}
                        </text>
                      }
                    />
                  ))}
                  <Line
                    type="monotone"
                    dataKey="amplitude"
                    stroke="#22d3ee"
                    strokeWidth={1.5}
                    dot={false}
                    name="Stored bins"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {hasBaselineSpectrum(run) ? (
            <p className="mt-1 text-[10px] text-slate-400">
              <span className="rounded border border-cyan-400/40 bg-cyan-400/10 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                ghosted baseline
              </span>{" "}
              Stored baseline spectrum shown as a ghosted reference.
            </p>
          ) : (
            <p className="mt-1 text-[10px] text-slate-500">
              {mutedDash("no stored baseline spectrum — none invented")}
            </p>
          )}
        </div>

        <div className={CARD} data-testid="workbench-waveform-card">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white">Time Waveform</h4>
              <p className="text-[10px] text-slate-500">
                Axis {axis.toUpperCase()} · stored amplitude units
              </p>
            </div>
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              {VIBRATION_FFT_UNIT_LABEL[unit]}
            </span>
          </div>
          {run && run.waveform && run.waveform.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={run.waveform.map((sample) => ({ ...sample }))}
                  margin={{ top: 16, right: 12, bottom: 8, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis
                    dataKey="time"
                    type="number"
                    stroke="#94a3b8"
                    tick={{ fontSize: 10 }}
                    label={{ value: "Time", position: "insideBottom", offset: -4, fill: "#64748b", fontSize: 10 }}
                  />
                  <YAxis stroke="#22d3ee" tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="amplitude"
                    stroke="#22d3ee"
                    strokeWidth={1.5}
                    dot={false}
                    name="Stored waveform"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-4 text-[10px] text-slate-400">
              No stored waveform samples for this run — time trace withheld, never synthesized.
            </p>
          )}
        </div>
      </div>

      {/* Cursor pills — toggles for stored frequencies; withheld stay disabled. */}
      <div className={CARD} data-testid="cursor-pill-strip">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Cursors:
          </span>
          {markers.map(cursorButton)}
          {sidebands.markers.map(cursorButton)}
        </div>
        <div className="flex flex-wrap items-center gap-2" data-testid="cursor-withheld-strip">
          {withheld.map((reason, index) => withheldButton(reason, `w-${index}`))}
          {sidebands.withheldReason != null &&
            withheldButton(sidebands.withheldReason, "sidebands")}
        </div>
        <p className="mt-1 text-[10px] text-slate-500">
          {enabledMarkers.length} of {markers.length + sidebands.markers.length} stored
          frequency markers drawn. Markers come only from recorded RPM and kinematics.
          <span className="sr-only"> {WORKBENCH_PROVENANCE_CITATION}</span>
        </p>
      </div>

      {/* Stored run-parameter metadata line: absent => muted "not recorded". */}
      <p
        data-testid="workbench-acquisition-line"
        className="text-[11px] text-slate-400"
      >
        Fmax {acquisitionValue(runParams?.fmaxHz, " Hz")} · Lines{" "}
        {acquisitionValue(runParams?.lines)} · Window {acquisitionValue(runParams?.window)}
        <span className="sr-only"> {WORKBENCH_NULL_CITATION}</span>
      </p>

      {/* ISO 20816 bar — shared severity panel, stored value only. */}
      <VibrationIsoMatrix
        valueMmS={point.velocityMmS}
        velocityUnit={velocityUnit}
        machineClass={machineClass}
        emptyNote="Overall velocity not recorded for this point."
      />
      <p className="-mt-4 mb-2 text-[10px] text-slate-500">
        {isoZoneProvenance(machineClass)}
      </p>

      {/* Velocity + envelope trend over the shared 7D/30D/90D/1Y window. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={CARD} data-testid="workbench-velocity-trend">
          <h4 className="mb-1 text-sm font-bold text-white">
            Velocity trend — axis {axis.toUpperCase()}
          </h4>
          <p className="mb-2 text-[10px] text-slate-500">
            Window {timeRange} · {velocityUnitLabel(velocityUnit)}
          </p>
          {velocitySeries.length === 0 ? (
            <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-4 text-[10px] text-slate-400">
              No stored runs in this window — trend withheld, never inferred.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={velocitySeries}
                  margin={{ top: 16, right: 12, bottom: 8, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#94a3b8" tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                    formatter={(value: number) => [`${value} ${velocityUnitLabel(velocityUnit)}`, "Velocity"]}
                  />
                  {/* ISO zone shading — guidance bands, never a plant limit. */}
                  {isoZoneBands(machineClass).map((band) => (
                    <ReferenceArea
                      key={band.zone}
                      y1={velocityValueForDisplay(band.from, velocityUnit)}
                      y2={velocityValueForDisplay(band.to, velocityUnit)}
                      fill={ZONE_FILL[band.zone]}
                      fillOpacity={0.07}
                      ifOverflow="extendDomain"
                    />
                  ))}
                  {baselineVelocityMmS != null && (
                    <ReferenceLine
                      y={velocityValueForDisplay(baselineVelocityMmS, velocityUnit)}
                      stroke="#38bdf8"
                      strokeDasharray="6 4"
                      ifOverflow="extendDomain"
                      label={{
                        value: `Baseline ${velocityValueForDisplay(baselineVelocityMmS, velocityUnit).toFixed(2)} ${velocityUnitLabel(velocityUnit)}`,
                        fill: "#38bdf8",
                        fontSize: 10,
                        position: "insideTopRight"
                      }}
                    />
                  )}
                  {thresholds != null && (
                    <>
                      <ReferenceLine
                        y={thresholds.alertDisplay}
                        stroke="#eab308"
                        strokeDasharray="4 4"
                        ifOverflow="extendDomain"
                        label={{
                          value: thresholds.alertLabel,
                          fill: "#eab308",
                          fontSize: 10,
                          position: "insideTopRight"
                        }}
                      />
                      <ReferenceLine
                        y={thresholds.dangerDisplay}
                        stroke="#ef4444"
                        strokeDasharray="4 4"
                        ifOverflow="extendDomain"
                        label={{
                          value: thresholds.dangerLabel,
                          fill: "#ef4444",
                          fontSize: 10,
                          position: "insideTopRight"
                        }}
                      />
                    </>
                  )}
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#22d3ee"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                    name="Velocity"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {velocitySparse && (
            <p className="pt-1 text-[10px] text-amber-300">{SPARSE_TREND_HELPER_TEXT}</p>
          )}
          <p className="mt-1 text-[10px] text-slate-500">
            {thresholds != null ? thresholds.provenance : "No stored threshold configured."}
            {baselineVelocityMmS == null
              ? " · No stored velocity baseline — no baseline line drawn."
              : ""}
            <span className="sr-only"> {WORKBENCH_PROVENANCE_CITATION}</span>
          </p>
        </div>

        <div className={CARD} data-testid="workbench-envelope-trend">
          <h4 className="mb-1 text-sm font-bold text-white">Envelope trend (gE)</h4>
          <p className="mb-2 text-[10px] text-slate-500">Window {timeRange} · gE</p>
          {envelopeWindow.length === 0 ? (
            <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-4 text-[10px] text-slate-400">
              No stored envelope readings in this window — trend withheld, never inferred.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={envelopeWindow.map((row) => ({
                    date: shortDate(row.timestamp),
                    peakGe: row.peakGe
                  }))}
                  margin={{ top: 16, right: 12, bottom: 8, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#eab308" tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                    formatter={(value: number) => [`${value} gE`, "Peak gE"]}
                  />
                  {point.envelopeLimitG != null && (
                    <ReferenceLine
                      y={point.envelopeLimitG}
                      stroke="#ef4444"
                      strokeDasharray="4 4"
                      ifOverflow="extendDomain"
                      label={{
                        value: `Stored limit ${point.envelopeLimitG} gE`,
                        fill: "#ef4444",
                        fontSize: 10,
                        position: "insideTopRight"
                      }}
                    />
                  )}
                  {baselineEnvelopeGe != null && (
                    <ReferenceLine
                      y={baselineEnvelopeGe}
                      stroke="#f59e0b"
                      strokeDasharray="6 4"
                      ifOverflow="extendDomain"
                      label={{
                        value: `Baseline ${baselineEnvelopeGe.toFixed(2)} gE`,
                        fill: "#f59e0b",
                        fontSize: 10,
                        position: "insideTopRight"
                      }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="peakGe"
                    stroke="#eab308"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                    name="Peak gE"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-1 text-[10px] text-slate-500">
            {point.envelopeLimitG == null
              ? "Stored envelope limit not recorded — no limit line drawn."
              : `Stored envelope limit ${point.envelopeLimitG} gE (plant value).`}
            {baselineEnvelopeGe == null ? " · No stored envelope baseline." : ""}
          </p>
        </div>
      </div>

      {/* gSE / HFD KPI card + HF trend line — stored series only, honest null. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={CARD} data-testid="workbench-kpi-gse">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">gSE</p>
          <p className="font-mono text-2xl font-semibold text-white">
            {hfMetrics?.gse != null && Number.isFinite(hfMetrics.gse) ? (
              `${hfMetrics.gse.toFixed(2)} gE`
            ) : (
              mutedDash("gSE not recorded for this run")
            )}
          </p>
          <p className="mt-1 text-[10px] text-slate-500">
            {hfMetrics?.gse != null
              ? "Stored run value."
              : "No stored gSE on this run — value withheld."}
            <span className="sr-only"> {WORKBENCH_NULL_CITATION}</span>
          </p>
        </div>
        <div className={CARD} data-testid="workbench-kpi-hfd">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">HFD</p>
          <p className="font-mono text-2xl font-semibold text-white">
            {hfMetrics?.hfd != null && Number.isFinite(hfMetrics.hfd) ? (
              hfMetrics.hfd.toFixed(2)
            ) : (
              mutedDash("HFD not recorded for this run")
            )}
          </p>
          <p className="mt-1 text-[10px] text-slate-500">
            {hfMetrics?.hfd != null
              ? "Stored run value."
              : "No stored HFD on this run — value withheld."}
            <span className="sr-only"> {WORKBENCH_NULL_CITATION}</span>
          </p>
        </div>
        <div className={CARD} data-testid="workbench-hf-trend">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            HF trend
          </p>
          {hfSeries.length === 0 ? (
            <p className="mt-2 rounded border border-white/10 bg-slate-950/60 px-3 py-3 text-[10px] text-slate-400">
              No stored HF series for this point — line withheld, never inferred.
              <span className="sr-only"> {WORKBENCH_NULL_CITATION}</span>
            </p>
          ) : (
            <div className="mt-2 h-24 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={hfSeries.map((row) => ({ ...row, date: shortDate(row.timestamp) }))}
                  margin={{ top: 8, right: 8, bottom: 4, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" stroke="#94a3b8" tick={{ fontSize: 9 }} />
                  <YAxis stroke="#a855f7" tick={{ fontSize: 9 }} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="gse"
                    stroke="#a855f7"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                    name="gSE"
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Stored readings/runs list — capped at 10, "+N older" pages in 10 more. */}
      <div className={CARD} data-testid="workbench-runs">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white">Stored runs — this point</h4>
          <p className="text-[10px] text-slate-500">
            showing {Math.min(runsVisible, runsDescending.length)} of{" "}
            {runsDescending.length}
          </p>
        </div>
        {runsDescending.length === 0 ? (
          <p className="rounded border border-white/10 bg-slate-950/60 px-3 py-3 text-[10px] text-slate-400">
            No stored runs for this point.
          </p>
        ) : (
          <>
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="text-[9px] uppercase tracking-widest text-slate-500">
                  <th className="py-1 pr-3 font-bold">Run date</th>
                  <th className="py-1 pr-3 font-bold">RPM</th>
                  <th className="py-1 pr-3 font-bold">X mm/s</th>
                  <th className="py-1 pr-3 font-bold">Y mm/s</th>
                  <th className="py-1 font-bold">Z mm/s</th>
                </tr>
              </thead>
              <tbody>
                {visibleRuns.map((entry) => (
                  <tr
                    key={entry.runId}
                    data-testid="workbench-run-row"
                    className="border-t border-slate-800/80"
                  >
                    <td className="py-1.5 pr-3 font-mono text-slate-300">
                      {shortDate(entry.timestamp)}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-slate-300">
                      {entry.rpm != null ? entry.rpm : mutedDash("RPM not recorded")}
                    </td>
                    {(["x", "y", "z"] as VibrationAxis[]).map((entryAxis) => (
                      <td key={entryAxis} className="py-1.5 pr-3 font-mono text-slate-300">
                        {entry.axis?.[entryAxis]?.velocityMmS != null
                          ? velocityValueForDisplay(
                              entry.axis[entryAxis].velocityMmS,
                              velocityUnit
                            ).toFixed(2)
                          : mutedDash("axis velocity not recorded")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {hiddenRuns > 0 ? (
              <button
                type="button"
                data-testid="workbench-runs-older"
                onClick={() => setRunsVisible((current) => current + WORKBENCH_RUNS_CAP)}
                className="mt-2 rounded border border-white/10 bg-slate-900 px-2 py-1 text-[10px] font-bold text-cyan-300 hover:border-white/30 hover:bg-white/5"
              >
                +{hiddenRuns} older — show {Math.min(WORKBENCH_RUNS_CAP, hiddenRuns)} more
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
