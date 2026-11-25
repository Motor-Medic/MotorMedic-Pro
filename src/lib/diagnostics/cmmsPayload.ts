/**
 * Dynamic CMMS payload builder.
 *
 * Each target system gets its own field keys and its own priority vocabulary —
 * SAP's priority 1 is "very high" on a 1–4 scale, Maximo runs 1–5, MaintainX
 * and Fiix use words. Translating severity once per system here keeps the
 * mapping auditable in one place.
 *
 * Every value comes from the live diagnosis context. Fields whose source data
 * is missing are omitted rather than filled with a plausible-looking default.
 */

import type { SignOffStatus } from "./signOff";
import {
  composeConfidenceText,
  composePriorityText,
  composeWorkOrderDescription,
  type EvidenceGroup,
  type PriorityCode
} from "./workOrderText";
import { getPrescription, DICTIONARY_VERSION, HEALTH_SCORE_DEFAULT_PROVENANCE } from "../maintenance/prescriptiveDictionary";
import type { SavedAnalysisResult, SavedFaultItem } from "../analysisPersistence";

export type CmmsTargetId =
  | "sap"
  | "maximo"
  | "maintainx"
  | "fiix"
  | "oracle_eam"
  | "custom";

export const CMMS_TARGETS: { id: CmmsTargetId; label: string }[] = [
  { id: "sap", label: "SAP PM / S4HANA" },
  { id: "maximo", label: "IBM Maximo" },
  { id: "maintainx", label: "MaintainX" },
  { id: "fiix", label: "Fiix CMMS" },
  { id: "oracle_eam", label: "Oracle EAM" },
  { id: "custom", label: "Other (Custom CMMS...)" }
];

/** Normalized severity the priority tables key off. */
export type DiagnosisSeverity = "CRITICAL" | "ANOMALY" | "NORMAL";

/**
 * AR-23e — spectrum peaks derived from chart geometry (RPM/60 [+ bar height])
 * are estimates, never measurements: the numeric peak amplitude is withheld
 * from the payload (timing, priority, trend) and this provenance note ships
 * in its place — the AR-20d health-score pattern.
 */
export const SPECTRUM_PEAKS_ESTIMATED_PROVENANCE =
  "spectrum peaks estimated from chart geometry (RPM/60) - not measurements; amplitude trend and severity ratio withheld";

export interface CmmsPayloadContext {
  assetTag: string;
  component: string;
  faultTitle: string;
  severity: DiagnosisSeverity;
  confidencePercent: number | null;
  healthScore: number | null;
  /**
   * AR-20d provenance for healthScore. True when the score came from a
   * default table, never a measurement: the numeric HEALTH_SCORE row is
   * omitted from the payload and HEALTH_SCORE_DEFAULT_PROVENANCE is
   * attached in its place. Required — every context constructor states it.
   */
  healthScoreIsDefault: boolean;
  /**
   * AR-23e provenance for spectrum peaks. Set when any current-run spectral
   * peak is a geometry estimate (RPM/60 [+ bar height]): numeric peak
   * amplitudes are withheld from timing/priority/trend and this note ships
   * in the payload instead. Optional — saved rows compute it in
   * buildBridgeContext; live doors pass it through unchanged.
   */
  spectrumPeakProvenance?: string | null;
  /** Soonest projected failure horizon, in hours. */
  horizonHours: number | null;
  horizonDriver: string | null;
  horizonBasis: "operating" | "calendar" | null;
  corroborationPercent: number | null;
  technologiesWithData: string[];
  signOffStatus: SignOffStatus;
  signOffEngineer: string | null;
  signOffAt: string | null;
  recommendations: string[];
  diagnosisId: string | null;
  /** Timestamp of the saved diagnosis; drives the malfunction-start field. */
  diagnosisAt?: string | null;
  /** Parts drawn from a saved BOM. Empty means the field is omitted, never guessed. */
  requiredParts?: string[];
  /**
   * Stored rationale for the diagnosis. Appended to the description verbatim;
   * never synthesised when absent.
   */
  rationale?: string | null;
  /**
   * Measured readings per technology, exactly as the Fusion Matrix renders
   * them. Used to compose the description when no diagnosis has been saved.
   */
  evidence?: EvidenceGroup[];
  // ── Prescriptive enrichment (optional — S3b2 wires these) ──
  prescriptions?: { procedure: { step: number; task: string; tolerance?: string }[]; parts: { name: string; spec: string; qty: number }[]; tools: string[]; laborHours: number }[];
  safety?: { loto: string[]; ppe: string }[];
  timing?: { executeBy: string | null; recommendation: string }[];
  priority?: { score: number; breakdown: string };
  breakeven?: { verdict: string } | null;
  planningInputs?: { leadTimeDays: number | null; nextShutdownDate: string | null; downtimeCostPerDay: number | null } | null;
  dictionaryVersion?: string;
}

/**
 * Custom CMMS template schema stored in the database.
 */
export interface CustomCmmsTemplate {
  id: string;
  program_name: string;
  field_schema: CustomCmmsFieldSchema;
  created_by_tenant: string;
  created_at: string;
  updated_at: string;
}

/**
 * Field schema for a custom CMMS template.
 */
export interface CustomCmmsFieldSchema {
  fields: CustomCmmsField[];
  priorityMapping: Partial<Record<DiagnosisSeverity, string>>;
  workTypeMapping: Partial<Record<DiagnosisSeverity, string>>;
}

/**
 * A single field in a custom CMMS template.
 */
