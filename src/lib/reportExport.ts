/**
 * Client-side report exports.
 *
 * Both exporters run entirely in the browser against the saved analysis record,
 * so they produce a real file without needing a reporting backend. Every value
 * written comes from the record; nothing is templated in.
 */
// AR-28: PDF/Excel engines are isolated vendor chunks — type-only here, the
// runtime classes load on demand inside the exporters below.
import type { jsPDF } from "jspdf";
import Papa from "papaparse";
import { telemetryProvenanceOf } from "./analysisPersistence";
import type { SavedAnalysisResult } from "./analysisPersistence";
import {
  TELEMETRY_PROVENANCE_DEFAULT_NOTE,
  TELEMETRY_PROVENANCE_PREFILLED_NOTE
} from "./maintenance/prescriptiveDictionary";
// LEGAL-WRAPPER-A (E1/E4) — reused disclaimer prose, never authored here.
import { ARTIFACT_DISCLAIMER } from "../components/ArtifactDisclaimer";
import {
  CANONICAL_DISPLAY_UNITS,
  convertAbsoluteTemperature,
  convertTemperatureDelta,
  formatAccelerationDisplay,
  formatVelocityDisplay,
  frequencyDisplayValue,
  frequencyUnitLabel,
  frequencyValueForDisplay,
  gToMmPerSecondSquared,
  normalizeDisplayUnits,
  resolveTemperatureDisplayUnit,
  roundTo,
  velocityValueForDisplay,
  type DisplayUnits,
  type FrequencyDisplayUnit,
  type TemperatureDisplayUnit
} from "./vibration/units";
import { resolveTempUnit } from "./diagnostics/sensorFusion";

export interface ReportExportContext {
  assetLabel: string;
  component?: string | null;
  technology: string;
  analysis: SavedAnalysisResult | null;
  /** Records backing the CSV; defaults to just `analysis`. */
  records?: SavedAnalysisResult[];
  generatedAt?: Date;
  /** Tenant-selected DISPLAY units; canonical values are never mutated. */
  displayUnits?: DisplayUnits;
}

const MARGIN = 14;
const LINE = 5.2;
/**
 * LEGAL-WRAPPER-A (E1) — millimetres reserved at the foot of every page so the
 * reused disclaimer block + page line fit under the content band instead of
 * printing on top of it.
 */
const FOOTER_BAND = 20;
const FOOTER_DISCLAIMER_SIZE = 6;
const FOOTER_DISCLAIMER_LEADING = 2.5;

function slug(value: string): string {
  return (
    value
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .toLowerCase() || "report"
  );
}

function stamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace(/[:T]/g, "-");
}

