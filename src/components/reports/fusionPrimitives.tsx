/**
 * Shared primitives for the Multi-Tech Fusion honesty surface.
 *
 * These are thin adapters over the canonical primitives in
 * ../McaResultsDashboard, which is the single rendering source for the
 * honesty design language. The adapters keep the prop contract MultiTechTab
 * was built against (n/m, missing: string[], per-technology readings) while
 * the markup is rendered by the canonical components.
 *
 * MissingRow — one-line honest row (icon + label + exact missing
 *   technologies/fields or the honest zero-fusion statement).
 * RecordedChip — n/m completeness tag carried by section headers.
 * ValueCard — dense per-technology value / units / verdict hierarchy with
 *   clear asset and timestamp tags.
 */

import {
  MissingRow as CanonicalMissingRow,
  RecordedChip as CanonicalRecordedChip,
  ValueCard as CanonicalValueCard
} from "../McaResultsDashboard";

export interface MissingRowProps {
  label: string;
  /** Exact missing technologies / fields, or the honest zero-fusion statement. */
  missing: string[];
  honestStatement?: string;
  /** Optional icon override; the canonical primitives render a neutral default. */
  icon?: string;
}

export function MissingRow({ label, missing, honestStatement, icon }: MissingRowProps) {
  return (
    <CanonicalMissingRow
      icon={icon ?? "⊖"}
      label={label}
      missing={honestStatement ?? missing.join(", ")}
    />
  );
}

export interface RecordedChipProps {
  n: number;
  m: number;
  label?: string;
}

export function RecordedChip({ n, m }: RecordedChipProps) {
  return <CanonicalRecordedChip present={n} required={m} />;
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
  const primary = readings[0];
  const tag = `${assetId}${
    recordedAt ? ` · ${new Date(recordedAt).toLocaleDateString()}` : " · not recorded"
  }`;
  const verdict = [
    severity ? String(severity) : null,
    healthScore != null ? `Health ${healthScore}/100` : null,
    tag
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <CanonicalValueCard
      label={technology || label}
      value={primary ? primary.value : "not recorded"}
      unit={primary?.unit}
      verdict={verdict}
    />
  );
}
