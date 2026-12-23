# From VS 2022 x64 Developer PowerShell, with CUDA 13, CMake and Ninja.
# Uses only a local upstream checkout. Builds in a new directory.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Destination,
    [ValidateRange(1,16)][int]$Jobs=3
)
$ErrorActionPreference='Stop'
$record=Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'sources.json') | ConvertFrom-Json
$patch=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../engine-lab/flyx-vela.patch')).Path
$delta=Join-Path $PSScriptRoot 'already-reused.patch'
function Read-PairDigest([string]$File){
    return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
}
if((Read-PairDigest $delta) -ne $record.delta){throw 'Incorrect delta or line endings'}
$base=Read-PairDigest $patch
if($base -eq $record.control.patch){$order=@('control','candidate')}
elseif($base -eq $record.candidate.patch){$order=@('candidate','control')}
else{throw 'Unsupported release patch'}
if(Test-Path -LiteralPath $Destination){throw 'Choose a new build destination'}
$repo=(Resolve-Path -LiteralPath $Source).Path
$out=(New-Item -ItemType Directory -Path $Destination).FullName
$src=Join-Path $out 'source'
$build=Join-Path $out 'build'
git -c core.autocrlf=false clone --no-checkout --no-hardlinks --local -- $repo $src
if($LASTEXITCODE){throw 'Local clone failed'}
git -C $src -c core.autocrlf=false checkout --detach $record.revision
if($LASTEXITCODE){throw 'Source revision missing'}
git -C $src -c core.autocrlf=false apply --index --whitespace=error $patch
if($LASTEXITCODE){throw 'Release patch failed'}
$receipt=@{}
foreach($key in $order){
    if($key -eq $order[1]){
        $opts=@(if($key -eq 'control'){'--reverse'})
        git -C $src -c core.autocrlf=false apply --index --whitespace=error @opts $delta
        if($LASTEXITCODE){throw 'Delta failed'}
    }
    $tree=git -C $src write-tree
    if($LASTEXITCODE -or $tree -ne $record.$key.tree){throw 'Unexpected source tree'}
    if($key -eq $order[0]){
        cmake -S $src -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl -DFLYX_COMPILER_CACHE=OFF -DFLYX_CUDA_ARCHS=120-real -DFLYX_STANDALONE_EXE=ON -DFLYX_STATIC_RUNTIME=ON -DFLYX_TESTS=OFF -DFLYX_CUDA_LINEINFO=OFF -DFLYX_TUNE_CANDIDATES=OFF
        if($LASTEXITCODE){throw 'Configuration failed'}
    }
    cmake --build $build --target flyx-standalone -j $Jobs
    if($LASTEXITCODE){throw 'Build failed'}
    $bin=(New-Item -ItemType Directory -Path (Join-Path $out $key)).FullName
    Copy-Item -LiteralPath (Join-Path $build 'bin/flyx-standalone.exe') -Destination $bin
    $receipt[$key]=@{tree=$tree;exe=(Read-PairDigest (Join-Path $bin 'flyx-standalone.exe'))}
    foreach($notice in $record.notices.PSObject.Properties){
        $file=Join-Path $src $notice.Name
        if((Read-PairDigest $file) -ne $notice.Value){throw 'Missing or changed notice'}
        $dest=Join-Path (Join-Path $bin 'FLYX-notices') $notice.Name
        New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
        Copy-Item -LiteralPath $file -Destination $dest
    }
}
if($receipt.control.exe -eq $receipt.candidate.exe){throw 'Build produced identical executables'}
$receipt | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $out 'rebuild.json') -Encoding utf8
Write-Output $out
