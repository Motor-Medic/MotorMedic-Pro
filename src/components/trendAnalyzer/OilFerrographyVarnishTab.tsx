/**
 * Ferrography & Varnish — Oil Analysis tab 4.
 *
 * Reads saved oil_samples only. Every unmeasured field renders as "—" rather
 * than a placeholder number, and every recorded value carries its own
 * provenance: Lab-reported, Operator-observed, Withheld, or "—".
 *
 * Cards state facts only. There is no band badge, no varnish risk index, no
 * severity colour and no morphology transition alert — a stored reading outside
 * its physical range is still shown raw (it is the lab record) but is marked
 * "Withheld" and produces no derived value.
 *
 * Charts plot stored numeric values only (MPC ΔE, RULER %, DL/DS densities).
 * Missing or withheld readings leave a gap; nothing is zero-filled or averaged.
 * Morphology is a per-sample presence list, never a ranked trend.
 *
 * There is no hours-to-onset projection here (SLICE-AQ): the panel was parked
 * with the Fluid Chemistry crossover projection. Readings and trends are
 * descriptive only.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { ImageOff, Microscope, ShieldAlert } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import {
  FERROGRAPHY_DATA_QUALITY_WARNING,
  MORPH_CATEGORIES,
  formatIsoCode,
  formatSampleDate,
  getIsoTriplet,
  isDrDensityValid,
  isMpcDeltaEValid,
  isRulerPercentValid,
  isUcRatingValid,
  orderOilSamplesBySequence,
  validateFerrographySample,
  validateIsoTriplet,
  type MorphSeverity
} from "../../lib/oilAnalysisMetrics";
import { fetchOilSamples } from "../../lib/oilSampleRow";
import { filterOilSamplesToWindow } from "../../lib/oilTribologyGuidance";
import {
  MORPH_OBSERVATION_LABEL,
  type OilSample
} from "../../types/oilAnalysis";

export interface OilFerrographyVarnishTabProps {
  assetId: string;
  /** Bump from parent after Add Sample modal saves to re-fetch. */
  refreshKey?: number;
  /** Toolbar From date (YYYY-MM-DD); null/empty means open start. */
  windowStart?: string | null;
  /** Toolbar To date (YYYY-MM-DD); null/empty means open end. */
  windowEnd?: string | null;
}

type SampleRange = "ALL" | "7D" | "30D" | "90D" | "1Y";

const RANGE_DAYS: Record<Exclude<SampleRange, "ALL">, number> = {
  "7D": 7,
  "30D": 30,
  "90D": 90,
  "1Y": 365
};

const RANGE_OPTIONS: readonly SampleRange[] = [
  "ALL",
  "7D",
  "30D",
  "90D",
  "1Y"
] as const;

/** Local calendar-day key N days ago; the window predicate reads YYYY-MM-DD. */
function dateKeyDaysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const CARD_BASE =
  "rounded-lg border border-slate-700 bg-slate-800/40 p-4 flex flex-col gap-1";

const SEVERITY_LABELS: Record<MorphSeverity, string> = {
  not_detected: "Not detected",
  trace: "Trace",
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe"
};

/** State words used by the executive summary strip. States only, no verdict. */
type ReadingState = "recorded" | "withheld" | "not_recorded";

const READING_STATE_LABEL: Record<ReadingState, string> = {
  recorded: "recorded",
  withheld: "withheld",
  not_recorded: "not recorded"
};

/** Per-reading state: absent is "not recorded", present-but-invalid is "withheld". */
function readingState(value: number | undefined, valid: boolean): ReadingState {
  if (value == null) return "not_recorded";
  return valid ? "recorded" : "withheld";
}

/**
 * Group state for the summary strip. A withheld reading is never hidden behind
 * the recorded ones: any present-but-invalid reading makes the whole group
 * "withheld", and only a group with no present reading at all is "not recorded".
 */
function groupState(
  readings: readonly { value: number | undefined; valid: boolean }[]
): ReadingState {
  if (readings.every((reading) => reading.value == null)) return "not_recorded";
  if (readings.some((reading) => reading.value != null && !reading.valid)) {
    return "withheld";
  }
  return "recorded";
}

/** At most this many x-axis labels, so date labels never print on top of each other. */
const MAX_CHART_X_TICKS = 8;

/**
 * X-axis tick values for a plotted series. One label per calendar date so two
 * same-day samples never print the same label twice, thinned to evenly spaced
 * dates when the window holds more dates than fit.
 */