function text(value: unknown): string {
  if (value == null || value === "") return "—";
  return String(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function finiteNumber(...values: unknown[]): number | null {
  for (const raw of values) {
    if (raw == null) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function telemetryOf(row: SavedAnalysisResult): Record<string, unknown> {
  return asRecord(row.telemetry_data);
}

function overallVelocityMmSOf(row: SavedAnalysisResult): number | null {
  const td = telemetryOf(row);
  const trendRecord = asRecord(td.vibration_trend_record);
  return finiteNumber(
    td.overall_velocity,
    td.overallVelocity,
    asRecord(trendRecord.broadband).overallVelocity,
    asRecord(td.broadband).overallVelocity
  );
}

function overallAccelerationGOf(row: SavedAnalysisResult): number | null {
  const td = telemetryOf(row);
  const trendRecord = asRecord(td.vibration_trend_record);
  return finiteNumber(
    td.overall_acceleration,
    td.overallAcceleration,
    asRecord(trendRecord.broadband).overallAcceleration,
    asRecord(td.broadband).overallAcceleration
  );
}

function rpmOf(row: SavedAnalysisResult): number | null {
  const td = telemetryOf(row);
  const trendRecord = asRecord(td.vibration_trend_record);
  const rpm = finiteNumber(td.rpm, td.running_speed_rpm, trendRecord.rpm);
  return rpm != null && rpm > 0 ? rpm : null;
}

function thermographyPeakOf(
  row: SavedAnalysisResult
): Record<string, unknown> {
  const peaks = Array.isArray(row.peaks) ? row.peaks : [];
  for (const raw of peaks) {
    if (!raw || typeof raw !== "object") continue;
    const peak = raw as Record<string, unknown>;
    if (String(peak.type || "").toLowerCase() === "thermography") return peak;
  }
  return peaks.find(
    (raw): raw is Record<string, unknown> =>
      Boolean(raw) && typeof raw === "object"
  ) ?? {};
}

function exportDisplayUnits(ctx: ReportExportContext): DisplayUnits {
  return normalizeDisplayUnits(ctx.displayUnits ?? CANONICAL_DISPLAY_UNITS);
}

/** Absolute thermography columns (their unit is a real temperature axis). */
const TEMPERATURE_ABSOLUTE_COLUMNS = new Set<keyof SavedAnalysisResult>([
  "phase_a_temp",
  "phase_b_temp",
  "phase_c_temp",
  "de_bearing_temp",
  "ode_bearing_temp"
]);

/** Unit each record was captured in, or null when no thermography unit is stored. */
function recordTemperatureUnit(
  record: SavedAnalysisResult
): TemperatureDisplayUnit | null {
  return resolveTempUnit(record);
}

/**
 * One header unit for the whole export: the tenant preference when set,
 * otherwise the first stored thermography unit. Never hardcodes °C.
 */
function exportTemperatureUnit(
  ctx: ReportExportContext,
  records: SavedAnalysisResult[]
): TemperatureDisplayUnit | null {
  const units = exportDisplayUnits(ctx);
  if (units.temperature) return units.temperature;
  for (const record of records) {
    const stored = recordTemperatureUnit(record);
    if (stored) return stored;
  }
  return null;
}

function temperatureSuffix(unit: TemperatureDisplayUnit | null): string {
  return unit ? ` (${unit})` : "";
}

/**
 * Convert a stored temperature to the export's one header unit. If no unit was
 * stored we leave the value untouched rather than guess.
 */
function exportTemperatureValue(
  value: number,
  record: SavedAnalysisResult,
  headerUnit: TemperatureDisplayUnit | null
): number {
  const stored = recordTemperatureUnit(record);
  if (!stored || !headerUnit || stored === headerUnit) return value;
  return roundTo(convertAbsoluteTemperature(value, stored, headerUnit), 1);
}

/** ΔT/rate fields have no zero point: scale only, never +32. */
function exportTemperatureDeltaValue(
  value: number,
  record: SavedAnalysisResult,
  headerUnit: TemperatureDisplayUnit | null
): number {
  const stored = recordTemperatureUnit(record);
  if (!stored || !headerUnit || stored === headerUnit) return value;
  return roundTo(convertTemperatureDelta(value, stored, headerUnit), 1);
}

/** Cursor that wraps text and breaks pages as content grows. */
function makeCursor(doc: jsPDF, bottomReserve = 0) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;
  const limit = pageHeight - MARGIN - bottomReserve;
  let y = MARGIN;

  const ensure = (needed: number) => {
    if (y + needed > limit) {
      doc.addPage();
      y = MARGIN;
    }
  };

  return {
    get y() {
      return y;
    },
    width,
    pageWidth,
    gap(amount = LINE) {
      y += amount;
    },
    write(value: string, opts: { size?: number; bold?: boolean; indent?: number } = {}) {
      const { size = 10, bold = false, indent = 0 } = opts;
      doc.setFontSize(size);
      doc.setFont("helvetica", bold ? "bold" : "normal");
      const lines = doc.splitTextToSize(value, width - indent) as string[];
      for (const line of lines) {
        ensure(LINE);
        doc.text(line, MARGIN + indent, y);
        y += LINE;
      }
    },
    heading(value: string) {
      y += 3;
      ensure(LINE * 2);
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.text(value.toUpperCase(), MARGIN, y);
      y += 2;
      doc.setDrawColor(180);
      doc.line(MARGIN, y, MARGIN + width, y);
      y += LINE;
    },
    pair(label: string, value: string) {
      ensure(LINE);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(label, MARGIN, y);
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(value, width - 42) as string[];
      doc.text(lines[0] ?? "—", MARGIN + 42, y);
      y += LINE;
      for (const line of lines.slice(1)) {
        ensure(LINE);
        doc.text(line, MARGIN + 42, y);
        y += LINE;
      }
    }
  };
}

export function reportPdfFilename(ctx: ReportExportContext): string {
  return `${slug(ctx.assetLabel)}-${slug(ctx.technology)}-${stamp(
    ctx.generatedAt ?? new Date()
  )}.pdf`;
}

/** Builds the document without saving it, so the layout can be tested. */
export async function buildReportPdf(ctx: ReportExportContext): Promise<jsPDF> {
  const { analysis } = ctx;
  if (!analysis) throw new Error("No saved analysis to export");
  const units = exportDisplayUnits(ctx);
  const frequencyUnit = frequencyUnitLabel(units.frequency, rpmOf(analysis));
  const temperatureUnit = exportTemperatureUnit(ctx, [analysis]);

  const { jsPDF } = await import("jspdf");
  const generatedAt = ctx.generatedAt ?? new Date();
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const c = makeCursor(doc, FOOTER_BAND);

  c.write("Condition Monitoring Analysis Report", { size: 16, bold: true });
  c.write(
    `${ctx.technology} · generated ${generatedAt.toLocaleString()}`,
    { size: 9 }
  );
  c.gap(2);

  c.heading("Asset");
  c.pair("Asset", text(ctx.assetLabel));
  c.pair("Component", text(ctx.component));
  c.pair("Analysed", text(analysis.timestamp && new Date(analysis.timestamp).toLocaleString()));
  c.pair("Record ID", text(analysis.id));
  c.pair(
    "Display units",
    `velocity ${units.velocity} · acceleration ${units.acceleration} · frequency ${frequencyUnit}${
      temperatureUnit ? ` · temperature ${temperatureUnit}` : ""
    }`
  );

  const overallVelocity = overallVelocityMmSOf(analysis);
  const overallAcceleration = overallAccelerationGOf(analysis);
  if (overallVelocity != null || overallAcceleration != null || analysis.envelope_dominant_frequency != null) {
    c.heading("Measurements (display units)");
    if (overallVelocity != null) {
      c.pair(
        `Overall velocity (${units.velocity})`,
        formatVelocityDisplay(overallVelocity, units.velocity)
      );
    }
    if (overallAcceleration != null) {
      c.pair(
        `Overall acceleration (${units.acceleration})`,
        formatAccelerationDisplay(overallAcceleration, units.acceleration)
      );
    }
    if (analysis.envelope_dominant_frequency != null) {
      c.pair(
        `Envelope dominant frequency (${frequencyUnit})`,
        frequencyDisplayValue(
          analysis.envelope_dominant_frequency,
          units.frequency,
          rpmOf(analysis)
        ).text
      );
    }
  }

  const thermalPeak = thermographyPeakOf(analysis);
  const thermalHotspot = finiteNumber(thermalPeak.hotspot_temp);
  const thermalReference = finiteNumber(thermalPeak.reference_temp);
  const thermalDeltaT = finiteNumber(thermalPeak.delta_t);
  if (
    thermalHotspot != null ||
    thermalReference != null ||
    thermalDeltaT != null ||
    analysis.phase_a_temp != null
  ) {
    const suffix = temperatureSuffix(temperatureUnit);
    c.heading("Thermography measurements (display units)");
    if (thermalHotspot != null) {
      c.pair(
        `Hotspot${suffix}`,
        `${exportTemperatureValue(thermalHotspot, analysis, temperatureUnit)}${temperatureUnit ?? ""}`
      );
    }
    if (thermalReference != null) {
      c.pair(
        `Reference${suffix}`,
        `${exportTemperatureValue(thermalReference, analysis, temperatureUnit)}${temperatureUnit ?? ""}`
      );
    }
    if (thermalDeltaT != null) {
      c.pair(
        `ΔT${suffix}`,
        `${exportTemperatureDeltaValue(thermalDeltaT, analysis, temperatureUnit)}${temperatureUnit ?? ""}`
      );
    }
    for (const [label, field] of [
      ["Phase A", "phase_a_temp"],
      ["Phase B", "phase_b_temp"],
      ["Phase C", "phase_c_temp"],
      ["DE bearing", "de_bearing_temp"],
      ["ODE bearing", "ode_bearing_temp"]
    ] as const) {
      const value = finiteNumber(analysis[field]);
      if (value == null) continue;
      c.pair(
        `${label}${suffix}`,
        `${exportTemperatureValue(value, analysis, temperatureUnit)}${temperatureUnit ?? ""}`
      );
    }
  }

  c.heading("Finding");
  c.pair("Primary fault", text(analysis.primary_fault));
  c.pair("Severity", text(analysis.severity));
  c.pair(
    "Health score",
    analysis.health_score == null ? "—" : `${analysis.health_score}`
  );
  // Telemetry provenance (persisted on the record): a default or prefilled
  // run states so in the exported finding — honesty survives the download.
  {
    const prov = telemetryProvenanceOf(analysis);
    if (prov === "default") {
      c.pair("Telemetry provenance", TELEMETRY_PROVENANCE_DEFAULT_NOTE);
    } else if (prov === "prefilled-run") {
      c.pair("Telemetry provenance", TELEMETRY_PROVENANCE_PREFILLED_NOTE);
    }
  }
  if (analysis.summary) {
    c.gap(1);
    c.write(analysis.summary, { size: 9 });
  }

  if (analysis.fault_list?.length) {
    c.heading("Identified faults");
    analysis.fault_list.forEach((fault, i) => {
      const confidence = fault.confidencePercent ?? fault.confidence;
      const bits = [
        fault.severity ? `severity ${fault.severity}` : null,
        confidence == null ? null : `confidence ${confidence}%`,
        fault.frequencyHz != null
          ? frequencyDisplayValue(
              fault.frequencyHz,
              units.frequency,
              rpmOf(analysis)
            ).text
          : fault.frequency != null
            ? String(fault.frequency)
            : null
      ].filter(Boolean);
      c.write(
        `${i + 1}. ${fault.title}${bits.length ? ` (${bits.join(", ")})` : ""}`,
        { size: 9.5 }
      );
      const detail = fault.detail || fault.description;
      if (detail) c.write(detail, { size: 8.5, indent: 5 });
    });
  }

  if (analysis.recommendations?.length) {
    c.heading("Recommendations");
    analysis.recommendations.forEach((rec, i) => {
      c.write(`${i + 1}. ${rec}`, { size: 9.5 });
    });
  }

  const financial = Object.entries(analysis.financial_impact ?? {}).filter(
    ([, v]) => typeof v === "number" && Number.isFinite(v)
  );
  if (financial.length) {
    c.heading("Financial impact");
    for (const [key, value] of financial) {
      const label = key.replace(/([A-Z])/g, " $1").replace(/^./, (m) => m.toUpperCase());
      c.pair(label, `$${Number(value).toLocaleString()}`);
    }
  }

  const pages = doc.getNumberOfPages();
  // LEGAL-WRAPPER-A (E1) — the reused disclaimer prose rides in the page-footer
  // loop, so no generated page can leave the application without it.
  doc.setFontSize(FOOTER_DISCLAIMER_SIZE);
  doc.setFont("helvetica", "normal");
  const disclaimerLines = doc.splitTextToSize(
    ARTIFACT_DISCLAIMER,
    doc.internal.pageSize.getWidth() - MARGIN * 2
  ) as string[];
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    const pageHeight = doc.internal.pageSize.getHeight();
    let disclaimerY =
      pageHeight - 11.5 - (disclaimerLines.length - 1) * FOOTER_DISCLAIMER_LEADING;
    doc.setFontSize(FOOTER_DISCLAIMER_SIZE);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(120);
    for (const line of disclaimerLines) {
      doc.text(line, MARGIN, disclaimerY);
      disclaimerY += FOOTER_DISCLAIMER_LEADING;
    }
    doc.setFontSize(8);
    doc.text(
      `${ctx.assetLabel} · page ${p} of ${pages}`,
      MARGIN,
      pageHeight - 8
    );
  }

  return doc;
}

/**
 * Writes a PDF of the saved analysis and hands it to the browser's download.
 * Returns the filename so the caller can report exactly what was saved.
 * Async: the jsPDF vendor chunk loads on demand (never at page load).
 */
export async function exportReportPdf(ctx: ReportExportContext): Promise<string> {
  const doc = await buildReportPdf(ctx);
  const filename = reportPdfFilename(ctx);
  doc.save(filename);
  return filename;
}

const CSV_COLUMNS: { key: keyof SavedAnalysisResult; label: string }[] = [
  { key: "timestamp", label: "Timestamp" },
  { key: "asset_id", label: "Asset ID" },
  { key: "component", label: "Component" },
  { key: "analysis_type", label: "Analysis Type" },
  { key: "severity", label: "Severity" },
  { key: "health_score", label: "Health Score" },
  { key: "primary_fault", label: "Primary Fault" },
  { key: "phase_a_temp", label: "Phase A Temp" },
  { key: "phase_b_temp", label: "Phase B Temp" },
  { key: "phase_c_temp", label: "Phase C Temp" },
  { key: "measured_amps", label: "Measured Amps" },
  { key: "rated_amps", label: "Rated Amps" },
  { key: "de_bearing_temp", label: "DE Bearing Temp" },
  { key: "ode_bearing_temp", label: "ODE Bearing Temp" },
  { key: "waveform_peak_to_peak", label: "Waveform Peak-to-Peak" },
  { key: "waveform_crest_factor", label: "Waveform Crest Factor" },
  { key: "waveform_impact_count", label: "Waveform Impact Count" },
  { key: "envelope_peak_amplitude", label: "Envelope Peak Amplitude" },
  { key: "envelope_dominant_frequency", label: "Envelope Dominant Freq" },
  { key: "envelope_energy", label: "Envelope Energy" }
];

const PROVENANCE_COLUMN_LABEL = "Telemetry Provenance";

function exportRecords(ctx: ReportExportContext): SavedAnalysisResult[] {
  const records = ctx.records?.length
    ? ctx.records
    : ctx.analysis
      ? [ctx.analysis]
      : [];
  if (records.length === 0) throw new Error("No saved analysis to export");
  return records;
}

/**
 * The frequency header is the unit actually stamped for every row. Orders
 * need RPM on every record; any missing RPM forces an honest Hz header rather
 * than mixing order values under an orders label.
 */
function exportFrequencyHeaderUnit(
  units: DisplayUnits,
  records: SavedAnalysisResult[]
): FrequencyDisplayUnit {
  return frequencyUnitLabel(
    units.frequency,
    records.every((record) => rpmOf(record) != null) ? 1 : null
  );
}

function csvColumnLabel(
  col: (typeof CSV_COLUMNS)[number],
  frequencyHeaderUnit: FrequencyDisplayUnit,
  temperatureUnit: TemperatureDisplayUnit | null
): string {
  if (col.key === "envelope_dominant_frequency") {
    return `Envelope Dominant Freq (${frequencyHeaderUnit})`;
  }
  if (TEMPERATURE_ABSOLUTE_COLUMNS.has(col.key)) {
    return `${col.label}${temperatureSuffix(temperatureUnit)}`;
  }
  return col.label;
}

function exportColumnLabels(ctx: ReportExportContext): string[] {
  const units = exportDisplayUnits(ctx);
  const records = exportRecords(ctx);
  const frequencyHeaderUnit = exportFrequencyHeaderUnit(units, records);
  const temperatureUnit = exportTemperatureUnit(ctx, records);
  return [
    ...CSV_COLUMNS.map((col) =>
      csvColumnLabel(col, frequencyHeaderUnit, temperatureUnit)
    ),
    PROVENANCE_COLUMN_LABEL,
    `Overall Velocity (${units.velocity})`,
    `Overall Acceleration (${units.acceleration})`
  ];
}

function measurementRows(ctx: ReportExportContext) {
  const records = exportRecords(ctx);
  const units = exportDisplayUnits(ctx);
  const frequencyHeaderUnit = exportFrequencyHeaderUnit(units, records);
  const temperatureUnit = exportTemperatureUnit(ctx, records);
  const velocityColumn = `Overall Velocity (${units.velocity})`;
  const accelerationColumn = `Overall Acceleration (${units.acceleration})`;

  return records.map((record) => {
    const row: Record<string, string | number> = {};
    for (const col of CSV_COLUMNS) {
      const value = record[col.key];
      const label = csvColumnLabel(
        col,
        frequencyHeaderUnit,
        temperatureUnit
      );
      if (col.key === "envelope_dominant_frequency" && value != null) {
        row[label] = frequencyValueForDisplay(
          Number(value),
          frequencyHeaderUnit,
          rpmOf(record)
        );
      } else if (
        TEMPERATURE_ABSOLUTE_COLUMNS.has(col.key) &&
        value != null &&
        Number.isFinite(Number(value))
      ) {
        row[label] = exportTemperatureValue(
          Number(value),
          record,
          temperatureUnit
        );
      } else {
        row[label] = value == null ? "" : (value as string | number);
      }
    }
    // Computed provenance column — never a keyed field, always read from
    // the persisted tag so default/prefilled runs stay badged in exports.
    const prov = telemetryProvenanceOf(record);
    row[PROVENANCE_COLUMN_LABEL] =
      prov === "default"
        ? TELEMETRY_PROVENANCE_DEFAULT_NOTE
        : prov === "prefilled-run"
          ? TELEMETRY_PROVENANCE_PREFILLED_NOTE
          : "";
    const velocity = overallVelocityMmSOf(record);
    row[velocityColumn] =
      velocity == null
        ? ""
        : velocityValueForDisplay(velocity, units.velocity);
    const acceleration = overallAccelerationGOf(record);
    row[accelerationColumn] =
      acceleration == null
        ? ""
        : units.acceleration === "mm/s2"
          ? gToMmPerSecondSquared(acceleration)
          : acceleration;
    return row;
  });
}

function download(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return filename;
}

/**
 * The CSV body as a string, ending in a labelled DISCLAIMER row that carries
 * the reused prose. Split out from the download so tests (and any future
 * server-side export) can assert the file content without a DOM.
 */
export function reportCsvText(ctx: ReportExportContext): string {
  const rows = Papa.unparse(measurementRows(ctx), {
    columns: exportColumnLabels(ctx)
  });
  const disclaimerRows = Papa.unparse(
    ARTIFACT_DISCLAIMER.split("\n\n").map((paragraph) => ({
      Disclaimer: paragraph
    }))
  );
  return [rows, disclaimerRows].join("\n");
}

/** Writes the measurement columns of each saved record to a downloaded CSV. */
export function exportReportCsv(ctx: ReportExportContext): string {
  const generatedAt = ctx.generatedAt ?? new Date();
  const csv = reportCsvText(ctx);

  // BOM keeps Excel from mangling non-ASCII asset names.
  return download(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }),
    `${slug(ctx.assetLabel)}-${slug(ctx.technology)}-${stamp(generatedAt)}.csv`
  );
}

/**
 * Same measurement columns as the CSV, written as a real .xlsx workbook with
 * a Notes sheet carrying the reused disclaimer prose (E4).
 * Async: the xlsx vendor chunk loads on demand (never at page load).
 */
export async function exportReportXlsx(ctx: ReportExportContext): Promise<string> {
  const ExcelJS = await import("exceljs");
  const generatedAt = ctx.generatedAt ?? new Date();
  const workbook = new ExcelJS.Workbook();
  const labels = exportColumnLabels(ctx);
  const sheet = workbook.addWorksheet("Measurements");
  sheet.columns = labels.map((label) => ({ header: label, key: label }));
  for (const row of measurementRows(ctx)) {
    sheet.addRow(labels.map((label) => row[label] ?? ""));
  }
  const notes = workbook.addWorksheet("Notes");
  notes.addRow(["Disclaimer"]);
  for (const paragraph of ARTIFACT_DISCLAIMER.split("\n\n")) {
    notes.addRow([paragraph]);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return download(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    }),
    `${slug(ctx.assetLabel)}-${slug(ctx.technology)}-${stamp(generatedAt)}.xlsx`
  );
}
