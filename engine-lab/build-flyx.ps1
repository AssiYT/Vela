# Run in a VS 2022 x64 developer PowerShell with CUDA 13, CMake, Ninja and Python 3.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Destination,
    [ValidateRange(1,16)][int] $Jobs=4
)
$ErrorActionPreference='Stop'
$revision='5595ce5ff910d9738073adb59568f3c9ac1bd2c3'
$patch=Join-Path $PSScriptRoot 'flyx-vela.patch'
if((Get-FileHash -LiteralPath $patch -Algorithm SHA256).Hash -ne '21549F671B67E2F814E35F3573B99FF3CD2B8AD5449B0C3C94FB713889398837'){
    throw 'Check the FLYX patch and LF line endings.'
}
$layout=Join-Path $PSScriptRoot 'prefill-slots.patch'
if((Get-FileHash -LiteralPath $layout -Algorithm SHA256).Hash -ne '7629d23f90f37e2567f585496a1a97a429e94153d7ca620c1f31de322e22f86f'){
    throw 'Check the slot placement patch and its LF line endings.'
}
$prefix=Join-Path $PSScriptRoot 'system-prefix.patch'
if((Get-FileHash -LiteralPath $prefix -Algorithm SHA256).Hash -ne '8b3fea6d8a90d375fef2056c2b006e36585b57f861794d900d3c5332790d2dc8'){
    throw 'Check the system prefix patch and its LF line endings.'
}
$dense=Join-Path $PSScriptRoot 'dense16.patch'
if((Get-FileHash -LiteralPath $dense -Algorithm SHA256).Hash -ne '72a76f8a4376012b59de2fbf090931f6c6e6db4164840398366d67d4a9ef86f4'){
    throw 'Check the dense kernel patch and its LF line endings.'
}
$streamPatch=Join-Path $PSScriptRoot 'prefill-stream.patch'
if((Get-FileHash -LiteralPath $streamPatch -Algorithm SHA256).Hash -ne '50076e5365b10871e965cef68d76e36ebb117abd8335b74c46731561aa7d942e'){
    throw 'Check the streaming patch and its LF line endings.'
}
$overlap=Join-Path $PSScriptRoot 'overlap-load.patch'
if((Get-FileHash -LiteralPath $overlap -Algorithm SHA256).Hash -ne '415FCF8DEDD506E0015B747A887F91E3D5BEAE3A23006629CE189D8C9B82989E'){
    throw 'Check the loader patch and its LF line endings.'
}
if(Test-Path -LiteralPath $Destination){throw 'Use a new empty destination.'}
$base=(New-Item -ItemType Directory -Path $Destination).FullName
$src=Join-Path $base 'source'
$build=Join-Path $base 'build'
$bin=Join-Path $base 'blackwell'
git clone --no-checkout https://github.com/enwove/flyx.git $src
if($LASTEXITCODE){throw 'Clone failed.'}
git -C $src checkout --detach $revision
if($LASTEXITCODE){throw 'Source revision missing.'}
git -C $src apply --index --whitespace=error $patch
if($LASTEXITCODE){throw 'Patch failed.'}
git -C $src apply --index --whitespace=error $layout
if($LASTEXITCODE){throw 'Slot placement patch failed.'}
if((git -C $src write-tree) -ne '32cf4b9b3e878a9878d4b8785db53698f66eed7f'){throw 'Unexpected source tree.'}
git -C $src apply --index --whitespace=error $prefix
if($LASTEXITCODE){throw 'System prefix patch failed.'}
if((git -C $src write-tree) -ne '7ad40478603e4c9a00355900a42ed89e6ab063de'){throw 'Unexpected prefix tree.'}
git -C $src apply --index --whitespace=error $dense
if($LASTEXITCODE){throw 'Dense kernel patch failed.'}
if((git -C $src write-tree) -ne '9e7ac5a819eb4774626eff662fd63860a632fd33'){throw 'Unexpected full tile tree.'}
git -C $src apply --index --whitespace=error $streamPatch
if($LASTEXITCODE){throw 'Prefill streaming patch failed.'}
if((git -C $src write-tree) -ne 'ab9d535f5801c747874819812e1d28c846c8d470'){throw 'Unexpected completed tree.'}
git -C $src apply --index --whitespace=error $overlap
if($LASTEXITCODE){throw 'Loader patch failed.'}
if((git -C $src write-tree) -ne '7ada6214a3e207d3bfd8c37da8f0e6383ad20a48'){throw 'Unexpected loader tree.'}
$loadCheck=Join-Path $PSScriptRoot 'check-load.cpp'
$object=Join-Path $base 'check-load.obj'
$test=Join-Path $base 'check-load.exe'
& cl.exe /nologo /std:c++20 /EHsc /O2 /MT /utf-8 "/I$src" "/Fo$object" "/Fe$test" $loadCheck
if($LASTEXITCODE){throw 'Loader admission test build failed.'}
& $test
if($LASTEXITCODE){throw 'Loader admission tests failed.'}
$python=Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if(-not $python){throw 'Python 3 is required to exercise loader scheduling and failure handling.'}
& $python.Source -B (Join-Path $PSScriptRoot 'check-order.py') $src $base
if($LASTEXITCODE){throw 'Loader ordering tests failed.'}
$prefixCheck=Join-Path $PSScriptRoot 'check-prefix.cpp'
$object=Join-Path $base 'check-prefix.obj'
$test=Join-Path $base 'check-prefix.exe'
& cl.exe /nologo /std:c++20 /EHsc /O2 /MT /utf-8 "/I$src" "/Fo$object" "/Fe$test" $prefixCheck
if($LASTEXITCODE){throw 'Prefix test build failed.'}
& $test
if($LASTEXITCODE){throw 'Prefix tests failed.'}
$denseCheck=Join-Path $PSScriptRoot 'check-dense.cpp'
$object=Join-Path $base 'check-dense.obj'
$test=Join-Path $base 'check-dense.exe'
& cl.exe /nologo /std:c++20 /EHsc /O2 /MT /utf-8 "/I$src" "/Fo$object" "/Fe$test" $denseCheck
if($LASTEXITCODE){throw 'Dense kernel test build failed.'}
& $test
if($LASTEXITCODE){throw 'Dense kernel admission tests failed.'}
$streamCheck=Join-Path $PSScriptRoot 'check-stream.cpp'
$object=Join-Path $base 'check-stream.obj'
$test=Join-Path $base 'check-stream.exe'
& cl.exe /nologo /std:c++20 /EHsc /O2 /MT /utf-8 "/I$src" "/Fo$object" "/Fe$test" $streamCheck
if($LASTEXITCODE){throw 'Streaming test build failed.'}
$priorStream=$env:VELA_PREFILL_STREAM
try {
    foreach($value in @($null,'0','1','10','on','-1')){
        $env:VELA_PREFILL_STREAM=$value
        $expected=if($value -ceq '1'){'1'}else{'0'}
        & $test $expected
        if($LASTEXITCODE){throw 'Prefill admission tests failed.'}
    }
} finally {
    $env:VELA_PREFILL_STREAM=$priorStream
}
cmake -S $src -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl -DFLYX_COMPILER_CACHE=OFF -DFLYX_CUDA_ARCHS=120-real -DFLYX_STANDALONE_EXE=ON -DFLYX_STATIC_RUNTIME=ON -DFLYX_TESTS=ON -DFLYX_CUDA_LINEINFO=OFF -DFLYX_TUNE_CANDIDATES=OFF
if($LASTEXITCODE){throw 'Configuration failed.'}
cmake --build $build --target pool_layout_test -j $Jobs
if($LASTEXITCODE){throw 'Layout test build failed.'}
ctest --test-dir $build --no-tests=error -R '^pool_layout$' --output-on-failure
if($LASTEXITCODE){throw 'Layout test failed.'}
cmake --build $build --target flyx-standalone -j $Jobs
if($LASTEXITCODE){throw 'FLYX build failed.'}
New-Item -ItemType Directory -Path $bin | Out-Null
Copy-Item -LiteralPath (Join-Path $build 'bin/flyx-standalone.exe') -Destination $bin
$notices=Join-Path $bin 'FLYX-notices'
New-Item -ItemType Directory -Path $notices | Out-Null
foreach($name in 'LICENSE','NOTICE'){Copy-Item -LiteralPath (Join-Path $src $name) -Destination $notices}
foreach($file in Get-ChildItem -LiteralPath (Join-Path $src 'third_party') -Recurse -File){
    if($file.Name -notmatch '^(LICENSE|NOTICE|COPYRIGHT|README\.flyx\.md)'){continue}
    $dest=Join-Path $notices ($file.FullName.Substring($src.Length+1))
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $dest
}
Write-Output $bin
