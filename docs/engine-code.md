# Which engine changes helped?

**Keep the stock engine for Vela.** Skipping unused sampler copies was the most promising change in this trial. It reduced total decode time by 1.93% and preserved all seven outputs. One pass is too little evidence to ship a custom runtime. The tested adaptive draft rule did not beat a fixed cap of nine on the cases with identical output.

The [engine lab](../engine-lab/README.md) contains the [exact patch](../engine-lab/vela-b12986.patch), build instructions and a [comparison script](../engine-lab/measure.mjs). Each trial used one locally compiled executable with SHA-256 `f0a01e6b623100185c847f230c53c990480c07e4419ad042adf53628ec888a43`. The controls have the experimental switches at their default values. None of these comparisons measures the difference between compilers or between the custom and downloaded servers.

## One pass through seven prompts

The [parity benchmark](../bench/engine.mjs) requested raw completions on the RTX 5070 Ti using `Qwen3.8-27B-UD-Q3_K_XL.gguf`, one slot, 24,576 positions, Q8 keys and values, Flash Attention and multi-token prediction (MTP). It used seed 42 and explicitly set temperature to **zero** for these calls. The general sampler block in each file shows 0.2. The parity branch overrides it. Likewise, the top-level `rounds` field belongs to the ordinary benchmark. Here there is one result per prompt per trial.

The prompts cover TypeScript, prose, a four-token cap, repeated code, a changed suffix, a longer project prefix and its exact replay. Every trial reused 762 input tokens for `reuse` and 6,890 for `same`. The other rows report zero cached input tokens. A match requires the same output count, token-ID hash and decoded-text hash as the control at that depth.

| Trial | Matching outputs | Output tokens | Accepted / proposed | Prefill, ms | Decode, ms |
|---|---:|---:|---:|---:|---:|
| [Fixed 3](engine/custom3.json) | Control | 699 | 482 / 619 | 4,864.604 | 6,610.616 |
| [Skip sampler copy](engine/clone3.json) | 7/7 | 699 | 482 / 619 | 4,821.157 | 6,483.196 |
| [Skip draft tail](engine/tail3.json) | 7/7 | 699 | 482 / 619 | 4,762.394 | 6,627.609 |
| [IQ3_S threshold 4](engine/iq3.json) | 5/7 | 483 | 344 / 387 | 4,728.327 | 4,103.336 |
| [IQ4_XS threshold 4](engine/iq4.json) | 4/7 | 483 | 343 / 390 | 4,716.297 | 4,126.642 |
| [Fixed 9](engine/custom9.json) | Control | 483 | 407 / 597 | 4,810.209 | 3,141.437 |
| [Adaptive up to 9](engine/adaptive9.json) | 4/7 | 699 | 552 / 858 | 4,749.015 | 6,166.589 |

Times are sums of the server's prefill and decode fields. Model loading, warm-up, transport and application checks are excluded. Rows with different output lengths represent different amounts of work. Even the two controls differ on `prose`, `long` and `same`. The parity test does not grade the usefulness of the generated text.

## What survives an identical-output comparison?

For each trial, the following table sums decode time on just the rows matching its own control. A negative change means less time. Filtering on outputs after the experiment can introduce selection bias, so these rows are diagnostic.

| Trial | Matching tokens | Control, ms | Trial, ms | Change |
|---|---:|---:|---:|---:|
| Skip sampler copy | 699 | 6,610.616 | 6,483.196 | −1.93% |
| Skip draft tail | 699 | 6,610.616 | 6,627.609 | +0.26% |
| IQ3_S threshold 4 | 475 | 3,992.447 | 3,962.051 | −0.76% |
| IQ4_XS threshold 4 | 363 | 3,061.770 | 3,044.846 | −0.55% |
| Adaptive up to 9 | 327 | 2,035.339 | 2,062.672 | +1.34% |

**Sampler copy.** The [verification loop](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-context.cpp#L4910-L4969) saves a sampler to restore it after certain rollbacks. The patch skips the copy when that branch cannot use it. Every output and every per-case draft count matched. Including prefill reduces the observed gain to 1.49%. Repeat this first, including tests where restoration is required.

**Draft tail.** The [Qwen35 draft graph](https://github.com/ggml-org/llama.cpp/blob/b12986/src/models/qwen35.cpp#L565-L670) can be called for a masked pass with no requested output. The patch keeps attention and returns before later projections. Every per-case draft count matched. Prefill fell by 102.210 ms while decode rose by 16.993 ms. Profiling is needed to tell whether this avoided real kernel work.

**CUDA thresholds.** The patch changes [dispatch thresholds](https://github.com/ggml-org/llama.cpp/blob/b12986/ggml/src/ggml-cuda/mmq-few.cu#L1495-L1578) on eligible dense SM120 shapes. Both trials produced four tokens instead of 112 on each of `long` and `same`. The IQ4_XS trial also changed `repeat` despite its unchanged token count. On the matching rows, IQ3_S retained 342/375 accepted proposals. IQ4_XS changed from 261/288 to 260/291. Neither experiment demonstrated equivalent output across the suite. Check repeated controls and numerical differences before interpreting the shorter completions.

**Adaptive drafting.** The [stopping rule](adaptive-research.md) estimates how likely the proposed prefix is to survive verification. The server reported it active. It changed `prose`, `long` and `same`. The last two grew from four tokens each to 112. On the four identical outputs, proposals fell from 383 to 344 while accepted tokens stayed at 278. Decode still took 27.333 ms longer. Including prefill, the difference was only 2.642 ms in favor of fixed depth. This single test gives no reason to enable the rule by default and leaves other workloads open.

## Next decision

Alternate control and trial order across independent process starts. Repeat the controls before attributing any changed outputs to a patch. Measure complete edits at Vela's normal temperature, including parsing, repairs, cancellation, checkpoint restoration and held-out behavioral checks. The release criterion should be less total time per correct task with no new failures. The broader [engine study](engine-research.md) describes the CUDA paths and the separate fixed-depth replay results.
