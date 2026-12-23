# How much code can Vela keep in context?

**The 27B traced a request correctly through 58,886 input tokens.** The 35B fit 117,945 tokens but followed the wrong button. Start with the 27B for coding based on [Vela's project tests](results.md). Use the 65,536-token window when a change spans enough files to justify the extra processing. Treat the 131,072-token option on the 35B as experimental.

The [Qwen3.8 27B](https://huggingface.co/Qwen/Qwen3.8-27B) and [Qwen3.6 35B A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) model cards and both local GGUF headers specify **262,144 native positions**. Input, chat formatting, tool results and output share those positions. No RoPE scaling is needed within this limit. A model's native length, the memory allocated by the server, and the length at which a coding task still succeeds are three different measurements.

## What actually fit

These are early **allocation probes** using [llama.cpp b12986](https://github.com/ggml-org/llama.cpp/commit/78ab1ed222410777bc1431254de47f2fae04428f), one slot, Flash Attention, automatic layer placement and a 384 MiB fit target. The 27B used multi-token prediction (MTP) at depth 5 with 128-token physical batches for both contexts. The 35B used a physical batch of 256. Q4 and Q8 below mean `q4_0` and `q8_0` for both keys and values. The GGUF weights stayed fixed.

| Model | Allocated tokens | Main / draft cache | Calculated KV, MiB | Free after warm-up, MiB |
|---|---:|---|---:|---:|
| 27B | [32,768](engine/ctx32.json) | Q8 / Q8 | 1,156 | 1,276 |
| 27B | [49,152](engine/ctx48.json) | Q8 / Q8 | 1,734 | 561 |
| 27B | [65,536](engine/ctx64.json) | Q4 / Q8 | 1,288 | 854 |
| 35B | [98,304](engine/ctx96-moe.json) | Q8 / none | 1,020 | 882 |
| 35B | [131,072](engine/ctx128-moe.json) | Q4 / none | 720 | 1,102 |

These files contain no graded long prompts. The warm-up confirms that a short request completed. The logs do not establish all-layer GPU placement, peak memory during a long request, or long-range accuracy. The memory readings include other applications.

## What the long prompt tested

The [repository tracing test](../bench/long.mjs) generates similar TypeScript modules and spreads three relevant ones across the input. Starting with an exact page path, the model must find the primary button, resolve the menu action, and return the production endpoint. The grader checks all five fields in a JSON tool call. The middle variant places the page near 50% of the files, the menu near 94% and the request near 6%.

| Model, KV, allocation | Input tokens | Modules | First token | Total | Free after reply | Grade |
|---|---:|---:|---:|---:|---:|---|
| [27B, Q8, 40,960](engine/long40.json) | 36,730 | 241 | 24.36 s | 24.81 s | 885 MiB | Pass |
| [27B, Q4, 65,536](engine/long64.json) | 58,886 | 387 | 43.09 s | 43.60 s | 896 MiB | Pass |
| [35B, Q8, 65,536](engine/long64-moe.json) | 58,886 | 387 | 19.27 s | 19.74 s | 1,243 MiB | Fail |
| [35B, Q4, 131,072](engine/long128-same.json) | 58,886 | 387 | 19.22 s | 19.98 s | 1,025 MiB | Fail |
| [35B, Q4, 131,072](engine/long128-moe.json) | 117,945 | 776 | 44.91 s | 45.95 s | 1,052 MiB | Fail |

The [benchmark](../bench/engine.mjs) sent the modules directly to the model with a 256-token physical batch. The 27B used the **default f16 draft**. This changed two settings from the 65,536 allocation probe above, so this comparison cannot isolate the effect of the draft cache. Waiting for the first token accounted for almost the entire request.

Vela's [agent](../server/agent.mjs) reserves room for output and uses a conservative byte budget to [select relevant excerpts](../server/context.mjs). Choosing a larger [server window](../server/runtime.mjs) increases capacity without automatically sending a whole project. A direct engine benchmark can therefore contain much more text than a typical Vela request.

**The same 387 modules produced different results.** Both 35B runs found operation `op-405609` but copied workflow `558700` from module 60. The operation's actual workflow in module 24 was `662753`. The 27B selected the correct endpoint. Switching the 35B to Q8 did not resolve this particular error.

At 776 modules the 35B again found the correct menu and returned valid JSON. The page in module 389 specified `preview` as primary and `publish` as secondary. The answer followed the secondary action to its real operation and endpoint. A syntax check would have missed the error. A useful follow-up experiment is to re-read the exact action declaration and its competing choices before committing an edit.

The fixture uses the module count as a seed. Different lengths change the task and the correct answer. These traces demonstrate individual successes or failures. To rank models or cache formats, hold the module count and ordering fixed.

## What helped the most

The [retrieval experiment](../bench/trace-slice.mjs) used the exact registry format to select the page, its menu and **all four candidate operations**. The model still had to choose the right action and environment. Each reduced input contained six complete modules. The paired middle-position requests below had no cached input.

| Model, allocation | Modules in repository | Reduced tokens | Full request | Reduced request |
|---|---:|---:|---:|---:|
| [27B, 65,536](engine/slice64.json) | 387 | 1,055 | 43.60 s, pass | 1.22 s, pass |
| [35B, 65,536](engine/slice64-moe.json) | 387 | 1,055 | 19.74 s, fail | 0.72 s, pass |
| [35B, 131,072](engine/slice128-moe.json) | 776 | 1,054 | 45.95 s, fail | 0.70 s, pass |

All three reduced inputs also passed when the relevant files changed order. These are permutations of two synthetic tasks. Timings cover model requests and exclude parsing the repository, loading weights and selecting modules. The selector only understands this test registry. The practical next step is to measure an equivalent search using real imports, definitions and callers, including search time and the cost of missing a necessary file.

## The memory calculation

Reading the local tensor directories gives the following counts. The model stores keys and values only for [full-attention layers](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-model.cpp#L3443-L3452). Every fourth layer in the main model uses full attention. The others have fixed-size recurrent state.

| Local GGUF | Attention / recurrent layers | KV heads × width | Q8 KiB/token | Q8 key + Q4 value KiB/token | Q4 KiB/token |
|---|---:|---:|---:|---:|---:|
| Qwen3.8-27B-UD-Q3_K_XL | 16 / 48 | 4 × 256 | 34 | 26 | 18 |
| Qwen3.6-35B-A3B-UD-IQ3_S | 10 / 30 | 2 × 256 | 10.625 | 8.125 | 5.625 |

Multiply the attention layer count by KV heads, head width, positions and the combined bytes per key and value element. The [packed blocks](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-common.h#L193-L256) store 32 elements in 34 bytes for Q8 or 18 for Q4, including scales. Use [256-token rounding](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-context.cpp#L393-L411). The 27B has one [separately cached MTP layer](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-model.cpp#L3544-L3556). It adds 2.125 KiB per position in Q8, or 4 in f16. The local 35B file has no prediction head.

The [35B server log at 65,536](engine/long64-moe.json) confirms all 41 layers offloaded and exactly 680 MiB of Q8 KV. It also reports 12,634.81 MiB of model weights, 62.81 MiB of recurrent state, 2.66 MiB for rotation and 186.01 MiB of GPU compute buffers. Summing these gives 13,566.29 MiB before driver, runtime and desktop overhead.

**Budget for temporary memory too.** From 32,768 to 49,152 on the 27B, Q8 cache storage grew by 578 MiB. Observed free memory dropped by 715 MiB. The [scheduler reserves a graph with the full context](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-context.cpp#L802-L838). CUDA's [Flash Attention allocator](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn.cu#L886-L920) can request [temporary f16 copies](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn-common.cuh#L84-L116) of one layer's K and V. At these shapes, two separate graphs could account for 128 MiB of the 137 MiB difference. Allocator reuse, masks and desktop activity also affect the total.

## Three experiments worth running

1. **Try the draft at higher precision.** At 65,536 positions, the 27B's single draft layer uses 136 MiB of Q8 KV and may need another 256 MiB for conversion. F16 needs 256 MiB of KV with no conversion. Hold the main cache at Q4 and change only `--spec-draft-type-k f16 --spec-draft-type-v f16`. This could free memory even though stored KV grows. Compare compute buffer size, free memory, first-token delay and acceptance.

2. **Trade speculative speed for more space on large reviews.** Try 98,304 positions on the 27B with Q4 and MTP off. [The loader can skip the prediction weights](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-model.cpp#L4248-L4267), which occupy 334.75 MiB in this file. The draft's KV and compute graph also disappear. For the 35B, test 196,608 Q4 positions before attempting all 262,144. The latter requires 1,440 MiB for KV alone. If needed, [`--n-cpu-moe 1`](https://github.com/ggml-org/llama.cpp/blob/b12986/common/arg.cpp#L2754-L2763) moves the first layer's routed experts to CPU, 274 MiB of tensors in this file. Measure the latency cost before accepting that trade.

3. **Compare cache formats at a fixed prompt length.** Keep [Hadamard rotation](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-kv-cache.cpp#L301-L348) enabled for quantized caches. If Q4 loses accuracy, test Q8 keys with Q4 values. This pair is missing from the [default CUDA vector kernels](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/CMakeLists.txt#L207-L209) and the local build configuration. Check for [slow conversion warnings](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/fattn.cu#L603-L616) before drawing conclusions. A custom build can include `q8_0-q4_0` in `GGML_CUDA_FA_QUANTS`.

## Recurrent checkpoints and follow-up turns

The [recurrent state dimensions](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-hparams.cpp#L235-L273) give 149.625 MiB on the 27B and 62.8125 MiB on the 35B in f32 for one sequence without speculation. For 27B MTP, [replay](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-memory-recurrent.cpp#L107-L137) adds about 3.393 MiB per pending position, with depth plus one positions. Depth 5 therefore needs about 170 MiB for live state. Twelve [partial checkpoints](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-context.cpp#L2765-L2778) can retain about 2 GiB in [host memory](https://github.com/ggml-org/llama.cpp/blob/b12986/common/common.h#L1341-L1358). They [omit the ordinary KV cache](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-kv-cache.cpp#L2367-L2377).

The separate [RAM prompt cache](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-slot-sched.cpp#L94-L106) counts the live state, draft, KV and retained checkpoints together and skips entries over its limit. At depth 5, two checkpoints and a live state already use about 510 MiB before KV. A 512 MiB limit can exclude almost every substantial 27B thread. Same-slot prefix reuse can still work. For frequent thread switching, compare six checkpoints and a 3,072 MiB RAM budget against the current settings with an A → B → A sequence. Watch host memory and reload time. For one continuous thread, prioritize the live slot.

The server takes checkpoints at [user boundaries and near the end of prompts](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-context.cpp#L4477-L4568). `--checkpoint-min-step` sets minimum spacing. It does not schedule periodic snapshots inside one huge message. Preserve the stable prefix, then append changing instructions and evidence. When an earlier file changes, invalidate its stale content. Without a suitable checkpoint the server may [reprocess the entire prompt](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-slot-sched.cpp#L13-L56).

Both [Qwen architectures use interleaved multi-axis positions](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-model.cpp#L3981-L3989), which [preclude shifting this cache](https://github.com/ggml-org/llama.cpp/blob/b12986/src/llama-kv-cache.cpp#L1244-L1254). Use ordinary prefix caching. Before a large request, [render the chat template](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/README.md#post-apply-template-apply-chat-template-to-a-conversation) and [count its tokens](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/README.md#post-tokenize-tokenize-a-given-text). Reserve the response budget and a margin for formatting. On overflow, carry forward the user's constraints, unresolved failures, current file references and exact edits. Re-read older evidence as needed. [The Physical Cost of Context](https://arxiv.org/abs/2610.34763) shows how repeatedly rewriting history can increase the actual work.

## Test effective context before advertising it

Use the same tasks at equal lengths across cache formats, then extend the prompts toward 90% of each allocation. Keep output room fixed. Include a short control for every task.

- Plant different plausible constants at 5%, 50% and 95% of the input. Make a real call path identify which one to change. Check the output and ensure the distractors stay untouched.
- Split a behavioral contract, implementation, caller and failing test across distant files. Rotate their order. Verify with hidden tests. [RepoReasoner](https://arxiv.org/abs/2607.25996) motivates checking cross-file execution as well as retrieval.
- Change an early requirement in a follow-up, switch threads, return, then cancel and retry. Check that the newest instruction wins and that formatting and earlier constraints survive. [Experiments on hybrid Qwen models](https://arxiv.org/abs/2612.28608) found different roles for attention and recurrent memory in exact copying and global behavior.

Record prompt tokens, reused tokens, actual uncached processing, peak GPU and host memory, offloaded layers, latency and correct patches. Reject stale retrieval, truncated tool calls, unintended CPU fallback or new behavioral failures. Report the longest length that passed each task family alongside the number of trials. A two-token startup probe establishes only the allocation.
