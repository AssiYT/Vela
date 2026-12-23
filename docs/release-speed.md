# Vela 0.2 on the RTX 5070 Ti

**Use Tuned CUDA for coding, FLYX when generation speed matters most, and the 35B Speed model for quick general answers.** The app keeps the selected model. Engines run one at a time. Both 27B engines met the 150–180 decode tok/s target on the coding mix. Individual tasks and ordinary prose can be slower.

## What ran

One Windows 11 desktop, GeForce RTX 5070 Ti 16 GB, one local conversation at a time. Both coding runs used the existing Qwen3.8-27B-UD-Q3_K_XL.gguf, 40,960-token capacity, a five-token draft, temperature 0.2, top-p 0.95, top-k 40, seed 271, Auto mode and web tools off. Tuned CUDA uses a Q8 cache. FLYX uses FP8. This compares two complete configurations. Engines can generate different text with the same seed.

| Workload | Tuned CUDA pass | Decode tok/s | FLYX pass | Decode tok/s |
| --- | ---: | ---: | ---: | ---: |
| 13 small project edits | 13/13 | 151.6 | 12/13 | 173.7 |
| 6 interface edits | 4/6 | 149.2 | 4/6 | 173.7 |
| 6 new multi-file implementations | 4/6 | 152.5 | 3/6 | 173.2 |
| **Combined** | **21/25** | **151.5** | **19/25** | **173.5** |

- Warm median time per task, including project context, prefill, edits, checking and repairs, was **3.65 s** on Tuned CUDA and **3.37 s** on FLYX. Total time for 25 tasks was 103.95 s and 96.94 s. The separate hidden grader ran after each task. A failing answer can finish quickly.
- The two runs each used 27 model calls. Tuned CUDA took 88.902 seconds of decoding for 13,465 output steps and FLYX took 77.098 seconds for 13,376. For each call the first token comes from prefill. The reported rate is the total of output tokens after the first token of each call divided by total decode time. Draft guesses, input tokens and cache hits contribute nothing to that numerator. Generated JSON and repairs count. This is model speed, not the rate of final accepted code.
- These small tasks used 593–917 input tokens per call. They do not measure performance with a full 40K window. One run per task, in sequence, cannot establish a lasting lead. The same examples informed development. These are engineering checks, not a held-out leaderboard. The [new-code evaluation](new-code-evaluation.md) describes the six more demanding tasks. Two implementations failed on both engines, including tree movement and caret mapping.
- [Tuned edits](small-tuned.json), [interface](ui-tuned.json), [new code](release-tuned-create.json). [FLYX edits](release-flyx-small.json), [interface](release-flyx-ui.json), [new code](release-flyx-create.json). [Scorecard script](../bench/scorecard.mjs). An earlier run averaged 153.7 tok/s on tuned CUDA across these 25 tasks. Replacing the standalone experimental new-code trial with the final runtime trial gave 151.5. All seven generated response hashes from that subset were unchanged.
- The 35B model [averaged 196.4 tok/s on the six new-code tasks](release-speed-create.json) but passed only two. One task used an entire output budget before retrying. This is why the default for coding remains the dense 27B checkpoint.

## Conversation

The six fresh prompts cover physics, toast, a diving story, bicycle balance, navigation and orchestral timing. Five were classified as ordinary conversations in Auto. The navigation question mentions an app, so the trial used explicit Chat for that one. Each starts without previous messages. The speed figure covers the generated answer including any draft text the word-count check omits. FLYX may reuse part of the shared system prompt. No model answer is replayed.

| Engine and model | Six-prompt decode tok/s | Physics decode tok/s | Physics first visible text | Warm physics total | Initial load for this run |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Tuned CUDA 27B](release-chat-27b.json) | 90.9 | 79 | 366 ms | 2.41 s | 6.77 s |
| [FLYX 27B](release-chat-flyx.json) | 109.6 | 88 | 116 ms | 1.84 s | 10.18 s |
| [Tuned CUDA 35B A3B](release-chat-35b.json) | 201.0 | 199 | 127 ms | 0.94 s | 4.97 s |

A separate [FLYX adaptive draft trial](adaptive-flyx.json) generated the same six answers at 115.25 tok/s overall, with 92 tok/s on physics. It used the lab adapter and the engine's default host cache. The desktop uses a 0.5 GB host cache. These were separate runs and the difference cannot be attributed to draft length alone. Depth five remains the measured desktop configuration. To reproduce the adaptive run set `VELA_FLYX` to the laboratory executable and use `node bench/conversation.mjs adaptive.json dense auto 40960`, then clear the variable.

The prompt was **explain physics in 100 words**. All three returned 100 words, each from one generation. Word count alone says little about accuracy. Some sentences were simplistic, particularly the 35B description of electrons. For short English explanations Vela can ask for extra material, retain the streamed opening and find a combination of intact sentences near the limit. Counts and transitions can still miss the mark. Direct chat avoids unrelated file reads. Earlier project changes stay accessible under Project draft.

## What changed

The short path for ordinary questions avoids project and tool overhead. That reduces waiting time separately from inference. For coding, the 27B model is asked to consider boundary cases before emitting edits. A staged module check can catch missing sibling imports and give the model a chance to repair them. The generated examples are suggestions. Only executable checks count as verification.

The [tuned llama.cpp patch](../engine-lab/vela-tuned-b12986.patch) uses a compact CPU top-k candidate filter for supported sampling settings, avoids redundant sampler work, changes dispatch for a narrow 35B expert matrix and uses a smaller proposal vocabulary on the 27B draft head. The main 27B verifier retains the full vocabulary. The proposal shortcut can reduce acceptance for some languages. The [standalone sampler test](../engine-lab/topk-parity.cpp) passed 360 ordered comparisons. Changing draft batches can still change final output. On the original new-code prompt the [standard 27B](create-27b.json) generated 136.9 tok/s and [tuned depth 5](create-draft98.json) generated 152.8. Both passed two cases. The later instruction and checker changes helped quality, with additional model work.

The optional [FLYX build](../engine-lab/flyx-vela.patch) runs the same GGUF directly. It exposes three loopback endpoints for health, inference and timing. A random key is required for inference and telemetry. A local check returned 200 for health, 401 for telemetry without the key and 404 for the root dashboard. The executable is built from [this revision](https://github.com/enwove/flyx/commit/5595ce5ff910d9738073adb59568f3c9ac1bd2c3). The [comparison of other runtimes](engine-alternatives.md) distinguishes external reports from tests here.

## Reproduce

From the source folder with dependencies installed, set the three engine paths described in [the engine lab](../engine-lab/README.md). Leave the experimental flags unset. The scripts use isolated projects and the local models. Run one command at a time with the GPU free. Append `--flyx` to a 27B command to select FLYX. Use a new result filename for each trial.

```powershell
node bench/edits.mjs edits.json 5 271 small 40960
node bench/edits.mjs interface.json 5 271 fair 40960
node bench/edits.mjs create.json 5 271 create 40960
node bench/edits.mjs other-engine.json 5 271 create 40960 --flyx
node bench/conversation.mjs dense.json dense 5 40960
node bench/conversation.mjs speed.json moe 0 65536
node bench/rates.mjs edits.json interface.json create.json
node bench/scorecard.mjs
```

The [application integration check](release-integration.json) uses the desktop engine and a scratch project with 2,401 source files. It restarts the server, retrieves a saved rule, tests five delay calculations, asks the physics question with a pending edit, then performs public documentation lookups. The [project-memory guide](project-memory.md) explains the index limits. [Web controls](web.md) cover outgoing requests. For private work, keep web tools off and choose a local model.

