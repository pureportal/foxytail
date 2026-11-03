$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowControlsVerification {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Point { public int X, Y; }
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")]
    public static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")]
    public static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32.dll")]
    public static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")]
    public static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr window, int command);
}
'@

$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$directory = Join-Path $taskRoot ('test-results\windows-controls\' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $directory -Force | Out-Null
$executable = Join-Path $taskRoot 'apps\windows\src-tauri\target\debug\foxytail-windows.exe'
$start = [Diagnostics.ProcessStartInfo]::new($executable)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
$start.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = Join-Path $directory 'profile'
$application = [Diagnostics.Process]::Start($start)
$window = $null

function Wait-Condition([scriptblock]$Predicate, [string]$Failure) {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while ([DateTime]::UtcNow -lt $deadline) {
        if (& $Predicate) { return }
        Start-Sleep -Milliseconds 100
    }
    throw $Failure
}

function Invoke-Control([string]$Name) {
    $condition = [System.Windows.Automation.AndCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $Name),
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
    )
    Wait-Condition { $null -ne $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition) } "Control missing: $Name"
    $control = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
    ([System.Windows.Automation.InvokePattern]$control.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}

try {
    Wait-Condition { $application.Refresh(); $application.MainWindowTitle -eq 'Foxytail' } 'Windows client did not open.'
    $handle = $application.MainWindowHandle
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $ready = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Connect to server')
    Wait-Condition { $null -ne $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $ready) } 'Windows client did not load.'
    $style = [WindowControlsVerification]::GetWindowLong($handle, -16)
    $outer = [WindowControlsVerification+Rect]::new()
    $client = [WindowControlsVerification+Rect]::new()
    $origin = [WindowControlsVerification+Point]::new()
    [WindowControlsVerification]::GetWindowRect($handle, [ref]$outer) | Out-Null
    [WindowControlsVerification]::GetClientRect($handle, [ref]$client) | Out-Null
    [WindowControlsVerification]::ClientToScreen($handle, [ref]$origin) | Out-Null
    if ($origin.X -ne $outer.Left -or $origin.Y -ne $outer.Top -or $client.Right -ne ($outer.Right - $outer.Left) -or $client.Bottom -ne ($outer.Bottom - $outer.Top)) {
        throw 'The client area does not fill the native window.'
    }
    if (($style -band 0x00040000) -eq 0) { throw 'Window resizing is disabled.' }
    Invoke-Control 'Maximize window'
    Wait-Condition { [WindowControlsVerification]::IsZoomed($handle) } 'Maximize failed.'
    Invoke-Control 'Restore window'
    Wait-Condition { -not [WindowControlsVerification]::IsZoomed($handle) } 'Restore failed.'
    Invoke-Control 'Minimize window'
    Wait-Condition { [WindowControlsVerification]::IsIconic($handle) } 'Minimize failed.'
    [WindowControlsVerification]::ShowWindow($handle, 9) | Out-Null
    Wait-Condition { -not [WindowControlsVerification]::IsIconic($handle) } 'Restore after minimize failed.'
    Invoke-Control 'Close window'
    Wait-Condition { $application.HasExited } 'Close failed.'
    $result = @{ passed = $true; checks = @('native borders removed', 'resizing enabled', 'maximize', 'restore', 'minimize', 'close') }
    $result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory 'results.json')
    $result | ConvertTo-Json
} catch {
    if ($window) {
        $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) |
            ForEach-Object { $_.Current.Name } | Where-Object { $_ } |
            Set-Content -LiteralPath (Join-Path $directory 'failure.txt')
    }
    Write-Output "Verification artifacts: $directory"
    throw
} finally {
    if (-not $application.HasExited) { $application.Kill() }
    $application.Dispose()
}