export function chartXAxisTicks(labels: readonly string[]): string[] {
  const unique = labels.filter(
    (label, index) => labels.indexOf(label) === index
  );
  if (unique.length <= MAX_CHART_X_TICKS) return unique;
  const stride = Math.ceil(unique.length / MAX_CHART_X_TICKS);
  const ticks = unique.filter((_, index) => index % stride === 0);
  const last = unique[unique.length - 1];
  if (ticks[ticks.length - 1] !== last) ticks.push(last);
  return ticks;
}

/**
 * Morphology state grouping: layout/typography only. All three states use the
 * existing neutral slate palette — no severity colour, no ranking.
 */
type MorphState = "observed" | "not_detected" | "not_reported";

const MORPH_STATE_LABEL: Record<MorphState, string> = {
  observed: "Observed",
  not_detected: "Not detected",
  not_reported: "Not reported"
};

const MORPH_STATE_TEXT: Record<MorphState, string> = {
  observed: "text-slate-300",
  not_detected: "text-slate-500",
  not_reported: "text-slate-600"
};

const MORPH_CARD_STYLES: Record<MorphState, string> = {
  observed:
    "rounded-lg border border-slate-500 bg-slate-800/70 p-4 flex flex-col gap-1",
  not_detected:
    "rounded-lg border border-slate-700 bg-slate-800/30 p-4 flex flex-col gap-1",
  not_reported:
    "rounded-lg border border-dashed border-slate-700 bg-slate-800/20 p-4 flex flex-col gap-1"
};

function hasFerrographyData(s: OilSample): boolean {
  return (
    s.drLarge != null ||
    s.drSmall != null ||
    s.mpcDeltaE != null ||
    s.rulerPercent != null ||
    s.ucRating != null ||
    s.ferrographImageUrl != null ||
    (s.morphology != null && Object.keys(s.morphology).length > 0)
  );
}

