param(
    [Parameter(Mandatory)][string]$Origin,
    [Parameter(Mandatory)][string]$ServerId,
    [Parameter(Mandatory)][string]$ArtifactDirectory,
    [switch]$RejectCertificate
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class WindowsQualificationCredentials {
    [DllImport("advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool Read(string target, uint type, uint flags, out IntPtr credential);
    [DllImport("advapi32.dll", EntryPoint="CredDeleteW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool Delete(string target, uint type, uint flags);
    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr credential);
    public static bool Exists(string target) {
        IntPtr credential;
        if (Read(target, 1, 0, out credential)) { CredFree(credential); return true; }
        int error = Marshal.GetLastWin32Error();
        if (error == 1168) return false;
        throw new Win32Exception(error);
    }
    public static void Remove(string target) {
        if (Delete(target, 1, 0)) return;
        int error = Marshal.GetLastWin32Error();
        if (error != 1168) throw new Win32Exception(error);
    }
}
'@

$serverOrigin = [uri]$Origin
if ($serverOrigin.Scheme -ne 'https' -or $serverOrigin.Host -ne '127.0.0.1' -or $serverOrigin.PathAndQuery -ne '/' -or $serverOrigin.Fragment -or $serverOrigin.UserInfo) {
    throw 'Use the isolated HTTPS loopback fixture origin.'
}
$serverIdentity = ([guid]::Parse($ServerId)).ToString()
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$artifactRoot = [IO.Path]::GetFullPath((Join-Path $taskRoot 'test-results\windows-accessibility')) + '\'
$ArtifactDirectory = [IO.Path]::GetFullPath($ArtifactDirectory)
if (-not $ArtifactDirectory.StartsWith($artifactRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep accessibility artifacts in the qualification directory.'
}
New-Item -ItemType Directory -Force -Path $ArtifactDirectory | Out-Null
$executable = Join-Path $taskRoot 'apps\windows\src-tauri\target\release\foxytail-windows.exe'
$sha = [Security.Cryptography.SHA256]::Create()
try { $addressHash = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Origin)) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
$credentialTarget = "${serverIdentity}:${addressHash}.Foxytail"
if ([WindowsQualificationCredentials]::Exists($credentialTarget)) { throw 'The isolated fixture already has a credential.' }
if (-not $env:NATIVE_TEST_TLS_CA) { throw 'Set NATIVE_TEST_TLS_CA to the isolated fixture CA.' }
$pem = Get-Content -Raw -LiteralPath $env:NATIVE_TEST_TLS_CA
$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new([Convert]::FromBase64String(($pem -replace '-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s', '')))
$constraints = $certificate.Extensions | Where-Object { $_ -is [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension] }
if (-not $constraints.CertificateAuthority -or $certificate.HasPrivateKey) { throw 'Use a public CA certificate.' }
$store = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
$store.Open([Security.Cryptography.X509Certificates.OpenFlags]::ReadOnly)
$trustedBefore = $store.Certificates.Find([Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint, $certificate.Thumbprint, $false).Count -gt 0
$application = $null
$window = $null
$failures = @()
$evidence = @{
    executableSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $executable).Hash.ToLowerInvariant()
    origin = $Origin
    serverId = $serverIdentity
    certificateThumbprint = $certificate.Thumbprint
    userTrustAlreadyPresent = $trustedBefore
    checks = @()
}

function Find-Control([string]$Name, [System.Windows.Automation.ControlType]$Type) {
    $condition = [System.Windows.Automation.AndCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $Name),
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $Type))
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($application.HasExited) { throw 'The packaged application exited during verification.' }
        $element = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
        if ($element) { return $element }
        Start-Sleep -Milliseconds 100
    }
    throw "The packaged control was unavailable: $Name"
}

function Invoke-Control([string]$Name) {
    $element = Find-Control $Name ([System.Windows.Automation.ControlType]::Button)
    ([System.Windows.Automation.InvokePattern]$element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}

function Set-Input([string]$Name, [string]$Value) {
    $element = Find-Control $Name ([System.Windows.Automation.ControlType]::Edit)
    ([System.Windows.Automation.ValuePattern]$element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)).SetValue($Value)
}

function Confirm-Phase([string]$Phase) {
    Set-Content -Encoding utf8 -LiteralPath (Join-Path $ArtifactDirectory 'phase.txt') -Value $Phase
    $acknowledgement = Join-Path $ArtifactDirectory ($Phase + '.ack')
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    while (-not (Test-Path -LiteralPath $acknowledgement)) {
        if ([DateTime]::UtcNow -ge $deadline) { throw "Server assertions did not acknowledge $Phase." }
        Start-Sleep -Milliseconds 100
    }
}

function Connect-SavedAddress {
    $list = Find-Control 'Saved servers' ([System.Windows.Automation.ControlType]::List)
    $buttons = $list.FindAll([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button))
    $candidates = @($buttons | Where-Object { $_.Current.Name.Contains($Origin) -and -not $_.Current.Name.StartsWith('Forget ') })
    if ($candidates.Count -ne 1) { throw 'The saved fixture address is ambiguous or absent.' }
    ([System.Windows.Automation.InvokePattern]$candidates[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}

try {
    if ($RejectCertificate -and $trustedBefore) { throw 'Use an untrusted fixture CA for the certificate-rejection case.' }
    if (-not $RejectCertificate -and -not $trustedBefore) { throw 'The positive Windows workflow requires a fixture CA already trusted by this user.' }
    $start = [Diagnostics.ProcessStartInfo]::new($executable)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
    $start.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = Join-Path $ArtifactDirectory 'profile'
    $application = [Diagnostics.Process]::Start($start)
    $evidence.processId = $application.Id
    $condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $application.Id)
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while (-not $window -and [DateTime]::UtcNow -lt $deadline) {
        if ($application.HasExited) { throw 'The packaged application exited before startup.' }
        $window = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $condition)
        if (-not $window) { Start-Sleep -Milliseconds 100 }
    }
    if (-not $window) { throw 'The packaged application window did not appear.' }
    $field = Find-Control 'Server address' ([System.Windows.Automation.ControlType]::Edit)
    if (([System.Windows.Automation.ValuePattern]$field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)).Current.Value -ne '') { throw 'The isolated profile was not empty.' }
    $evidence.checks += 'packaged startup with an isolated empty profile'
    Set-Input 'Server address' 'ftp://example.invalid'
    Invoke-Control 'Connect'
    Find-Control 'Enter an HTTPS server URL' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    if (-not $field.Current.IsEnabled) { throw 'Invalid-address recovery left the form unavailable.' }
    $evidence.checks += 'native accessible input and invalid-address recovery'
    Set-Input 'Server address' $Origin
    Invoke-Control 'Connect'
    if ($RejectCertificate) {
        Find-Control 'Could not reach the server. Check the address and that the server is running.' ([System.Windows.Automation.ControlType]::Text) | Out-Null
        if ([WindowsQualificationCredentials]::Exists($credentialTarget)) { throw 'Certificate rejection stored a native credential.' }
        Confirm-Phase 'certificate-rejected'
        $evidence.checks += 'untrusted HTTPS certificate is rejected before pairing or credential storage'
        $evidence.certificateRejected = $true
        Set-Input 'Server address' ''
        if (-not (Find-Control 'Connect' ([System.Windows.Automation.ControlType]::Button)).Current.IsEnabled) { throw 'Certificate rejection left the form unavailable.' }
        $evidence.checks += 'certificate rejection retains an editable connection form'
    } else {
    Find-Control 'Library' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    Find-Control 'Synthetic Movie' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    if (-not [WindowsQualificationCredentials]::Exists($credentialTarget)) { throw 'Pairing did not store its native credential.' }
    $evidence.checks += 'real HTTPS pairing, library data and native credential storage'
    Confirm-Phase 'paired'
    Invoke-Control 'Servers'
    Connect-SavedAddress
    Find-Control 'Library' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    Confirm-Phase 'reconnected'
    $evidence.checks += 'saved native credential reconnects without another device session and relocks a residual grant'
    Invoke-Control 'Sign out'
    Find-Control 'Sign in' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    if ([WindowsQualificationCredentials]::Exists($credentialTarget)) { throw 'Sign-out retained the native credential.' }
    Confirm-Phase 'signed-out'
    $evidence.checks += 'sign-out removes the actual credential and retires the device session'
    Invoke-Control 'Servers'
    Connect-SavedAddress
    Find-Control 'Pair device' ([System.Windows.Automation.ControlType]::Text) | Out-Null
    Confirm-Phase 'new-pairing'
    $evidence.checks += 'reconnecting after sign-out requires a new pairing'
    }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $executable).Hash.ToLowerInvariant() -ne $evidence.executableSha256) { throw 'The executable changed during verification.' }
} catch {
    $failures += $_.Exception.Message
} finally {
    if ($window -and $application -and -not $application.HasExited) {
        try {
            $nodes = @($window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object {
                @{ name = $_.Current.Name; type = $_.Current.ControlType.ProgrammaticName; offscreen = $_.Current.IsOffscreen }
            })
            $nodes | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $ArtifactDirectory 'tree.json')
        } catch { $failures += $_.Exception.Message }
    }
    try { if ($application -and -not $application.HasExited) { & taskkill.exe /PID $application.Id /T /F | Out-Null } } catch { $failures += $_.Exception.Message }
    try { [WindowsQualificationCredentials]::Remove($credentialTarget) } catch { $failures += $_.Exception.Message }
    try {
        $trustedAfter = $store.Certificates.Find([Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint, $certificate.Thumbprint, $false).Count -gt 0
        $evidence.userTrustRestored = $trustedAfter -eq $trustedBefore
        if (-not $evidence.userTrustRestored) { throw 'The test certificate trust was not restored.' }
    } catch { $failures += $_.Exception.Message }
    $store.Close()
    $certificate.Dispose()
    $evidence.failures = $failures
    $evidence | ConvertTo-Json -Depth 7 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $ArtifactDirectory 'verification.json')
}
if ($failures.Count) { throw ($failures -join [Environment]::NewLine) }
Write-Output 'Packaged Windows accessibility and real-service checks passed.'
