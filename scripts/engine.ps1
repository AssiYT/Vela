<#
.SYNOPSIS
  Stages the Windows x64 llama.cpp b12986 CUDA 13.5 runtime for Vela.
.EXAMPLE
  .\scripts\engine.ps1 -Source 'C:\Downloads\llama-b12986' -Destination '.\engine'
.DESCRIPTION
  Source must contain the extracted llama-b12986-bin-win-cuda-13.5-x64.zip
  files. Destination must be new or empty. Six notices come from the tagged
  upstream repository. No installer, server or model is launched here.
  Supply a compatible NVIDIA driver, CUDA 13 cuBLAS and the x64 VC++ runtime
  on the target machine. Keep GGUF models separate.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string] $Source,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string] $Destination
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$src = (Get-Item -LiteralPath $Source -Force).FullName
$outDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $outDir) {
    $item = Get-Item -LiteralPath $outDir -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-ChildItem -LiteralPath $outDir -Force | Select-Object -First 1)) {
        throw 'Destination must be a new or empty directory and cannot be a link.'
    }
}

$files = @('llama-server.exe','llama-server-impl.dll','llama-common.dll','llama.dll','mtmd.dll',
           'ggml.dll','ggml-base.dll','ggml-cuda.dll','libomp.dll','LICENSE-LLVM-OpenMP')
$files += 'alderlake','cannonlake','cascadelake','cooperlake','haswell','icelake','ivybridge',
          'piledriver','sandybridge','sapphirerapids','skylakex','sse42','x64','zen4' |
          ForEach-Object { "ggml-cpu-$_.dll" }

function Get-VelaDigest([byte[]]$Data) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash($Data)).Replace('-','') }
    finally { $sha.Dispose() }
}
function Test-VelaEngine([string]$Folder) {
    [string[]]$manifest = foreach ($name in $files) {
        $file = Get-Item -LiteralPath (Join-Path $Folder $name) -Force
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link for $name" }
        $name + ' ' + (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    }
    [Array]::Sort($manifest, [StringComparer]::Ordinal)
    if ((Get-VelaDigest ([Text.Encoding]::ASCII.GetBytes(($manifest -join '|')))) -ne
        '7E1F7E0783504698478B38D906DE78483344847A95945818C25C5316FD3E1024') {
        throw 'Runtime files differ from the tested llama.cpp b12986 Windows CUDA 13.5 build.'
    }
}
Test-VelaEngine $src

$licenses = @{
    'llama.cpp'   = @('LICENSE',                       '94F29BBED6A22C35B992C5C6EBF0E7C92F13B836B90F36F461C9CF2F0F1D010D')
    'jsonhpp'     = @('licenses/LICENSE-jsonhpp',      'C0D068392EA65358B798B8C165103560F06E9E3B38C4AB4E2D8810A7B931AF86')
    'cpp-httplib' = @('vendor/cpp-httplib/LICENSE',    '4B45CBE16D7B71B89AE6127E26E0D90A029198CA5E958AD8E3D0B8BBED364D8B')
    'rotate-bits' = @('vendor/hash/rotate-bits/LICENSE.md','CA0B44AEC101AFB6B46F4C39B23369FA06A64FB9C0ADD37C2689D702156FEE55')
    'sha256'      = @('vendor/hash/sha256/LICENSE',     'B81D0022CA6367918C67B57E9647D3513EE58809FD4B0EF0B3492F1356BCED25')
    'xxhash'      = @('vendor/hash/xxhash/LICENSE',     '6FFEDBC0F7878612D2B23589F1FF2AB15633E1DF7963A5D9FC750EC5500C7E7A')
}
Add-Type -AssemblyName System.Net.Http
$client = [Net.Http.HttpClient]::new()
$notices = @{}
try {
    foreach ($key in $licenses.Keys) {
        $path, $digest = $licenses[$key]
        $bytes = $client.GetByteArrayAsync("https://raw.githubusercontent.com/ggml-org/llama.cpp/b12986/$path").GetAwaiter().GetResult()
        if ((Get-VelaDigest $bytes) -ne $digest) { throw "License digest mismatch for $key" }
        $notices["LICENSE-$key.txt"] = $bytes
    }
} finally { $client.Dispose() }

[void][IO.Directory]::CreateDirectory($outDir)
foreach ($name in $files) {
    [IO.File]::Copy((Join-Path $src $name), (Join-Path $outDir $name), $false)
}
foreach ($name in $notices.Keys) {
    $output = [IO.File]::Open((Join-Path $outDir $name), [IO.FileMode]::CreateNew)
    try { $output.Write($notices[$name], 0, $notices[$name].Length) }
    finally { $output.Dispose() }
}
Test-VelaEngine $outDir
Write-Output "Staged $($files.Count) runtime files and $($notices.Count) additional license notices in $outDir"
