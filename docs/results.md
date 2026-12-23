# What worked in Vela

The [Windows 0.2 release comparison](release-speed.md) covers the tuned CUDA and FLYX engines. The earlier trials below used different builds, prompts and task sets.

**Use one local model, keep edits small, and let observable failures decide whether to retry.** Vela now defaults to depth 5 for multi-token prediction (MTP) on the measured Qwen3.8 27B file. In the [19-edit speed comparison](speed-results.md), depth 5 had the shortest median wait at 2.450 seconds. Depth 9 had the shortest total time at 51.261 seconds. Both passed the same 16 tasks. There is no competitive leaderboard comparison here.

The [desktop profile](../server/runtime.mjs) for this model defaults to a 40,960-token context window. The original 24,576-token measurements below remain useful for comparing MTP with plain decoding. The [speed study](speed-results.md) separates those measurements from the earlier 52.1 tokens/s figure, fixed-depth edit trials and repeated prompt tests.

## Decision record

| Idea | Decision | Evidence |
| --- | --- | --- |
| Single coding loop | Default | All eight held-out 27B tasks needed one model call. Six passed. The two misses show the need for external checks. |
| MTP on the 27B checkpoint | Depth 5 for interactive edits | The original plain-to-depth-3 comparison cut median wait from 5.72 s to 2.32 s on five tasks. The later [depth sweep](speed-results.md) favored 5 for median wait and 9 for total time. |
| Remind the model to inspect boundary cases | Experimental | The [paired trial](paired.md) improved from 31/39 to 33/39. All three wins came from one seed, and one other task regressed. |
| Always generate extra examples in the edit response | Disabled | Requiring examples before edits caused many malformed or missing patches. Both models fell to 1/5. |
| Sample tests instead of including every case | Research only | First-pass totals tied at 5/11. One extra task passed after repair in the sample arm. Different tasks failed, and the median including retries got worse. |
| Point at a rendered control | Implemented | A live React trial correctly changed only the selected button. Its original action and a neighboring control both still worked. |
| Automatic multi-role team | Deferred | The earlier multi-agent prototype required five serial stages on its default path. No end-to-end speedup was measured. |

## Hardware and method

The original project comparisons below used the existing GGUF files and Windows CUDA build b12986 on an RTX 5070 Ti with 16 GB VRAM. No weights changed. They used Flash Attention, q8_0 key and value caches, one slot, 24,576 context tokens, temperature 0.2, top-p 0.95, top-k 40, min-p 0, repetition penalty 1, seed 42, and reasoning disabled. The Qwen 3.6 35B A3B is IQ3_S. The Qwen 3.8 27B is Q3_K_XL. These compare entire configurations, including distinct model families and quantizations.

**Timing.** A tiny warm-up request loaded each model. The recorded project timer covers file selection, model requests, edits and automatic checks, including retries. It ends before the independent grader. It excludes the separate startup, browser rendering and user review. The holdout model loads took 6.55 and 6.57 seconds. First use may take longer. These are elapsed times on a shared desktop. One observation per task and condition, stable ordering within each suite, no confidence intervals. Cached prefixes, thermal state, differing generated lengths and concurrent desktop work can affect results.

**Scoring.** A task passes only when it stages a change, static checks succeed and all its hidden assertions pass. The fixtures and tests are original. Each model saw just the prompt and the project files. Each task had a fresh temporary directory. Model-generated modules ran in a bounded QuickJS WebAssembly interpreter with no filesystem or network bindings. The evaluator was checked against working reference patches and broken stubs. A runtime timeout is a failure. The grader stops at the first failing assertion. Assertions within one task are correlated.

### Five development projects

The [development cases](../bench/projects.mjs) cover a timer, discounts, saved links, CSV and theme migration, with 57 assertions in total. The same input was repeated across conditions. This is a development set, so prompt experiments on it are exploratory.

| Model and policy | Passed | Median | Sum of all task times | Calls |
| --- | ---: | ---: | ---: | ---: |
| [35B Fast](local.json) | 2/5 | 1.78 s | 8.42 s | 5 |
| [35B Auto](local.json) | 2/5 | 1.91 s | 8.59 s | 5 |
| [35B Deep](local.json) | 3/5 | 3.80 s | 19.69 s | 6 |
| [27B Auto](dense.json) | 4/5 | 5.72 s | 27.50 s | 5 |
| [27B Auto with MTP at depth 3](mtp.json) | 4/5 | 2.32 s | 12.02 s | 5 |

With the two 27B configurations, warm elapsed seconds per successful task, including time lost to failures, fell from 6.88 to 3.01. The 27B model missed the timer stopping condition both times. On the 35B, the short and normal prompts were effectively identical on these tiny inputs. Larger call budgets alone do little if a plausible first patch passes the wrong kind of check.

### Eight new projects

A separate author prepared [eight holdout projects](../bench/holdout.mjs) with 52 assertions. The original depth-3 configuration was chosen before these runs. Their implementation was first inspected after evaluation. The tests were never sent to either model. These projects were reused in later depth experiments and count as previously seen fixtures there.

| Configuration | Passed | Median | All task times | Seconds per pass |
| --- | ---: | ---: | ---: | ---: |
| [27B Auto with MTP at depth 3](holdout-27b.json) | 6/8 | 2.65 s | 20.87 s | 3.48 |
| [35B Auto](holdout-35b.json) | 4/8 | 2.12 s | 17.01 s | 4.25 |

