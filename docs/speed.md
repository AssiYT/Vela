# Faster local coding on a 16 GB RTX 5070 Ti

**Start with Qwen3.8 27B and multi-token prediction for coding on this PC.** Vela’s [project tests](results.md) favor that combination. Keep one model warm, and prefer small edits. For a small change, keeping the previous prompt reusable or skipping an unnecessary model call can save more time than faster decoding. See [the engine study](engine-research.md) for the next experiments.

This guide covers inference without retraining. It combines local measurements from 6 December 2026 with selected research available through 19 December. The measurements below came from **Mnemo's earlier microbenchmarks**, separate from Vela's [exercise runs](contracts.json). They establish directions for testing. They cannot establish a winner on coding quality.

## What this machine actually did

Mnemo ran each prompt three times with a 400-token output cap, Flash Attention, one inference slot and all layers on the GPU. Times below are medians, excluding model loading. The key/value (KV) cache stores intermediate results from reading text. “Cold” means the model was already in memory and had to process the prompt afresh. “Warm” reuses 11,972 of 11,976 input tokens. This is close to ideal reuse. The labels q8_0 and f16 refer to the precision of that cache. The model weights stayed the same.

| Qwen3.6 35B A3B UD-IQ3_S | First token | Decode tokens/s | Total for 400 tokens | GPU memory for KV |
|---|---:|---:|---:|---:|
| 32K q8_0, cold | 2,267 ms | 157.1 | 4,808 ms | 340 MiB |
| 32K q8_0, warm | 36 ms | 157.0 | 2,578 ms | 340 MiB |
| 32K f16, cold | 2,249 ms | 164.3 | 4,679 ms | 640 MiB |
| 32K f16, warm | 36 ms | 164.4 | 2,463 ms | 640 MiB |
| 64K q8_0, cold | 2,270 ms | 156.9 | 4,815 ms | 680 MiB |

**Reusing the prompt saved 2.23 seconds, or 46% of total time.** Switching the warm cache to f16 saved 115 milliseconds at a cost of 300 MiB. Reserving 64K instead of 32K barely changed speed at the same 12K input length. Only 937 MiB remained free immediately after loading the 64K configuration. The runner skipped 64K f16 because its estimated footprint exceeded the chosen reserve.

