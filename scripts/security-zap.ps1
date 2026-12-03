# scripts/security-zap.ps1
# OWASP ZAP baseline scan against the local server (PowerShell, Windows-compatible).
# Prerequisites: docker installed and running; the local server is up on $ZAP_TARGET (default http://localhost:3000).
# Writes zap-report.html (HTML) and zap-report.json (JSON) to the current directory.
$ErrorActionPreference = "Stop"

$target = if ($env:ZAP_TARGET) { $env:ZAP_TARGET } else { "http://localhost:3000" }
$htmlReport = "zap-report.html"
$jsonReport = "zap-report.json"

Write-Host "[security:zap] Target: $target"
Write-Host "[security:zap] Reports: $htmlReport, $jsonReport"

docker run --rm `
  -v "${PWD}:/zap/wrk/:rw" `
  ghcr.io/zaproxy/zaproxy:stable `
  zap-baseline.py `
    -t $target `
    -w $htmlReport `
    -r $htmlReport `
    -j `
    -a

exit $LASTEXITCODE