export interface CustomCmmsField {
  key: string;
  label: string;
  /** The diagnosis context property this field maps to. */
  sourcePath: string;
  /** Whether this field is a textarea (multiline). */
  multiline?: boolean;
  /** Optional static value (for fields that don't map to diagnosis data). */
  staticValue?: string;
}

/**
 * One work-order field: the system's own key, a human label for the field card,
 * and the value from the diagnosis.
 */
export interface CmmsField {
  key: string;
  label: string;
  value: string;
  /** Long prose that needs a textarea rather than a single-line input. */
  multiline?: boolean;
}

/**
 * Priority per system, indexed by severity. Each entry carries the code the
 * system stores and the label its planners read, so the rendered field can
 * show both alongside the reason the severity earned it.
 */
export const PRIORITY: Record<
  CmmsTargetId,
  Record<DiagnosisSeverity, PriorityCode>
> = {
  // SAP priority scale: 1 = very high … 4 = low
  sap: {
    CRITICAL: { code: "1", label: "Very High" },
    ANOMALY: { code: "2", label: "High" },
    NORMAL: { code: "4", label: "Low" }
  },
  // Maximo WOPRIORITY: 1 = highest … 5 = lowest
  maximo: {
    CRITICAL: { code: "1", label: "Highest" },
    ANOMALY: { code: "3", label: "Medium" },
    NORMAL: { code: "5", label: "Lowest" }
  },
  maintainx: {
    CRITICAL: { code: "High", label: "High" },
    ANOMALY: { code: "Medium", label: "Medium" },
    NORMAL: { code: "Low", label: "Low" }
  },
  fiix: {
    CRITICAL: { code: "Critical", label: "Critical" },
    ANOMALY: { code: "Medium", label: "Medium" },
    NORMAL: { code: "Low", label: "Low" }
  },
  // Oracle EAM priority: 1 = emergency … 5 = routine
  oracle_eam: {
    CRITICAL: { code: "1", label: "Emergency" },
    ANOMALY: { code: "3", label: "Scheduled" },
    NORMAL: { code: "5", label: "Routine" }
  },
  // Custom CMMS uses generic text priorities
  custom: {
    CRITICAL: { code: "High", label: "High" },
    ANOMALY: { code: "Medium", label: "Medium" },
    NORMAL: { code: "Low", label: "Low" }
  }
};

/** Work order type / order type per system. */
const WORK_TYPE: Record<CmmsTargetId, Record<DiagnosisSeverity, string>> = {
  sap: { CRITICAL: "PM01", ANOMALY: "PM02", NORMAL: "PM03" },
  maximo: { CRITICAL: "EM", ANOMALY: "CM", NORMAL: "PM" },
  maintainx: { CRITICAL: "Reactive", ANOMALY: "Corrective", NORMAL: "Preventive" },
  fiix: { CRITICAL: "Emergency", ANOMALY: "Corrective", NORMAL: "Preventive" },
  oracle_eam: { CRITICAL: "Emergency", ANOMALY: "Corrective", NORMAL: "Routine" },
  custom: { CRITICAL: "Corrective", ANOMALY: "Corrective", NORMAL: "Preventive" }
};

export function normalizeSeverity(raw?: string | null): DiagnosisSeverity {
  const s = (raw ?? "").toUpperCase();
  if (s.includes("CRITICAL") || s === "HIGH") return "CRITICAL";
  if (s.includes("ANOMALY") || s === "MEDIUM" || s === "WARNING") {
    return "ANOMALY";
  }
  return "NORMAL";
}

/** Human-readable sign-off line embedded in every payload. */
function signOffText(ctx: CmmsPayloadContext): string {
  if (ctx.signOffStatus === "pending") {
    return "PENDING ENGINEER SIGN-OFF - AI recommendation not yet certified";
  }
  const when = ctx.signOffAt
    ? new Date(ctx.signOffAt).toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      })
    : "unknown time";
  const verb = ctx.signOffStatus === "approved" ? "Approved" : "Modified";
  return `${verb} by ${ctx.signOffEngineer || "unnamed engineer"} at ${when}`;
}

function horizonText(ctx: CmmsPayloadContext): string | null {
  if (ctx.horizonHours == null) return null;
  const basis = ctx.horizonBasis === "calendar" ? "calendar" : "operating";
  const driver = ctx.horizonDriver ? `, driven by ${ctx.horizonDriver}` : "";
  return `~${Math.round(ctx.horizonHours).toLocaleString()} ${basis} hours${driver}`;
}

/** Tiered description: saved diagnosis, else measured exceedances, else none. */
function describe(ctx: CmmsPayloadContext): string {
  return composeWorkOrderDescription({
    assetTag: ctx.assetTag,
    component: ctx.component,
    faultTitle: ctx.faultTitle,
    severity: ctx.severity,
    rationale: ctx.rationale,
    evidence: ctx.evidence
  }).text;
}

function confidenceOf(ctx: CmmsPayloadContext): string {
  return composeConfidenceText({
    storedConfidencePercent: ctx.confidencePercent,
    fusionAggregate: ctx.corroborationPercent
  });
}

/**
 * One-line form for short-text and title fields. Takes the leading sentence
 * rather than a blind slice so a truncated field never ends mid-measurement.
 */
