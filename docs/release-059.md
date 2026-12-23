# Vela 0.5.9

*21 December 2026 · Windows x64*

## A shorter path from a bug report to a checked draft

[Paste a failing example](studio.md#paste-a-failing-example) with the JavaScript file name, the input, the expected value and the observed value. Vela can compare the current implementation with the report. When it reproduces the failure, it also checks the proposed edit. If the example still fails, a follow-up can correct the draft. For an array, the feedback can point to the first changed item or an extra or missing element.

Vela keeps the result in your draft. Review the change before applying it. If you see a verification warning, run your project tests.

## Scope

- The shorter editing path applies to explicit repairs in **Auto** with local Qwen3.8 27B. Identify one existing file and say **Only change that file**, or lock the request to a single pinned file. Include a diagnostic, a failing test or an expected and actual output. The file must have been read in full.
- This path understands small standalone `.js` and `.mjs` files up to 10 KiB. It checks the callable names, exports and supported class members before accepting a replacement. That check cannot guarantee identical behavior for all callers. Larger files, imports, ambiguous instructions and unsupported shapes keep the regular editing workflow.
- Automatic reproduction is narrower. Use one synchronous function in at most 2 KiB of code. End with a literal call and two separate lines labeled **Expected** and **Actual**. **Received** or **Observed** can replace **Actual**. Vela skips an ambiguous, stale or unsupported report. An observed value must match the current draft.
- Up to five adjacent `>>>` examples for the same function can accompany a **Failing test** heading. Vela checks them only when the original draft passes the entire block. These examples apply to this repair. **Protect** provides longer-term checks.
- Checks use an isolated QuickJS interpreter with time and memory limits. They never run the pasted call as host code. Vela uses JSON values and repeats each supported invocation. It does not expose a browser, host imports, a shell, project files or network access to this interpreter. Functions that rely on environment APIs, mutate the arguments, depend on the clock or return unsupported data may be unverifiable.

## What changed in testing

We used [112 selected JavaScript tasks from MultiPL-E](https://huggingface.co/datasets/nuprl/MultiPL-E) twice on one RTX 5070 Ti, with seeds 785 and 216. Local Qwen3.8 27B produced 159 fully correct first drafts in 224 attempts. Each of the 65 remaining drafts got the same failing case, with expected and observed output when available, under both Vela versions.

| Result | 0.5.8 | 0.5.9 |
| --- | ---: | ---: |
| Successful repairs out of 65 | 30 | 46 |
| Total repair time | 148.7 s | 90.1 s |
| Correct after the repair opportunity | 189 / 224 | 205 / 224 |
| Individual checks passed | 607 / 692 | 640 / 692 |
| Unchanged drafts after the repair request | 23 | 8 |

The newer path kept every previous full pass and recovered 16 additional attempts across 12 distinct tasks. Repair time fell by 39%. Generation used the same weights, quantization, engine and context setting. The gain comes from how Vela asks for, checks and corrects edits.

We reused the measured first pass and verified that 0.5.9 replayed those requests and edits exactly. The repairs used fresh model runs. Time includes calls, tools and in-app checks, with the initial model load and independent grading excluded. The first seed helped shape the feature. Both seeds use the same tasks, so this is a development result. It cannot establish performance on unseen repositories, other models or other GPUs. [Compare the local agents and task sets](comparison.md).

