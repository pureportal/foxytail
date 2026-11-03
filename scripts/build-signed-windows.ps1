$ErrorActionPreference = 'Stop'
foreach ($setting in @('WINDOWS_CERTIFICATE_BASE64', 'WINDOWS_CERTIFICATE_PASSWORD', 'WINDOWS_TIMESTAMP_URL', 'RUNNER_TEMP')) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($setting))) {
        throw "Missing release setting: $setting"
    }
}
$timestamp = [Uri]$env:WINDOWS_TIMESTAMP_URL
if ($timestamp.Scheme -ne 'https' -or $timestamp.UserInfo -or $timestamp.Fragment) { throw 'Invalid timestamp service' }
$certificateFile = Join-Path $env:RUNNER_TEMP 'foxytail-release.pfx'
$configFile = Join-Path $env:RUNNER_TEMP 'foxytail-signing.json'
$certificate = $null
try {
    [IO.File]::WriteAllBytes($certificateFile, [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE_BASE64))
    $password = ConvertTo-SecureString $env:WINDOWS_CERTIFICATE_PASSWORD -AsPlainText -Force
    $certificate = Import-PfxCertificate -FilePath $certificateFile -CertStoreLocation 'Cert:\CurrentUser\My' -Password $password
    if (!$certificate.HasPrivateKey -or $certificate.NotAfter -le [DateTime]::UtcNow) { throw 'Invalid signing certificate' }
    @{ bundle = @{ windows = @{ certificateThumbprint = $certificate.Thumbprint; digestAlgorithm = 'sha256'; timestampUrl = $timestamp.AbsoluteUri; tsp = $true } } } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $configFile -Encoding utf8
    pnpm --dir apps/windows exec tauri build --config $configFile
    if ($LASTEXITCODE -ne 0) { throw 'Signed Windows build failed' }
    $artifacts = Get-ChildItem -LiteralPath 'apps/windows/src-tauri/target/release/bundle' -Recurse -File | Where-Object { $_.Extension -in @('.msi', '.exe') }
    if (!$artifacts) { throw 'No Windows installers produced' }
    foreach ($artifact in $artifacts) {
        $signature = Get-AuthenticodeSignature -LiteralPath $artifact.FullName
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $certificate.Thumbprint) {
            throw 'Windows installer signature verification failed'
        }
    }
} finally {
    if ($certificate) { Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($certificate.Thumbprint)" }
    if (Test-Path -LiteralPath $certificateFile) { Remove-Item -LiteralPath $certificateFile }
    if (Test-Path -LiteralPath $configFile) { Remove-Item -LiteralPath $configFile }
}