function summaryLine(description: string, maxLength: number): string {
  const firstLine = description.split("\n")[0].trim();
  if (firstLine.length <= maxLength) return firstLine;
  const cut = firstLine.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function corroborationText(ctx: CmmsPayloadContext): string {
  if (ctx.corroborationPercent == null) {
    return `Single-domain diagnosis - cross-validation pending (${ctx.technologiesWithData.join(", ") || "no technologies"})`;
  }
  return `${ctx.corroborationPercent}% across ${ctx.technologiesWithData.join(", ")}`;
}

/** Build enrichment footer from optional prescriptive data. Empty string when no enrichment passed. */
function enrichmentFooter(ctx: CmmsPayloadContext): string {
  const lines: string[] = [];
  const rx = ctx.prescriptions?.[0];
  if (rx?.procedure?.length) {
    lines.push("PROCEDURE:");
    rx.procedure.forEach((s) => lines.push(`  ${s.step}. ${s.task}${s.tolerance ? ` [${s.tolerance}]` : ""}`));
  }
  const sf = ctx.safety?.[0];
  if (sf) {
    if (sf.loto?.length) lines.push(`LOTO: ${sf.loto.join("; ")}`);
    if (sf.ppe) lines.push(`PPE: ${sf.ppe}`);
  }
  const tm = ctx.timing?.[0];
  if (tm) {
    if (tm.executeBy) lines.push(`Execute by: ${tm.executeBy}`);
    if (tm.recommendation) lines.push(`Timing note: ${tm.recommendation}`);
  }
  if (ctx.priority) lines.push(`Priority score: ${ctx.priority.score} (${ctx.priority.breakdown})`);
  if (ctx.breakeven) lines.push(`Breakeven verdict: ${ctx.breakeven.verdict}`);
  if (ctx.planningInputs) {
    const pi = ctx.planningInputs;
    const parts: string[] = [];
    if (pi.leadTimeDays != null) parts.push(`lead ${pi.leadTimeDays}d`);
    if (pi.nextShutdownDate) parts.push(`shutdown ${pi.nextShutdownDate}`);
    if (pi.downtimeCostPerDay != null) parts.push(`$${pi.downtimeCostPerDay}/d`);
    if (parts.length) lines.push(`Planning: ${parts.join(" | ")}`);
  }
  if (ctx.dictionaryVersion) lines.push(`Dictionary: ${ctx.dictionaryVersion}`);
  return lines.join("\n");
}

type FieldSpec = [
  key: string,
  label: string,
  value: string | number | null | undefined,
  multiline?: boolean
];

/** Drop fields whose source value was never recorded. */
function fields(specs: FieldSpec[]): CmmsField[] {
  const out: CmmsField[] = [];
  for (const [key, label, value, multiline] of specs) {
    if (value == null || value === "") continue;
    out.push({ key, label, value: String(value), multiline });
  }
  return out;
}

/** Local date-time in the form CMMS malfunction-start fields expect. */
function malfunctionStart(ctx: CmmsPayloadContext): string | null {
  if (!ctx.diagnosisAt) return null;
  const d = new Date(ctx.diagnosisAt);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The work order for the current diagnosis, expressed in one system's field
 * vocabulary. Same values everywhere; only keys, labels and coded values move.
 */
export function buildCmmsFieldList(
  target: CmmsTargetId,
  ctx: CmmsPayloadContext
): CmmsField[] {
  const priority = composePriorityText(PRIORITY[target][ctx.severity], ctx.severity);
  const workType = WORK_TYPE[target][ctx.severity];
  const description = describe(ctx);
  const horizon = horizonText(ctx);
  const confidence = confidenceOf(ctx);
  const started = malfunctionStart(ctx);
  const parts = (ctx.requiredParts ?? []).join(" | ");
  const steps = ctx.recommendations.join(" | ");
  const footer = enrichmentFooter(ctx);
  // AR-20d — a default-derived score never ships as measured: the numeric row
  // is withheld and the provenance note takes its place.
  const healthScore = ctx.healthScoreIsDefault ? null : ctx.healthScore;
  // A stored score that is absent (and not default-derived) reads "---" in the
  // field; the default-derived branch above still omits the numeric row.
  const healthScoreField = ctx.healthScoreIsDefault
    ? null
    : healthScore ?? "---";
  const healthScoreProvenance = ctx.healthScoreIsDefault
    ? HEALTH_SCORE_DEFAULT_PROVENANCE
    : null;
  // AR-23e — geometry-estimate peaks withhold their amplitudes; the
  // provenance note ships wherever the health-score pattern does.
  const spectrumPeakProvenance = ctx.spectrumPeakProvenance ?? null;

  let result: CmmsField[];
  switch (target) {
    case "sap":
      result = fields([
        ["ORDER_TYPE", "Notification Type", workType],
        ["EQUNR", "Equipment ID", ctx.assetTag],
        ["SHORT_TEXT", "Short Text", summaryLine(description, 40)],
        ["MALFUNCTION_START", "Malfunction Start", started],
        ["PRIORITY", "Priority", priority],
        ["MN_WK_CTR", "Main Work Center", "PDM"],
        ["PMACTTYPE", "Maintenance Activity Type", "004"],
        ["USER_STATUS", "User Status", ctx.signOffStatus.toUpperCase()],
        ["DIAGNOSIS_CONFIDENCE", "Diagnosis Confidence", confidence],
        ["HEALTH_SCORE", "Health Score", healthScoreField],
        ["HEALTH_SCORE_PROVENANCE", "Health Score Provenance", healthScoreProvenance],
        ["SPECTRUM_PEAKS_PROVENANCE", "Spectrum Peak Provenance", spectrumPeakProvenance],
        ["FAILURE_HORIZON", "Failure Horizon", horizon],
        ["CORROBORATION", "Corroboration", corroborationText(ctx)],
        ["SIGN_OFF", "Engineer Sign-Off", signOffText(ctx)],
        ["EXTERNAL_ID", "External Reference", ctx.diagnosisId],
        ["REQUIRED_PARTS", "Required Parts", parts],
        ["LONG_TEXT", "Long Text", description, true],
        ["OPERATIONS", "Operations", steps, true]
      ]);
      break;

    case "maximo":
      result = fields([
        ["WONUM", "Work Order Number", "AUTO"],
        ["WORKTYPE", "Work Type", workType],
        ["ASSETNUM", "Asset Number", ctx.assetTag],
        ["LOCATION", "Location", ctx.component],
        ["REPORTDATE", "Report Date", started],
        ["WOPRIORITY", "Work Order Priority", priority],
        ["FAILURECODE", "Failure Code", ctx.faultTitle],
        ["STATUS", "Status", ctx.signOffStatus === "approved" ? "APPR" : "WAPPR"],
        ["REPORTEDBY", "Reported By", "MOTORMEDIC-PDM"],
        ["DIAGNOSIS_CONFIDENCE", "Diagnosis Confidence", confidence],
        ["HEALTHSCORE", "Health Score", healthScoreField],
        ["HEALTHSCORE_PROVENANCE", "Health Score Provenance", healthScoreProvenance],
        ["SPECTRUM_PEAKS_PROVENANCE", "Spectrum Peak Provenance", spectrumPeakProvenance],
        ["FAILUREHORIZON", "Failure Horizon", horizon],
        ["CORROBORATION", "Corroboration", corroborationText(ctx)],
        ["SIGNOFF", "Engineer Sign-Off", signOffText(ctx)],
        ["EXTREFID", "External Reference", ctx.diagnosisId],
        ["ITEMNUM", "Required Parts", parts],
        ["DESCRIPTION", "Description", description, true],
        ["WOTASKS", "Work Order Tasks", steps, true]
      ]);
      break;

    case "maintainx":
      result = fields([
        ["category", "Category", workType],
        ["asset", "Asset", ctx.assetTag],
        ["location", "Location", ctx.component],
        ["title", "Title", summaryLine(description, 60)],
        ["dueDate", "Reported At", started],
        ["priority", "Priority", priority],
        ["status", "Status", ctx.signOffStatus === "approved" ? "Open" : "On Hold"],
        ["confidence", "Diagnosis Confidence", confidence],
        ["healthScore", "Health Score", healthScoreField],
        ["healthScoreProvenance", "Health Score Provenance", healthScoreProvenance],
        ["spectrumPeaksProvenance", "Spectrum Peak Provenance", spectrumPeakProvenance],
        ["failureHorizon", "Failure Horizon", horizon],
        ["corroboration", "Corroboration", corroborationText(ctx)],
        ["signOff", "Engineer Sign-Off", signOffText(ctx)],
        ["externalId", "External Reference", ctx.diagnosisId],
        ["partsNeeded", "Parts Needed", parts],
        ["description", "Description", description, true],
        ["procedure", "Procedure", steps, true]
      ]);
      break;

    case "fiix":
      result = fields([
        ["strCode", "Work Order Code", "AUTO"],
        ["strMaintenanceType", "Maintenance Type", workType],
        ["strAssetCode", "Asset Code", ctx.assetTag],
        ["strLocation", "Location", ctx.component],
        ["dtmDateCreated", "Date Created", started],
        ["strPriority", "Priority", priority],
        ["strStatus", "Status", ctx.signOffStatus === "approved" ? "Open" : "Awaiting Approval"],
        ["strFailureCode", "Failure Code", ctx.faultTitle],
        ["intConfidence", "Diagnosis Confidence", confidence],
        ["intHealthScore", "Health Score", healthScoreField],
        ["strHealthScoreProvenance", "Health Score Provenance", healthScoreProvenance],
        ["strSpectrumPeaksProvenance", "Spectrum Peak Provenance", spectrumPeakProvenance],
        ["strFailureHorizon", "Failure Horizon", horizon],
        ["strCorroboration", "Corroboration", corroborationText(ctx)],
        ["strSignOff", "Engineer Sign-Off", signOffText(ctx)],
        ["strExternalId", "External Reference", ctx.diagnosisId],
        ["strParts", "Required Parts", parts],
        ["strDescription", "Description", description, true],
        ["strTasks", "Tasks", steps, true]
      ]);
      break;

    case "oracle_eam":
      result = fields([
        ["WORK_ORDER_TYPE", "Work Order Type", workType],
        ["ASSET_NUMBER", "Asset Number", ctx.assetTag],
        ["ASSET_GROUP", "Asset Group", ctx.component],
        ["REPORTED_DATE", "Reported Date", started],
        ["PRIORITY_CODE", "Priority Code", priority],
        [
          "WORK_ORDER_STATUS",
          "Work Order Status",
          ctx.signOffStatus === "approved" ? "Released" : "Unreleased"
        ],
        ["FAILURE_CODE", "Failure Code", ctx.faultTitle],
        ["OWNING_DEPARTMENT", "Owning Department", "RELIABILITY"],
        ["CONFIDENCE_PCT", "Diagnosis Confidence", confidence],
        ["HEALTH_SCORE", "Health Score", healthScoreField],
        ["HEALTH_SCORE_PROVENANCE", "Health Score Provenance", healthScoreProvenance],
        ["SPECTRUM_PEAKS_PROVENANCE", "Spectrum Peak Provenance", spectrumPeakProvenance],
        ["FAILURE_HORIZON", "Failure Horizon", horizon],
        ["CORROBORATION", "Corroboration", corroborationText(ctx)],
        ["SIGN_OFF", "Engineer Sign-Off", signOffText(ctx)],
        ["SOURCE_REFERENCE", "Source Reference", ctx.diagnosisId],
        ["MATERIAL_LIST", "Required Parts", parts],
        ["DESCRIPTION", "Description", description, true],
        ["OPERATION_STEPS", "Operation Steps", steps, true]
      ]);
      break;

    case "custom":
      return buildCustomCmmsFields(ctx);
  }

  // Append prescriptive enrichment to the system's long-text / description field
  if (footer && result) {
    const LONG_TEXT_KEY: Record<CmmsTargetId, string> = {
      sap: "LONG_TEXT", maximo: "DESCRIPTION", maintainx: "description",
      fiix: "strDescription", oracle_eam: "DESCRIPTION", custom: ""
    };
    const lf = result.find((f) => f.key === LONG_TEXT_KEY[target]);
    if (lf) lf.value += "\n\n" + footer;
  }

  return result;
}

/** Key/value form of the same field list, for API posting. */
export function buildCmmsPayload(
  target: CmmsTargetId,
  ctx: CmmsPayloadContext
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of buildCmmsFieldList(target, ctx)) {
    out[field.key] = field.value;
  }
  return out;
}

/**
 * Build CMMS fields from a custom template schema.
 * Used when target === "custom" and a template has been loaded.
 */
export function buildCustomCmmsFields(
  ctx: CmmsPayloadContext,
  template?: CustomCmmsFieldSchema
): CmmsField[] {
  if (!template || !template.fields.length) {
    // Fallback to default generic fields if no template loaded
    return buildDefaultCustomFields(ctx);
  }

  const mapped = template.priorityMapping?.[ctx.severity];
  const priority = composePriorityText(
    mapped ? { code: mapped, label: mapped } : PRIORITY.custom[ctx.severity],
    ctx.severity
  );
  const workType = template.workTypeMapping?.[ctx.severity] ?? "Corrective";
  const description = describe(ctx);
  const horizon = horizonText(ctx);
  const confidence = confidenceOf(ctx);
  const started = malfunctionStart(ctx);
  const parts = (ctx.requiredParts ?? []).join(" | ");
  const steps = ctx.recommendations.join(" | ");

  const out: CmmsField[] = [];

  for (const field of template.fields) {
    // AR-20d — a template may map the health score; a default-derived value is
    // withheld here and the provenance note is attached after the loop.
    let value =
      field.sourcePath === "healthScore" && ctx.healthScoreIsDefault
        ? null
        : getValueFromContext(ctx, field.sourcePath);
    if (value == null && field.staticValue != null) {
      value = field.staticValue;
    }
    if (value == null) continue;

    // Replace common placeholder tokens
    let finalValue = String(value);
    finalValue = finalValue.replace(/\{priority\}/g, priority);
    finalValue = finalValue.replace(/\{workType\}/g, workType);
    finalValue = finalValue.replace(/\{description\}/g, description);
    finalValue = finalValue.replace(/\{horizon\}/g, horizon ?? "");
    finalValue = finalValue.replace(/\{confidence\}/g, confidence ?? "");
    finalValue = finalValue.replace(/\{started\}/g, started ?? "");
    finalValue = finalValue.replace(/\{parts\}/g, parts);
    finalValue = finalValue.replace(/\{steps\}/g, steps);

    out.push({
      key: field.key,
      label: field.label,
      value: finalValue,
      multiline: field.multiline
    });
  }

  // AR-20d — default-derived health score ships a provenance note, never a number.
  if (ctx.healthScoreIsDefault) {
    out.push({
      key: "HEALTH_SCORE_PROVENANCE",
      label: "Health Score Provenance",
      value: HEALTH_SCORE_DEFAULT_PROVENANCE
    });
  }

  // AR-23e — geometry-estimate spectrum peaks ship a provenance note; their
  // amplitudes never reach the numeric fields above.
  if (ctx.spectrumPeakProvenance) {
    out.push({
      key: "SPECTRUM_PEAKS_PROVENANCE",
      label: "Spectrum Peak Provenance",
      value: ctx.spectrumPeakProvenance
    });
  }

  return out;
}

/**
 * Default custom CMMS fields when no template is loaded.
 */
function buildDefaultCustomFields(ctx: CmmsPayloadContext): CmmsField[] {
  const priority = composePriorityText(PRIORITY.custom[ctx.severity], ctx.severity);
  const workType = WORK_TYPE.custom[ctx.severity];
  const description = describe(ctx);
  const horizon = horizonText(ctx);
  const confidence = confidenceOf(ctx);
  const started = malfunctionStart(ctx);
  const parts = (ctx.requiredParts ?? []).join(" | ");
  const steps = ctx.recommendations.join(" | ");
  const healthScoreField = ctx.healthScoreIsDefault
    ? null
    : ctx.healthScore ?? "---";
  const healthScoreProvenance = ctx.healthScoreIsDefault
    ? HEALTH_SCORE_DEFAULT_PROVENANCE
    : null;
  const spectrumPeakProvenance = ctx.spectrumPeakProvenance ?? null;

  return fields([
    ["WORK_ORDER_TYPE", "Work Order Type", workType],
    ["ASSET_ID", "Asset ID", ctx.assetTag],
    ["COMPONENT", "Component", ctx.component],
    ["REPORTED_DATE", "Reported Date", started],
    ["PRIORITY", "Priority", priority],
    ["FAULT_TITLE", "Fault Title", ctx.faultTitle],
    ["HEALTH_SCORE", "Health Score", healthScoreField],
    ["HEALTH_SCORE_PROVENANCE", "Health Score Provenance", healthScoreProvenance],
    ["SPECTRUM_PEAKS_PROVENANCE", "Spectrum Peak Provenance", spectrumPeakProvenance],
    ["DIAGNOSIS_CONFIDENCE", "Diagnosis Confidence", confidence],
    ["FAILURE_HORIZON", "Failure Horizon", horizon],
    ["SIGN_OFF", "Engineer Sign-Off", signOffText(ctx)],
    ["EXTERNAL_REF", "External Reference", ctx.diagnosisId],
    ["REQUIRED_PARTS", "Required Parts", parts],
    ["DESCRIPTION", "Description", description, true],
    ["WORK_STEPS", "Work Steps", steps, true]
  ]);
}

/**
 * Get a value from the CmmsPayloadContext using a dot-notation path.
 * e.g., "assetTag", "faultTitle", "severity", "recommendations[0]"
 */
function getValueFromContext(ctx: CmmsPayloadContext, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = ctx;

  for (const part of parts) {
    if (current == null) return null;

    // Handle array access like "recommendations[0]"
    const arrayMatch = part.match(/^(.+)\[(\d+)\]$/);
    if (arrayMatch) {
      const prop = arrayMatch[1];
      const index = parseInt(arrayMatch[2], 10);
      current = (current as Record<string, unknown>)[prop];
      if (Array.isArray(current)) {
        current = current[index];
      } else {
        return null;
      }
    } else {
      current = (current as Record<string, unknown>)[part];
    }
  }

  return current;
}

// ---------------------------------------------------------------------------
// buildBridgeContext — assembles CmmsPayloadContext from a SavedAnalysisResult
// ---------------------------------------------------------------------------

/** Re-exported from prescriptiveDictionary for convenience. */
export { DICTIONARY_VERSION } from "../maintenance/prescriptiveDictionary";

function _n(v: unknown): number {
  return (typeof v === "number" || typeof v === "string") && Number.isFinite(Number(v)) ? Number(v) : NaN;
}

function _parsePeaks(row: SavedAnalysisResult | { peaks?: unknown[]; telemetry_data?: Record<string, unknown> | null } | null): Array<{ frequency: number; amplitude: number; source?: string }> {
  if (!row) return [];
  const out: Array<{ frequency: number; amplitude: number; source?: string }> = [];
  const walk = (v: unknown, inheritedSource?: string): void => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const it of v) walk(it, inheritedSource); return; }
    const o = v as Record<string, unknown>;
    // AR-23e — carry geometry-estimate provenance with the peaks it belongs to.
    const ownSource =
      typeof o.source === "string" && o.source
        ? o.source
        : inheritedSource ??
          (o.extractionMode === "geometry-estimate" ? "geometry (RPM/60)" : undefined);
    const f = _n(o.frequencyHz ?? o.frequency_hz ?? o.freqHz ?? o.freq_hz ?? o.frequency ?? o.freq ?? o.hz ?? o.count);
    const a = _n(o.amplitude ?? o.amp ?? o.value);
    if (f > 0 && a > 0) { out.push({ frequency: f, amplitude: a, ...(ownSource ? { source: ownSource } : {}) }); return; }
    for (const k of ["record", "telemetry_data", "telemetry", "vibration_trend_record", "spectral", "spectrum", "peaks", "fft_data", "vibration_peaks"]) {
      if (o[k] != null) walk(o[k], ownSource);
    }
  };
  walk(row);
  return out;
}

