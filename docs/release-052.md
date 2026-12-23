# Vela 0.5.2

## Fix a broken interaction

Send a [short check](studio.md#fix-a-failed-check) such as `Try: click "More" → see "Count 1"`. On a supported failure, **Fix this** prepares a message. Review and send it to reproduce the problem, request one local edit and test that edit in a separate draft at 390 and 1040 pixels. If validation or either width fails, the proposed edit is discarded. Review successful edits before applying them.

Vela can also repeat one earlier passing check from the same chat with different actions. It must still be reproducible on the same set of files. A new expectation for the same actions takes precedence. An interaction test can miss a regression elsewhere. It cannot certify an entire app.

- On eight previously unseen synthetic pages, every unmodified page failed. After one model call per page, seven passed the public check and a longer private check at both widths. The eight attempts took 16.54 seconds with the model already loaded.
- The last reply contained a valid edit in a final JSON block after a short explanation. The focused parser now handles that case. Replaying all eight saved replies passed all eight cases. This result uses a known example. The [repair benchmark](../bench/repair/README.md) includes the pages, original replies, check steps and replay commands.
- A startup race let a page read a width of zero before its first script ran once in 200 loads. The runner now establishes a blank frame before loading the page and rejects a check if the observed width is wrong. Two subsequent runs completed 400 loads with the intended widths.

## Remember which edit the user meant

Explicit questions about an earlier change can reach past intervening conversation. A short “why?” stays with the immediately preceding exchange. On 80 constructed history cases, the intended exchange was selected 80 times, up from 16. This measures selection. A correct answer still depends on the model.

For a single warning about a dropped state field in a small JavaScript or TypeScript file, the local repair prompt can now show the whole staged file. The change uses the existing retry. On ten constructed cases with two seeds, correct results increased from 13 to 16 of 20. This includes eight intentional changes that remained correct. A broader hint sometimes damaged correct code and was dropped.

## Check speed against working edits

These [measurements](inference-052.json) use a single RTX 5070 Ti, Qwen3.8 27B UD-Q3_K_XL, FLYX and a 40,960-token context. Times cover warm agent requests, including checks and retries. Loading the model is excluded. Decode speed counts tokens after the first token of each call and divides by total decode time. It excludes prompt processing and tool time.

| Test on six new tasks | Passed | Total seconds | Decode tokens/s |
| --- | ---: | ---: | ---: |
| Built-in MTP, automatic prompt chunk | 6/6 | 15.675 | 208 |
| MTP, 192 | 6/6 | 13.178 | 211 |
| MTP, 224 | 6/6 | 14.603 | 211 |
| DFlash2, 192 | 6/6 | 18.706 | 139 |

The same target weights were used throughout. The [optional draft model](https://huggingface.co/z-lab/Qwen3.8-27B-DFlash2-GGUF/blob/main/Qwen3.8-27B-DFlash2-Q4_K_M.gguf) is excluded from the app. Each setting ran once at seed 42. A different GPU, model, input or generation length can change the ranking.

The promising 192-token setting was also tested on the existing 42-task coding suite at seeds 42 and 733 with the 0.5.1 agent. It improved prompt processing but changed 32 of 84 generated response sequences. One task gained a pass and two lost one. The total rose from 292.44 to 295.23 seconds and the score fell from 62/84 to 61/84. The automatic setting remains enabled.

The 0.5.2 release candidate scored 62/84 across the two seeds, matching all 84 individual grades from 0.5.1. The updated state warning changed two replies on the same task. Neither solved that task. The run took 311.22 seconds and averaged 204.94 decode tokens/s across 91 calls. Prompt processing accounted for 59.36 seconds, up from 43.76 in the previous run. These were separate runs. Treat the extra time as an observed difference with an unknown cause.

The [earlier CUDA failure](release-051.md#local-engine-measurements) remains unresolved. A clean run cannot establish that it has been fixed. Verify these records with `node --test test/release-052.test.mjs` and see [the development guide](../README.md#development-and-evidence) for the full suite.
