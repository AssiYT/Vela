# Which engine should Vela try next on Windows?

**Vela now includes FLYX as an option for the existing Qwen3.8 27B GGUF.** The [local comparison](release-speed.md) used the same file with different engine implementations and cache formats. Ignis has promising measurements on short agent tasks with different weights. For long source files, NInfer-all has the closest hardware match.

These are **third-party measurements** on desktop RTX 5070 Ti 16 GB cards. The Windows reports use different weights, prompts, sampling and cache settings. The ExLlamaV3 reports identify the card but leave the OS unspecified. See [Vela’s local edit timings](speed-results.md) and [new code evaluation](new-code-evaluation.md) for the application’s own workloads.

## Qwen3.8 27B

Decode speed measures how quickly tokens arrive once generation is underway. Multi-token prediction (MTP) proposes several tokens using the model’s own prediction head. DFlash2 uses a companion model. The number of proposals that pass verification varies with the task.

| Engine | Reported decode tokens/s | What the test covered |
|---|---:|---|
| [FLYX](https://github.com/enwove/flyx/blob/main/docs/benchmarks.md#decode-and-prefill-on-four-gpus) | 68.8 plain, **167.2 MTP**, 154.4 DFlash2, 156.1 combined | Windows 11, UD-IQ3_XXS. One greedy run per mode across three 128-token prompts covering code, explanation and copying. The separate **332.8** DFlash2 result was one code prompt. The Windows mixed run omitted token IDs. |
| [Ignis 0.8.0](https://github.com/gpillon/ignis/issues/360) | **240.9** pooled on four coding prompts, **204.0** pooled on three agent prompts | Windows 11 Pro, 16 GB profile, DFlash2. Outputs were 17–122 and 74–256 tokens respectively. The quoted 261 and 224 are medians. Context adapted to 65,536. An 8K prompt took 4.43 seconds to first token. |
| [NInfer-all](https://github.com/iamwavecut/ninfer-all/blob/master/docs/performance/field-reports.md#rtx-5070-ti-windows-11) | **133.1** at 1.2K input, **112.6** at 33.4K, **102.8** at 86K | Windows 11, Ryzen 7 9800X3D, 32 GB RAM. GSQ-RCO IQ3_S, MTP depth 3. One greedy 512-token source summary per length. Peak 15,600 MiB including desktop. Its llama.cpp comparison disabled MTP. |
| [ExLlamaV3](https://note.com/ktakamuki/n/n7583983a9b33) | **70.4** short, **78.5** at 32K with MTP, versus 51.4 and 47.6 plain | EXL3 3.00 bits per weight, FP16 cache. The reporter hit a memory limit at 60K with MTP. [Tuned 128K runs](https://note.com/ktakamuki/n/n4f6e1fdee4ef?hl=en) with a 4-bit cache and custom attention code reached a median 40.8 over five trials. |
| [ik_llama.cpp](https://github.com/ikawrakow/ik_llama.cpp/issues/2335) | About **73** short, **46** over roughly 4,000 output tokens | Windows, mixed IQ4_KT and IQ4_KS GGUF, 4-bit cache, MTP depth 2. A user reported these warmed-up speeds while investigating a startup problem. This is a [llama.cpp fork](https://github.com/ikawrakow/ik_llama.cpp). |

**Long prompts can dominate the wait.** In [FLYX’s Windows long-context test](https://github.com/enwove/flyx/blob/main/docs/benchmarks.md#coding-at-262k-context), reading 260,051 input tokens took **330.37 seconds** before decoding at 113.5 tokens/s. The setup kept 16,384 tokens on the GPU, used system RAM for the rest and introduced 2-bit compression beyond 123,203 tokens. A successful lookup in that test says little about solving a multi-file bug.

## What would need to change

- [FLYX](https://github.com/enwove/flyx) provides a native Windows executable, OpenAI-compatible Chat Completions, GGUF K and IQ blocks, and embedded MTP. It lists the dense `qwen35` architecture. Check fit and output quality with `Qwen3.8-27B-UD-Q3_K_XL.gguf` before extrapolating from the smaller benchmark file.
- [Ignis](https://github.com/gpillon/ignis#the-27b-on-a-16-gb-card) needs a separate 12.5 GiB package with a 3-bit EXL3-derived model and DFlash2. Its 16 GB profile disables image input. Changing the weights warrants a fresh correctness test.
- [NInfer-all’s importer](https://github.com/iamwavecut/ninfer-all/blob/master/docs/weight-conversion.md) can preserve the 27B GGUF tensor blocks in a separate `.ninfer` file using `qwen3_8_27b_gguf`. Its [format list](https://github.com/iamwavecut/ninfer-all/blob/master/docs/gguf.md) includes Q3_K.
- [ExLlamaV3](https://github.com/turboderp-org/exllamav3) requires [EXL3 weights](https://huggingface.co/turboderp/Qwen3.8-27B-exl3) and a Windows Python/CUDA environment with Triton. [TabbyAPI](https://github.com/theroyallab/tabbyAPI) provides an OpenAI-compatible endpoint. In [LLMBench’s 662-question comparison](https://tzipproth.github.io/LLMBench/leaderboard.html), EXL3 4-bit averaged 20.3 seconds per answer with 616 correct. UD-IQ4_XS GGUF averaged 19.8 seconds with 612 correct. These are general reasoning tasks.
- [Upstream vLLM](https://docs.vllm.ai/en/latest/getting_started/installation/gpu/) directs Windows users to WSL or a community fork. Its [GGUF support](https://docs.vllm.ai/en/latest/features/quantization/gguf/) requires an experimental plugin. Revisit it for a Linux server serving simultaneous users.

## Qwen3.6 35B A3B

The 35B uses a mixture of experts. Dense 27B support alone leaves compatibility unresolved. [Strata-MoE](https://github.com/jackbapa/strata-moe) targets Windows and the exact `Qwen3.6-35B-A3B-UD-IQ3_S.gguf` filename. It uses GGML and adds a separate 1.99 GB Q8_0 draft file for MTP. Its 51.47 tokens/s at 8K input came from a simulated 16 GiB budget on a larger card. Whole-card use reached 16,859 MiB, beyond this GPU’s capacity. Keep the existing 35B route until a physical 16 GB test demonstrates a gain.

## How to decide

Run one request at a time. Alternate engines on identical new-code, prose and multi-file edit prompts. Match model bytes, chat template, sampling, input lengths and output limits wherever possible. Separate first-use and repeated prompts. Record time to first token, decode tokens/s, peak memory, valid tool calls and passing tests. Include failed attempts and retries in **total elapsed seconds per passing task**. A faster engine earns the default only if it preserves correctness and reduces that wait.
