import React from "react";
import {
  ISO_MACHINE_CLASS_OPTIONS,
  VIBRATION_FILTER_LABEL,
  type VibrationFilterKey,
  type VibrationFilterState
} from "../../lib/vibration/vibrationWorkspace";

const DIMENSIONS: VibrationFilterKey[] = [
  "machineClass",
  "driveType",
  "bearingType",
  "faultCategory"
];

export interface VibrationFilterBarProps {
  options: Partial<Record<VibrationFilterKey, string[] | null>> | null | undefined;
  filters: VibrationFilterState;
  onChange: (next: VibrationFilterState) => void;
}

/**
 * VB1 filter ribbon. Dimensions with no stored values render disabled with the
 * verbatim reason "not recorded" — options are never invented. Selections are
 * URL-synced by the parent and re-queried server-side (tenant-scoped).
 */
export default function VibrationFilterBar({ options, filters, onChange }: VibrationFilterBarProps) {
  return (
    <div
      className="flex flex-wrap items-end gap-3 border-b border-white/10 pb-3"
      role="group"
      aria-label="Vibration filters"
    >
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 self-center">
        Vibration filters
      </span>
      {DIMENSIONS.map((key) => {
        const stored = options?.[key] ?? null;
        const disabled = stored == null || stored.length === 0;
        const values =
          key === "machineClass"
            ? ISO_MACHINE_CLASS_OPTIONS.filter((cls) => (stored ?? []).includes(cls))
            : stored ?? [];
        const label = VIBRATION_FILTER_LABEL[key];
        return (
          <div key={key} className="flex flex-col gap-0.5 text-[9px] text-slate-500">
            <span className="font-semibold uppercase tracking-wider">{label}</span>
            <select
              aria-label={label}
              disabled={disabled}
              value={filters[key] ?? ""}
              title={disabled ? `${label} not recorded — filter disabled` : `${label} — stored values only`}
              onChange={(event) => {
                const value = event.target.value;
                onChange({ ...filters, [key]: value === "" ? null : value });
              }}
              className={`min-w-[118px] rounded border px-1.5 py-0.5 text-[10px] focus-visible:ring-2 focus-visible:ring-yellow-500 ${
                disabled
                  ? "border-white/10 bg-slate-950 text-slate-500"
                  : "border-white/20 bg-slate-800 text-slate-100"
              }`}
            >
              {disabled ? (
                <option value="">not recorded</option>
              ) : (
                <>
                  <option value="">All{key === "machineClass" ? " groups" : ""}</option>
                  {values.map((value) => (
                    <option key={value} value={value}>
                      {key === "machineClass" ? `Group ${value} (ISO 20816)` : value}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>
        );
      })}
      {Object.values(filters).some((value) => value != null) && (
        <button
          type="button"
          onClick={() => onChange({ machineClass: null, driveType: null, bearingType: null, faultCategory: null })}
          className="mb-0.5 rounded border border-white/20 px-2 py-0.5 text-[9px] font-bold text-slate-300 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
