# Vela 0.5.5

## Check the result a user sees

A shopping cart can show the wrong total even when the file that draws it never changes. Send a **Try** check on the total function. Vela follows supported imports in the project and reports which files ran. A mismatch offers **Fix this** in Auto or Deep with a local model. Review the message and send it to start a repair. Nothing is applied to disk automatically.

If you protect the passing example, later AI edits to supported modules must keep it working. The check follows new helpers after a refactor. The desktop diagnostic exercises an actual TypeScript entry and a JavaScript dependency. Integration tests cover changes after restart, new helpers, interrupted checks, and recovery of the previous draft.

[Supported syntax, limits and a shipping example](studio.md#fix-a-function) · [Recorded attempts](inference-055.json)

## What happens during a repair

1. Reproduce the failure on the current draft. Stop before inference if the check already passes or cannot run reliably.
2. Use just the local files involved in the check, the examples and the observed failure. Do not send history, project notes or web results. Ask the local model for at most two precise replacements.
3. Try the change on a separate draft. Check the original examples again. Only a verified mismatch allows one more attempt. That attempt gets the new observation and starts with the original files.
4. Run static checks before accepting a passing proposal. If the files change underneath the repair, or a proposed repair needs another module, the change is discarded. Other protected checks still apply.

Vela uses [esbuild](https://esbuild.github.io/api/#metafile) to identify explicit imports without bundling or resolving project packages. A separate [QuickJS interpreter](https://github.com/justjake/quickjs-emscripten) can access only that snapshot. The checker supports small synchronous functions with JSON data. Large frameworks, assets and backend processes need their own tests. The AI can still misunderstand a request even when the examples pass.

## Local measurements

One RTX 5070 Ti with 16 GB of VRAM ran Qwen3.8 27B UD Q3_K_XL with the [existing FLYX engine](release-053.md), a 40,960-token context and adaptive multi-token prediction. Every attempt used a clean synthetic JavaScript project. The score requires a changed draft and all visible and held-out examples passing. Each task ran twice. These are repeated measurements on small programs.

| 12 harder tasks, seeds 644 and 997 | Passed | Calls | Total time |
| --- | ---: | ---: | ---: |
| Normal edit | 13/24 | 30 | 36.19 s |
| Focused repair, one proposal | 17/24 | 24 | 13.02 s |
| Focused repair, one conditional retry | 21/24 | 30 | 15.63 s |

The single-proposal instruction was fixed before these 12 tasks were run. We added the retry after studying failures. All 24 initial prompt hashes and reply hashes matched between the two focused runs. Of six additional attempts, four recovered a failure. The retry recovered a shipping cutoff bug spanning two files. Both runs still failed a stable ordering task. The result with retries needs confirmation on new examples.

| 18 development tasks, seeds 321 and 782 | Passed | Calls | Total time |
| --- | ---: | ---: | ---: |
| Normal edit | 31/36 | 37 | 33.81 s |
| Longer repair instructions | 34/36 | 36 | 24.92 s |
| Short JSON repair instructions | 36/36 | 36 | 15.94 s |
| Array with a file name and replacement | 27/36 | 36 | 14.91 s |
| Array with a file name and full content | 24/36 | 36 | 18.05 s |

We selected the short JSON instruction using these development results. In the array trials, some otherwise usable responses had an unexpected extra array level. The strict parser declined them. We also added 1,804 nearby input checks across the 18 tasks after the first trials. One normal edit that passed the six original tests failed a search for a multiword phrase. Scores above retain the original tests. Independent checks matter because a [repair can fit the examples and still fail elsewhere](https://people.cs.umass.edu/~brun/pubs/pubs/Smith15fse.pdf).

Normal edits used the same user examples in a regular edit request with automatic web permissions. Network requests were blocked during evaluation. Focused repairs ran offline and could inspect the actual discrepancy. Times include calls, tool work, verification and failed attempts with a warm model. They exclude app startup, the earlier optional **Try** message, project fixture setup, human review and independent grading. These trials measure the repair workflow. They cannot establish a general coding success rate or a change in raw GPU speed.

## Check the results offline

With dependencies installed, run `node --test test/release-055.test.mjs` from the source directory. The test checks the broken and reference versions of each fixture and regrades all 252 attempts. It also runs the current repair logic using 60 archived sequences of model replies and verifies their prompt and draft hashes. The timing fields come from the original GPU runs. [Small tasks](../bench/examples/short.mjs) · [Extra inputs](../bench/examples/boundaries.mjs) · [Multi-file tasks](../bench/examples/transfer.mjs)

