$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location (Join-Path $PSScriptRoot '..')
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = "docs/deploy-$stamp.log"
$zip = ".data/support-chat-$stamp.zip"
New-Item -ItemType Directory -Force .data | Out-Null
function Write-ReleaseLog([string]$line) {
  "$(Get-Date -Format o) $line" | Tee-Object -FilePath $log -Append
}
function Invoke-ReleaseStep([string]$exe, [string[]]$arguments) {
  Write-ReleaseLog "> $exe $arguments"
  $savedPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    & $exe @arguments 2>&1 | ForEach-Object { "$_" | Tee-Object -FilePath $log -Append }
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $savedPreference
  }
  if ($exitCode -ne 0) { throw "$exe exited with $exitCode" }
}
try {
  Write-ReleaseLog 'Raptee Support | staging | ap-south-1 | local release preparation'
  Invoke-ReleaseStep node @('--version')
  Invoke-ReleaseStep npm.cmd @('--version')
  Invoke-ReleaseStep npm.cmd @('test')
  Invoke-ReleaseStep npm.cmd @('run','build')
  Invoke-ReleaseStep tar (@('-a','-cf',$zip) + @('app','src','public','Dockerfile','.dockerignore','package.json','package-lock.json','tsconfig.json','next-env.d.ts','next.config.ts','instrumentation.ts'))
  Write-ReleaseLog "> tar -tf $zip"
  $entries = tar -tf $zip
  if ($LASTEXITCODE -ne 0 -or $entries -match '(^|/)(\.env[^/]*|\.aws|\.git|\.data|node_modules|\.next|.*\.(pem|key|pfx))(/|$)' -or 'Dockerfile' -notin $entries -or 'src/ui/MessageInfo.tsx' -notin $entries) {throw 'Archive verification failed'}
  Write-ReleaseLog "$($entries.Count) entries checked. Dockerfile and MessageInfo present."
  Write-ReleaseLog "> Get-FileHash -Algorithm SHA256 $zip"
  $hash = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLowerInvariant()
  Write-ReleaseLog "READY $zip SHA256 $hash"
} catch { Write-ReleaseLog "FAILED $_"; throw }