Both passed autosave races, photo imports, parcel quotes and queue wait times. The 27B also passed local-day reporting and article highlights. Both missed studio scheduling and the playback queue. One 27B playback solution hit the isolated runtime deadline. Two paired wins on eight JavaScript tasks are weak evidence about broad coding ability. Neither suite covers a full real-world repository, database, deployment or visual design quality.

### Two ways of asking for executable examples

The hypothesis was that writing an input and expected output before editing might expose boundary mistakes without paying for a second planning call. Vela can run these examples against the previous and proposed versions of pure JavaScript modules. It reuses the same examples during repairs to discourage changing the test to match a bad patch. These are model-generated checks, never the independent grader.

- **Optional system prompt**. [35B](examples.json) scored 3/5 in Auto and 4/5 in Deep. [27B with MTP](examples-dense.json) scored 4/5 in both. The runs recorded no additional example tool activity. Changes to the prompt alone can change a patch. These numbers cannot be attributed to executing tests.
- **Explicit final reminder**. [35B](guided.json) scored 1/5 with a 6.14 s median. [27B with MTP](guided-dense.json) scored 1/5 with a 9.44 s median. Some attempts failed the JSON or editing protocol. Others produced unusable examples or confused a JSON value with a string representation. A model assertion can be wrong even when the code is right.

This failed approach is retained behind `VELA_EXAMPLES=1` or `2` for reproduction. Both variants are off by default. A better experiment would give the model an existing failing test, or constrain examples independently from the patch format and measure regressions.

### How much context to send

The [paired exercise experiment](contracts.json) used 11 single-file exercises from the local Aider polyglot JavaScript collection. It compared all visible tests with a deterministic sample of test blocks and error strings. Each condition got the instructions and stub, a 2,600-token output cap, and one repair only on failure using up to four concrete failure reports. The first request had prompt caching disabled. Repairs could reuse the original prefix. Arm order alternated by task across two passes. An earlier pilot had an assignment error and was discarded. The final file has one initial result per task per arm.

| Context | First pass | After one repair | First input tokens, total | First median | Median including repairs | Total time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full suite | 5/11 | 5/11 | 26,288 | 3.54 s | 4.58 s | 98.26 s |
| Selected examples | 5/11 | 6/11 | 13,261 | 3.35 s | 5.49 s | 58.43 s |

The full-suite time is sensitive to the 41.39-second bowling case. Averages alone would suggest a larger improvement than a typical user saw. The sampled condition recovered word search after a failed first pass. The small binary test file was unchanged by sampling. The sampler is a text heuristic and can omit test setup. It is not the normal Vela editing path.

The local benchmark's standard protocol hides tests. This experiment deliberately showed tests to Qwen3.6 35B A3B and used a minimal QuickJS compatibility harness. The figures describe only that custom setup. Controls verified that all 11 reference implementations passed and all untouched stubs failed. The reference export for word search was adapted from CommonJS. The scope excluded grep (filesystem), robot name (state and volume), tournament (reference failed the compatibility control) and affine cipher (outside the selected scope). The suite should be assumed familiar to some models.

## Reproduce

From the Vela directory in PowerShell, unload the app's active model first to avoid competing for GPU memory. Each benchmark command creates a new report. The two model indices assume the original sorted GGUF filenames on this PC. The commands pin depth 3 for the historical comparison, then run the newer fixed-depth sweeps. Changes to Vela's tools and prompts since the original trials can affect results.

```powershell
npm test
$env:VELA_MTP='0'
node bench/run.mjs 0 trial-35b.json auto,fast,deep
node bench/run.mjs 1 trial-27b.json auto
$env:VELA_MTP='1'
$env:VELA_MTP_DEPTH='3'
node bench/run.mjs 1 trial-mtp.json auto
node bench/run.mjs 1 trial-holdout.json auto --holdout
$env:VELA_EXAMPLES='2'
node bench/run.mjs 1 trial-examples.json auto
Remove-Item Env:VELA_EXAMPLES
Remove-Item Env:VELA_MTP_DEPTH
node bench/edits.mjs trial-interface.json 9,5,3 42 interface
node bench/edits.mjs trial-depth.json 3,5,9 113 all
node bench/contracts.mjs --controls
node bench/contracts.mjs trial-contracts.json
```

The exercise script needs the existing Mnemo-bench dataset or `VELA_BENCH` pointing to its root. The two original project suites are self-contained. Run the server and model trials separately. Do not share new logs containing your own project details.

## What to build next

1. **Measure longer sessions.** Chain five edits on the same small app. Recheck earlier interactions after every step. Count regressions, time to a working page and how often the user needed to intervene.
2. **Use user-owned acceptance checks.** Let people record a short interaction and its expected visible result. Replay after a change. Give one failing action to the model for repair. A green parser result alone leaves many functional failures invisible.
3. **Compare fairly.** Freeze 30 fresh tasks across UI, bug fixes and multi-file features. Alternate tool order and repeat with multiple seeds. Give competitors the same repository state, model, tools, time and test visibility. Track paired wins, losses, cost and median verified completion time. Do this before claiming a lead over Codex, Aider or Mnemo.

