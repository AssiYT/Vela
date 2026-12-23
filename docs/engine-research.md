# Where the next speedup could come from

**The strongest lead is a boundary inside the GPU code.** At three draft tokens, the main model can verify four positions together. At four and five draft tokens, two of this file’s most common weight formats become eligible for a different CUDA kernel. We can test that boundary independently of changes to the prompt or the model.

This study concerns one Windows PC, its RTX 5070 Ti 16 GB, `Qwen3.8-27B-UD-Q3_K_XL.gguf` and [llama.cpp b12986, commit 78ab1ed](https://github.com/ggml-org/llama.cpp/commit/78ab1ed222410777bc1431254de47f2fae04428f). The [project results](results.md) address coding quality. This guide examines engine behavior.

## What changed when the draft grew

The [timing control](../bench/engine.mjs) asks for three precise edits and compares the resulting source. This initial sweep used one fresh request and one exact replay at each of 793, 3,984 and 10,034 prompt tokens. All 42 responses below were identical, 113 tokens long, and passed. Each replay reused all but four input tokens. The table shows medians across the three replay sizes, excluding model loading. It is a single fixture at three lengths.

| Stock MTP depth | Accepted / drafted per reply | Replay decode tokens/s | Replay wall time |
|---|---:|---:|---:|
| [2](engine/stock2.json) | 74 / 76 | 108.1 | 1,120 ms |
| [3](engine/stock3.json) | 83 / 87 | 127.7 | 966 ms |
| [4](engine/stock4.json) | 89 / 92 | 148.7 | 843 ms |
| [5](engine/stock5.json) | 93 / 95 | 166.2 | 757 ms |
| [7](engine/stock7.json) | 97 / 105 | 174.5 | 727 ms |
| [9](engine/stock9.json) | 100 / 108 | 186.4 | 697 ms |
| [12](engine/stock12.json) | 102 / 120 or 103 / 108 | 185.6 | 744 ms |

Compared with depth 3, depth 5 cut median replay time by **22%** and depth 9 by **28%** on this fixture. Raising the cap to 12 gave no further median improvement. At 10,034 tokens, the fresh depth-3 request spent 5.90 seconds reaching the first token out of 6.79 seconds total. With the prompt cached, the whole request took 0.98 seconds. A faster decoder has much less opportunity to help on a fresh long prompt.

These quick runs were collected during development on a shared desktop. Changes in CPU load, clock rates and cache state can affect timings. The high draft acceptance on near-copy edits makes this a poor predictor of original code generation.

## Why these particular depths matter

Reading the local GGUF header and summing matrix dimensions by [ggml type](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/include/ggml.h#L227-L242) gives 9.36 billion IQ4_XS elements and 8.21 billion IQ3_S elements. Only 2.02 billion matrix elements are Q3_K. Element counts tell us which paths to investigate. They do not measure GPU time.

The [CUDA dispatcher](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/ggml-cuda.cu#L2270-L2283) selects a specialized matrix multiplication kernel for small batches before falling back to other kernels. Its [thresholds and eligibility checks](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/mmq-few.cu#L1495-L1578) were tuned on an RTX 5090. IQ3_S needs five columns and IQ4_XS needs six. The [RTX 5070 Ti also has compute capability 12.0](https://developer.nvidia.com/cuda/gpus), but a different balance of memory bandwidth and compute. An [MTP verification step](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L3307-L3315) allows one target position plus the draft length. The actual shape, alignment and remaining tokens determine which kernel executes.

**Isolate the kernel effect.** On the experimental SM120 build, hold depth at 3. Start with `VELA_CUDA_IQ3_MIN=5` and `VELA_CUDA_IQ4_MIN=6`. Lower only the first to 4, then only the second to 4, then both. For the reverse control, hold depth at 5 and raise one threshold at a time to 7. These environment variables belong to the experimental patch. Stock ignores them. Check the dispatch in a profiler. A comparison between different compilers or different draft lengths cannot isolate this change.

**Look for a second transition at depth 8.** The same kernel processes [groups of eight columns](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/quantize.cuh#L22-L30). At nine to sixteen verification positions, it can [double the tile height](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/mmq-few.cu#L1234-L1255) from 16 to 32 rows for [eligible formats](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/mmq-few.cu#L81-L85) including both IQ types. The matrix needs at least 32 rows per GPU streaming multiprocessor. Profile depths 7, 8 and 9. To isolate the effect, compare depth 9 with the existing 16-row fallback forced for those two types only. Preserve the alignment checks. Measure GPU time per verification, register spills and end-to-end time. The depth sweep alone does not establish that the taller tiles helped.

## Other experiments

1. **Check whether moving target sampling helps.** Adding `--backend-sampling` at depth 5 produced [800 ms](engine/stock5-backend.json) versus [757 ms](engine/stock5.json) for the median replay. Leave it off unless profiling shows a benefit on other workloads. [Draft sampling already defaults to the backend](https://github.com/ggml-org/llama.cpp/blob/b12986/common/common.h#L345-L367). A [raw target readback](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-context.cpp#L2448-L2461) for four positions and 248,320 vocabulary entries is 3.79 MiB. Check the transfer size and time spent in CPU sampling. The [sampler chain](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-sampler.cpp#L734-L771) only offloads a supported prefix. [Grammar constraints or a reasoning budget](https://github.com/ggml-org/llama.cpp/blob/b12986/common/sampling.cpp#L430-L440) disable this path. Reject a result that silently changes a required constraint.

2. **Measure the cost of expanding the Q8 cache.** At four queries, the [ordinary quantized Flash Attention path](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn.cu#L768-L819) usually selects the matrix kernel. It [requests f16](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn.cu#L490-L503) and can [convert the active K and V tensors](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn-common.cuh#L1369-L1438) on each verification. Compare q8_0 and f16 at the same 12,288-token allocation and 10K input. If conversion dominates, test the [existing two-column vector kernel](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn-vec.cuh#L594-L625) for four queries with 256-wide heads and compiled Q8/Q8 support. Preserve mask and alignment checks. Exclude indexed KV rows, which the vector kernel supports only for one query. Check numerical accuracy and long-context retrieval before considering shipment.

3. **Tune the draft’s own cache.** A Q8 target still gets a [separately configured draft cache](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L3189-L3196) that defaults to f16. The [Qwen MTP head](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-model.cpp#L3544-L3556) has one attention layer. With four KV heads of width 256, 24,576 positions require about 96 MiB at f16 or 51 MiB at q8_0, before overhead. Test `--spec-draft-type-k q8_0 --spec-draft-type-v q8_0`. In a separate trial, reduce the draft’s physical batch with `--spec-draft-n-ubatch 128`. Watch free VRAM, first-token delay and acceptance. Saving 45 MiB matters mainly near a memory limit.

4. **Avoid wasted draft work on harder text.** Test `--spec-draft-sampling probabilistic` at Vela’s temperature of 0.2. The [rejection verifier](https://github.com/ggml-org/llama.cpp/blob/b12986/common/sampling.cpp#L744-L818) compares target and proposal distributions. [Temperature zero bypasses rejection](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-context.cpp#L595-L598). Separately, compare greedy drafts at `--spec-draft-p-min 0.0`, `0.4` and `0.7`. The [confidence check](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L2323-L2362) happens after computing a proposal, so stopping early saves only subsequent work. Score correct tasks per minute. A high acceptance percentage alone can reward an overly cautious drafter.

5. **Look for avoidable waits.** Test `GGML_CUDA_GRAPH_CHUNK_SIZE=0` against the [512-node default](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/ggml-cuda.cu#L3253-L3260) in separate processes. If profiling shows stalls during MTP, inspect [pending hidden-row transfers](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L2224-L2229) and the [second read after partial acceptance](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L2421-L2454). Each row is only 20 KiB, but [the access can block on a device event](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-context.cpp#L1635-L1656). Explore retaining the accepted row on device until a checkpoint needs a host copy. This requires tests of cancellation, partial rejection, checkpoint restore and request boundaries.

## One experiment worth building next

**Adapt draft length to measured time per committed token.** Keep one loaded context sized for the largest tested depth. Choose between a few measured depths at request boundaries, using prior timings for similar prompt lengths and workloads. Within a request, only shorten drafts when recent verification results justify it. Apply the cap [inside the drafting loop](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L2358-L2362). The generic [post-draft truncation](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L3609-L3618) has already spent the compute. Compare the policy with the best fixed depth on unseen tasks.

[TableTune](https://arxiv.org/abs/2610.38968) motivates timing each candidate on the actual serving path. Its experiments used vLLM. A [December Qwen3.8 MTP study](https://arxiv.org/abs/2612.18125) found that acceptance curves could predict which setting won while misestimating the benefit. Both studies involved different serving conditions. This local policy remains a hypothesis.

## Measurement and rejection rules

Use the [local benchmark](../bench/engine.mjs) without `--quick`, rotate configurations across fresh processes and keep other GPU work and compilation idle. Record the CUDA DLL identity, compiler, flags, model, input length, cache reuse, first-token time, total time, tokens/s and peak memory. [Server timings](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-common.cpp#L149-L167) include draft totals. With metrics enabled, [per-position counters](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-task.cpp#L1613-L1673) show how often later positions contribute. Use [Nsight Systems](https://docs.nvidia.com/nsight-systems/UserGuide/) for separate diagnostic runs. Profiling overhead can distort timings.

This PC has CUDA 13.5, Visual Studio 2022 Build Tools with MSVC 14.44, CMake, Ninja, Nsight Systems and Nsight Compute. The local source build targets [120a](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/CMakeLists.txt#L93-L113). Compare changes against an unmodified build made with the same toolchain. The downloaded binary used Clang.

**Proposed release gate**

Repeat the timing control, then run paired code generation, bug fixes, multi-file edits and cancellation tests with identical time budgets. Reject crashes, GPU spill, invalid patches, new behavioral failures or stale state after restore. Prefer the simpler configuration unless the new one improves total seconds per correct task by at least 5% across repeated runs without a material first-token regression. That threshold is an engineering choice. Larger held-out trials are needed for a statistical quality claim.
