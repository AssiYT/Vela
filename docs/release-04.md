# Vela 0.4 on RTX 5070 Ti

For fast project edits, keep FLYX at 40K on this PC. For important changes, try Tuned CUDA and test the behavior yourself. Tuned CUDA passed two more of the original 25 tasks in [the 0.3 comparison](release-03.md). We have no corresponding Tuned CUDA result for the full 42 below.

## What changed

- Preview tools → Compare changes shows the saved page while you hold the control. Release it to return to the same draft. The two sandboxes have separate interaction state. Only the outer scroll offset is aligned.
- Changes → What uses these files? points to code that still uses a removed export or HTML ID. Reopen to refresh. Check can warn about a missing state field, a spread overwriting a value or a stale position after moving an item. The static checks are conservative and incomplete. The [studio guide](studio.md) covers limits.
- A follow-up chain can retain an earlier subject within four exchanges. When you ask for another example, Vela can include an earlier illustration in that budget. File retrieval now intersects common search terms to surface matches hidden below individual cutoffs. The [project memory guide](project-memory.md) explains the finite limits.
- Official React, Next.js and Vite indexes can be reused in memory. A strong official match bounds the extra wait for general search to 550 ms. Slower general results can be missed. The [web guide](web.md) describes the tradeoff. This release's latency tests used simulated providers.

## Coding results

Each instruction set ran once per task against the same warm Qwen3.8-27B-UD-Q3_K_XL.gguf on one RTX 5070 Ti. We used FLYX adaptive drafting, a 40,960-token capacity, Auto mode, web tools off and seed 42. We alternated which set ran first across consecutive tasks. Both arms include the new static checks. Prompt caching was available. These are small projects with bounded hidden behavior checks.

| Instructions | Passed | Decode tok/s | Median task | All 42 | Slowest task |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default | 28/42 | 210.49 | 2.88 s | 153.26 s | 21.02 s |
| Two short examples and a task hint | 28/42 | 222.50 | 2.43 s | 146.05 s | 29.43 s |

Decode rate divides total generated steps after each first token by summed engine decode time, including retries. Task time also includes prompt processing, tool use and checks. It excludes the warm-up. Structured, repetitive output can decode unusually quickly even when an edit fails. Long prompts, other models, chat and different hardware can be slower.

The experimental instructions gained bookings, disclosure and imported contacts but lost the focus timer, location suggestions and waitlist. Both failed 11 tasks. Each arm reached the output cap once. The experimental gallery edit still failed after 29.43 seconds. We kept the original instructions as the default. The experiment is available with `VELA_GUIDANCE=1` for local evaluation. The same checkpoint and engine were used throughout.

In the history task the state check spotted a lost limit field. The model acknowledged it without fixing the draft. A warning is a reason to inspect the code before applying. This experiment cannot isolate the effect of those checks on pass rate.

A first paired run was interrupted by Windows sleep. We excluded it in full, reran every task and replayed all 91 model responses offline. Replay checks stored text and prompt hashes and runs the task graders again. It cannot verify the original clock or establish general accuracy. See [the full records](paired-04.json) and [the summary](paired-04-summary.json).

Earlier [exploratory results](dev-04.json) used other seeds and separate sessions, including 0.3 baseline records. Default and experimental scores were 19 and 22 of 25 (seed 271), 5 and 3 of 9 (1469), and 5 and 7 of 8 on a new set (9157). The paired test above reused those tasks with a different seed. Small sample sizes and mixed results limit generalization.

## Conversation test

The [14-turn physics conversation](topic-04.json) started in the example timer project. Both “why?” and “why not” stayed on physics. All 14 replies took the chat route, used zero project tools and left staged changes intact. The two length requests returned 100 and 50 words. A request for another example switched from a bowling ball to a river. The last question was in Polish and the reply followed in Polish. This tests routing and continuity. The scientific analogies are simplified and the test does not grade factual accuracy. Aggregate decode speed was **115.85 tok/s**.

## Engine and verification

The [compact CUDA draft experiment](draft-experiment.md) reproduced every recorded output across eight runs. The repeat advantage was only 0.21%, so the executable still uses the previous engine. No retraining or weight changes were made.

From an installed source tree, run these offline checks.

```sh
node --test test/*.test.mjs
node bench/portfolio.mjs docs/paired-04.json --replay
node bench/evidence.mjs
node bench/fresh-results.mjs --replay
```

With the same local model and desktop engine paths configured, these commands run new trials. Use fresh filenames to preserve prior results.

```sh
node bench/edits.mjs new-pairs.json 5 42 portfolio 40960 --paired --record-output --flyx
node bench/followups.mjs new-chat.json --flyx --long
```
