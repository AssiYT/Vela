# Vela 0.5.4

## Keep an example working

In a project with an exported sum function, send `Try: sum.js → sum(2, 3) → 5`. Expand the result to **Run again**, or choose **Protect** to check future AI changes in the project. Checks run on the current draft. They survive a restart and apply across chats. A failed check rejects the full proposed edit, including changes to other files. Your previous draft stays intact.

Up to six calls to the same function can share one protected check. Page and function checks share three slots per project. These examples apply to a small, isolated, import-free JavaScript or TypeScript module. Manual changes and other files can still break the app. [See the exact scope and syntax](studio.md#check-a-function).

## Why a successful check could appear interrupted

On Windows the desktop app could finish a request before the last progress message reached the window. A trace caught the start and two tool events without a final reply. Vela now delivers the final saved state as the request result. It associates progress with one request and drops late messages from an earlier request.

Six diagnostic runs completed 30 quick checks each after the fix. The regular desktop diagnostic also repeats, protects and removes an example. Add `--rapid-checks` to `node scripts/verify-windows.mjs "PATH_TO_VELA.EXE" --renderer` to exercise 30 consecutive checks in a disposable project. This tests one timing issue. The app still reports a missing final state or a real save failure.

## Experiments with faster edits

These trials used Vela 0.5.3, the same local Qwen3.8 27B and the same FLYX executable on a 16 GB RTX 5070 Ti. The release keeps that engine and edit format. The table counts the wall time of all warm attempts, including tools and failures. It excludes loading, preparing project fixtures and independent grading.

| Instructions for small edits | Passed out of 84 | Time |
| --- | ---: | ---: |
| Standard JSON | 62 | 277.71 s |
| Shorter instructions, one example | 60 | 227.53 s |
| Plain file blocks | 58 | 320.75 s |
| One example before the blocks | 56 | 295.84 s |

Each variant ran 42 small tasks with seeds 42 and 733. The different instructions applied only when the agent had read the entire small project, subject to a 4,800-byte limit and no pending work or history. The faster short format lost two passes. All three variants remain experimental.

## Do small JavaScript hints transfer?

Two short tips explain how string indexing treats Unicode and how slicing from negative zero behaves. We tested the tips as part of the system instructions and a shorter version at the end of the user message. The 30 tasks had already informed this idea. We also wrote 16 targeted tasks after fixing the wording of the system tips. The shorter reminder came later.

| Tasks, web setting | Default | System tips | Short reminder |
| --- | ---: | ---: | ---: |
| 30 mixed, off | 46/60 | 47/60 | — |
| 30 mixed, auto | 44/60 | 46/60 | 48/60 |
| 16 targeted, off | 24/32 | 31/32 | 26/32 |
| 16 targeted, auto | 26/32 | 28/32 | 26/32 |

Each task ran twice. These are repeated measurements on a small number of programs. Auto used desktop web permissions with an offline test provider that would fail the run on a network request. On the targeted tasks in Auto, the system tips took 44.62 s against 40.69 s for the default. The short reminder took 41.10 s. Changes outside the targeted prompts also produced different replies in separate sessions, even when the prompt hash and seed matched. The biggest gains came from seven distinct tasks about zero capacity. The next test needs unfamiliar projects and evidence about accidental regressions. Neither intervention is enabled by default.

[Recorded runs](inference-054.json) include timing data, prompt and reply hashes and the snapshots from the targeted tasks. With dependencies installed, run `node --test test/release-054.test.mjs` to recompute the totals and grade all 192 targeted attempts in QuickJS. The [16 tasks and reference implementations](../bench/js-boundaries.mjs) are separate from the model input. The mixed and 42-task measurements retain scores and hashes only. [Earlier engine results and limitations](release-053.md) still apply.

