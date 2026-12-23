# Vela 0.5.10

*21 December 2026 · Windows x64*

## Use nearby tests while the index is still empty

A fix can now start from a bug Vela can reproduce. [Name the JavaScript file and ask for its tests to pass](studio.md#fix-a-file-using-its-tests). Vela checks conventional test locations directly, even when the file is outside the first 2,000 project entries. It extracts simple examples, runs them against the current draft and shows a confirmed mismatch to the model. Vela checks the proposed edit with the same examples. The model can make a focused correction if a case still fails. Your files stay in review until you apply the draft.

**Run again** and **Protect** now work for passing [pasted bug reports](studio.md#paste-a-failing-example), including existing 0.5.9 conversations. The expected values come from your original message. A check can preserve extra working examples only when the original repair confirmed them. Vela can also repeat the check on a standalone local function. It never writes a temporary export into your source.

## Scope

- Local Qwen3.8 27B in Auto, one explicitly named `.js` or `.mjs` file, one line requesting a test fix and a single-file edit limit. The current short path handles standalone modules up to 6 KiB. A single pinned edit target also qualifies.
- The nearby test must be unambiguous. For `src/lib/clock.js`, candidates include `src/lib/clock.test.js`, `src/lib/clock.spec.ts`, `src/lib/__tests__/clock.js`, `test/lib/clock.test.mjs` and `tests/lib/clock.spec.js`. Vela uses a bounded list of locations and verifies the import.
- One supported group of up to six [literal examples](release-058.md) for a named export. The examples must fit 2,100 bytes. The local interpreter checks the function directly. It skips test setup, fixtures and the rest of the project test suite. An unsupported or ambiguous case keeps the ordinary workflow.
- Top-level calls in source declarations, computed properties and similar initialization code now stay in the standard editing workflow. The short workflow checks the original public interface and the selected examples. It cannot certify every other behavior.
- To protect values from a project test, select them in **Code**, review the **Try** message and send it. Automatically discovered project data cannot create a saved check.

## Measurements on the RTX 5070 Ti

Each row compares version 0.5.9 with 0.5.10 on the same local Qwen3.8 27B UD-Q3_K_XL weights, 40,960-token context and FLYX build. A full success needs a change to the requested file alone and every visible and additional check passing. Times sum all attempts, including tools and in-app checks, after loading the model. Building the project index and grading the saved drafts are separate.

### Fifty public JavaScript functions

A 3,120-file fixture contains 50 selected functions from [HumanEvalPack](https://huggingface.co/datasets/bigcode/humanevalpack) at revision `9a41762f73a8cb23bb5811b73d5aab164efcf378`, plus independent package folders, tests and unrelated files. These are functions with reproducible literal failures, unambiguous imports and at least two additional checks. Each has one to three visible examples. The grader keeps 189 other examples outside the project. Comments describe the intended behavior. We removed example calls from those comments. The same 50 tasks ran twice per condition, with seeds 94 and 571.

| Index at request time | Successful repairs | Additional checks passed | Total time | Model input tokens |
| --- | ---: | ---: | ---: | ---: |
| Empty | 76 → 93 of 100 | 286 → 370 of 378 | 183.8 → 132.5 s | 126,400 → 68,893 |
| Ready | 81 → 93 of 100 | 316 → 370 of 378 | 239.3 → 132.4 s | 208,393 → 68,893 |

With an empty index the new workflow gained 19 repairs and lost two (`validDate` and `fixSpaces`, one attempt each). With the index ready it gained 13 and lost one (`checkDictCase`). The new workflow produced the same model messages, replies and staged files with or without the index on every paired attempt. The model still missed three visible checks at the task level. Another four attempts passed the visible examples and failed additional checks.

Generation averaged 280–281 decode tokens/s for the new workflow and 204–209 for 0.5.9 on these tasks. The new response format often repeats existing source and comments, which gives speculative decoding more predictable text. This is a workload-specific generation rate. It excludes reading the prompt and running tools. It cannot predict speed for original prose, other repositories or another device.

### Twenty small app bugs

A separate synthetic fixture has 3,080 files, 84 visible examples and 120 additional checks. It puts the target and its tests outside the initial list, with same-name distractions nearby. Without a ready index, the original workflow missed every relevant test. We used this fixture while designing the workflow, with seeds 333 and 627.

| Index at request time | Successful repairs | Additional checks passed | Total time | Model input tokens |
| --- | ---: | ---: | ---: | ---: |
| Empty | 3 → 34 of 40 | 40 → 229 of 240 | 100.3 → 44.4 s | 113,719 → 24,341 |
| Ready | 34 → 34 of 40 | 221 → 229 of 240 | 76.7 → 44.8 s | 74,639 → 24,341 |

With the index ready, four additional successes offset four losses. The new workflow lost both attempts on a form helper that converts text to a flag, plus one each on responsive layout and progress labels. The form examples left room for different interpretations of unknown strings. With the index empty, the same two form attempts were the only losses. Both index states produced identical replies and drafts in the new workflow. Generation averaged 183–184 decode tokens/s on these shorter tasks.

### Twenty fresh UI-state functions

After choosing the response format, we built a separate 4,580-file fixture. Each function has a short specification, four visible examples and six additional checks. The tasks cover selection, filters, pagination, schedules, totals and similar UI behavior. The two versions used seed 681. The new workflow solved all 20 tasks with one model call each, passing all 120 additional checks.

| Index at request time | Successful repairs | Additional checks passed | Total time | Model input tokens |
| --- | ---: | ---: | ---: | ---: |
| Empty | 11 → 20 of 20 | 72 → 120 of 120 | 41.7 → 17.6 s | 54,459 → 10,207 |
| Ready | 19 → 20 of 20 | 114 → 120 of 120 | 33.6 → 17.5 s | 44,746 → 10,207 |

Generation averaged 201–206 decode tokens/s on this fixture. The two index conditions produced identical model messages, replies and staged files on the new workflow.

## Limits

These are local development comparisons on the same PC. The first two sets informed development. The last set came after the response format was chosen, but it is small and synthetic. We checked stable literals with an isolated interpreter. We did not run complete upstream suites or evaluate multiple-file repairs. An additional check is hidden from the model during the run, but public tasks could be in its training data. Repeated seeds and index states reuse the same underlying bugs. These results cannot establish a general repair rate or a ranking across tools, models or GPUs.
