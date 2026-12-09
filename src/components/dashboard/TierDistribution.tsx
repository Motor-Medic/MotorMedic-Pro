import React from "react";

export interface TierBand {
  name: string;   // card + segment label, e.g. "Zone A" / "Normal" / "Class A"
  count: number;
  hue: string;    // solid fill tailwind class, e.g. "bg-green-600 border-green-600/60"
}

export type TierProvenance = "measured" | "default score" | "withheld";

const PROVENANCE_LABEL: Record<TierProvenance, string> = {
  "measured": "MEASURED",
  "default score": "DEFAULT SCORE",
  "withheld": "WITHHELD"
};

const CARD = "rounded-lg border p-3 text-center";
const BAR_SEG = "flex items-center justify-center min-w-0";
const LABEL = "text-[10px] font-bold uppercase tracking-wide px-1 truncate";

function tierCard({ name, count, hue }: TierBand, solid: boolean) {
  const muted = count === 0;
  const fill = muted
    ? "border border-white/20 bg-slate-800/50"
    : `${hue} border border-white/60`;
  const textColor = muted ? "text-slate-500" : "text-slate-900";
  const countColor = muted ? "text-slate-300" : "text-slate-900";
  return (
    <div key={name} className={`${CARD} ${fill} ${textColor}`}>
      <p className={`text-2xl font-bold font-mono mb-1 ${countColor}`}>{count}</p>
      <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${textColor}`}>{name}</p>
    </div>
  );
}

export default function TierDistribution({
  tiers,
  withheldCount,
  scoredCount,
  provenance,
  boundariesText,
  unitLabel
}: {
  tiers: TierBand[];
  withheldCount: number;
  scoredCount: number;
  provenance: TierProvenance;
  boundariesText: string | null;
  unitLabel: string;
}) {
  const tiered = tiers.reduce((s, t) => s + t.count, 0);
  const denom = scoredCount > 0 ? scoredCount : 1;

  return (
    <div className="space-y-3">
      {/* S3: boundaries line (real thresholds) when recorded, else WITHHELD chip */}
      {boundariesText ? (
        <p className="text-[9px] text-slate-400 leading-snug">{boundariesText}</p>
      ) : (
        <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-400">
          withheld
        </span>
      )}

      {/* S2: segmented bar — tier-hue segments + neutral-slate WITHHELD segment, direct count labels */}
      <div className="h-10 rounded-lg overflow-hidden flex border border-white/10 mb-1">
        {tiers.map((t) => {
          const width = denom > 0 ? (t.count / denom) * 100 : 0;
          const showLabel = t.count > 0 && t.count / denom >= 0.08;
          return (
            <div
              key={t.name}
              className={`${t.hue} border border-white/60 ${BAR_SEG}`}
              style={{ width: `${width}%`, minWidth: t.count > 0 ? 8 : 0 }}
              title={`${t.name}: ${t.count}`}
            >
              {showLabel && (
                <span className={`text-slate-950 ${LABEL}`}>{t.name} {t.count}</span>
              )}
            </div>
          );
        })}
        {withheldCount > 0 && (
          <div
            className="bg-slate-600 border border-slate-700/60 flex items-center justify-center min-w-0"
            style={{ width: `${(withheldCount / denom) * 100}%`, minWidth: 8 }}
            title={`Withheld: ${withheldCount}`}
          >
            <span className={`text-slate-300 ${LABEL}`}>Withheld {withheldCount}</span>
          </div>
        )}
        {scoredCount === 0 && (
          <div className="bg-slate-600 border border-slate-700/60 flex items-center justify-center w-full">
            <span className={`text-slate-300 ${LABEL}`}>WITHHELD — no scored samples</span>
          </div>
        )}
        {/* S2: provenance chip — identical shape/size, right end of bar */}
        <span className="ml-2 shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 border border-slate-700/60 px-2 py-0.5 rounded bg-slate-900/60">
          {PROVENANCE_LABEL[provenance]}
        </span>
      </div>

      {/* S1/S2: four tier cards — solid + dark text when count>0; muted + bright text when 0 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {tiers.map((t) => tierCard(t, t.count > 0))}
      </div>

      {/* S3: reconciling line beneath the cards */}
      <p className="text-[9px] text-slate-400 leading-snug font-mono">
        {scoredCount > 0 ? `${scoredCount} scored = ${tiered} tiered + ${withheldCount} withheld` : "No scored samples — tier distribution withheld."}
      </p>
    </div>
  );
}
