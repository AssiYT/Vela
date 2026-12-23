# Vela engine experiments

## Desktop 0.3

The Windows app can use two optional builds on one desktop RTX 5070 Ti. Build the ordinary engine directory with `scripts/engine.ps1` first. Use a VS 2022 x64 developer PowerShell with CMake, Ninja, Git, Python 3 and the CUDA 13 toolkit available. The measurements used MSVC 14.44 and CUDA 13.5. The compact CPU sampler is guarded by the exact MSVC STL update. On other toolchains its fallback is intentional.

1. Run `./engine-lab/build.ps1 -Tuned -Destination ./local-tuned`. Copy its reported server into `engine/blackwell/llama-server.exe`.
2. Run `./engine-lab/build-flyx.ps1 -Destination ./local-flyx`. Copy the contents of its `blackwell` folder, including notices, beside the tuned server. The script pins [FLYX 5595ce5](https://github.com/enwove/flyx/commit/5595ce5ff910d9738073adb59568f3c9ac1bd2c3). The [patch](flyx-vela.patch) restricts the server to health, local chat inference and timing. It removes management and dashboard access. Vela uses a fresh offline profile per launch.
3. Configure the relative path to the engine directory with `$env:VELA_ENGINE='engine'` and run `npm run dist`. To test the builds without packaging, set `VELA_LLAMA`, `VELA_TUNED_BINARY` and `VELA_FLYX_BINARY` to the absolute paths of the standard, tuned and FLYX executables respectively.

The Windows binary in this release was compiled locally. The FLYX wrapper reproduces the build commands and copies the notices. The scratch build used the commands directly. The 11-file FLYX patch includes the server changes, draft shortlist, CUDA changes for stopping queued work and aligned prompt checkpoints. Version 0.5.1 can also save a checkpoint after switching back to a project if the old prediction was already reused. See [the two-build comparison](../bench/staged-next/README.md). Preserve LF line endings. Its SHA-256 is `21549f671b67e2f814e35f3573b99ff3cd2b8ad5449b0c3c94fb713889398837`.

Version 0.5.3 adds [a second patch](prefill-slots.patch) after the first one. It takes the GPU slot placement change and two CPU tests from [FLYX commit df25b2d](https://github.com/enwove/flyx/commit/df25b2d30a9e1bf2c5931e9d8b7505911e560bdd). It leaves the prompt planner, model weights, context window and sampling settings as they were. The source tree after both patches is `32cf4b9b3e878a9878d4b8785db53698f66eed7f`. The build wrapper verifies both digests, checks the tree and runs the layout test. For a comparison with the previous release, [the older staged benchmark](../bench/staged-next/README.md) still uses only the first patch and its own historical build script.

### Loading Qwen in 0.5.15

[Overlap load](overlap-load.patch) lets the CPU start preparing dense weights while a worker finishes granting access to later GPU pages. This applies to one contiguous dense allocation with 2 MiB granules. The worker grants at most 512 granules at a time. Transfers must wait for every granule their destination spans, including padding. The final wait also covers any unused tail. Other layouts keep the previous loading order. The patch changes no weights, sampling rules or decoding kernels.

Set `VELA_OVERLAP_LOAD=0` before starting Vela to restore the previous order. Close Vela between comparisons so each run starts a new worker. The [release notes](../docs/release-0515.md) distinguish repeated launches with cached weights from the first observed launch.

The build runs [slab checks](check-load.cpp) and [ordering checks](check-order.py). The latter compiles the worker from the patched source and uses a mock transfer stream to test late grants, failures and shutdown. Its host tests complement the real GPU runs. The patched tree is `7ada6214a3e207d3bfd8c37da8f0e6383ad20a48`.

### Reducing repeated reads in 0.5.13

The [dense kernel patch](dense16.patch) specializes one FIQ4_XS by Q8 matrix product. The tile must have 16 rows, a width divisible by 16 and an inner dimension divisible by 1,024. It must use the supported layout without accumulation. The kernel loads the next block inside the loop and keeps the existing reduction order. The intermediate tree is `9e7ac5a819eb4774626eff662fd63860a632fd33`.

The [prefill streaming patch](prefill-stream.patch) applies when the automatic planner has to move a dense layer out of GPU memory to make space during prompt processing. For 128 through 1,024 rows, it can stage the layer in the existing GPU buffer so tiles can reuse the same weights. The planner still accounts for buffer size and rejects layouts that do not fit. The tree after this step is `ab9d535f5801c747874819812e1d28c846c8d470`.

The Windows wrapper verifies the six patch digests and each intermediate tree, then runs the host checks and the layout test. The bundled server SHA-256 is `a5d53e402898a7d27c00968dc455fa02fd19ded1cad0ed511fe6e6ee025423c6`. Another build host or toolchain can produce a different binary.

The Vela launcher enables these paths through `VELA_DENSE16=1` and `VELA_PREFILL_STREAM=1`. Set either variable to `0` before starting Vela to disable that change. A standalone server requires explicit opt-in. The [release notes](../docs/release-0513.md) describe the paired comparisons and limits.

### Reusing system instructions in 0.5.12

The [third patch](system-prefix.patch) targets Qwen 27B with the desktop FLYX profile. The launcher passes `VELA_SHARED_PREFIX=1`. Set `VELA_SHARED_PREFIX=0` before starting Vela to keep the older checkpoint policy for comparison. Disabling file checkpoints disables this optimization too. A standalone server started without the opt-in keeps the original behavior.

A miss after a repeated system message can move one existing checkpoint to the last aligned block inside that message. A later request still has to match the actual tokens. The rule only applies on short text prompts with one eligible cut, a substantial shared prefix and no competing reuse. It keeps the checkpoint local to the session. A restore needs at least 64 remaining tokens and a total of 512 through 1,535. There is no additional model pass and no disk cache.

Restoring a prefix can take the remaining input below the 512-row threshold for the Q8_0 gates. In the first prototype this changed the order of the floating-point reductions. On a matching restore, the engine keeps the full prompt’s reduction setting for the affected 5,120-wide projections. The hint is limited to that call and cleared on exit. The [host checks](check-prefix.cpp) cover the cut boundaries, thread isolation and nested scopes.

After the first three patches the tree is `7ad40478603e4c9a00355900a42ed89e6ab063de`. See the [paired trials](../docs/release-0512.md) for what was measured.

### Inspect a recorded comparison

Run `node engine-lab/prefix-bench.mjs` to reconstruct the 65 synthetic requests, check the saved prompt hashes, compare every response hash and report elapsed time. The [paired record](prefix-pair.json) contains token counts, hashes, times and stop reasons. It excludes generated text. This offline replay validates the saved record. To measure a new run, close Vela, leave the card free and supply a local build. The archived results use 0.5.12.

```powershell
node engine-lab/prefix-bench.mjs --live ".\engine\blackwell\flyx-standalone.exe" "D:\Models\Qwen3.8-27B-UD-Q3_K_XL.gguf"
```

The live mode runs two separate local servers in sequence with 40,960-token context and the default memory reserve. The first uses the old checkpoint policy. Each trial includes one short warm-up reply and excludes model loading. Exact replies are checked between those two runs. Timing varies with clocks, background applications and available memory. Use the same model and executable for a comparison.

### FLYX launch settings

The [desktop launcher](../server/flyx.mjs) starts one local session for `Qwen3.8-27B-UD-Q3_K_XL.gguf` with a 40,960-token context. It sets `VELA_MTP_VOCAB=98304+spare` in the server process, supplies a temporary API key and passes these arguments after `serve` and the model path.

```text
--host 127.0.0.1 --port 0 --name vela --cors none
--no-browser --no-monitor --no-request-log --no-system-log --no-vision --sessions 1
--ctx 40960 --kv fp8 --kv-method exact --host-cache 0.5
--drafter mtp --backend-opt draft_weights=nvfp4 --backend-opt mtp_window=0
--no-think --presence-penalty 0 --frequency-penalty 0
```

Omit `--width` for adaptive multi-token prediction (MTP). Keep prompt lookup enabled by omitting `--no-lookup`. The two backend options request NVFP4 for eligible draft weights and disable the draft attention window. The draft's 1-bit screening pass considers the first 98,304 and last 512 IDs. It retains stop and tool tokens at their original IDs. **The target still verifies proposals with all 248,320 tokens available.** Draft acceptance can vary by language and task.

The GPU can have another verification round queued when the current round ends the reply. Both `+eos` and `+spare` let that extra round signal completion without running the model again. It also stops drafting at a proposed stop token. The verifier still checks proposals up to and including that position. A short reply benefits more in relative terms because it has fewer useful rounds. The earlier stop-only experiment used a development binary with separate control and drain modes. This build recognizes only the two profiles above.

For prompts of at least 1,536 tokens, `+spare` looks for the first full file explicitly named in the current request and may save an existing aligned state near the start of that file. It uses only text already in the prompt. No path is opened. Regular checkpoints take priority. There is no extra prefill pass. Reuse requires the exact same initial tokens. The normal cache can evict an older checkpoint. Set `VELA_FILE_CHECKPOINTS=0` before starting Vela to use `+eos` alone. See the [paired results](../docs/release-05.md#repeated-edits-in-a-large-project).

To check the desktop path, set the three executable paths in step 3 and close other model servers. Use a fresh PowerShell session with `VELA_FLYX` unset. The positional `5` below selects Vela's compatible profile. Check the per-call timings for `engine` set to `flyx` and `depth` set to `adaptive`. The [earlier release data](../docs/release-speed.md) used different launch settings.

```powershell
node .\bench\edits.mjs .\local-flyx\create.json 5 271 create 40960 --flyx
node .\bench\conversation.mjs .\local-flyx\chat.json dense 5 40960 --flyx
```

## Earlier experiments

Build a separate experimental server for the RTX 5070 Ti. The build leaves the installed Vela runtime and your model files untouched.

The [default patch](vela-b12986.patch) contains the four files used for the [original seven trials](../docs/engine-code.md). Its SHA-256 is `8da6bd4fd977e0aee693b2f14b31230f43a7d2f7ba6e2582879f5d26ba45729e`. The [tuned patch](vela-tuned-b12986.patch) includes those changes and the newer experiments in one seven-file diff. Its SHA-256 is `0a82ac067b84870f8db4a21bb131b63698320f008acf186c4959642354108f00`. Apply either patch directly to [b12986 at 78ab1ed](https://github.com/ggml-org/llama.cpp/commit/78ab1ed222410777bc1431254de47f2fae04428f). Preserve LF line endings. Both include code under the [upstream MIT license](LICENSE.llama.cpp.txt).

## Read the results without a GPU

From Vela's source directory, run the following in PowerShell with Node.js available. This reads the seven saved JSON files and compares 49 rows. It never opens a model.

```powershell
node .\engine-lab\measure.mjs
```

## Build a separate server on Windows

The reference configuration used x64 Windows, Git, Visual Studio 2022 Build Tools with MSVC 14.44 and the C++ CMake tools, Ninja, CUDA Toolkit 13.5.37 and a CUDA-capable NVIDIA driver. Use PowerShell 7. Start in an x64 Developer PowerShell or let the script locate the VS 2022 shell. Keep `nvcc.exe` and the toolkit runtime libraries on PATH. The recorded benchmark used Node.js 26.14.0.

```powershell
$lab = Join-Path $env:TEMP 'Vela-b12986'
.\engine-lab\build.ps1 -Destination $lab -Jobs 4
```

Choose a new directory each time. The script clones the upstream tag, verifies its commit and the patch hash, checks patch application and prepares a clean, separate source tree. It configures Release with Ninja, native CPU kernels and CUDA architecture `120-real`. [The pinned CUDA build](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/CMakeLists.txt#L89-L113) maps this to `120a-real`. The output is specific to the target GPU and build host's CPU features. The llama and ggml libraries are linked into the executable. It still needs compatible Microsoft and NVIDIA runtime libraries.

The default clone uses GitHub. CMake can also fetch [prebuilt llama UI assets](https://github.com/ggml-org/llama.cpp/blob/b12986/ui/apps/chat/CMakeLists.txt#L22-L84) for b12986. The benchmark disables the web UI. The script stops after building `build\bin\llama-server.exe` and printing its SHA-256. Compiler versions, build paths and downloaded assets can change binary hashes.

For a local Git repository containing the tag, pass `-Repository` with its path. Add `-PrepareOnly` to clone and patch without compiling. To check a local repository at b12986 without cloning, writing to it or invoking the toolchain, run the following. The check compares the staged index to the pinned commit and ignores unstaged edits.

```powershell
.\engine-lab\build.ps1 -VerifySource 'D:\source\llama.cpp'
.\engine-lab\build.ps1 -Tuned -VerifySource 'D:\source\llama.cpp'
```

## Reproduce the tuned profile

Start a fresh PowerShell 7 session in the Vela source directory with no engine overrides. The commands below build a separate server and run the [27B](../docs/speech-experimental-dense.json) and [35B](../docs/speech-experimental-moe.json) conversation tests followed by the [27B creation tasks](../docs/create-draft98.json). Unload other servers first. Run only the tests for models you have. Set `VELA_MODELS` if your GGUFs are outside the default `Mnemo Models` folder.

```powershell
$lab = Join-Path $env:TEMP 'Vela-tuned-b12986'
.\engine-lab\build.ps1 -Tuned -Destination $lab -Jobs 4
$env:VELA_LLAMA = Join-Path $lab 'build\bin\llama-server.exe'
$env:VELA_COMPACT_TOPK = '1'
$env:VELA_SKIP_UNUSED_SAMPLER = '1'
$env:VELA_MTP_VOCAB = '98304'
$env:VELA_MOE_WARP = '1'
node .\bench\conversation.mjs "$lab\speech-dense.json" dense 5 40960
node .\bench\conversation.mjs "$lab\speech-moe.json" moe 0 65536
node .\bench\edits.mjs "$lab\create.json" '7,5,9' 271 create 40960
```

The compact top-k shortcut requires the supported x64 MSVC STL revision (`_MSVC_STL_UPDATE=202503L`) and compatible CPU sampling. The 27B draft head scores the first 98,304 and last 512 token IDs. The target still checks every proposal against the full vocabulary. Measure rejection rates on multilingual text. The 35B switch selects the single-warp path for eligible IQ3_S expert projections on SM120. For a control, reuse the same executable with all four switches unset and fresh output names. Compare task passes, draft acceptance and total elapsed time.

## Repeat the seven comparisons

This optional step runs inference. Unload the model in Vela and close any other llama-server first. Keep other GPU workloads idle. Set `$model` to the actual local GGUF. The harness checks its byte length, which cannot establish file identity. For comparison across machines, record a full model hash separately.

```powershell
$server = Join-Path $lab 'build\bin\llama-server.exe'
$model = Join-Path $env:USERPROFILE 'Mnemo Models\Qwen3.8-27B-UD-Q3_K_XL.gguf'
$run = Join-Path $lab 'run-01'
node .\engine-lab\measure.mjs --run --engine $server --model $model --dir $run
node .\engine-lab\measure.mjs --dir $run
```

The [runner](measure.mjs) starts a separate [local parity benchmark](../bench/engine.mjs) for each trial, using the flags and experiment switches recorded in [the logs](../docs/engine). The server binds to loopback with a temporary API key. The output directory must be new. A stopped run can contain incomplete logs. Use the same Vela source files for comparisons because the long prompt includes part of the starter project.

| Switch | Control | Trial | Effect in this patch |
|---|---:|---:|---|
| `VELA_SKIP_UNUSED_SAMPLER` | 0 | 1 | Skip an unused sampler snapshot when a target checkpoint cannot be restored in this verification step. |
| `VELA_MTP_SKIP_TAIL` | 0 | 1 | End the eligible Qwen35 masked draft graph after attention when it requests no output rows. |
| `VELA_CUDA_IQ3_MIN` | 5 | 4 | Lower the qualifying column count for IQ3_S on SM120. |
| `VELA_CUDA_IQ4_MIN` | 6 | 4 | Lower the qualifying column count for IQ4_XS on SM120. |
| `VELA_ADAPTIVE_MTP` | 0 | 1 | Stop some greedy drafts early, subject to the model, draft length and rollback guards. |

Run all controls with the same patched executable. The regular downloaded server does not implement these switches. Run fresh processes between changes because some switches are read once. The historical sequence is deliberately fixed for reproduction. Alternate order in later rounds to check sensitivity to warm-up and clock drift.
