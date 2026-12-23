# Vela 0.5.12

This release focuses on the 16 GiB desktop RTX 5070 Ti and the existing `Qwen3.8-27B-UD-Q3_K_XL.gguf`. The app uses a 40,960-token context and FLYX with adaptive multi-token prediction on that profile. The launcher leaves the draft width under engine control. No model was trained, converted or replaced. The Windows builds are unsigned. The model file is separate.

## Review a change by running examples

Open a changed JavaScript or TypeScript source file in **Review** and choose the flask. Check the suggested function call or enter one. **Compare** runs it on both versions, then tries up to seven variations. Select a result to draft an editable check. You decide what to expect. This requires no model, browser or internet. [Instructions and limitations](studio.md#compare-behavior-before-applying) describe the supported functions.

We replayed 100 saved drafts from the [previous release](release-0511.md), covering 50 small JavaScript repairs at two seeds. All 100 reported calls changed. Another 446 of 606 generated inputs produced different outputs. These are observations. Some differences are intended, and some inputs may have no defined answer. Of the 706 comparisons, 702 could draft a check for the new value. The median time for the backend comparison was 8.9 ms, with 95% finishing in about 11 ms. This excludes rendering. The desktop check exercised a deliberately wrong `sum(6, 7)` that returned 42. The draft returned 13. Selecting 13 prepared a check that passed on the draft.

## How long it takes to see an answer

Independent requests can share a long system instruction. The engine can now keep a point inside that instruction and restore it on a later exact token match. This avoids reading part of the prompt again. The [engine notes](../engine-lab/README.md#reusing-system-instructions-in-0512) explain the eligibility checks, how to turn this off and how to repeat the measurement.

We used the same executable with reuse switched off and on. Both runs used the saved first-attempt agent from the earlier comparison with the current launcher, the default memory reserve and identical sampler settings. The workload covers 112 selected JavaScript tasks from [MultiPL-E](https://huggingface.co/datasets/nuprl/MultiPL-E), twice. We ran seed 785 with reuse off first and seed 216 with reuse on first. Model loading and independent grading are excluded. The initial development used these tasks. This is a local engineering comparison on a familiar workload.

| Metric | Off | On |
| --- | ---: | ---: |
| Time for 224 attempts | 224.61 s | 179.33 s |
| Median time to first text after the engine was ready | 364 ms | 153 ms |
| Prompt processing | 79.79 s | 33.99 s |
| Generating text | 140.44 s | 141.02 s |
| Generated tokens per second during decoding | 203.18 | 202.34 |
| Fully solved attempts | 159 | 159 |
| Passing checks | 521 / 692 | 521 / 692 |

All 225 prompts, response hashes, stop reasons and output token counts matched. All 224 draft hashes matched those in the saved comparison, so the existing grades carry over. In 220 calls the engine reused another 448 input tokens. 222 of 224 attempts finished sooner. The measured 20.2% reduction in total time came from prompt processing. Output token rates varied with content. We count decoded tokens after the first token of each reply divided by total decode time.

## Limits and controls

- In a second same-binary comparison with 65 synthetic requests, all 65 outputs matched. Extra reuse occurred 41 times. Request time fell from 40.00 to 34.18 seconds, including the first short warm-up. [Replay the paired record](../engine-lab/README.md#inspect-a-recorded-comparison) offline or run the live test on a compatible machine.
- A separate 110-request stress test covered alternating instructions and prompt lengths through 3,105 tokens. The previous binary took 89.17 seconds and this build took 71.92 seconds. There were 63 additional hits, and all 110 output hashes matched. Longer prompts in the set were controls outside the optimization.
- The 100 pasted-report fixes from 0.5.11 gave the same 103 model replies and the same 95 solved attempts in 109.05 seconds previously and 113.62 seconds with this build. No request reused a prefix. Both profiles used the 1 GiB reserve. One 50-attempt batch accounted for almost all of the slowdown. Repeating that batch with the previous and current builds back to back took 55.48 and 55.45 seconds. There is no demonstrated gain on this workload.
- In exploratory trials with the same model on a development engine, eight drafting configurations produced identical responses on one 24-turn conversation workload. They ranged from 127.7 to 135.3 generated tokens per second. The default adaptive controller averaged 134.6. Coding tasks with repeated spans can be much faster than fresh prose.
- A previous prototype changed answers when a restored prefix crossed a CUDA arithmetic threshold. This version limits the change to a tagged local checkpoint and keeps the original reduction order on the affected gates. The tests cover the measured cases. They cannot guarantee identical output on every prompt or on another GPU. The cause of the earlier isolated CUDA error in an older control build remains unknown. The [worker recovery checks](release-051.md) remain in place.

## Reproducibility

The engine build used [FLYX 5595ce5](https://github.com/enwove/flyx/commit/5595ce5ff910d9738073adb59568f3c9ac1bd2c3), three patches in `engine-lab`, CUDA 13.5 and MSVC 14.44. The final source tree is `7ad40478603e4c9a00355900a42ed89e6ab063de`. The bundled server SHA-256 is `a0000fa25bcaa553c24c08276f0f9865ecc4bfd08bc01f5b56369c9b22bf19c7`. The engine itself keeps the new policy off until the Vela launcher opts in. To compare the older checkpoint policy, exit Vela completely, set `VELA_SHARED_PREFIX=0` for the process and start it again.
