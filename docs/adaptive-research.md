# When should Vela stop drafting?

**Keep adaptive multi-token prediction (MTP) experimental.** The current patch uses a cheap signal from the draft model and learns from verification without changing the model weights. The missing evidence is whether its stopping rule buys more correct edits per minute than the best fixed depth on this GPU.

This is a source review of the experimental `common/speculative.cpp` changes against [llama.cpp b12986](https://github.com/ggml-org/llama.cpp/commit/78ab1ed222410777bc1431254de47f2fae04428f), with research reviewed through 19 December 2026. The measurements below come from existing fixed-depth logs. This review involved no new model runs or builds.

## What the patch predicts

The [MTP loop](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L2260-L2415) can run the same head repeatedly, one proposed token at a time. Vela uses the gap between the largest two draft logits. Four bins split at 1, 3 and 6 start with estimated conditional match rates of 60%, 80%, 92.5% and 99%. Each prior has the weight of eight observations. The patch halves a bin's counts before the next update once its weight reaches 40. It resets all four bins at the beginning of each request.

After each proposed token, Vela multiplies the estimated match rates along the prefix. Once it has proposed at least three tokens, a product below 0.36 ends drafting. The target still checks the final weak proposal. This saves the cost of **future** draft steps. The score never authorizes a token. The standard [sample-and-match verifier](https://github.com/ggml-org/llama.cpp/blob/b12986/common/sampling.cpp#L696-L731) still chooses the target output.

The distinction matters on this PC. In a [fixed-depth run on six interface edits](ui-depth-round1.json), the highest fraction of accepted proposals corresponded to the slowest aggregate edit time.

| Draft cap | Accepted / proposed | Sum of agent times | Tasks passed |
|---|---:|---:|---:|
| 3 | 1,571 / 1,791 (87.7%) | 23.130 s | 3/6 |
| 5 | 1,708 / 2,330 (73.3%) | 21.527 s | 4/6 |
| 9 | 1,814 / 3,177 (57.1%) | 21.331 s | 4/6 |

This single seed used Qwen3.8-27B-UD-Q3_K_XL. Responses differed across depths. The 196 ms separating depths 5 and 9 across six tasks is weak evidence for choosing either. The [controlled replay sweep](engine-research.md) offers a separate view of nearly verbatim edits.

## How it relates to earlier work

| Prior work | Relevance to Vela |
|---|---|
| [SpecDec++](https://arxiv.org/html/2405.19715) and [TapOut](https://arxiv.org/html/2511.02017) | SpecDec++ thresholds the probability of at least one rejection using a trained head. TapOut selects among training-free rules, including a gap between the two leading **probabilities**. Vela bins a **logit** gap and updates it with match outcomes. Those scales differ. |
| [APEX, §4.3](https://arxiv.org/html/2610.07780) | A learned controller models the position of first rejection as censored survival data. Its treatment of successful prefixes applies directly to the counters here. |
| [Adaptive Multi-Token Prediction, §4.2](https://arxiv.org/html/2610.28619) | This work selects a horizon before parallel heads fire, explores the full horizon and reweights partial feedback. Vela can stop between sequential calls. The paper's guarantee does not transfer directly to this decision rule. |
| [TableTune](https://arxiv.org/html/2610.38968) and [LightSpec](https://arxiv.org/html/2612.17465) | Both combine measured execution costs and online progress estimates. Their batched serving experiments suggest a method for tuning Vela. Their throughput numbers do not predict single-user performance. |
| [Qwen3.8-27B MTP acceptance study](https://arxiv.org/html/2612.18125) | Acceptance curves selected the right on/off winner in nine paired replays while misestimating the benefit. The setup used FP8, vLLM and a 96 GB RTX PRO 6000. Vela needs its own cost measurements. |

These are precedents for the components. The experiment evaluates a particular combination in a local runtime. It makes no claim of algorithmic novelty.

## Check the observations before tuning the threshold

Suppose the drafter proposes six tokens and the verifier accepts two. Positions 1 and 2 contribute one success each. Position 3 contributes one failure. Positions 4–6 contribute **no conditional labels** because the verifier never reached them on a valid prefix. For the separate question “did the entire prefix through position 5 survive?”, the answer is known to be no. Mixing these two denominators biases the estimate.

If all six match, the first rejection lies beyond the observed window. This is right censoring. Record six successes and no seventh outcome. The current `observe(kept)` loop handles both ordinary cases. An adaptive stop can introduce selection bias. Long proposals come disproportionately from confident contexts. Do not extrapolate their late-position match rates to all rounds.

The product rule is exact when each factor gives the correct conditional probability given the earlier matches and current information. No independence assumption is needed. Pooling positions and contexts by one margin bin is the approximation. A strong margin on a copied identifier may behave differently from the same margin inside a new algorithm. Calibration on individual reached tokens can hide poor calibration of the whole prefix.

**Recommended calibration check**

1. In a diagnostic build, record the proposed depth, accepted count, pre-update predictions, margin bins, stop reason and elapsed round time. Separate output limits, confidence stops, ordinary full drafts and exceptions. No prompt or source text is needed.
2. Compare predicted and actual conditional match rates by bin and by depth groups 1–3, 4–6 and 7–12. Separately compare the predicted prefix survival with the fraction that reached each position successfully. Record counts and mean squared probability error on fresh requests. Score each forecast before updating its counters.
3. Use a fixed-long-depth diagnostic run or randomly force full depth on a small, predeclared fraction of eligible benchmark rounds. Use an independent random stream. Analyze those probes separately to check whether the rule stops too soon. A deterministic policy alone gives no observations beyond its chosen stop. Include the probe cost if deployed.
4. Compare the hand-set priors alone with online updates. A short JSON edit may end before a rarely visited bin accumulates eight new observations. If depth changes calibration substantially, try depth-group estimates shrunk toward the pooled bins. Keep the four-bin version if the extra detail fails to improve unseen tasks.

## Make the decision sensitive to GPU time

Let `S[j]` be the probability that the first `j` guesses all match. Ignoring end-of-stream and replay, expected progress at depth `k` is `G(k) = 1 + sum(S[1..k])`. The extra token comes from the target. For a fixed policy, compare total committed tokens divided by total time. [TableTune](https://arxiv.org/html/2610.38968) uses this same progress identity.

After proposing `k` tokens, another sequential step is worth testing if its estimated additional progress exceeds its cost at the current throughput. A one-step screen is

```text
S[k] × predicted next conditional match rate
    > baseline tokens per millisecond × extra milliseconds for one longer round
```

Predict the next rate from earlier reached positions or fixed-depth traces. Its actual margin is unavailable until the next draft pass has already run. Include the incremental draft, target verification, sampling and rollback costs. For example, at 0.14 tokens/ms, a 2 ms extension needs about 0.28 additional expected tokens. At 4 ms it needs 0.56. These are illustrative figures. A constant survival cutoff of 0.36 cannot encode both situations.

This screen is a heuristic. A locally unprofitable step may unlock a faster verification shape. Measure round times on the same RTX 5070 Ti, GGUF, CUDA build, sampler, context length and cache settings. Include depths around the [CUDA dispatch boundaries](engine-research.md) and compare several possible extensions together when costs jump. A simpler alternative is a small table of fixed depths by context size and edit type, recalibrated only when the runtime or model changes.

## Implementation checks before promotion

- **Activation.** Set `VELA_ADAPTIVE_MTP=1` on a patched engine, confirm the startup log and record the actual depth histogram. The reviewed guard requires greedy drafting, a single unshared head, maximum depth 4–12, minimum at most 3 and sufficient recurrent rollback capacity. At a cap of 3 the margin rule has no opportunity to save a step. Keep the stock probability cutoff fixed across comparisons.
- **Replay.** The [server verification path](https://github.com/ggml-org/llama.cpp/blob/b12986/tools/server/server-context.cpp#L4937-L4991) can replay a corrected token after checkpoint restoration. Counting that token as a draft hit would overstate success. The reviewed capacity guard avoids this path for bounded rollback. If support broadens, test a first-token rejection and exclude replayed corrections from learning while preserving hidden-state indexing.
- **Competing changes.** Compare against a fixed policy that also respects the remaining output limit inside the loop. The [generic truncation](https://github.com/ggml-org/llama.cpp/blob/b12986/common/speculative.cpp#L3609-L3623) happens after drafting. Keep sampler cloning, CUDA thresholds and any MTP graph changes identical.
- **Decision.** Rotate fixed depths 3, 5 and 9, the same-cap control and the adaptive policy. Use matched prompts and seeds, then repeat on unseen edits. Check deterministic greedy output, sampled task behavior, cancellation, stale state, first-token delay and total seconds per verified success. The margin rule should earn its complexity against the strongest fixed control. Acceptance rate alone cannot decide.
