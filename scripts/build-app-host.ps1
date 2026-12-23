<#
.SYNOPSIS
  Build the Windows x64 app host with Visual Studio C++ Build Tools and a Windows SDK.
.EXAMPLE
  pwsh -NoProfile -File scripts/build-app-host.ps1 -Package C:\SDK\microsoft.web.webview2.1.0.4402.50.nupkg
.DESCRIPTION
  An explicit package makes the build offline. Otherwise fetch the pinned SDK from
  NuGet on the first build and reuse it from the per-user cache. No app is run.
#>
[CmdletBinding()]
param([ValidateNotNullOrEmpty()][string] $Package)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'The app host requires Windows.' }

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'native\app-host\main.cpp'
$output = Join-Path $root 'build\app-host'
if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing $source" }
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$install = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if ($LASTEXITCODE -ne 0 -or !$install) { throw 'Install the Visual Studio x64 C++ Build Tools.' }
$vcvars = Join-Path $install 'VC\Auxiliary\Build\vcvars64.bat'
if (!(Test-Path -LiteralPath $vcvars -PathType Leaf)) { throw "Missing $vcvars" }

$version = '1.0.4402.50'
$expected = 'E36E2B9865345BE9BBE06DC733AB3E32F3C365AF2119D22C53CEEF4605439332A0EBBAB91E9DADEEABB37445D6AA1D4A9287D41E4720C078F6759B6CD5F0D1D1'
$name = "microsoft.web.webview2.$version.nupkg"
$cache = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Vela\SdkCache'
$work = Join-Path $cache ('host-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($work)
try {
    $download = $false
    if ($Package) {
        $sdk = (Get-Item -LiteralPath $Package).FullName
    } else {
        $sdk = Join-Path $cache $name
        if (!(Test-Path -LiteralPath $sdk -PathType Leaf)) {
            $sdk = Join-Path $work $name
            $download = $true
            Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/$name" -OutFile $sdk
        }
    }

    Add-Type -AssemblyName System.IO.Compression
    $stream = [IO.File]::OpenRead($sdk)
    try {
        if ((Get-FileHash -InputStream $stream -Algorithm SHA512).Hash -ne $expected) {
            throw "Unexpected SHA512 for $sdk"
        }
        $stream.Position = 0
        $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Read, $true)
        try {
            foreach ($path in @('build/native/include/WebView2.h', 'build/native/include/WebView2EnvironmentOptions.h',
                                'build/native/x64/WebView2LoaderStatic.lib', 'LICENSE.txt', 'NOTICE.txt')) {
                $entry = $zip.GetEntry($path)
                if (!$entry) { throw "Missing WebView2 SDK entry $path" }
                $inputStream = $entry.Open()
                try {
                    $file = [IO.File]::Create((Join-Path $work $entry.Name))
                    try { $inputStream.CopyTo($file) } finally { $file.Dispose() }
                } finally { $inputStream.Dispose() }
            }
        } finally { $zip.Dispose() }
        if ($download) { [IO.File]::Copy($sdk, (Join-Path $cache $name)) }
    } finally { $stream.Dispose() }

    # Keep compiler intermediates and the VS environment in this build's private directory and child process.
    $options = @(
        '/nologo /std:c++20 /utf-8 /permissive- /O2 /MT /EHsc /W4 /GS /guard:cf /Gy /DNDEBUG /DUNICODE /D_UNICODE'
        '/I. /Fomain.obj /FeApp.exe'
        ('"' + $source + '"')
        '/link /MACHINE:X64 /SUBSYSTEM:WINDOWS /MANIFEST:EMBED /INCREMENTAL:NO /Brepro /OPT:REF /OPT:ICF'
        '/DYNAMICBASE /HIGHENTROPYVA /NXCOMPAT /CETCOMPAT /GUARD:CF'
        'WebView2LoaderStatic.lib bcrypt.lib shell32.lib ole32.lib shlwapi.lib user32.lib version.lib'
        'advapi32.lib oleaut32.lib comctl32.lib uuid.lib'
    )
    [IO.File]::WriteAllText((Join-Path $work 'build.rsp'), ($options -join ' '), [Text.Encoding]::Unicode)
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = Join-Path ([Environment]::SystemDirectory) 'cmd.exe'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.WorkingDirectory = $work
    $start.EnvironmentVariables['VELA_VCVARS64'] = $vcvars
    foreach ($key in @('CL', '_CL_', 'LINK', '_LINK_')) { $start.EnvironmentVariables.Remove($key) }
    $start.Arguments = '/d /v:off /s /c "call "%VELA_VCVARS64%" >nul && cl.exe @build.rsp"'
    $compiler = [Diagnostics.Process]::Start($start)
    try {
        $stdout = $compiler.StandardOutput.ReadToEndAsync()
        $stderr = $compiler.StandardError.ReadToEndAsync()
        $compiler.WaitForExit()
        if ($stdout.Result) { Write-Host $stdout.Result }
        if ($stderr.Result) { Write-Host $stderr.Result }
        if ($compiler.ExitCode -ne 0) { throw "MSVC build failed with exit code $($compiler.ExitCode)." }
    } finally { $compiler.Dispose() }

    $license = [IO.File]::ReadAllText((Join-Path $work 'LICENSE.txt'))
    $notice = [IO.File]::ReadAllText((Join-Path $work 'NOTICE.txt'))
    $text = "Microsoft.Web.WebView2 $version`r`n`r`n$license`r`n`r`n$notice"
    foreach ($component in 'react','react-dom','scheduler') {
        $terms = [IO.File]::ReadAllText((Join-Path $root "node_modules\$component\LICENSE"))
        $text += "`r`n`r`n$component (when bundled)`r`n$terms"
    }
    [void][IO.Directory]::CreateDirectory($output)
    [IO.File]::WriteAllText((Join-Path $output 'Notices.txt'), $text, [Text.UTF8Encoding]::new($false))
    [IO.File]::Copy((Join-Path $work 'App.exe'), (Join-Path $output 'App.exe'), $true)
    $manifest = [ordered]@{}
    foreach ($name in 'App.exe','Notices.txt') {
        $manifest[$name] = (Get-FileHash -LiteralPath (Join-Path $output $name) -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    $json = ConvertTo-Json -InputObject $manifest -Compress
    [IO.File]::WriteAllText((Join-Path $root 'build/app-host.json'), $json, [Text.UTF8Encoding]::new($false))
    Get-FileHash -LiteralPath (Join-Path $output 'App.exe') -Algorithm SHA256
} finally {
    $actual = Get-Item -LiteralPath $work -Force
    if ($actual.Parent.FullName -eq $cache -and $actual.Name -match '^host-[0-9a-f]{32}$' -and
        !($actual.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $actual.FullName -Recurse -Force
    }
}
