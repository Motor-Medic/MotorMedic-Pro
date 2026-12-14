/**
 * F4 regression test — multi-row INSERT placeholder integrity for
 * scripts/seedLocalDemo.ts.
 *
 * Locks the two multi-row INSERT builders (insertMultiTechAnalysisResults and
 * insertOilSamples) against the class of bug that produced Postgres 42P18
 * "could not determine data type of parameter $15": a mismatch between the
 * per-row placeholder multiplier and the actual placeholder count, and NULLable
 * placeholders without an explicit cast.
 *
 * Reads the seed script as source text (it is not executed here; main() is
 * guarded by `if (!process.env.VITEST)`).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ensureOilSamplesSchema, type SchemaExecutor } from "./dbConnection";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SOURCE = fs.readFileSync(`${ROOT}/scripts/seedLocalDemo.ts`, "utf8");

function blockBetween(source: string, startMarker: string, endMarker?: string): string {
  const start = source.indexOf(startMarker);
  if (start === -1) throw new Error(`missing start marker: ${startMarker}`);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
  if (end === -1) throw new Error(`missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

/** Slice a balanced bracket group starting at the index of the opening bracket. */
function sliceBalancedGroup(source: string, openIndex: number): string {
  const openChar = source[openIndex];
  const closeChar = { "(": ")", "[": "]", "{": "}" }[openChar];
  if (!closeChar) throw new Error(`not an opening bracket: ${openChar}`);
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const c = source[i];
    if (c === openChar) depth++;
    else if (c === closeChar) { depth--; if (depth === 0) return source.slice(openIndex, i + 1); }
    else if (c === "`") {
      const close = source.indexOf("`", i + 1);
      if (close === -1) throw new Error("unterminated template literal");
      i = close;
    } else if (c === "'" || c === '"') {
      const quote = c;
      i++;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") i++;
        i++;
      }
      if (i >= source.length) throw new Error("unterminated string");
    }
  }
  throw new Error("unbalanced brackets");
}