/** AR-23e — a geometry-derived peak (source tag) is an estimate, never a measurement. */
function _isGeometryPeakSource(source: string | undefined): boolean {
  return typeof source === "string" && source.startsWith("geometry (");
}

function _findAmplitude(peaks: Array<{ frequency: number; amplitude: number; source?: string }>, targetHz: number, tolHz = 2): number | null {
  let best: number | null = null; let bestDist = Infinity;
  for (const p of peaks) {
    // AR-23e — estimated amplitudes never feed numeric exports (trend, RUL).
    if (_isGeometryPeakSource(p.source)) continue;
    const d = Math.abs(p.frequency - targetHz);
    if (d <= tolHz && d < bestDist) { bestDist = d; best = p.amplitude; }
  }
  return best;
}

function _faultFreq(fault: SavedFaultItem): number | null {
  const hz = fault.frequencyHz ?? (typeof fault.frequency === "number" ? fault.frequency : typeof fault.frequency === "string" ? Number(fault.frequency) : NaN);
  return Number.isFinite(hz) && hz > 0 ? hz : null;
}

function _avgIntervalDays(timestamps: string[]): { days: number; fallback: boolean } {
  if (timestamps.length < 2) return { days: 30, fallback: true };
  const sorted = [...timestamps].sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
  let total = 0;
  for (let i = 1; i < sorted.length; i++) { total += (new Date(sorted[i]).getTime() - new Date(sorted[i - 1]).getTime()) / 86400000; }
  const avg = total / (sorted.length - 1);
  return { days: Math.round(avg) || 30, fallback: false };
}

