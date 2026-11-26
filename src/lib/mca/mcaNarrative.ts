/**
 * MCA narrative builder — deterministic, stored-facts-only sentences.
 *
 * Every number, date, and label comes from the saved record or a helper
 * output derived exclusively from stored fields. Nothing is invented,
 * estimated, or zero-filled. See docs/DOCTRINE.md (A1, B2, C1).
 */
import { completeness, worstZoneClass, healthIndex, type McaConfidenceRecord } from "./mcaConfidence";
import { buildMcaComplianceScorecard } from "./mcaCompliance";
import { buildMcaAuditTrail } from "./mcaAuditTrail";
import { evaluateMcaSeverity } from "../maintenance/prescriptiveDictionary";
import type { SavedAnalysisResult } from "../analysisPersistence";
import {
  deepMergeMcaSsot,
  EMPTY_MCA_SSOT,
  mcaSsotFromSaved,
  type McaSsotRecord
} from "./mcaSsot";
import { extractMcaBarChartFromSaved, mcaTripletHasData } from "./mcaPersistence";
import type { McaBarChartRecord } from "./mcaBarChart";
import { deriveMcaSixFaultZones } from "./mcaBarChart";
import { percentUnbalance } from "./windingBalanceCalculator";

function isFiniteNumber(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function buildMcaNarrative(
  record: SavedAnalysisResult | null,
  createdAt: string | null
): string[] {
  const sentences: string[] = [];

  const ssot: McaSsotRecord = deepMergeMcaSsot(
    EMPTY_MCA_SSOT,
    mcaSsotFromSaved(record)
  );
  const barChart: McaBarChartRecord | null = extractMcaBarChartFromSaved(record);
  const confidenceRecord: McaConfidenceRecord = { ...ssot, barChart };

  const trail = buildMcaAuditTrail(record, createdAt);
  const captured = trail.sections.filter((s) => s.status === "captured");
  const absent = trail.sections.filter((s) => s.status === "absent");

  if (captured.length === 0) {
    return ["No stored MCA data - narrative withheld."];
  }

  sentences.push(
    `MCA record ${createdAt ?? "undated"}: captured sections - ${captured.map((s) => s.section).join(", ")}.`
  );

  for (const section of captured) {
    sentences.push(
      `${section.section}: ${section.provenanceLabel}; present: ${section.presentFields.join(", ")}.`
    );
  }

  // Stored zone unbalance percents: bar chart first, winding triplet fallback.
  const zonePercents: number[] = [];
  if (barChart) {
    const fromBar = deriveMcaSixFaultZones(barChart)
      .map((zone) => zone.unbalance_pct)
      .filter(isFiniteNumber);
    if (fromBar.length > 0) {
      zonePercents.push(...fromBar);
    }
  } else {
    const { resistance, inductance, impedance } = ssot.phase_balance;
    [resistance, inductance, impedance]
      .filter(mcaTripletHasData)
      .map(percentUnbalance)
      .filter(isFiniteNumber)
      .forEach((pct) => zonePercents.push(pct));
  }

  if (zonePercents.length > 0) {
    // Same max-over-stored-values pattern as the results dashboard.
    const maxPct = Math.max(...zonePercents);
    sentences.push(`Worst zone ${evaluateMcaSeverity(maxPct).clazz} (${maxPct}% unbalance).`);
  }

  for (const section of absent) {
    sentences.push(
      `${section.section}: ${section.provenanceLabel}; its standards clauses cannot be evaluated.`
    );
  }

  const index = healthIndex(confidenceRecord);
  if (index) {
    sentences.push(`Overall confidence ${index.value} +/- ${index.band} - ${index.label}.`);
  }

  const scorecard = buildMcaComplianceScorecard(ssot);
  for (const clause of scorecard) {
    if (clause.status === "blocked") {
      const cleanEvidence = clause.evidence.replace(/\.+$/, "");
      sentences.push(`${clause.standard} ${clause.clause}: blocked - ${cleanEvidence}.`);
    }
  }

  sentences.push(
    `Not captured by current schema: ${trail.notCaptured.map((f) => f.field).join(", ")}.`
  );

  return sentences;
}
