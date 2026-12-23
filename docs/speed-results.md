# How fast is Vela on the RTX 5070 Ti?

This is the earlier draft-depth experiment. For the shipped engines and 25-task evaluation, see [release results](release-speed.md).

**Start at depth 5 for interactive coding.** On 19 edits, the median wait was **2.450 seconds** at depth 5 and **2.603 seconds** at depth 9. Both passed the same 16 tasks. Depth 9 completed the whole set 3.287 seconds sooner. It is worth trying for a batch of edits, especially when copying or modifying existing code.

These settings govern multi-token prediction (MTP). The local Qwen3.8 27B model proposes several tokens before checking them together. Depth is the maximum number proposed per round. The cost of the guesses matters as much as the number that survive.

**The desktop app and benchmark reserve different amounts of context.** The [desktop profile](../server/runtime.mjs) for this model defaults to 40,960 tokens. The fixed-depth trials used the 24,576-token setup. A [separate app check](product.json) records the larger profile in use. The timings below are specific to the tested workloads and settings.

## What a coding request took

The [19-task run](depth-round2.json) used six [interface changes](../bench/interface.mjs), five [development exercises](../bench/projects.mjs) and eight [additional JavaScript tasks](../bench/holdout.mjs). Each request took one model call with a fresh prompt and a loaded model. All totals include unsuccessful attempts.

| Depth | Passed | Weighted decode tokens/s | Mean wait | Median wait | Total time | Seconds per pass |
|---|---:|---:|---:|---:|---:|---:|
| 3 | 15/19 | 108.5 | 3.387 s | 3.310 s | 64.346 s | 4.29 |
| 5 | 16/19 | 129.7 | 2.871 s | 2.450 s | 54.548 s | 3.41 |
| 9 | 16/19 | 133.4 | 2.698 s | 2.603 s | 51.261 s | 3.20 |

Depth 5 was faster than depth 3 on 17 of 19 tasks. It cut total time by 15.2% and median wait by 26.0%. The sole extra pass was Playback queue. Help disclosure, Profile bio and Studio bookings failed at every depth. One pass changing in one run gives little evidence about coding quality.

Depth 9 beat depth 5 on 10 of 19 individual waits. The six interface edits took 18.864 seconds at depth 9 and 22.941 at depth 5. On the other 13 tasks, depth 5 finished in 31.607 seconds compared with 32.397 at depth 9. Workload mix can change the choice.

### A second look at the same six interface edits

The [earlier run](ui-depth-round1.json) used seed 42 in order 9 → 5 → 3. The [later run](depth-round2.json) used seed 113 in order 3 → 5 → 9. Each row below describes six requests. The later six are already included in the 19-task results above.

| Seed | Depth | Passed | Weighted decode tokens/s | Mean wait | Median wait | Total time |
|---|---:|---:|---:|---:|---:|---:|
| 42 | 3 | 3/6 | 112.3 | 3.855 s | 3.792 s | 23.130 s |
| 42 | 5 | 4/6 | 124.1 | 3.588 s | 3.612 s | 21.527 s |
| 42 | 9 | 4/6 | 126.3 | 3.555 s | 3.533 s | 21.331 s |
| 113 | 3 | 4/6 | 109.6 | 3.967 s | 3.977 s | 23.799 s |
| 113 | 5 | 4/6 | 124.6 | 3.824 s | 3.766 s | 22.941 s |
| 113 | 9 | 4/6 | 143.0 | 3.144 s | 3.124 s | 18.864 s |

The total difference between depths 5 and 9 grew from 0.196 to 4.077 seconds. Seed and run order changed together. Neither explains the variation on its own. The interface grader exercises controls in a simulated document and checks selected HTML and CSS. It does not measure rendered appearance or browser responsiveness.

## Why a replay can show 189 tokens/s

The [engine control](../bench/engine.mjs) requested three precise text replacements at 793, 3,984 and 10,034 prompt tokens. Each request ran fresh, then immediately repeated with all but four input tokens cached. All 18 responses below had the same 113 tokens and passed the exact edit check. Each row combines three prompt lengths using one stock Windows CUDA executable.

| Depth | Prompt | Weighted decode tokens/s | Mean request | Median request | Total time |
|---|---|---:|---:|---:|---:|
| [3](engine/stock3.json) | Fresh | 127.5 | 3.813 s | 3.095 s | 11.439 s |
| [3](engine/stock3.json) | Replay | 127.4 | 0.963 s | 0.966 s | 2.889 s |
| [5](engine/stock5.json) | Fresh | 166.2 | 3.468 s | 2.868 s | 10.405 s |
| [5](engine/stock5.json) | Replay | 167.9 | 0.754 s | 0.757 s | 2.262 s |
| [9](engine/stock9.json) | Fresh | 189.5 | 3.627 s | 2.906 s | 10.880 s |
| [9](engine/stock9.json) | Replay | 188.6 | 0.692 s | 0.697 s | 2.075 s |

Depth 9 accepted 92.6% of draft tokens on this repetitive control versus 54.5% on the 19 edits. At depth 5, the longest fresh request waited 5.441 seconds for its first token and finished in 6.126 seconds. Its exact replay finished in 0.769 seconds. Reusing the prompt saved far more time here than increasing draft depth. A changing conversation may reuse much less.

## Where the original 52.1 tokens/s fits

The [6 December Mnemo result](speed.md) was a median across three 400-token code samples with plain decoding on the same GGUF. Mnemo reserved 40,960 context tokens and sent a 69-token prompt. Its depth-3 test used 25,600 context tokens and a 73-token prompt, reaching a median 112.6 tokens/s. The fresh and replay controls above reserved 24,576 tokens. Dividing the best replay rate by 52.1 would mix different inputs, outputs, aggregation methods and cache conditions.

Vela's earlier five-task comparison provides a closer check of MTP on and off. [Plain decoding](dense.json) took 27.502 seconds total, 5.500 seconds mean and 5.720 seconds median. [Depth 3](mtp.json) took 12.020 seconds total, 2.404 seconds mean and 2.322 seconds median. Both passed four of five. Each reused 366 prompt tokens after the first task. The MTP run also generated 80 fewer tokens overall. These logs lack the per-call decode durations needed for the weighted calculation.

## How to read the numbers

- **Weighted decode rate** divides total output tokens after the first token of each request by summed decode seconds, following [llama.cpp b12986's generation counter](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-common.h#L495-L516). The first token comes from processing the prompt. For depth 5 on 19 edits, (5,623 − 19) / 43.199 = 129.7 tokens/s. The edit logs round decode durations to milliseconds. The [kernel study](engine-research.md) instead reports the median of individual replay rates.
- **Wait** in the [edit benchmark](../bench/edits.mjs) includes selecting files, inference, staging and automatic checks. It ends before independent grading. The engine control times only the request. Both exclude model startup, user review and rendering. The 19-task runs spent another 5.27–6.84 seconds loading once per depth.
- **Limits.** One local inference slot ran at a time. CPU thread counts and affinity were neither pinned nor compared in the depth sweeps. Each task started with empty conversation history. The tests do not represent concurrent threads or long coding sessions. Background load, clock rates and execution order can affect time. Only 10 of 19 responses at depths 5 and 9 had matching hashes. A common seed does not guarantee identical work.
- **Scope.** These figures describe fixed-depth inference on this Windows PC with the 16 GB RTX 5070 Ti and `Qwen3.8-27B-UD-Q3_K_XL.gguf`. They do not measure a gain from adaptive stopping, custom kernels, memory retrieval or a new training method. For an engine change, repeat matched runs on fresh tasks with the same build, prompt cache policy, context and thread settings.
