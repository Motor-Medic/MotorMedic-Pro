/**
 * Stored per-point vibration workspace payload mapper.
 *
 * Extracted from GET /api/dashboard (server.ts) so the same mapping the API
 * serves can be exercised by a guarded live test against the DEMO tenant.
 * Every value is mapped from analysis_results.telemetry_data.vibration_workspace;
 * absent fields stay null so the UI renders verbatim "not recorded" / "withheld".
 * Tenant scoping is the caller's job: the query filters tenant_id = $1 from the
 * server session and passes only those rows here.
 */

export interface VibrationWorkspaceQuery {
  vmc?: unknown;
  vdt?: unknown;
  vbt?: unknown;
  vfc?: unknown;
}

export interface MappedVibrationWorkspace {
  vibrationWorkspace: any;
  vibrationFilters: Record<string, string | null>;
}

export function buildVibrationWorkspacePayload(
  rows: any[],
  assetNames: Map<string, string | null>,
  query: VibrationWorkspaceQuery
): MappedVibrationWorkspace {
      const num = (v: any): number | null =>
        v != null && Number.isFinite(Number(v)) ? Number(v) : null;
      const str = (v: any): string | null =>
        v != null && String(v).trim().length > 0 ? String(v) : null;
      const axisReading = (v: any) => ({
        velocityMmS: num(v?.velocityMmS),
        accelerationG: num(v?.accelerationG),
        temperatureC: num(v?.temperatureC)
      });
      const spectrum = (v: any): Array<{ frequency: number; amplitude: number | null; label: string | null }> =>
        Array.isArray(v)
          ? v
              .filter((bin: any) => bin && Number.isFinite(Number(bin.frequency)))
              .map((bin: any) => ({
                frequency: Number(bin.frequency),
                amplitude: num(bin.amplitude),
                label: str(bin.label)
              }))
          : [];
      const workspaceRes = { rows };
      const assetNames = assetNames;
      const seenAssets = new Set<string>();
      const points: any[] = [];
      for (const row of workspaceRes.rows) {
        const assetId = row.asset_id != null ? String(row.asset_id) : "";
        if (assetId === "" || seenAssets.has(assetId)) continue;
        const td = row.telemetry_data && typeof row.telemetry_data === "object" ? row.telemetry_data : {};
        const raw = td.vibration_workspace;
        const rawPoints = raw && Array.isArray(raw.points) ? raw.points : null;
        if (rawPoints == null) continue;
        seenAssets.add(assetId);
        for (const p of rawPoints) {
          if (!p || typeof p !== "object") continue;
          const pointId = str(p.pointId ?? p.point_id);
          if (pointId == null) continue;
          const rawRuns = Array.isArray(p.runs) ? p.runs : [];
          const runs = rawRuns
            .filter((r: any) => r && str(r.runId ?? r.run_id) != null)
            .map((r: any) => {
              const fftRaw = r.fft && typeof r.fft === "object" ? r.fft : {};
              const fft: Record<string, any> = {};
              for (const unit of ["velocity", "acceleration", "displacement", "enveloped"]) {
                const bins = spectrum(fftRaw[unit]);
                if (bins.length > 0) fft[unit] = bins;
              }
              return {
                runId: String(r.runId ?? r.run_id),
                timestamp: r.timestamp != null ? new Date(r.timestamp).toISOString() : null,
                rpm: num(r.rpm),
                rpmSource: str(r.rpmSource),
                axis: {
                  x: axisReading(r.axis?.x),
                  y: axisReading(r.axis?.y),
                  z: axisReading(r.axis?.z)
                },
                fft,
                waveform: Array.isArray(r.waveform)
                  ? r.waveform
                      .filter((w: any) => w && Number.isFinite(Number(w.time)) && Number.isFinite(Number(w.amplitude)))
                      .map((w: any) => ({ time: Number(w.time), amplitude: Number(w.amplitude) }))
                  : [],
                baselineSpectrum: Array.isArray(r.baselineSpectrum) ? spectrum(r.baselineSpectrum) : []
              };
            });
          points.push({
            pointId,
            assetId,
            assetName: assetNames.get(assetId) ?? str(p.assetName),
            location: str(p.location) ?? "",
            machineClass: str(p.machineClass),
            driveType: str(p.driveType),
            bearingType: str(p.bearingType),
            faultCategory: str(p.faultCategory),
            faultLabel: str(p.faultLabel),
            runningRpm: num(p.runningRpm),
            velocityMmS: num(p.velocityMmS),
            accelerationG: num(p.accelerationG),
            crestFactor: num(p.crestFactor),
            kurtosis: num(p.kurtosis),
            bearingModel: str(p.bearingModel),
            envelopeG: num(p.envelopeG),
            envelopeLimitG: num(p.envelopeLimitG),
            overallLimitMmS: num(p.overallLimitMmS),
            triaxial30d: Array.isArray(p.triaxial30d)
              ? p.triaxial30d
                  .filter((s: any) => s && typeof s === "object")
                  .map((s: any) => ({
                    timestamp: s.timestamp != null ? new Date(s.timestamp).toISOString() : null,
                    h: num(s.h),
                    v: num(s.v),
                    a: num(s.a)
                  }))
              : [],
            sensor:
              p.sensor && typeof p.sensor === "object"
                ? {
                    status: str(p.sensor.status),
                    batteryPercent: num(p.sensor.batteryPercent),
                    missedReading:
                      typeof p.sensor.missedReading === "boolean" ? p.sensor.missedReading : null,
                    lastReadingAt:
                      p.sensor.lastReadingAt != null
                        ? new Date(p.sensor.lastReadingAt).toISOString()
                        : null,
                    acknowledged:
                      typeof p.sensor.acknowledged === "boolean" ? p.sensor.acknowledged : null,
                    sampleRateHz: num(p.sensor.sampleRateHz)
                  }
                : null,
            runs,
            nameplate: p.nameplate && typeof p.nameplate === "object"
              ? {
                  motorHp: num(p.nameplate.motorHp),
                  motorKw: num(p.nameplate.motorKw),
                  rpm: num(p.nameplate.rpm),
                  bearingDeModel: str(p.nameplate.bearingDeModel),
                  bearingNdeModel: str(p.nameplate.bearingNdeModel),
                  mountingOrientation: str(p.nameplate.mountingOrientation)
                }
              : null,
            kinematics: p.kinematics && typeof p.kinematics === "object"
              ? {
                  poles: num(p.kinematics.poles),
                  gearTeeth: num(p.kinematics.gearTeeth),
                  blades: num(p.kinematics.blades),
                  orders: p.kinematics.orders && typeof p.kinematics.orders === "object"
                    ? {
                        bpfo: num(p.kinematics.orders.bpfo),
                        bpfi: num(p.kinematics.orders.bpfi),
                        bsf: num(p.kinematics.orders.bsf),
                        ftf: num(p.kinematics.orders.ftf)
                      }
                    : null
                }
              : null,
            maintenance: p.maintenance && typeof p.maintenance === "object"
              ? {
                  lastInspection:
                    p.maintenance.lastInspection != null
                      ? new Date(p.maintenance.lastInspection).toISOString()
                      : null,
                  openWorkOrders: num(p.maintenance.openWorkOrders)
                }
              : null
          });
        }
      }

      // VB1: server-validated filter dimensions. Values only narrow the stored,
      // tenant-scoped rows; an invalid or absent value is ignored (never invented).
      const rawVmc = String(query.vmc ?? "").trim();
      const rawVdt = String(query.vdt ?? "").trim();
      const rawVbt = String(query.vbt ?? "").trim();
      const rawVfc = String(query.vfc ?? "").trim();
      const filterKeys = [
        ["machineClass", rawVmc, /^(I|II|III|IV)$/],
        ["driveType", rawVdt, /^(VFD|fixed|direct-on-line)$/i],
        ["bearingType", rawVbt, /^[\w .\/+-]{1,40}$/],
        ["faultCategory", rawVfc, /^[\w .\/+-]{1,60}$/]
      ] as const;
      const active: Array<{ key: string; value: string }> = [];
      const optionValues = (key: string): string[] | null => {
        const values = new Set<string>();
        for (const point of points) {
          if (point[key] != null && String(point[key]).trim() !== "") values.add(String(point[key]));
        }
        return values.size > 0 ? [...values].sort() : null;
      };
      for (const [key, raw, pattern] of filterKeys) {
        if (raw === "" || !pattern.test(raw)) continue;
        const match = points.find(
          (point: any) => point[key] != null && String(point[key]).toLowerCase() === raw.toLowerCase()
        );
        if (match == null) continue;
        const canonical = String(match[key]);
        vibrationFilters[key] = canonical;
        active.push({ key, value: raw.toLowerCase() });
      }
      const filteredPoints = points.filter((point: any) =>
        active.every(
          (entry) =>
            point[entry.key] != null && String(point[entry.key]).toLowerCase() === entry.value
        )
      );
      vibrationWorkspace = {
        points: filteredPoints,
        limitsRecorded: filteredPoints.some(
          (point: any) =>
            (point.overallLimitMmS != null && point.velocityMmS != null) ||
            (point.envelopeLimitG != null && point.envelopeG != null)
        ),
        // Option lists come from the UNFILTERED tenant-scoped rows so a user can
        // always switch a dimension; null => dimension not recorded (disabled UI).
        filterOptions: {
          machineClass: optionValues("machineClass"),
          driveType: optionValues("driveType"),
          bearingType: optionValues("bearingType"),
          faultCategory: optionValues("faultCategory")
        }
      };
    } catch (err) {
      console.error("[dashboard] vibration workspace failed:", err);
    }


  return { vibrationWorkspace, vibrationFilters };
}