function display(value: number | undefined, digits = 1, suffix = ""): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}${suffix}`;
}

export function OilFerrographyVarnishTab({
  assetId,
  refreshKey = 0,
  windowStart = null,
  windowEnd = null
}: OilFerrographyVarnishTabProps) {
  const [samples, setSamples] = useState<OilSample[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<SampleRange>("ALL");
  const [historyOpen, setHistoryOpen] = useState(true);

  const loadSamples = useCallback(async () => {
    if (!assetId) {
      setSamples([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      setSamples(await fetchOilSamples(assetId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setSamples([]);
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    void loadSamples();
  }, [loadSamples, refreshKey]);

  // Deterministic oldest → newest sequence (date, created_at, id) so two
  // same-day uploads never swap the "latest" sample between reads.
  const orderedSamples = useMemo(
    () => orderOilSamplesBySequence(samples),
    [samples]
  );

  const parentWindowActive = Boolean(
    (windowStart != null && windowStart !== "") ||
      (windowEnd != null && windowEnd !== "")
  );
  const windowActive = parentWindowActive || timeRange !== "ALL";
  const toolbarStart =
    timeRange === "ALL" ? null : dateKeyDaysAgo(RANGE_DAYS[timeRange]);
  const effectiveStart =
    windowStart != null && windowStart !== "" ? windowStart : toolbarStart;

  const windowed = useMemo(
    () =>
      filterOilSamplesToWindow(orderedSamples, effectiveStart, windowEnd),
    [orderedSamples, effectiveStart, windowEnd]
  );

  if (!assetId) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-slate-400 border border-dashed border-slate-700 rounded-lg">
        <p className="text-lg font-semibold">Select an Asset</p>
        <p className="text-sm mt-2">
          Choose a route and asset to review ferrography and varnish.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400">
        Loading ferrography data...
      </div>
    );
  }

  if (error) {
    return <div className="p-8 text-center text-red-500">Error: {error}</div>;
  }

  if (samples.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-slate-400 border border-dashed border-slate-700 rounded-lg">
        <Microscope className="h-6 w-6 text-slate-600 mb-3" />
        <p className="text-lg font-semibold">No Oil Analysis Data</p>
        <p className="text-sm mt-2 text-center max-w-md px-4">
          Click “+ Add Sample” above to upload a lab report image or CSV.
        </p>
      </div>
    );
  }

  if (windowActive && windowed.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-slate-400 border border-dashed border-slate-700 rounded-lg">
        <Microscope className="h-6 w-6 text-slate-600 mb-3" />
        <p className="text-lg font-semibold">
          No oil samples in the selected date range
        </p>
        <p className="text-sm mt-2 text-center max-w-md px-4">
          Clear the From / To range or choose “All” to see all{" "}
          {samples.length} saved sample{samples.length === 1 ? "" : "s"}.
        </p>
      </div>
    );
  }

  if (!windowed.some(hasFerrographyData)) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-slate-400 border border-dashed border-slate-700 rounded-lg">
        <Microscope className="h-6 w-6 text-slate-600 mb-3" />
        <p className="text-lg font-semibold">No Ferrography or Varnish Data</p>
        <p className="text-sm mt-2 text-center max-w-md px-4">
          {`${windowed.length} sample${windowed.length === 1 ? "" : "s"} on file, but none include MPC, RULER, DR ferrography, or wear morphology. Add a report with these tests via “+ Add Sample”.`}
        </p>
      </div>
    );
  }

  const latest = windowed[windowed.length - 1];
  const latestValidation = validateFerrographySample(latest);
  const latestInvalid = latestValidation.present && !latestValidation.valid;
  const invalidSamples = windowed.filter((sample) => {
    const validation = validateFerrographySample(sample);
    return validation.present && !validation.valid;
  });

  // A field is only usable when it was measured AND sits in its physical range.
  const mpcValid = isMpcDeltaEValid(latest.mpcDeltaE);
  const rulerValid = isRulerPercentValid(latest.rulerPercent);
  const ucValid = isUcRatingValid(latest.ucRating);
  const drFieldInvalid =
    (latest.drLarge != null && !isDrDensityValid(latest.drLarge)) ||
    (latest.drSmall != null && !isDrDensityValid(latest.drSmall));

  const anyDrData = windowed.some(
    (s) => isDrDensityValid(s.drLarge) || isDrDensityValid(s.drSmall)
  );

  const tooltipStyle = {
    backgroundColor: "#0f172a",
    border: "1px solid #334155"
  };

  const imageSamples = windowed.filter((s) => s.ferrographImageUrl);
  const compareImages = imageSamples.slice(-2);

  // Cross-signal context exists only when ONE row carries both a cleanliness
  // reading (ISO 4406) and a varnish or wear reading. Never stitched across
  // rows, never carried forward from an earlier sample.
  const latestIsoTriplet = getIsoTriplet(latest);
  const latestIsoValidation = validateIsoTriplet(latestIsoTriplet);
  const latestVarnishRecorded =
    latest.mpcDeltaE != null ||
    latest.rulerPercent != null ||
    latest.ucRating != null;
  const latestDebrisRecorded =
    latest.drLarge != null ||
    latest.drSmall != null ||
    (latest.morphology != null && Object.keys(latest.morphology).length > 0);
  // Footer provenance on the paired varnish/wear card: only the five numeric
  // readings count as varnish/wear facts, so morphology alone does not make the
  // footer claim a lab/operator reading exists.
  const latestNumericWearRecorded =
    latest.mpcDeltaE != null ||
    latest.rulerPercent != null ||
    latest.ucRating != null ||
    latest.drLarge != null ||
    latest.drSmall != null;
  const crossSignalPresent =
    latestIsoTriplet != null && (latestVarnishRecorded || latestDebrisRecorded);

  // Executive summary strip — states only, computed from this row's stored
  // readings. A withheld reading is never folded into "recorded".
  const latestMorphologyRecorded =
    latest.morphology != null && Object.keys(latest.morphology).length > 0;
  const varnishSummaryState = groupState([
    { value: latest.mpcDeltaE, valid: mpcValid },
    { value: latest.rulerPercent, valid: rulerValid },
    { value: latest.ucRating, valid: ucValid }
  ]);
  const morphologySummaryState: ReadingState = latestMorphologyRecorded
    ? "recorded"
    : "not_recorded";
  const cleanlinessSummaryState: ReadingState =
    latestIsoTriplet == null
      ? "not_recorded"
      : latestIsoValidation.valid
        ? "recorded"
        : "withheld";

  const chartData = windowed.map((s) => ({
    date: formatSampleDate(s.sampleDate, { month: "short", day: "numeric" }),
    // Stored lab values only. Invalid readings stay in the table but never
    // plot as a trend point, and nothing is zero-filled or averaged.
    mpc: isMpcDeltaEValid(s.mpcDeltaE) ? (s.mpcDeltaE as number) : null,
    ruler: isRulerPercentValid(s.rulerPercent)
      ? (s.rulerPercent as number)
      : null,
    drLarge: isDrDensityValid(s.drLarge) ? (s.drLarge as number) : null,
    drSmall: isDrDensityValid(s.drSmall) ? (s.drSmall as number) : null
  }));

  // One x-axis label per calendar date, thinned so labels never repeat densely.
  const chartDateTicks = chartXAxisTicks(chartData.map((point) => point.date));
  const plottableVarnishPoints = chartData.filter(
    (point) => point.mpc != null || point.ruler != null
  ).length;

  const plottableDrPoints = chartData.filter(
    (point) => point.drLarge != null || point.drSmall != null
  ).length;

  return (
    <div className="space-y-6 p-4">
      <div>
        <h2 className="text-xl font-bold text-white">
          Ferrography &amp; Varnish
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Latest sample {formatSampleDate(latest.sampleDate)} ·{" "}
          {latest.operatingHours.toLocaleString()} operating hours
          {orderedSamples.indexOf(latest) >= 0
            ? ` · sample #${orderedSamples.indexOf(latest) + 1}`
            : ""}
        </p>
        {windowActive && (
          <p className="text-xs text-slate-500 mt-1">
            Window {effectiveStart || "open start"} &ndash;{" "}
            {windowEnd || "open end"} · {windowed.length} of {samples.length}{" "}
            samples in range
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {RANGE_OPTIONS.map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setTimeRange(range)}
              className={`px-3 py-1 rounded text-sm cursor-pointer ${
                timeRange === range
                  ? "bg-blue-600 text-white"
                  : "bg-slate-800 text-slate-400 hover:bg-slate-700"
              }`}
            >
              {range === "ALL" ? "All" : range}
            </button>
          ))}
        </div>
      </div>

      {/* Executive summary strip — states only, no verdict, no scores. */}
      <div className="mt-3 rounded-lg border border-slate-700 bg-slate-800/30 p-3">
        <p className="text-sm text-slate-300 leading-relaxed">
          Latest sample {formatSampleDate(latest.sampleDate)}:{" "}
          <span className="font-semibold">varnish &amp; oxidation</span>{" "}
          {READING_STATE_LABEL[varnishSummaryState]},{" "}
          <span className="font-semibold">ferrography morphology</span>{" "}
          {READING_STATE_LABEL[morphologySummaryState]},{" "}
          <span className="font-semibold">cleanliness cross-check</span>{" "}
          {READING_STATE_LABEL[cleanlinessSummaryState]}.
        </p>
      </div>

      {invalidSamples.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-amber-300"
        >
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">
              {FERROGRAPHY_DATA_QUALITY_WARNING}
            </p>
            <p className="text-sm mt-0.5">
              {latestInvalid
                ? "The latest sample"
                : `${invalidSamples.length} sample${invalidSamples.length === 1 ? "" : "s"} in range`}{" "}
              reported ferrography / varnish values outside their physical range
              {latestInvalid ? " (shown raw below)" : ""}. Values that fail the
              data-quality check are withheld for the affected readings; the
              recorded lab values stay visible. Re-check the lab report before
              acting.
            </p>
            {latestInvalid && latestValidation.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs text-amber-200/80">
                {latestValidation.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-amber-200/70">
              Valid ranges: DR densities ≥ 0, MPC ΔE ≥ 0, RULER 0–100%, UC
              rating 0–8. A measured 0 stays valid.
            </p>
          </div>
        </div>
      )}

      {/* Group A — Varnish & Oxidation Potential (facts only) */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
          Varnish &amp; Oxidation Potential
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              MPC ΔE (ASTM D7843)
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Reference — not this asset&apos;s verdict: ASTM D7843 membrane patch
              colorimetry.
            </div>
            <div
              className={`text-3xl font-bold ${
                latest.mpcDeltaE == null
                  ? "text-slate-600"
                  : mpcValid
                    ? "text-white"
                    : "text-amber-300"
              }`}
            >
              {display(latest.mpcDeltaE, 1)}
            </div>
            {latest.mpcDeltaE == null ? (
              <div className="text-xs text-slate-500">
                MPC ΔE not recorded on latest sample — enter via Run Diagnostics
                §5
              </div>
            ) : (
              <>
                <div className="text-xs text-slate-500">Lab-reported</div>
                {!mpcValid && (
                  <div className="text-xs text-amber-300">
                    Withheld — reading outside the physical range (MPC ΔE ≥ 0)
                  </div>
                )}
              </>
            )}
          </div>

          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              RULER % (ASTM D6971)
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Reference — not this asset&apos;s verdict: ASTM D6971 remaining
              antioxidant.
            </div>
            <div
              className={`text-3xl font-bold ${
                latest.rulerPercent == null
                  ? "text-slate-600"
                  : rulerValid
                    ? "text-white"
                    : "text-amber-300"
              }`}
            >
              {display(latest.rulerPercent, 0, "%")}
            </div>
            {latest.rulerPercent == null ? (
              <div className="text-xs text-slate-500">
                RULER % not recorded on latest sample — enter via Run
                Diagnostics §5
              </div>
            ) : (
              <>
                <div className="text-xs text-slate-500">Lab-reported</div>
                {!rulerValid && (
                  <div className="text-xs text-amber-300">
                    Withheld — reading outside the physical range (RULER 0–100%)
                  </div>
                )}
              </>
            )}
          </div>

          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              Ultra-Centrifuge Rating{" "}
              <span className="normal-case text-slate-600">(0-8 scale)</span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Reference — not this asset&apos;s verdict: 0-8 ultracentrifuge
              sediment rating.
            </div>
            <div
              className={`text-3xl font-bold ${
                latest.ucRating == null
                  ? "text-slate-600"
                  : ucValid
                    ? "text-white"
                    : "text-amber-300"
              }`}
            >
              {latest.ucRating != null ? latest.ucRating : "—"}
              {latest.ucRating != null && (
                <span className="ml-1 text-sm font-normal text-slate-400">
                  / 8
                </span>
              )}
            </div>
            {latest.ucRating == null ? (
              <div className="text-xs text-slate-500">
                UC rating not recorded on latest sample — enter via Run
                Diagnostics §5
              </div>
            ) : (
              <>
                <div className="text-xs text-slate-500">
                  Lab-reported · 0 = clean, 8 = heavy insolubles
                </div>
                {!ucValid && (
                  <div className="text-xs text-amber-300">
                    Withheld — rating outside the physical range (0–8)
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Recorded values over time — stored lab values only */}
        <div className="border border-slate-700 rounded-lg p-6 bg-slate-800/30">
          <h4 className="text-base font-semibold text-white mb-1">
            Recorded Values Over Time
          </h4>
          <p className="text-sm text-slate-400 mb-4">
            MPC ΔE and RULER % as reported. Missing or withheld readings leave a
            gap; nothing is zero-filled or averaged.
          </p>
          {plottableVarnishPoints > 0 ? (
            <>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 24, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="rgba(148,163,184,0.1)"
                      strokeDasharray="3 3"
                    />
                    <XAxis dataKey="date" ticks={chartDateTicks} stroke="#94a3b8" fontSize={12} />
                    <YAxis
                      yAxisId="left"
                      stroke="#eab308"
                      fontSize={12}
                      width={48}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      stroke="#38bdf8"
                      fontSize={12}
                      width={48}
                      domain={[0, 100]}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value, name) => {
                        if (value == null || !Number.isFinite(Number(value))) {
                          return ["—", String(name)];
                        }
                        const n = Number(value);
                        return name === "MPC ΔE"
                          ? [`${n.toFixed(1)} ΔE`, String(name)]
                          : [`${n.toFixed(0)}%`, String(name)];
                      }}
                    />
                    <Legend />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="mpc"
                      name="MPC ΔE"
                      stroke="#eab308"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#eab308" }}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="ruler"
                      name="RULER %"
                      stroke="#38bdf8"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#38bdf8" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {plottableVarnishPoints < 2 && (
                <p className="text-sm text-slate-500 mt-2">
                  Single recorded sample — no trend implied.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-500 mt-2">
              Single recorded sample — no trend implied.
            </p>
          )}
        </div>
      </section>

      {/* Group B — Wear Debris & Ferrography Morphology (recorded values only) */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
          Wear Debris &amp; Ferrography Morphology
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              DR Ferrography Densities
            </div>
            <div className="mt-1 grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] uppercase text-slate-500">DL</div>
                <div
                  className={`text-xl font-bold font-mono ${
                    latest.drLarge == null
                      ? "text-slate-600"
                      : isDrDensityValid(latest.drLarge)
                        ? "text-white"
                        : "text-amber-300"
                  }`}
                >
                  {display(latest.drLarge, 1)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-slate-500">DS</div>
                <div
                  className={`text-xl font-bold font-mono ${
                    latest.drSmall == null
                      ? "text-slate-600"
                      : isDrDensityValid(latest.drSmall)
                        ? "text-white"
                        : "text-amber-300"
                  }`}
                >
                  {display(latest.drSmall, 1)}
                </div>
              </div>
            </div>
            {latest.drLarge == null && latest.drSmall == null ? (
              <div className="text-xs text-slate-500">
                DR densities not recorded on latest sample — enter via Run
                Diagnostics §5
              </div>
            ) : drFieldInvalid ? (
              <div className="text-xs text-amber-300">
                Withheld — reading outside the physical range (DR densities ≥ 0)
              </div>
            ) : (
              <div className="text-xs text-slate-500">Lab-reported</div>
            )}
          </div>
        </div>
      <p className="text-xs leading-relaxed text-slate-500">
        Reference — not this asset&apos;s verdict: the in-repo definitions are
        WPC = DL + DS, WSI = DL² − DS², PLP = (DL − DS) / (DL + DS) × 100. Those
        indices are arithmetic, never lab-reported, and are not scored here.
      </p>

      {/* DR densities over time — stored lab values only */}
      {plottableDrPoints > 0 ? (
        <div className="border border-slate-700 rounded-lg p-6 bg-slate-800/30">
          <h4 className="text-base font-semibold text-white mb-1">
            DR Densities Over Time
          </h4>
          <p className="text-sm text-slate-400 mb-4">
            DL and DS densities as recorded. Derived WPC / WSI / PLP are not
            plotted.
          </p>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 10, right: 24, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  stroke="rgba(148,163,184,0.1)"
                  strokeDasharray="3 3"
                />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#a855f7" fontSize={12} width={52} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value, name) => {
                    if (value == null || !Number.isFinite(Number(value))) {
                      return ["—", String(name)];
                    }
                    return [`${Number(value).toFixed(1)}`, String(name)];
                  }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="drLarge"
                  name="DL"
                  stroke="#a855f7"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#a855f7" }}
                />
                <Line
                  type="monotone"
                  dataKey="drSmall"
                  name="DS"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#38bdf8" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {plottableDrPoints < 2 && (
            <p className="text-sm text-slate-500 mt-2">
              Single recorded sample — no trend implied.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-500 mt-2">
          Single recorded sample — no trend implied.
        </p>
      )}

      {/* Wear particle morphology — categorical, presence only */}
      <p className="text-sm text-slate-400">
          {MORPH_OBSERVATION_LABEL} — particle types recorded on the latest
          ferrogram ({formatSampleDate(latest.sampleDate)}). Categories are
          listed, never ranked.
        </p>

        <div className="space-y-6">
          {[
            { state: "observed" as const, label: "Observed" },
            { state: "not_detected" as const, label: "Not detected" },
            { state: "not_reported" as const, label: "Not reported" }
          ].map(({ state, label }) => {
            const cats = MORPH_CATEGORIES.filter((cat) => {
              const observation = latest.morphology?.[cat.key];
              if (state === "observed") {
                return observation != null && observation !== "not_detected";
              }
              if (state === "not_detected") {
                return observation === "not_detected";
              }
              return observation == null;
            });
            return (
              <div key={state} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {label}
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {cats.map((cat) => {
                    const observation = latest.morphology?.[cat.key];
                    return (
                      <div key={cat.key} className={MORPH_CARD_STYLES[state]}>
                        <div className="text-xs uppercase tracking-wide text-slate-500">
                          {cat.label}
                        </div>
                        <div className="text-xl font-bold text-slate-300">
                          {observation == null
                            ? "Not reported"
                            : observation === "not_detected"
                              ? "Not detected"
                              : `Observed · ${SEVERITY_LABELS[observation]}`}
                        </div>
                        <div className="text-xs text-slate-500">
                          {observation == null
                            ? "—"
                            : observation === "not_detected"
                              ? "Operator-observed"
                              : "Operator-observed · recorded label"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
          <div className="text-xs uppercase tracking-wide text-slate-500">
            Morphology by Sample (presence only)
          </div>
          <ul className="mt-2 space-y-1 text-sm text-slate-300">
            {windowed.map((s, idx) => {
              const recorded =
                s.morphology != null && Object.keys(s.morphology).length > 0;
              const observed = MORPH_CATEGORIES.filter((cat) => {
                const observation = s.morphology?.[cat.key];
                return observation != null && observation !== "not_detected";
              }).map((cat) => cat.label);
              return (
                <li
                  key={s.id ?? `${s.sampleDate}-${idx}`}
                  className="flex flex-wrap gap-x-2"
                >
                  <span className="text-slate-500">
                    {formatSampleDate(s.sampleDate)}
                  </span>
                  <span>
                    {!recorded
                      ? "—"
                      : observed.length > 0
                        ? observed.join(", ")
                        : "None observed"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="text-xs leading-relaxed text-slate-500">
          Reference — not this asset&apos;s verdict: these eight categories are
          the ferrogram morphologies defined in the oil analysis types (rubbing,
          cutting, spherical, fatigue chunk, severe sliding, corrosive,
          non-metallic, fibers). Recorded labels are reproduced as observed;
          they are not ordered or scored here.
        </p>
      </section>

      {/* Cross-signal context — same sample only */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
          Cross-Signal Context
        </h3>
        <p className="text-xs text-slate-500">
          Cleanliness and varnish / wear readings read off the same sample row (
          {formatSampleDate(latest.sampleDate)}). Nothing is joined across
          samples.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              ISO 4406 (Cleanliness)
            </div>
            <div
              className={`text-2xl font-bold font-mono ${
                latestIsoTriplet == null
                  ? "text-slate-600"
                  : latestIsoValidation.valid
                    ? "text-white"
                    : "text-amber-300"
              }`}
            >
              {formatIsoCode(latestIsoTriplet)}
            </div>
            {latestIsoTriplet == null ? (
              <div className="text-xs text-slate-500">
                ISO 4406 not recorded on this sample — nothing to pair
              </div>
            ) : !latestIsoValidation.valid ? (
              <div className="text-xs text-amber-300">
                Withheld — ISO 4406 code failed the validity check
              </div>
            ) : (
              <div className="text-xs text-slate-500">Lab-reported</div>
            )}
          </div>

          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              Varnish / Wear (Same Sample)
            </div>
            <div className="mt-1 space-y-0.5 font-mono text-sm text-slate-300">
              <div>MPC ΔE {display(latest.mpcDeltaE, 1)}</div>
              <div>RULER {display(latest.rulerPercent, 0, "%")}</div>
              <div>
                UC{" "}
                {latest.ucRating != null ? `${latest.ucRating}/8` : "—"}
              </div>
              <div>
                DL/DS {display(latest.drLarge, 1)} / {display(latest.drSmall, 1)}
              </div>
            </div>
            <div className="text-xs text-slate-500">
              {latestNumericWearRecorded
                ? "Lab-reported / operator-observed"
                : "—"}
            </div>
          </div>

          <div className={CARD_BASE}>
            <div className="text-xs uppercase tracking-wide text-slate-500">
              Pairing
            </div>
            <div
              className={`text-2xl font-bold ${
                crossSignalPresent && latestIsoValidation.valid
                  ? "text-white"
                  : "text-slate-600"
              }`}
            >
              {crossSignalPresent && latestIsoValidation.valid
                ? "Both sides recorded"
                : "—"}
            </div>
            <div className="text-xs text-slate-500">
              {crossSignalPresent && !latestIsoValidation.valid
                ? "Withheld — cleanliness side failed the validity check"
                : crossSignalPresent
                  ? "Both readings come from this row, not an earlier sample"
                  : "Needs ISO 4406 and a varnish or wear reading on the same sample"}
            </div>
          </div>
        </div>
      </section>

      {/* Photomicrograph time machine */}
      <div className="border border-slate-700 rounded-lg p-6 bg-slate-800/30">
        <h3 className="text-lg font-semibold text-white mb-1">
          Photomicrograph Time Machine
        </h3>
        <p className="text-sm text-slate-400 mb-4">
          Two most recent ferrograms side by side
        </p>

        {compareImages.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {compareImages.map((s, idx) => (
              <figure
                key={s.id ?? `${s.sampleDate}-${idx}`}
                className="rounded-lg border border-slate-700 overflow-hidden bg-slate-900"
              >
                <img
                  src={s.ferrographImageUrl}
                  alt={`Ferrogram from ${formatSampleDate(s.sampleDate)}`}
                  className="w-full h-56 object-cover"
                  loading="lazy"
                />
                <figcaption className="px-3 py-2 text-xs text-slate-400 border-t border-slate-700">
                  <span className="font-semibold text-slate-200">
                    {formatSampleDate(s.sampleDate)}
                  </span>{" "}
                  · {s.operatingHours.toLocaleString()} h
                  {compareImages.length === 2 && (
                    <span className="ml-2 text-slate-500">
                      {idx === 0 ? "(earlier)" : "(latest)"}
                    </span>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-40 rounded-lg border border-dashed border-slate-700 text-slate-500">
            <ImageOff className="h-5 w-5 mb-2" />
            <p className="text-sm font-semibold text-slate-400">
              No photomicrographs on file
            </p>
            <p className="text-xs mt-1">
              Ferrogram images attached to a sample will appear here.
            </p>
          </div>
        )}
      </div>

      {/* Group C — per-sample history, per-cell provenance */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={() => setHistoryOpen((prev) => !prev)}
          className="flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
          aria-expanded={historyOpen}
        >
          {historyOpen ? "▾" : "▸"}
          Sample history ({windowed.length} samples)
        </button>
        {historyOpen && (
          <div className="overflow-x-auto border border-slate-700 rounded-lg">
            <table className="w-full text-sm text-left text-slate-300">
            <thead className="text-xs uppercase bg-slate-800 text-slate-400">
              <tr>
                <th className="px-3 py-3">Sample</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Hours</th>
                <th className="px-3 py-3">ISO 4406</th>
                <th className="px-3 py-3 normal-case">MPC ΔE</th>
                <th className="px-3 py-3">RULER</th>
                <th className="px-3 py-3 normal-case">UC (0-8)</th>
                <th className="px-3 py-3">DL</th>
                <th className="px-3 py-3">DS</th>
                <th className="px-3 py-3">Morphology</th>
              </tr>
            </thead>
            <tbody>
              {windowed.map((s, idx) => {
                const iso = getIsoTriplet(s);
                const isoValid = validateIsoTriplet(iso).valid;
                const morphologyRecorded =
                  s.morphology != null && Object.keys(s.morphology).length > 0;
                const observedCategories = MORPH_CATEGORIES.filter((cat) => {
                  const observation = s.morphology?.[cat.key];
                  return observation != null && observation !== "not_detected";
                }).map((cat) => cat.label);

                const provenance = (value: number | undefined, valid: boolean) =>
                  value == null ? "—" : valid ? "Lab-reported" : "Withheld";
                const numericCell = (
                  value: number | undefined,
                  valid: boolean,
                  digits: number,
                  suffix = ""
                ) => (
                  <td className="px-3 py-3 align-top">
                    <div
                      className={`font-mono ${
                        value == null
                          ? "text-slate-600"
                          : valid
                            ? "text-slate-300"
                            : "text-amber-300"
                      }`}
                    >
                      {display(value, digits, suffix)}
                    </div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-500">
                      {provenance(value, valid)}
                    </div>
                  </td>
                );

                return (
                  <tr
                    key={s.id ?? `${s.sampleDate}-${idx}`}
                    className="border-b border-slate-700 hover:bg-slate-800/50"
                  >
                    <td className="px-3 py-3 align-top text-slate-400">
                      {orderedSamples.indexOf(s) >= 0
                        ? `#${orderedSamples.indexOf(s) + 1}`
                        : "—"}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {formatSampleDate(s.sampleDate)}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {s.operatingHours.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div
                        className={`font-mono ${
                          iso == null
                            ? "text-slate-600"
                            : isoValid
                              ? "text-slate-300"
                              : "text-amber-300"
                        }`}
                      >
                        {formatIsoCode(iso)}
                      </div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-500">
                        {iso == null
                          ? "—"
                          : isoValid
                            ? "Lab-reported"
                            : "Withheld"}
                      </div>
                    </td>
                    {numericCell(s.mpcDeltaE, isMpcDeltaEValid(s.mpcDeltaE), 1)}
                    {numericCell(
                      s.rulerPercent,
                      isRulerPercentValid(s.rulerPercent),
                      0,
                      "%"
                    )}
                    <td className="px-3 py-3 align-top">
                      <div
                        className={`font-mono ${
                          s.ucRating == null
                            ? "text-slate-600"
                            : isUcRatingValid(s.ucRating)
                              ? "text-slate-300"
                              : "text-amber-300"
                        }`}
                      >
                        {s.ucRating != null ? `${s.ucRating}/8` : "—"}
                      </div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-500">
                        {provenance(s.ucRating, isUcRatingValid(s.ucRating))}
                      </div>
                    </td>
                    {numericCell(s.drLarge, isDrDensityValid(s.drLarge), 1)}
                    {numericCell(s.drSmall, isDrDensityValid(s.drSmall), 1)}
                    <td className="px-3 py-3 align-top">
                      <div className={morphologyRecorded ? "" : "text-slate-600"}>
                        {morphologyRecorded
                          ? observedCategories.length > 0
                            ? observedCategories.join(", ")
                            : "None observed"
                          : "—"}
                      </div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-500">
                        {morphologyRecorded ? "Operator-observed" : "—"}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-slate-500 border-t border-slate-700">
            Each cell carries its own provenance. Withheld means the reading was
            recorded but failed the physical-range check: the raw lab value
            stays visible and no derived value is shown for it. — means the
            field was not recorded on that sample.
          </p>
        </div>
        )}
      </section>
    </div>
  );
}

export default OilFerrographyVarnishTab;
