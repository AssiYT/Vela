# Does a boundary reminder improve a patch?

**Keep it experimental.** The reminder improved the pooled pass rate by 5.1 percentage points. All three wins came from one seed. Each prompt solved 9 of 13 projects consistently across all three seeds, with eight projects in common.

The [experiment](../bench/paired.mjs) appended one 32-token reminder asking the model to consider branches, boundaries and unchanged behavior, then return the usual tool JSON. Each of 13 small JavaScript projects ran once per prompt at each seed, using Qwen3.8-27B-UD-Q3_K_XL, Auto mode, depth-3 multi-token prediction and no model-generated examples. Project order rotated and the first prompt alternated by project and seed. First calls had zero cached tokens. [All 78 runs](paired.json) are included.

| Prompt | Passed | Total time | Median | Sample variance | Seconds per pass |
|---|---:|---:|---:|---:|---:|
| Control | 31/39 (79.5%) | 131.696 s | 2.761 s | 2.716 s² | 4.25 |
| Reminder | 33/39 (84.6%) | 134.066 s | 2.778 s | 4.074 s² | 4.06 |

Times cover the agent loop, including failed attempts. They exclude model warm-up, fixture setup and independent grading. Seconds per pass divides total time by successful runs. The reminder added 2.370 seconds overall. The median within-pair change was −15 ms. Decode speed fell to 40–58 tokens per second for part of seed 113 in both groups, so small timing differences deserve little weight.

## What changed in matched pairs

| Seed | Control | Reminder | Reminder wins | Reminder losses |
|---|---:|---:|---|---|
| 42 | 9/13 | 12/13 | Focus timer, Playback queue, Local audience report | None |
| 113 | 11/13 | 10/13 | None | Article highlights |
| 271 | 11/13 | 11/13 | None | None |

Both passed 30 pairs and both failed five. The reminder fixed the timer stopping at zero and the distinct visitor count on seed 42. Its Playback queue win took 12.506 seconds and two calls, versus 3.176 seconds for a control patch that timed out during grading. The Article highlights regression missed literal case-insensitive matches. **All six Studio bookings attempts failed on a zero-length interval.** That case deserves an executable regression check.

The grader ran hidden assertions against staged code in QuickJS. These are repeated measurements on 13 previously used fixtures, with only four disagreements. They cannot establish a dependable advantage on new repositories or visual apps. Repeat on fresh projects and track whether each added pass survives later edits.
