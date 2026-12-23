# Vela 0.5.11

## Try a behavior from the source file

In **Code**, open `src/clock.js`. If a single matching test imports this file and contains supported examples, the flask shows the function, test path and line numbers. Select **Use in chat**, check the values and send the proposed **Try** message. **Protect** saves the selected values for later edits.

Vela reads a limited set of [literal assertions](release-058.md). It never executes a test suite. If the file has several matching suites, open the test you want directly. The search uses nearby names, including `__tests__` and corresponding directories under `test` or `tests`. A renamed helper, a fixture or a dynamic input can prevent a match. Unsaved editor changes must be staged first.

The editor found one matching suite for each of 70 selected sources across two local fixtures of 3,120 and 4,580 files. On the first pass, median additional discovery time was 6.26 and 4.90 ms respectively. The 95th percentiles were 7.62 and 5.55 ms. These timings cover file checks and parsing on this PC and exclude rendering.

## Paste a failing call in a large project

Send the following four lines in **Auto** with the local Qwen 27B checkpoint and a project that includes the named function.

```text
Fix src/clock.js.
minutes(90)
Expected: 1
Actual: 90
```

Vela checks the actual result on the current draft. If the failure reproduces, Vela can give Qwen the complete named script and the report without filling the prompt with unrelated files. It checks the staged fix and can give the model one chance to correct a mismatch. Review the change before applying it. A passing example alone never proves that every input works.

This shortcut is limited to a clear four-line fix request, a single named standalone JavaScript function in a small `.js` or `.mjs` file of at most 2 KiB, and literal arguments and results. The same protections on local execution and edit scope apply. An unsupported, ambiguous or stale report keeps the normal workflow. **Only edit pinned files** remains available for an explicit edit boundary. Short chat follow-ups such as “Explain it in one sentence” also stay with the preceding topic.

## Measured repair results

I used the [same 50 selected HumanEvalPack functions](release-0510.md#fifty-public-javascript-functions) in a 3,120-file fixture, with an empty index, one supplied failure per request and seeds 312 and 863. The tasks use [HumanEvalPack](https://huggingface.co/datasets/bigcode/humanevalpack) revision `9a41762f73a8cb23bb5811b73d5aab164efcf378`. Each attempt needed to pass the visible and held-back checks. The score counts each function twice, once per seed. The time covers the agent and local checks after warm-up, excluding the separate grader.

| Local Qwen 27B, same GGUF | Solved | Held-back checks | Model calls | Time | Decode tok/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.5.10 | 88/100 | 336/378 | 116 | 163.66 s | 211.5 |
| Focused report only | 95/100 | 369/378 | 103 | 116.04 s | 296.9 |
| Focused report and memory setting | 95/100 | 369/378 | 103 | 109.05 s | 298.1 |

Nine attempts improved. Two previously passing attempts regressed, `fixSpaces` at seed 312 and `isBored` at seed 863. Both passed the pasted case and failed a held-back case. The public `getRow` task asks for coordinate pairs while the JavaScript reference uses the comma operator and retains only columns. The published fixture's expectations still count in the score. The suite informed development. These are local results on a narrow workload with many opportunities to copy unchanged code, and do not estimate general quality or normal chat speed.

## GPU memory

The 16 GiB RTX 5070 Ti, local `Qwen3.8-27B-UD-Q3_K_XL.gguf`, FLYX, 40,960-token context and five-token draft setting are unchanged. At a cold start on this profile, Vela checks the board's live memory use. If at most 768 MiB is occupied, Vela requests a 1 GiB reserve from FLYX. With higher use or an unreadable measurement it leaves FLYX at its default. Set `VELA_VRAM_RESERVE=0` before starting Vela to retain the previous policy. This is a placement request. Windows and other programs can still affect available memory.

To isolate that single setting, I alternated the launch options on the same engine and compared prompt, reply and edit hashes. The 344 coding attempts comprised 224 [MultiPL-E](https://huggingface.co/datasets/nuprl/MultiPL-E) function attempts, 100 nearby-test repairs and 20 UI-state repairs. All 351 replies and staged edits matched. Time fell from 373.34 to 363.44 seconds. Prompt processing fell from 129.40 to 117.52 seconds. Aggregate decode fell slightly from 232.4 to 230.6 tok/s. Peak memory fell by 298 to 376 MiB across the five paired runs.

Twenty conversational turns matched, including a physics follow-up after an unrelated timer task. Chat took 68.84 versus 69.46 seconds and averaged 131.7 versus 131.1 tok/s. Another two paired runs retrieved all 36 requested values in a synthetic registry through 38,400 tokens, with peak memory down 186 and 231 MiB. The tests sample total board memory through NVML. Identical replies on these inputs cannot guarantee identical quality on every task.

The separate experiment with more aggressive instruction caching is excluded from this release. It reproduced every reply in the 224 function attempts, but a mixed-length stress test exposed other differences. This build retains the [0.5.3 native engine](release-053.md).