/** Split a string on commas that sit at paren/template/string depth 0. */
function splitTopLevelCommas(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "`") {
      const close = s.indexOf("`", i + 1);
      if (close === -1) throw new Error("unterminated template literal");
      cur += s.slice(i, close + 1);
      i = close;
      continue;
    }
    if (c === "'" || c === '"') {
      const quote = c;
      cur += c;
      i++;
      while (i < s.length && s[i] !== quote) {
        cur += s[i];
        if (s[i] === "\\") { cur += s[++i]; }
        i++;
      }
      if (i >= s.length) throw new Error("unterminated string");
      cur += quote;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (c === "," && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts.filter(p => p.trim().length > 0);
}

/** Extract the balanced array literal block for `const columns = [...]`. */
function extractColumnsBlock(block: string): string {
  const keywordIdx = block.indexOf("const columns = [");
  if (keywordIdx === -1) throw new Error("columns array not found");
  const bracketIdx = block.indexOf("[", keywordIdx);
  return sliceBalancedGroup(block, bracketIdx);
}

/** Count quoted string entries in a columns array block. */
function countColumnEntries(columnsBlock: string): number {
  const inner = columnsBlock.slice(columnsBlock.indexOf("[") + 1, columnsBlock.lastIndexOf("]"));
  return inner.split("\n").filter(line => /^\s*"/.test(line)).length;
}

/** Count `${b + N}` placeholder references in a placeholder template block. */
function countPlaceholders(block: string): number {
  let n = 0;
  for (const _ of block.matchAll(/\$\{b\s*\+\s*\d+\}/g)) n++;
  return n;
}

/** Count value expressions passed to `values.push(...)`. */
function countPushValues(block: string): number {
  const idx = block.indexOf("values.push(");
  if (idx === -1) throw new Error("values.push not found");
  const group = sliceBalancedGroup(block, idx + "values.push".length); // index of '('
  const inner = group.slice(1, group.length - 1);
  return splitTopLevelCommas(inner).length;
}

describe("seedLocalDemo multi-row INSERT integrity (F1 / F4)", () => {
  const multiTech = blockBetween(SOURCE, "async function insertMultiTechAnalysisResults", "async function insertOilSamples");
  const oil = blockBetween(SOURCE, "async function insertOilSamples", "async function insertSurfaces");
  const vibration = blockBetween(SOURCE, "async function insertAnalysisResults", "async function insertMultiTechAnalysisResults");

  it("insertMultiTechAnalysisResults: placeholder multiplier matches placeholder count (no $15 gap)", () => {
    // 15 columns but `is_baseline` is the FALSE literal => 14 placeholders/row.
    expect(multiTech).toContain("const b = i * 14;");
    expect(countPlaceholders(multiTech)).toBe(14);
  });

  it("insertMultiTechAnalysisResults: every NULLable placeholder carries an explicit cast", () => {
    // severity_class ($7), delta_t ($8), peak_dbmv ($9), baseline_dbmv ($10),
    // delta_db ($11) are all NULLable and must carry ::text / ::numeric.
    expect(multiTech).toContain("$${b + 7}::text");
    expect(multiTech).toContain("$${b + 8}::numeric");
    expect(multiTech).toContain("$${b + 9}::numeric");
    expect(multiTech).toContain("$${b + 10}::numeric");
    expect(multiTech).toContain("$${b + 11}::numeric");
    // $3 (timestamp) and $13 (telemetry_data) already carry ::int / ::jsonb.
    expect(multiTech).toContain("$${b + 3}::int");
    expect(multiTech).toContain("$${b + 13}::jsonb");
  });

  it("insertMultiTechAnalysisResults: column count equals placeholder count plus FALSE literal equals value count", () => {
    const columnsBlock = extractColumnsBlock(multiTech);
    const columnCount = countColumnEntries(columnsBlock);
    const placeholderCount = countPlaceholders(multiTech);
    const falseLiterals = (multiTech.match(/,FALSE,/g) ?? []).length;
    const valueCount = countPushValues(multiTech);
    expect(columnCount).toBe(placeholderCount + falseLiterals);
    expect(valueCount).toBe(placeholderCount);
    expect(columnCount).toBe(15);
    expect(valueCount).toBe(14);
  });

  it("insertOilSamples: aligned — 26 columns = 26 placeholders = 26 values, tenant_id in column list", () => {
    expect(oil).toContain("const b = i * 26;");
    const columnsBlock = extractColumnsBlock(oil);
    const columnCount = countColumnEntries(columnsBlock);
    const placeholderCount = countPlaceholders(oil);
    const valueCount = countPushValues(oil);
    expect(columnCount).toBe(placeholderCount);
    expect(valueCount).toBe(placeholderCount);
    expect(columnCount).toBe(26);
    expect(valueCount).toBe(26);
    // A1: every INSERT column list includes tenant_id, written explicitly (no -1 default + later reassignment).
    expect(columnsBlock).toContain('"tenant_id"');
    // companyId (session/param-derived) is bound as the tenant_id value.
    expect(oil).toContain('"sample dataset",');
    expect(oil).toContain("companyId");
    // A1: no cross-tenant backfill UPDATE remains in insertOilSamples.
    expect(oil).not.toMatch(/UPDATE oil_samples SET tenant_id/);
    // A2: the idempotent pre-DELETE keeps its tenant_id + seed_marker predicate.
    expect(oil).toMatch(/DELETE FROM oil_samples WHERE tenant_id = \$1 AND seed_marker = \$2/);
    // Every value is provably non-null; no placeholder is NULLable without a cast.
    // Confirm there is no FALSE literal standing in for a NULLable column.
    expect(oil).not.toContain(",FALSE,");
    // O7: new stored columns present in the INSERT column list.
    expect(columnsBlock).toContain('"tin"');
    expect(columnsBlock).toContain('"nickel"');
    expect(columnsBlock).toContain('"viscosity_40c"');
    expect(columnsBlock).toContain('"water_ppm"');
    expect(columnsBlock).toContain('"iso_4um"');
    expect(columnsBlock).toContain('"iso_6um"');
    expect(columnsBlock).toContain('"iso_14um"');
    expect(columnsBlock).toContain('"sample_port"');
    expect(columnsBlock).toContain('"seed_marker"');
    expect(columnsBlock).toContain('"telemetry_provenance"');
  });

  it("insertOilSamples: every seeded sample carries seed_marker + telemetry_provenance 'sample dataset' (O7 provenance)", () => {
    expect(oil).toContain("SEED_MARKER,");
    expect(oil).toContain('"sample dataset"');
  });

  it("insertOilSamples: per-metal ppm + viscosity + water + ISO 4406 + oil hours + port id are stored fields", () => {
    expect(oil).toContain("row.viscosity40c,");
    expect(oil).toContain("row.waterPpm,");
    expect(oil).toContain("row.iso4um,");
    expect(oil).toContain("row.iso6um,");
    expect(oil).toContain("row.iso14um,");
    expect(oil).toContain("row.operatingHours,");
    expect(oil).toContain("row.samplePort,");
  });

  it("seeded telemetry carries telemetry_provenance 'sample dataset' (F3 provenance)", () => {
    expect(SOURCE).toContain("telemetry_provenance: \"sample dataset\"");
  });

  it("insertAnalysisResults (vibration): placeholder multiplier matches placeholder count (16/row)", () => {
    // 16 columns, no FALSE literal => 16 placeholders/row.
    expect(vibration).toContain("const b = i * 16;");
    expect(countPlaceholders(vibration)).toBe(16);
  });

  it("insertAnalysisResults (vibration): column count equals placeholder count equals value count", () => {
    const columnsBlock = extractColumnsBlock(vibration);
    const columnCount = countColumnEntries(columnsBlock);
    const placeholderCount = countPlaceholders(vibration);
    const valueCount = countPushValues(vibration);
    expect(columnCount).toBe(placeholderCount);
    expect(valueCount).toBe(placeholderCount);
    expect(columnCount).toBe(16);
    expect(valueCount).toBe(16);
    // No FALSE literal standing in for a NULLable column.
    expect(vibration).not.toContain(",FALSE,");
  });

  it("insertAnalysisResults (vibration): seeds paired load and calls buildTelemetry with loadPercent", () => {
    expect(vibration).toContain("loadPercent = loadFor(t, day, assetIndex)");
    // 32A: the latest stored run (day === DAYS - 1) additionally carries the
    // per-point workspace; every row still passes peaks + paired load.
    expect(vibration).toMatch(/peaks,\s*loadPercent,\s*day === DAYS - 1/);
  });

  it("buildTelemetry carries provenance + waveform + paired load (G1)", () => {
    expect(SOURCE).toContain("telemetry_provenance: \"sample dataset\"");
    expect(SOURCE).toContain("buildWaveform(velocity)");
    expect(SOURCE).toContain("load_percent: loadPercent");
    expect(SOURCE).toContain("loadFactorPercent: loadPercent");
    expect(SOURCE).toContain("waveform: buildWaveform(velocity)");
  });

  // --- D5: vibration diagnostic record integrity ---
  it("insertAnalysisResults: vibration rows carry spectrum bins (peaks) in telemetry", () => {
    expect(SOURCE).toContain("spectral: peaks.map((p) => (");
    expect(SOURCE).toContain("frequency: p.frequency,");
    expect(SOURCE).toContain("amplitude: p.amplitude,");
    expect(SOURCE).toContain("label: p.label");
  });

  it("insertAnalysisResults: vibration rows carry envelope / bearing-energy series", () => {
    expect(SOURCE).toContain("enveloping: buildEnvelope(spec, velocity, 0.5)");
    expect(SOURCE).toContain("function buildEnvelope(");
    expect(SOURCE).toContain("BPFO");
    expect(SOURCE).toContain("BPFI");
    expect(SOURCE).toContain("BSF");
    expect(SOURCE).toContain("FTF");
  });

  it("insertAnalysisResults: vibration rows carry waveform samples", () => {
    expect(SOURCE).toContain("waveform: buildWaveform(velocity)");
    expect(SOURCE).toContain("function buildWaveform(");
    expect(SOURCE).toContain("sampleCount = 512");
  });

  // --- VC1: vibration workspace seed parity (full FFT bins + waveform + triaxial) ---
  it("insertAnalysisResults: vibration workspace stores full FFT bin arrays (~400 bins: 1X/2X/3X + harmonics + noise floor)", () => {
    expect(SOURCE).toContain("function buildBins(");
    // VD1: 1600-bin FFT 0–1000 Hz (re-based from 400; assertion strength preserved).
    expect(SOURCE).toContain("count = 1600");
    // Labeled shaft peaks.
    expect(SOURCE).toContain('name: "1X"');
    expect(SOURCE).toContain('name: "2X"');
    expect(SOURCE).toContain('name: "3X"');
    // Noise floor present (never zero-filled).
    expect(SOURCE).toContain("noise floor");
    // Workspace runs consume buildBins for the velocity FFT.
    expect(SOURCE).toContain("velocity: bins.map((bin) => (");
  });

  it("insertAnalysisResults: vibration workspace stores ~512 waveform samples, zero-centered with impacting for bearing-fault assets", () => {
    expect(SOURCE).toContain("buildWaveform(runVelocity, 512, bearingFault)");
    // Impacting spikes are added only on bearing-fault (degrade) assets.
    expect(SOURCE).toContain("impacting = false");
    expect(SOURCE).toContain("bearingFault");
    const wsIdx = SOURCE.indexOf("function buildVibrationWorkspace(");
    const wsEnd = SOURCE.indexOf("function buildTelemetry(", wsIdx);
    const wsBlock = SOURCE.slice(wsIdx, wsEnd);
    // The workspace waveform call passes impacting=bearingFault (degrade assets spike).
    expect(wsBlock).toContain("buildWaveform(runVelocity, 512, bearingFault)");
  });

  it("insertAnalysisResults: vibration workspace stores 30-day triaxial H/V/A series (30 samples per axis)", () => {
    expect(SOURCE).toContain("function triaxialFor(");
    expect(SOURCE).toContain("Array.from({ length: 30 }");
    expect(SOURCE).toContain("ageDays = 29 - i");
  });

  it("insertAnalysisResults: vibration rows carry per-run trend points (overall_velocity + load_percent)", () => {
    expect(vibration).toContain("buildTelemetry(");
    expect(SOURCE).toContain("overall_velocity: round(velocity)");
    expect(SOURCE).toContain("load_percent: loadPercent");
    expect(SOURCE).toContain("function loadFor(");
  });

  it("insertAnalysisResults: vibration multiplier == placeholder count == value count (16/row)", () => {
    expect(vibration).toContain("const b = i * 16;");
    expect(countPlaceholders(vibration)).toBe(16);
    const columnsBlock = extractColumnsBlock(vibration);
    const columnCount = countColumnEntries(columnsBlock);
    const valueCount = countPushValues(vibration);
    expect(columnCount).toBe(16);
    expect(valueCount).toBe(16);
    expect(columnCount).toBe(countPlaceholders(vibration));
  });

  // --- H9: thermography seed parity ---
  it("insertMultiTechAnalysisResults: thermography rows carry ::numeric cast on delta_t ($8) and ::text on severity_class ($7)", () => {
    expect(multiTech).toContain("$${b + 7}::text");
    expect(multiTech).toContain("$${b + 8}::numeric");
  });

  it("insertMultiTechAnalysisResults: seeded thermography telemetry carries seed_marker + telemetry_provenance 'sample dataset' (H9 provenance)", () => {
    expect(SOURCE).toContain("seed_marker: SEED_MARKER");
    expect(SOURCE).toContain("telemetry_provenance: \"sample dataset\"");
    expect(SOURCE).toContain('analysisType: "thermography"');
    expect(SOURCE).toContain("unit: \"ΔT °C\"");
  });

  it("insertMultiTechAnalysisResults: thermography delta_t column present in INSERT column list (per-inspection series source)", () => {
    const columnsBlock = extractColumnsBlock(multiTech);
    expect(columnsBlock).toContain('"delta_t"');
  });

  // --- K2: seed content truth — thermography rows carry thermal (not vibration) signatures ---
  it("seeded thermography telemetry carries thermal fault signatures, never vibration signatures", () => {
    // The thermography telemetry block is inside insertMultiTechAnalysisResults.
    const thermoIdx = multiTech.indexOf('analysisType: "thermography"');
    expect(thermoIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", thermoIdx);
    const thermoBlock = multiTech.slice(thermoIdx, blockEnd + "tenantId: companyId".length);
    expect(thermoBlock).toContain("thermalFaultFor");
    expect(thermoBlock).not.toMatch(/BPFO|BPFI|2X/);
  });

  it("seeded thermography telemetry never uses mm/s units (ΔT °C only)", () => {
    const thermoIdx = multiTech.indexOf('analysisType: "thermography"');
    expect(thermoIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", thermoIdx);
    const thermoBlock = multiTech.slice(thermoIdx, blockEnd + "tenantId: companyId".length);
    expect(thermoBlock).not.toMatch(/[Mm]m\/s/);
    expect(thermoBlock).not.toMatch(/\bm\/s\b/);
    // thermography telemetry carries unit: "ΔT °C"
    expect(thermoBlock).toContain('unit: "ΔT °C"');
  });

  it("seeded thermography telemetry carries hotspot_count + reference/ambient context", () => {
    expect(multiTech).toContain("hotspot_count");
    expect(multiTech).toContain("referenceTemp");
    expect(multiTech).toContain("ambientTemp");
  });

  // --- U2: seed content truth — ultrasound rows carry dBµV + ultrasound fault signatures, never vibration ---
  it("seeded ultrasound telemetry carries application mode + tuned kHz band + dBµV unit", () => {
    const usIdx = multiTech.indexOf('analysisType: "ultrasound"');
    expect(usIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", usIdx);
    const usBlock = multiTech.slice(usIdx, blockEnd + "tenantId: companyId".length);
    expect(usBlock).toContain("applicationMode:");
    expect(usBlock).toContain("frequencyKhz:");
    expect(usBlock).toContain("faultSignature:");
    expect(usBlock).toContain('unit: "dBµV"');
  });

  it("seeded ultrasound telemetry carries ultrasound fault signatures, never vibration signatures", () => {
    const usIdx = multiTech.indexOf('analysisType: "ultrasound"');
    expect(usIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", usIdx);
    const usBlock = multiTech.slice(usIdx, blockEnd + "tenantId: companyId".length);
    // fault-signature literals are defined in the const usFault block just
    // ahead of the ultrasound INSERT; assert on the whole multiTech block.
    expect(multiTech).toMatch(/Bearing impacting \/ lubrication deficit/);
    expect(multiTech).toMatch(/Compressed-air \/ gas leak/);
    expect(multiTech).toMatch(/Corona \/ surface \/ floating discharge/);
    expect(usBlock).not.toMatch(/BPFO/);
    expect(usBlock).not.toMatch(/BPFI/);
    expect(usBlock).not.toMatch(/\b2X\b/);
    expect(usBlock).toMatch(/primaryFault: usFault/);
  });

  it("seeded ultrasound telemetry never uses mm/s units (dBµV only)", () => {
    const usIdx = multiTech.indexOf('analysisType: "ultrasound"');
    expect(usIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", usIdx);
    const usBlock = multiTech.slice(usIdx, blockEnd + "tenantId: companyId".length);
    expect(usBlock).not.toMatch(/[Mm]m\/s/);
    expect(usBlock).not.toMatch(/\bm\/s\b/);
    expect(usBlock).toContain('unit: "dBµV"');
  });

  it("seeded ultrasound primary_fault never stores a vibration signature", () => {
    const usIdx = multiTech.indexOf('analysisType: "ultrasound"');
    expect(usIdx).not.toBe(-1);
    const blockEnd = multiTech.indexOf("tenantId: companyId", usIdx);
    const usBlock = multiTech.slice(usIdx, blockEnd + "tenantId: companyId".length);
    expect(usBlock).not.toMatch(/BPFO|BPFI|2X/);
  });

  // --- V3: seed-side payload truth — ultrasound dBµV columns exist in the INSERT
  // so the server payload can carry peak_dbmv / baseline_dbmv / delta_db to the tab.
  it("seed column list carries ultrasound dBµV columns (peak_dbmv / baseline_dbmv / delta_db)", () => {
    const columnsBlock = extractColumnsBlock(multiTech);
    expect(columnsBlock).toContain('"peak_dbmv"');
    expect(columnsBlock).toContain('"baseline_dbmv"');
    expect(columnsBlock).toContain('"delta_db"');
  });
});

describe("M1 ensureOilSamplesSchema idempotence (no live DB required)", () => {
  it("runs twice without error and emits only non-destructive DDL (row count provably unchanged)", async () => {
    const queries: string[] = [];
    const mockClient: SchemaExecutor = {
      query: async (text: string) => {
        queries.push(text);
        return { rows: [] };
      }
    };
    // Runs twice without error (IF NOT EXISTS is a no-op on re-run).
    await ensureOilSamplesSchema(mockClient);
    await ensureOilSamplesSchema(mockClient);
    expect(queries.length).toBe(2);
    const joined = queries.join("\n");
    // Covers every column the seed inserts / the oilRecentSamples query reads.
    expect(joined).toContain("ADD COLUMN IF NOT EXISTS");
    expect(joined).toContain("seed_marker");
    expect(joined).toContain("sample_port");
    expect(joined).toContain("telemetry_provenance");
    expect(joined).toContain("tin");
    expect(joined).toContain("nickel");
    expect(joined).toContain("viscosity_40c");
    expect(joined).toContain("water_ppm");
    expect(joined).toContain("iso_4um");
    expect(joined).toContain("iso_6um");
    expect(joined).toContain("iso_14um");
    // DDL only: never deletes, updates, drops, or truncates -> existing rows
    // (and their count) are never altered by this function.
    expect(joined).not.toMatch(/\bDELETE\b/);
    expect(joined).not.toMatch(/\bUPDATE\b/);
    expect(joined).not.toMatch(/\bDROP\b/);
    expect(joined).not.toMatch(/\bTRUNCATE\b/);
  });
});

describe("Pass 34A — VD1 vibration seed arrays (sample dataset)", () => {
  it("buildBins is a 1600-bin FFT over 0–1000 Hz (never zero-filled noise floor)", () => {
    expect(SOURCE).toContain("count = 1600");
    expect(SOURCE).toContain("maxFreq = 1000");
    expect(SOURCE).toContain("noise floor (never zero, never fabricated above evidence)");
    // Labeled shaft peaks.
    expect(SOURCE).toContain('name: "1X"');
    expect(SOURCE).toContain('name: "2X"');
    expect(SOURCE).toContain('name: "3X"');
    // Bearing-fault peaks on degrade assets.
    expect(SOURCE).toContain('name: "BPFO"');
    expect(SOURCE).toContain('name: "BPFI"');
  });

  it("buildWaveform is 1 second @ 512 Hz, zero-centered ±2.5 g with impacting spikes", () => {
    expect(SOURCE).toContain("sampleRate = 512");
    expect(SOURCE).toContain("sampleCount samples => 1 second of capture");
    expect(SOURCE).toContain("2.5 * (0.6 * Math.sin(phase)");
    expect(SOURCE).toContain("buildWaveform(runVelocity, 512, bearingFault)");
    expect(SOURCE).toContain("amplitude += hit ? 2.5 * 0.9 : 0;");
  });

  it("per-point sensor telemetry carries sample rate; maintenance carries last inspection + open WOs", () => {
    expect(SOURCE).toContain("sampleRateHz: 512");
    expect(SOURCE).toContain("maintenance: {");
    expect(SOURCE).toContain("lastInspection: timestampIso");
    expect(SOURCE).toContain("openWorkOrders: index === 0 ? 2 : 0");
  });

  it("every seeded row keeps sample dataset provenance with typed casts and idempotent dev-only guard", () => {
    expect(SOURCE).toContain("telemetry_provenance: \"sample dataset\"");
    expect(SOURCE).toContain("seed_marker: SEED_MARKER");
    expect(SOURCE).toContain("Refusing to seed: this script is DEV ONLY");
  });

  // --- VX3: machineGroup + supportStiffness stored so the ISO 20816-3 bar renders ---
  it("buildTelemetry stores machineGroup + supportStiffness in top-level telemetry_data.context (VX3)", () => {
    const btIdx = SOURCE.indexOf("function buildTelemetry(");
    const btBlock = SOURCE.slice(
      btIdx,
      SOURCE.indexOf("function insertMultiTechAnalysisResults", btIdx)
    );
    // Top-level context (server reads td.context?.machineGroup / supportStiffness at server.ts:10799-10800).
    expect(btBlock).toContain("context: {");
    expect(btBlock).toContain('machineGroup: "II"');
    expect(btBlock).toContain('supportStiffness: "rigid"');
    // Provenance + marker retained on the same stored row.
    expect(btBlock).toContain("telemetry_provenance: \"sample dataset\"");
    expect(btBlock).toContain("seed_marker: SEED_MARKER");
    // The nested vibration_trend_record.context is not where the dashboard reads
    // machine group / support stiffness from; they must be top-level too.
    expect(SOURCE).toContain('machineGroup: "II"');
    expect(SOURCE).toContain('supportStiffness: "rigid"');
  });
});