const _WEIGHTS = { severity: 0.4, trend: 0.3, downtime: 0.2, base: 0.1 } as const;

export interface PlanningBundle {
  planningInputs: { leadTimeDays: number | null; nextShutdownDate: string | null; downtimeCostPerDay: number | null } | null;
  repairCosts: Record<string, { repair: number | null; replacement: number | null }>;
}

/** Shared fetch used by all three doors so timing/planning/dt lines appear in every payload. */
export async function fetchPlanningBundle(assetId: string | null | undefined): Promise<PlanningBundle> {
  if (!assetId) return { planningInputs: null, repairCosts: {} };
  try {
    const r = await fetch(`/api/assets/${assetId}/planning-config`);
    if (!r.ok) return { planningInputs: null, repairCosts: {} };
    const data = await r.json();
    if (data && typeof data === "object") {
      return {
        planningInputs: data.leadTimeDays != null || data.nextShutdownDate != null || data.downtimeCostPerDay != null
          ? { leadTimeDays: data.leadTimeDays ?? null, nextShutdownDate: data.nextShutdownDate ?? null, downtimeCostPerDay: data.downtimeCostPerDay ?? null }
          : null,
        repairCosts: data.repairCosts ?? {},
      };
    }
  } catch { /* ignore */ }
  return { planningInputs: null, repairCosts: {} };
}

