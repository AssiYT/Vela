# Vela 0.5.16

## Find the code behind a button

Name the screen, the button and the behavior you expect. For example, “In mobile billing, fix the ‘Retry sync’ button. Stop adding retries when the count reaches five.” The [walkthrough](studio.md#fix-a-button-by-its-label) includes a check to try before applying edits.

Vela can search for common project words together when individual hit lists are full. It checks matching files against current disk stamps. In supported JSX and TSX layouts, it can follow a label to a directly imported handler, a submit callback or an imported hook. For one clearly located screen in a fresh local Auto request, it can leave out competing screens. Search and read remain available. This narrows the initial context only. Use the edit limit if you want to restrict which files can change.

With project memory on and a first scan in progress, a cold Qwen 27B startup gives the scan time to finish before lookup. There is no wait for the full index. Large projects can still be partially indexed when inference begins. Existing conversations, quoted text and workspace requests also have more specific routing. “Actually, I meant gravity”, “Thanks, got it” and “Can you clarify?” now keep a physics discussion active.

## What was measured

Two synthetic projects used the local Qwen3.8 27B UD-Q3_K_XL file on one RTX 5070 Ti, with the same FLYX executable, Auto mode, a 40,960-token context and two seeds per task. The first suite informed development. The second used different controls and bugs, including faults in a screen or event handler. No prompt specified the target path. The model was loaded and the project index was ready. These are narrow repair tasks.

| Project | Attempts per version | 0.5.15 passed | Pilot passed | 0.5.15 total | Pilot total |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3,141 files, repeated controls | 40 | 0 | 35 | 95.3 s | 55.3 s |
| 2,637 files, mixed bug locations | 32 | 3 | 23 | 72.9 s | 33.3 s |

An attempt required an actual draft and all tested inputs to pass. Time includes context selection, inference and tool calls. It excludes loading, index construction and separate grading. The second suite was expanded after a missed rounding boundary was found. Both builds were rescored. The pilot went from 25 to 23 passes. The two failures rounded 500.5 metres to 0.500 kilometres. The reference uses JavaScript rounding at the metre boundary, yielding 0.501.

The pilot used the same local engine as 0.5.15. The final controller makes additional changes to screen selection, ambiguous forms and intent checks. **The pilot scores are not fresh model scores for the final executable.** In an offline rerun, 56 of 72 final-controller attempts produced exactly the same prompt hashes at every model call as the pilot. Those captured outputs reproduced identical drafts and answers. The other 16 require fresh inference to score. All 36 first prompts contained the intended view, handler and underlying module in the final retrieval test.

The [offline replay](../bench/screen-repairs/README.md) runs the recorded drafts in a hidden Chromium renderer with CPU rendering. It independently matched the isolated JavaScript evaluator on each grade. Across both seeds the pilot passed 203 of 230 target input checks in the first project and 201 of 256 in the second. Neighboring button behavior was compared against the original. The tests use a small JSX adapter and synchronous stores. They do not measure performance on arbitrary frameworks, remote services, real pointer devices or open-ended engineering work.

## Other checks

- On a separate 205-file form fixture, all six unambiguous checkout cases included the form, hook, controller and request module in the first prompt. The earlier retrieval path included none of the six request modules. Ambiguous forms and injected callbacks were excluded from that score.
- In four first-request tests on 2,637 files, the real index built while a simulated model started. All four initial prompts contained the three relevant sources with the new ordering, compared with zero under the original ordering. This tested ordering with simulated startup, not actual GPU latency.
- The response and per-call views use total decoded tokens after the first token of each call divided by total decoding time. Run details separately show all generated tokens over total elapsed time, including intermediate model responses. Contradictory output counts suppress both rates. First text measures receipt of the first nonempty stream chunk.

## Engine and limitations

This build keeps the 0.5.15 engine. An experimental cache hint reduced the time of some eight-row GPU operations by about 6% in isolated tests. On 100 coding tasks, the experimental binary with the switch off and on delivered 310.78 and 314.22 decode tokens per second. On 21 chat tasks the corresponding rates were 137.02 and 137.75. These two comparisons matched all 125 model response hashes. The small differences may reflect run-to-run variation.

A separate GPU comparison stopped when a process guard detected another session. Windows logged an NVIDIA event 153 at the same time. No display-driver reset was recorded in that interval. An earlier run on a different build had reported a CUDA illegal address. The causes are unresolved. The incomplete comparison is excluded. No driver, clock, voltage or firmware changes are part of Vela.

When closing a healthy local FLYX worker, Vela checks its existing private status endpoint for queued and running requests. It looks for two quiet readings before ending the process, with a 3.5-second limit. A worker that reports a fatal CUDA error is retired immediately. This behavior was tested with simulated worker states, including interrupted requests and delayed responses. It has not been shown to prevent a driver error.

The Windows executable is unsigned. Model weights stay in the local model folder.
