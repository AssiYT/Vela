# How Vela measures new code

**Each of six projects earns one pass or one failure.** The [creation suite](../bench/create.mjs) supplies two unimplemented JavaScript functions in separate files, a client module and a plain-language request. It covers stock allocation, tree edits, credit distribution, recursive templates, dependency scheduling and text edits with caret tracking. The client and function contracts stay visible. The tests stay outside the workspace.

## Reproduce the two local profiles

Use a fresh PowerShell session in Vela’s source directory with Node 24 or later and the locked dependencies installed. Close any running model server first. The default [runtime](../server/runtime.mjs) looks under `%USERPROFILE%\Mnemo Models` and uses `%APPDATA%\mnemo\llama-server\b12986\cuda\llama-server.exe`. Set `VELA_MODELS` and `VELA_LLAMA` for alternative locations.

```powershell
node --test test/create.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'Fixture checks failed' }

$env:VELA_BENCH_MODEL = 'moe'
try {
    node bench/edits.mjs create-35b-replay.json 0 271 create 65536
    if ($LASTEXITCODE -ne 0) { throw '35B run stopped' }
} finally {
    $env:VELA_BENCH_MODEL = $null
}

node bench/edits.mjs create-27b-replay.json 5 271 create 40960
if ($LASTEXITCODE -ne 0) { throw '27B run stopped' }
```

The [runner](../bench/edits.mjs) writes each report after every task, replacing any previous replay with the same name. Require six distinct rows and inspect the model filename, actual depth and per-call context. Select `create` explicitly. The older `all` group omits this suite.

| Model file | Draft depth | Context tokens | KV cache |
|---|---:|---:|---|
| [`Qwen3.6-35B-A3B-UD-IQ3_S.gguf`](create-35b.json) | 0 | 65,536 | Q8 |
| [`Qwen3.8-27B-UD-Q3_K_XL.gguf`](create-27b.json) | 5 | 40,960 | Q8 |

These are complete desktop profiles. Architecture, weight quantization, window and multi-token prediction differ. For a common Q8 window, rerun with 24576 as the final argument on both commands. To isolate drafting, compare depths 0 and 5 on the **same 27B model**.

## How to read the score

- Auto mode permits six calls per task and 4,608 generated tokens per call. Reasoning, generated examples and web access are off. Both profiles use seed 271, temperature 0.2, top-p 0.95 and top-k 40. Prompt caching is off for each first call and on for follow-ups.
- The [grader](../bench/projects.mjs) requires a staged change, static checks and successful execution of hidden assertions in QuickJS. The interpreter allows project modules only, with an 8 MiB heap, a 256 KiB stack and a 500 ms interruption deadline. Errors stop that task. Hidden failures never enter the repair loop.
- The [controls](../test/create.test.mjs) pass all six handwritten references and reject all 18 unchanged or one-function attempts. The 80 assertions include 38 in the tree task alone. Compare projects passed out of six. Object checks allow extra fields and require expected fields, while arrays must also match length and order.
- `rows[].ms` measures the agent loop, including reads, generation, retries, staging and automatic checks. It excludes the separate warm-up, fixture setup and independent grading. Include failures in the total. Divide that total by passes for time per successful task, leaving the metric undefined for zero passes.

This is a fixed-order, single-seed sample of small pure JavaScript modules. It cannot establish production reliability, browser behavior or a general model ranking. Inspect failure details for runtime interruptions and token caps. The JSON files store response hashes and timing data without the actual patches, so they cannot reconstruct a failed implementation.

