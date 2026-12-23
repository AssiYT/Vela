# Staged editing benchmark

This measures the 0.5.0 binary. For the 0.5.1 change after a project switch, see [the comparison of both builds](../staged-next/README.md).

On one RTX 5070 Ti, Vela processed 40 paired turns in **76.14 seconds** with predictive caching and **87.35 seconds** with standard caching. Twelve follow-up edits took 36.81% less time. Fourteen unrelated edits took 0.66% longer. The model reused more prompt tokens. Its decode rate was 192.62 versus 194.87 tokens/s.

Both modes used the same Windows x64 engine, Qwen3.8-27B-UD-Q3_K_XL.gguf, 40,960-token context, FP8 cache, exact KV method and adaptive MTP depth 5. The seed was 733. A uses 98304+eos. B uses 98304+spare, which can save a checkpoint at an existing prefill boundary before a named file. It still checks that the actual token prefix matches before reuse.

## Reproduce

Place this directory at bench/staged in a Vela source checkout. Run these commands from the checkout root. The first uses only Node.js. The second requires Vela's installed dependencies and runs scripted replies through the real agent without loading a model.

    node bench/staged/run.mjs --verify
    node bench/staged/run.mjs --smoke

For a live comparison on the supported Windows desktop profile, close other inference sessions. Use the same model folder as the desktop. Set VELA_MODELS if the model lives elsewhere. Replace the sample path below with the folder containing the installed Vela executables.

    $engine = 'C:\path\to\Vela\resources\engine\blackwell'
    $env:VELA_TUNED_BINARY = Join-Path $engine 'llama-server.exe'
    $env:VELA_FLYX_BINARY = Join-Path $engine 'flyx-standalone.exe'
    node bench/staged/run.mjs --live

The live run takes about four minutes on the test machine. It creates fresh synthetic workspaces beside the scripts, removes only those workspaces after each run and prints the temporary output directory containing full reports. Keep the checkout unchanged during the run. The benchmark requires the measured engine SHA-256 1c990c83a95da5e6c99c2f47a50d0b582b46ec28812cb6a09a0d80d3f6132b5b.

## What the numbers mean

Each fresh engine handles one warmup followed by 20 turns across nine synthetic projects with 130 to 517 files each. The order A, B, B, A gives two matched pairs. The test checks pending drafts, syntax, untouched files and fresh questions across projects. A pair fails if the model settings, source, executable, task checks, prompts, output hashes, token counts, stops, staged bytes or answers differ. Model identity uses filename, size and modification time. The executable and source use SHA-256.

Agent time includes tools and inference. Including startup and warmup gives 96.78 seconds for B and 109.05 for A. Decode rate excludes the first generated token of each call, which comes from prefill. The cache reused 36,288 versus 9,536 input tokens out of 179,560 per mode. One case lost a short prefix after restoring a longer branch. Its two edits averaged 128 ms longer. The other twelve isolated edits retained the short prefix.

The included results.json contains numeric measurements and paired transcript digests. The offline report recomputes times and checks digest agreement. Full output comparison requires a live run. The published run used a frozen copy of Vela's agent modules. Later source versions can change the prompts and outcomes. These repeated fixtures use one seed and one machine. They do not measure quality across all coding tasks.
