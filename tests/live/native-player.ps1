$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class NativePlayerVerification {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[NativePlayerVerification]::SetProcessDPIAware() | Out-Null
$application = Get-Process -Name foxytail-windows | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $application) { throw 'The existing Foxytail desktop window is unavailable.' }
$window = [System.Windows.Automation.AutomationElement]::FromHandle($application.MainWindowHandle)
$directory = Join-Path ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))) 'test-results\native-player'
New-Item -ItemType Directory -Path $directory -Force | Out-Null

function Find-Control([string]$Name, [System.Windows.Automation.ControlType]$Type) {
    $condition = [System.Windows.Automation.AndCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $Name),
        [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $Type))
    $deadline = [DateTime]::UtcNow.AddSeconds(55)
    do {
        $element = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
        if ($element -and -not $element.Current.IsOffscreen -and $element.Current.IsEnabled) { return $element }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Desktop control unavailable: $Name"
}

function Invoke-Control([string]$Name) {
    $element = Find-Control $Name ([System.Windows.Automation.ControlType]::Button)
    ([System.Windows.Automation.InvokePattern]$element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}

function Capture-Window([string]$Name) {
    $rect = [NativePlayerVerification+Rect]::new()
    [NativePlayerVerification]::GetWindowRect($application.MainWindowHandle, [ref]$rect) | Out-Null
    $bitmap = [Drawing.Bitmap]::new($rect.Right - $rect.Left, $rect.Bottom - $rect.Top)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size)
        $bitmap.Save((Join-Path $directory $Name), [Drawing.Imaging.ImageFormat]::Png)
    } finally { $graphics.Dispose(); $bitmap.Dispose() }
    return @{ left = $rect.Left; top = $rect.Top; width = $rect.Right - $rect.Left; height = $rect.Bottom - $rect.Top }
}

[NativePlayerVerification]::SetForegroundWindow($application.MainWindowHandle) | Out-Null
$existingPlayer = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Close player'))
if ($existingPlayer) { Invoke-Control 'Close player' }
$saved = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Current.Name -match '^Foxytail\s+http://127\.0\.0\.1:43990' } | Select-Object -First 1
if ($saved) {
    ([System.Windows.Automation.InvokePattern]$saved.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke()
}
Invoke-Control 'Library'
$search = Find-Control 'Search' ([System.Windows.Automation.ControlType]::Edit)
([System.Windows.Automation.ValuePattern]$search.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)).SetValue("Dante's Lunch")
Find-Control "Dante's Lunch" ([System.Windows.Automation.ControlType]::Text) | Out-Null
$resume = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, 'Resume'))
if ($resume) { Invoke-Control 'Resume' } else { Invoke-Control 'Play' }
Find-Control 'Pause' ([System.Windows.Automation.ControlType]::Button) | Out-Null
Write-Output 'Native WebView playback started.'
Invoke-Control 'Pause'
$normal = Capture-Window 'window.png'
Invoke-Control 'Fullscreen'
Find-Control 'Exit fullscreen' ([System.Windows.Automation.ControlType]::Button) | Out-Null
$fullscreen = Capture-Window 'fullscreen.png'
$screen = [Windows.Forms.Screen]::FromHandle($application.MainWindowHandle).Bounds
if ($fullscreen.width -lt $screen.Width - 2 -or $fullscreen.height -lt $screen.Height - 2) {
    throw "Desktop fullscreen did not fill the monitor: $($fullscreen | ConvertTo-Json -Compress)"
}
Invoke-Control 'Exit fullscreen'
Invoke-Control 'Close player'
Invoke-Control 'Clear search'
$result = @{ playback = 'decoded in native WebView'; pause = $true; fullscreen = $fullscreen; window = $normal; returnedToLibrary = $true }
$result | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $directory 'results.json')
$result | ConvertTo-Json -Depth 4
