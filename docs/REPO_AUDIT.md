# Repo Audit — Pass 30A (auditRepo.mjs)

Generated: 2026-12-14T23:40:10.686Z | scanner: scripts/auditRepo.mjs (node fs/path only)
Total hits: 52 | HIGH: 0 | exit code: 0

## Counts per rule
| rule | HIGH | MED | LOW |
|------|------|-----|-----|
| R08 | 0 | 21 | 0 |
| R11 | 0 | 31 | 0 |

## HIGH findings
| file:line | rule | severity | evidence | disposition |
|-----------|------|----------|----------|-------------|

## MED findings (disposition: KEEP-FIX-LATER)
| file:line | rule | severity | evidence | disposition |
|-----------|------|----------|----------|-------------|
| src/app/api/analyze-thermography/route.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/app/api/analyze-ultrasound/route.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/app/api/analyze-vibration/route.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/AnalysisReport.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/dashboard/VibrationFilterBar.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/dashboard/VibrationKpiCards.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/dashboard/VibrationTriageTable.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/diagnostics/KinematicsSpecsSection.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/diagnostics/MeasurementMetadataSection.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/diagnostics/TelemetryContextSection.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/MountingPlanner.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/OilResultsDashboard.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/SpecsValidation.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/ThermographyResultsDashboard.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/components/UltrasoundResultsDashboard.tsx:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/analyzeThermalImage.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/analyzeVibrationQwen.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/diagnostics/sampleSpectralData.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/vibration/vibrationDataGenerator.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/vibration/workspacePayload.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| scripts/capture-vision-responses.ts:1 | R08 | MED | file exports but is never imported anywhere | KEEP-FIX-LATER |
| src/lib/assessmentWizard.test.ts:116 | R11 | MED | duplicated block (>40 lines) also at src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/bearingCalc.test.ts:108 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/goodCatches.test.ts:110 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/importBatch.test.ts:90 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/multiTenantIsolation.test.ts:94 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/notifications.test.ts:117 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/reportsRouteIsolation.test.ts:101 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/roles.test.ts:109 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/routeCheckout.test.ts:113, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/routeCheckout.test.ts:113 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/tenantInvites.test.ts:124 | KEEP-FIX-LATER |
| src/lib/tenantInvites.test.ts:124 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:116, src/lib/bearingCalc.test.ts:108, src/lib/goodCatches.test.ts:110, src/lib/importBatch.test.ts:90, src/lib/multiTenantIsolation.test.ts:94, src/lib/notifications.test.ts:117, src/lib/reportsRouteIsolation.test.ts:101, src/lib/roles.test.ts:109, src/lib/routeCheckout.test.ts:113 | KEEP-FIX-LATER |
| src/lib/assessmentWizard.test.ts:117 | R11 | MED | duplicated block (>40 lines) also at src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/bearingCalc.test.ts:109 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/goodCatches.test.ts:111 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/importBatch.test.ts:91 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/multiTenantIsolation.test.ts:95 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/notifications.test.ts:118 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/reportsRouteIsolation.test.ts:102 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/roles.test.ts:110 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/routeCheckout.test.ts:114, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/routeCheckout.test.ts:114 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/tenantInvites.test.ts:125 | KEEP-FIX-LATER |
| src/lib/tenantInvites.test.ts:125 | R11 | MED | duplicated block (>40 lines) also at src/lib/assessmentWizard.test.ts:117, src/lib/bearingCalc.test.ts:109, src/lib/goodCatches.test.ts:111, src/lib/importBatch.test.ts:91, src/lib/multiTenantIsolation.test.ts:95, src/lib/notifications.test.ts:118, src/lib/reportsRouteIsolation.test.ts:102, src/lib/roles.test.ts:110, src/lib/routeCheckout.test.ts:114 | KEEP-FIX-LATER |
| src/lib/maintenance/prescriptiveDictionary.ts:265 | R11 | MED | duplicated block (>40 lines) also at src/lib/maintenance/prescriptiveDictionary.ts:288, src/lib/maintenance/prescriptiveDictionary.ts:311 | KEEP-FIX-LATER |
| src/lib/maintenance/prescriptiveDictionary.ts:288 | R11 | MED | duplicated block (>40 lines) also at src/lib/maintenance/prescriptiveDictionary.ts:265, src/lib/maintenance/prescriptiveDictionary.ts:311 | KEEP-FIX-LATER |
| src/lib/maintenance/prescriptiveDictionary.ts:311 | R11 | MED | duplicated block (>40 lines) also at src/lib/maintenance/prescriptiveDictionary.ts:265, src/lib/maintenance/prescriptiveDictionary.ts:288 | KEEP-FIX-LATER |
| server.ts:3167 | R11 | MED | duplicated block (>40 lines) also at server.ts:3186 | KEEP-FIX-LATER |
| server.ts:3186 | R11 | MED | duplicated block (>40 lines) also at server.ts:3167 | KEEP-FIX-LATER |
| server.ts:15842 | R11 | MED | duplicated block (>40 lines) also at server.ts:15952 | KEEP-FIX-LATER |
| server.ts:15952 | R11 | MED | duplicated block (>40 lines) also at server.ts:15842 | KEEP-FIX-LATER |
| server.ts:15875 | R11 | MED | duplicated block (>40 lines) also at server.ts:15984 | KEEP-FIX-LATER |
| server.ts:15984 | R11 | MED | duplicated block (>40 lines) also at server.ts:15875 | KEEP-FIX-LATER |
| server.ts:20118 | R11 | MED | duplicated block (>40 lines) also at server.ts:20128 | KEEP-FIX-LATER |
| server.ts:20128 | R11 | MED | duplicated block (>40 lines) also at server.ts:20118 | KEEP-FIX-LATER |

---
*R08/R09/R10/R11 flagged only (MED). R01/R02/R03/R04/R05/R06/R07/R12 HIGH must be fixed in pass 30B..*
