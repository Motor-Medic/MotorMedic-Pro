import React from "react";
import type { VibrationKpiSummary } from "../../lib/vibration/vibrationWorkspace";

export type VibrationKpiFocus = "sensors" | "alarms" | "stages" | "unacknowledged";

export interface VibrationKpiCardsProps {
  summary: VibrationKpiSummary;
  focus: VibrationKpiFocus | null;
  onFocus: (focus: VibrationKpiFocus | null) => void;
}

function Card({
  id,
  title,
  value,
  detail,
  drillable,
  active,
  onClick
}: {
  id: VibrationKpiFocus;
  title: string;
  value: React.ReactNode;
  detail: React.ReactNode;
  drillable: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-kpi={id}
      aria-pressed={active}
      disabled={!drillable}
      onClick={onClick}
      className={`min-h-[92px] rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-white ${
        drillable ? "cursor-pointer hover:bg-white/5" : "cursor-default"
      } ${active ? "border-cyan-400/70 bg-cyan-400/10" : "border-white/10 bg-slate-950/40"}`}
    >
      <p className="text-xl font-bold font-mono text-slate-100 leading-tight">{value}</p>
      <p className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
      <p className="mt-1 text-[9px] leading-snug text-slate-500">{detail}</p>
    </button>
  );
}

/**
 * VB2 KPI cards. Every count is computed from stored fields only; a card whose
 * evidence is absent renders the verbatim "not recorded" value and is not
 * drillable (never an invented zero). Clicking a drillable card filters the
 * triage table to the matching stored rows.
 */
export default function VibrationKpiCards({ summary, focus, onFocus }: VibrationKpiCardsProps) {
  const sensors = summary.sensors;
  const alarms = summary.alarms;
  const stages = summary.stages;
  const unack = summary.unacknowledged;

  const sensorsDrillable = sensors.connected != null || sensors.batteryLow != null || sensors.missed != null;
  const alarmsDrillable = alarms.overallExceedances != null || alarms.envelopeBreaches != null;
  const stagesDrillable = stages.counts[1] != null;
  const unackDrillable = unack.count != null;

  const toggle = (id: VibrationKpiFocus, drillable: boolean) => {
    if (!drillable) return;
    onFocus(focus === id ? null : id);
  };

  return (
    <section aria-label="Vibration KPIs" className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <Card
        id="sensors"
        title="Sensors online / synced"
        value={sensors.connected != null ? sensors.connected : "not recorded"}
        detail={
          <>
            Battery low: {sensors.batteryLow != null ? sensors.batteryLow : "not recorded"} · Missed:{" "}
            {sensors.missed != null ? sensors.missed : "not recorded"}
          </>
        }
        drillable={sensorsDrillable}
        active={focus === "sensors"}
        onClick={() => toggle("sensors", sensorsDrillable)}
      />
      <Card
        id="alarms"
        title="ISO / spectral alarms"
        value={
          alarms.overallExceedances != null || alarms.envelopeBreaches != null
            ? `${alarms.overallExceedances != null ? alarms.overallExceedances : "not recorded"} / ${
                alarms.envelopeBreaches != null ? alarms.envelopeBreaches : "not recorded"
              }`
            : "not recorded"
        }
        detail={
          alarms.limitsRecorded
            ? "Overall limit exceedances / narrowband envelope breaches (stored limits)."
            : "Stored limit values not recorded — alarms withheld."
        }
        drillable={alarmsDrillable}
        active={focus === "alarms"}
        onClick={() => toggle("alarms", alarmsDrillable)}
      />
      <Card
        id="stages"
        title="Bearing fault stages 1–4"
        value={
          stages.counts[1] != null
            ? `1:${stages.counts[1]} 2:${stages.counts[2]} 3:${stages.counts[3]} 4:${stages.counts[4]}`
            : "not recorded"
        }
        detail={
          stages.counts[1] != null
            ? "Rule-derived from stored envelope/kurtosis — not an ML score."
            : "Stored envelope limit and kurtosis not recorded — stages withheld."
        }
        drillable={stagesDrillable}
        active={focus === "stages"}
        onClick={() => toggle("stages", stagesDrillable)}
      />
      <Card
        id="unacknowledged"
        title="Unacknowledged readings"
        value={unack.count != null ? unack.count : "not recorded"}
        detail={unack.count != null ? unack.basis : "Stored acknowledgement flag not recorded."}
        drillable={unackDrillable}
        active={focus === "unacknowledged"}
        onClick={() => toggle("unacknowledged", unackDrillable)}
      />
    </section>
  );
}
