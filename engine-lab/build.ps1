# Build the experimental engine in a new directory, without changing Vela.
[CmdletBinding(DefaultParameterSetName='Build')]
param(
    [Parameter(Mandatory, ParameterSetName='Build')]
    [ValidateNotNullOrEmpty()][string] $Destination,
    [Parameter(ParameterSetName='Build')]
    [ValidateNotNullOrEmpty()][string] $Repository = 'https://github.com/ggml-org/llama.cpp.git',
    [Parameter(ParameterSetName='Build')]
    [ValidateRange(1,64)][int] $Jobs = 4,
    [Parameter(ParameterSetName='Build')][switch] $PrepareOnly,
    [Parameter(Mandatory, ParameterSetName='Check')]
    [ValidateNotNullOrEmpty()][string] $VerifySource,
    [switch] $Tuned
)

$ErrorActionPreference = 'Stop'
$revision = '78ab1ed222410777bc1431254de47f2fae04428f'
if ($Tuned) {
    $patchPath = Join-Path $PSScriptRoot 'vela-tuned-b12986.patch'
    $expectedHash = '0a82ac067b84870f8db4a21bb131b63698320f008acf186c4959642354108f00'
} else {
    $patchPath = Join-Path $PSScriptRoot 'vela-b12986.patch'
    $expectedHash = '8da6bd4fd977e0aee693b2f14b31230f43a7d2f7ba6e2582879f5d26ba45729e'
}
if ((Get-FileHash -LiteralPath $patchPath -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'The experimental patch differs from the lab copy. Check file contents and LF line endings.'
}
$git = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source

function Invoke-VelaLabGit([string[]] $Arguments) {
    & $git @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Git failed with exit code $LASTEXITCODE." }
}

function Test-VelaLabBase([string] $Folder) {
    $headId = Invoke-VelaLabGit @('-C', $Folder, 'rev-parse', 'HEAD')
    if ($headId -ne $revision) { throw "Expected b12986 at $revision, got $headId." }
    # Check against the committed index. Ignore local unstaged edits in verification mode.
    Invoke-VelaLabGit @('-C', $Folder, 'diff', '--cached', '--quiet', 'HEAD', '--')
    Invoke-VelaLabGit @('-C', $Folder, 'apply', '--cached', '--check', '--whitespace=error', $patchPath)
    Write-Output "Verified $(Split-Path -Leaf $patchPath) against b12986 ($revision)."
}

if ($PSCmdlet.ParameterSetName -eq 'Check') {
    Test-VelaLabBase (Resolve-Path -LiteralPath $VerifySource).ProviderPath
    return
}

$root = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $root) { throw "Choose a new directory. $root already exists." }
if (-not $PrepareOnly) {
    if (-not (Get-Command cl.exe -ErrorAction SilentlyContinue) -or
        $env:VSCMD_ARG_TGT_ARCH -ne 'x64' -or
        -not (Get-Command ninja.exe -ErrorAction SilentlyContinue)) {
        $locator = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
        if (-not (Test-Path -LiteralPath $locator)) { throw 'Open an x64 Developer PowerShell for VS 2022 with CMake and Ninja.' }
        $vs = & $locator -latest -products '*' -version '[17.0,18.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
        if ($LASTEXITCODE -ne 0 -or -not $vs) { throw 'Visual Studio 2022 C++ Build Tools are required.' }
        $shellPath = Join-Path $vs 'Common7\Tools\Launch-VsDevShell.ps1'
        & $shellPath -Arch amd64 -HostArch amd64 -SkipAutomaticLocation
    }
    foreach ($tool in 'cl.exe', 'cmake.exe', 'ninja.exe', 'nvcc.exe') {
        if (-not (Get-Command $tool -CommandType Application -ErrorAction SilentlyContinue)) {
            throw "Cannot find $tool on PATH. See the engine lab README."
        }
    }
}

$source = Join-Path $root 'llama.cpp'
$build = Join-Path $root 'build'
New-Item -ItemType Directory -Path $root | Out-Null
Invoke-VelaLabGit @('clone', '--no-local', '--depth', '1', '--single-branch', '--branch', 'b12986',
    '--config', 'core.autocrlf=false', '--', $Repository, $source)
Test-VelaLabBase $source
Invoke-VelaLabGit @('-C', $source, 'apply', '--whitespace=error', $patchPath)
Invoke-VelaLabGit @('-C', $source, 'diff', '--check')
Invoke-VelaLabGit @('-C', $source, 'diff', '--stat')
if ($PrepareOnly) {
    Write-Output "Patched source is ready at $source."
    return
}

$configure = @(
    '-S', $source, '-B', $build, '-G', 'Ninja',
    '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_CUDA_ARCHITECTURES=120-real',
    '-DBUILD_SHARED_LIBS=OFF', '-DGGML_NATIVE=ON', '-DGGML_CCACHE=OFF',
    '-DGGML_CUDA=ON', '-DGGML_CUDA_FA=ON', '-DGGML_CUDA_GRAPHS=ON',
    '-DLLAMA_BUILD_COMMON=ON', '-DLLAMA_BUILD_TOOLS=ON', '-DLLAMA_BUILD_SERVER=ON',
    '-DLLAMA_BUILD_APP=OFF', '-DLLAMA_BUILD_EXAMPLES=OFF', '-DLLAMA_BUILD_TESTS=OFF',
    '-DLLAMA_BUILD_UI=OFF', '-DLLAMA_USE_PREBUILT_UI=ON', '-DLLAMA_CONNECT=OFF',
    '-DLLAMA_OPENSSL=OFF'
)
$previousUi = $env:HF_UI_VERSION
try {
    $env:HF_UI_VERSION = 'b12986'
    & cmake.exe @configure
    if ($LASTEXITCODE -ne 0) { throw 'CMake configuration failed.' }
    & cmake.exe --build $build --target llama-server --parallel $Jobs
    if ($LASTEXITCODE -ne 0) { throw 'The experimental engine build failed.' }
} finally {
    $env:HF_UI_VERSION = $previousUi
}
$exe = Join-Path $build 'bin\llama-server.exe'
Write-Output "Experimental engine built at $exe."
Get-FileHash -LiteralPath $exe -Algorithm SHA256