export interface BuildBridgeOpts {
  planningInputs: { leadTimeDays: number | null; nextShutdownDate: string | null; downtimeCostPerDay: number | null } | null;
  loadedAnalyses?: SavedAnalysisResult[];
  repairCosts?: Record<string, { repair: number | null; replacement: number | null }>;
}

/**
 * Build a full `CmmsPayloadContext` from a saved analysis, including
 * prescriptive enrichment (procedure, safety, timing, priority, breakeven).
 *
 * This is the single assembly point that AnalysisReport, TechPrescriptionCard,
 * and Diagnose all call so the bridge receives identical payloads regardless
 * of origin.  PARITY DEFINITION: doors 1 (AnalysisReport) + 2 (Tab 3
 * PrognosticsTab) are
 * byte-identical for the same selected analysis; door 3 (run-diagnostics)
 * matches when its live analysis is the same record, differing only in
 * identity fields (id, timestamp, confidence, sign-off).
 */
export function buildBridgeContext(
  analysis: SavedAnalysisResult | { asset_id?: string | null; component?: string | null; id?: string; fault_list?: SavedFaultItem[]; health_score?: number | null; healthScoreIsDefault?: boolean; primary_fault?: string | null; severity?: string | null; summary?: string | null; recommendations?: string[]; analysis_type?: string | null; timestamp?: string; created_at?: string; telemetry_data?: Record<string, unknown> | null; peaks?: unknown[]; spectrum_image_url?: string | null; financial_impact?: Record<string, number> } | null,
  opts: BuildBridgeOpts
): CmmsPayloadContext {
  const a = analysis;
  // AR-20d — saved rows carry no provenance flag (default scores are never
  // persisted); the live Diagnose context passes its in-memory flag here.
  const healthScoreIsDefault =
    a != null && "healthScoreIsDefault" in a && a.healthScoreIsDefault === true;
  const faults: SavedFaultItem[] = a?.fault_list ?? [];
  const rpm = a?.telemetry_data && typeof a.telemetry_data === "object"
    ? (a.telemetry_data as Record<string, unknown>).rpm ?? null
    : null;

  // History peaks (same logic as PrognosticsTab)
  const historyPeaks = (opts.loadedAnalyses ?? [])
    .filter((r) => r.id !== a?.id && r.asset_id === a?.asset_id && r.component === a?.component
      && (r.analysis_type ?? "vibration") === (a?.analysis_type ?? "vibration")
      && new Date(r.timestamp).getTime() <= new Date(a?.timestamp ?? 0).getTime())
    .sort((x, y) => new Date(x.timestamp).getTime() - new Date(y.timestamp).getTime())
    .map((r) => ({ timestamp: r.timestamp, peaks: _parsePeaks(r) }));

  const allTimestamps = historyPeaks.map((h) => h.timestamp);
  if (a?.timestamp) allTimestamps.push(a.timestamp);
  const avgInterval = _avgIntervalDays(allTimestamps);

  // Pick top fault (first in list, same as ranked[0])
  const topFault = faults[0] ?? null;
  const topRx = topFault ? getPrescription(topFault.title) : null;
  const topHz = topFault ? _faultFreq(topFault) : null;
  const currentPeaks = _parsePeaks(a);
  // AR-23e — _findAmplitude skips geometry-derived peaks, so an estimate-only
  // match falls back to the fault's own recorded amplitude (or null) and
  // topTrend/topTiming/RUL never consume estimated numbers.
  const topAmplitude = topHz != null ? (_findAmplitude(currentPeaks, topHz) ?? (topFault as SavedFaultItem & { amplitude?: number }).amplitude ?? null) : null;
  // AR-23e — when the current run's spectrum is geometry-estimated, the
  // numeric amplitudes are withheld and the provenance note ships instead.
  const spectrumPeakProvenance = currentPeaks.some((p) => _isGeometryPeakSource(p.source))
    ? SPECTRUM_PEAKS_ESTIMATED_PROVENANCE
    : null;

  // Trend for top fault
  let topTrend: { first: number; last: number; delta: number } | null = null;
  if (topHz != null && topAmplitude != null) {
    const series: number[] = [];
    for (const hp of historyPeaks) { const am = _findAmplitude(hp.peaks, topHz); if (am != null) series.push(am); }
    series.push(topAmplitude);
    if (series.length >= 2) {
      topTrend = { first: series[0], last: series[series.length - 1], delta: series[series.length - 1] - series[0] };
    }
  }

  // Timing for top fault
  const pi = opts.planningInputs;
  const hasInputs = pi != null && pi.leadTimeDays != null && pi.nextShutdownDate != null && pi.downtimeCostPerDay != null;
  let topTiming: { executeBy: string | null; recommendation: string } | null = null;
  if (hasInputs && topRx && topTrend) {
    const alarmThreshold = topRx.severityZones.alarm;
    if (alarmThreshold != null && topTrend.delta > 0.005) {
      const runsToAlarm = (alarmThreshold - topTrend.last) / topTrend.delta;
      if (Number.isFinite(runsToAlarm) && runsToAlarm > 0) {
        const daysToAlarm = Math.round(runsToAlarm * avgInterval.days);
        const execDate = new Date(); execDate.setDate(execDate.getDate() + daysToAlarm);
        topTiming = { executeBy: execDate.toISOString().slice(0, 10), recommendation: `execute within ${pi!.leadTimeDays} days of parts arrival` };
      } else {
        topTiming = { executeBy: null, recommendation: "amplitude at or above alarm - execute immediately" };
      }
    } else {
      topTiming = { executeBy: null, recommendation: "no growth trend - schedule at convenience" };
    }
  }

  // Priority score for top fault
  let topPriority: { score: number; breakdown: string } | null = null;
  if (topRx) {
    const sevRatio = topAmplitude != null && topRx.severityZones.danger != null ? Math.min(topAmplitude / topRx.severityZones.danger, 1) : 0;
    const trendRatio = topTrend != null && topAmplitude != null && topAmplitude > 0 ? Math.min(Math.max(topTrend.delta, 0) / topAmplitude, 1) : 0;
    const dtRatio = pi?.downtimeCostPerDay != null ? Math.min(pi.downtimeCostPerDay / 10000, 1) : 0;
    const baseRatio = (6 - topRx.defaultPriority) / 5;
    const rawSum = _WEIGHTS.severity * sevRatio + _WEIGHTS.trend * trendRatio + _WEIGHTS.downtime * dtRatio + _WEIGHTS.base * baseRatio;
    const score = Math.round(rawSum * 100);
    const fmt = (v: number) => v.toFixed(4);
    topPriority = { score, breakdown: `sev: ${fmt(sevRatio)} x ${_WEIGHTS.severity} | trend: ${fmt(trendRatio)} x ${_WEIGHTS.trend} | dt: ${fmt(dtRatio)} x ${_WEIGHTS.downtime} | base: ${fmt(baseRatio)} x ${_WEIGHTS.base}` };
  }

  // Breakeven for top fault — costs required for a verdict; trend-only note when absent
  let topBreakeven: { verdict: string } | null = null;
  if (topRx) {
    const entry = opts.repairCosts?.[topFault?.title ?? ""] ?? null;
    const hasCosts = entry != null && entry.repair != null && entry.replacement != null && entry.replacement > 0;
    let rulDays: number | null = null;
    if (topTrend && topRx.severityZones.alarm != null && topTrend.delta > 0.005) {
      const runsToAlarm = (topRx.severityZones.alarm - topTrend.last) / topTrend.delta;
      if (Number.isFinite(runsToAlarm) && runsToAlarm > 0) rulDays = Math.round(runsToAlarm * avgInterval.days);
    }
    if (hasCosts) {
      const ratio = entry!.repair! / entry!.replacement!;
      topBreakeven = { verdict: rulDays != null ? (ratio >= 0.5 && rulDays < 365 ? "REPLACE" : "REPAIR") : "not time-critical" };
    } else {
      const trendNote = rulDays != null ? `; trend-only: ${rulDays}d to alarm` : "";
      topBreakeven = { verdict: `not entered (costs required)${trendNote}` };
    }
  }

  // Confidence from fault
  const confidencePercent = topFault?.confidencePercent ?? (topFault?.confidence != null ? topFault.confidence * 100 : null);

  const rawFaults = Array.isArray(a?.fault_list) ? a!.fault_list : [];
  const mappedFaults = rawFaults.filter((f) => f.title && getPrescription(f.title).isMapped);
  const faultTitles = mappedFaults.length > 0 ? mappedFaults.map((f) => f.title) : (a?.primary_fault ? [a.primary_fault] : []);

  return {
    assetTag: a?.asset_id ?? "",
    component: a?.component ?? "",
    faultTitle: faultTitles[0] ?? "Unspecified fault",
    severity: _mapSeverity(a?.severity),
    confidencePercent,
    healthScore: a?.health_score ?? null,
    healthScoreIsDefault,
    horizonHours: null,
    horizonDriver: null,
    horizonBasis: null,
    corroborationPercent: null,
    technologiesWithData: a?.analysis_type ? [a.analysis_type] : [],
    signOffStatus: a?.primary_fault ? "approved" : "pending",
    signOffEngineer: null,
    signOffAt: a?.created_at ?? a?.timestamp ?? null,
    recommendations: Array.isArray(a?.recommendations) ? a!.recommendations.map(String) : [],
    diagnosisId: a?.id ?? null,
    diagnosisAt: a?.timestamp ?? null,
    requiredParts: topRx?.parts?.map((p) => `${p.name} (${p.spec}) x${p.qty}`) ?? [],
    rationale: a?.summary ?? null,
    evidence: undefined,
    prescriptions: topRx ? [{ procedure: topRx.procedure, parts: topRx.parts, tools: topRx.tools, laborHours: topRx.laborHours }] : undefined,
    safety: topRx ? [topRx.safety] : undefined,
    timing: topTiming ? [topTiming] : undefined,
    priority: topPriority ?? undefined,
    breakeven: topBreakeven,
    planningInputs: pi,
    dictionaryVersion: DICTIONARY_VERSION,
    spectrumPeakProvenance,
  };
}

function _mapSeverity(raw: string | null | undefined): DiagnosisSeverity {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("high") || s.includes("crit") || s.includes("danger")) return "CRITICAL";
  if (s.includes("low") || s.includes("normal") || s.includes("good")) return "NORMAL";
  return "ANOMALY";
}