The [Qwen3.6 model card](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) lists 35 billion parameters with 3 billion active per token. [Qwen3.8 27B](https://huggingface.co/Qwen/Qwen3.8-27B) is dense. Reading the local GGUF headers showed four `blk.64.nextn` tensors in the 27B file and no such prediction head in the 35B file. Only the former can use its embedded multi-token prediction head for the following experiment.

| Qwen3.8 27B UD-Q3_K_XL | Reserved context | Code tokens/s | Prose tokens/s | Code time for 400 tokens |
|---|---:|---:|---:|---:|
| Plain | 40,960 | 52.1 | 52.1 | 7,811 ms |
| MTP depth 1 | 25,600 | 83.1 | 72.7 | 4,985 ms |
| MTP depth 2 | 25,600 | 97.8 | 79.2 | 4,267 ms |
| MTP depth 3 | 25,600 | 112.6 | 77.0 | 3,697 ms |

The depth-3 configuration produced code **2.16 times as fast** by decode rate with 37.5% less reserved context. The prompt token counts differed slightly across configurations. All 12 tool-call samples hit the output limit with incomplete JSON. This comparison shows a promising speed difference and leaves tool reliability unresolved. The 35B and 27B trials used different prompts, so a direct model ranking requires another experiment.

The raw files live in the original project's `tools/measure/results` directory as `kv-2026-12-06T21-02-42.json` and `mtp27-2026-12-06T21-07-07.json`. Dry runs were excluded. The short trials cannot establish tail latency or correctness.

## Ranked experiments

1. **Keep the prompt prefix reusable.** Put stable tool instructions first. Append new observations to the conversation. Limit large logs before they enter the prompt, and refresh file contents when the disk changes. Compare the same sequence of edits with and without cache reuse. [TraceLab](https://arxiv.org/abs/2606.30560) found long contexts and short outputs across about 4,300 coding sessions. In [The Physical Cost of Context](https://arxiv.org/abs/2610.34763), pruning old observations reduced visible prompt volume by a third while increasing the amount of text the GPU had to reprocess more than sixfold in one experiment. Calculate the reused fraction as `cache_n / (cache_n + prompt_n)` from the timing fields in the [llama.cpp b12986 server guide](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/README.md). Count missing values as unknown.

2. **Measure time to the first correct edit.** Batch independent reads, favor exact small replacements, and keep the first patch that passes independent acceptance tests. Report syntax-only checks separately. [Termination Lag](https://arxiv.org/abs/2611.14960) found that 38–82% of successful runs across its settings reached a correct patch on the first source edit. Only hindsight established that result. Keep the checks that catch regressions. Record how often extra calls repair a failure or introduce a new one.

3. **Test MTP depth 2 and 3 on the 27B file.** Compare against plain decoding with all arms at 24,576 tokens, identical prompts, sampling, output caps and checks. The [speculative decoding guide](https://github.com/ggml-org/llama.cpp/blob/b12986/docs/speculative.md) documents `--spec-type draft-mtp --spec-draft-n-max 3`. Score complete tool calls and correct edits. [SpecSearch](https://arxiv.org/abs/2611.22296) shows why workload, concurrency and hardware can change the best setting. Keep one model loaded per session because switching adds startup time and loses cache reuse.

4. **Try f16 for the 35B cache only with spare VRAM.** At 24,576 tokens the saved allocation rates imply about 255 MiB for q8_0 and 480 MiB for f16. These estimates cover KV alone. Measure actual headroom with the editor and preview open. The GGUF weight quantization stays fixed. [A study of hybrid models](https://arxiv.org/abs/2611.38968) found that recurrent state and KV precision affect different tasks. Its smaller models offer no guarantee for these two files. [Quantize with Confidence?](https://arxiv.org/abs/2607.14181) also found code quality varied with the weight quantization method on other model families. Test each exact file.

5. **Reserve n-gram speculation for a copy-heavy workload trial.** On repetitive TypeScript, `--spec-type ngram-mod` reached 164.7, 455.4 and 384.1 tokens/s against roughly 168 plain. The first run showed no benefit. The median for a warm stock report fell from 157.0 to 152.8 tokens/s. The engine shares an n-gram pool across requests, so repeated examples can flatter the result. Test unseen edits in a fresh process as well as repeated work. [The software engineering study](https://arxiv.org/abs/2604.26469) similarly found that repeated code favors model-free drafting.

## A new experiment for Vela

**Can a shorter patch beat faster full-file generation?** At the observed rates, decoding 400 repeated tokens at 384.1 tokens/s takes about as long as decoding 175 tokens at 167.7 tokens/s. That gives a starting hypothesis. Compare small exact replacements, full rewrites, and speculative full rewrites on the same edits. Include all retry time when a replacement misses its target. Keep the original file and acceptance suite identical. Separate tasks by how much original code the final patch retains. The 175-token estimate excludes prefill and failures and should stay out of automatic routing until measured.

More ambitious work can wait. [Embedding-space probing](https://arxiv.org/abs/2603.17942) explores training-free drafting that needs engine support. [KVMem](https://arxiv.org/abs/2609.04852) virtualizes long histories on a 24 GB laptop GPU. [CoKV](https://arxiv.org/abs/2612.23532) pools cache traffic across eight B200s. None supplies a measured gain for this single 16 GB setup.

## How to decide

Use paired tasks with identical starting files, seeds and time budgets. Alternate order, isolate cache state between variants, then run a separate realistic follow-up sequence. Include cold starts in a separate result. Keep hidden behavioral tests outside the editable files and inspect visual changes in a browser. Track first-pass success, final success, timeouts, tool parse errors, repairs, uncached input, generated tokens and peak VRAM.

Report **total elapsed time across all attempts divided by correct tasks**, alongside success counts and median paired completion time on tasks both variants solved. Retain the baseline when the speed gain comes with unexplained failures. An initial small trial should guide the next test. A competitive claim needs fresh projects, varied languages and enough repeated trials to estimate uncertainty.
