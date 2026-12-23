# Vela research brief

## What buys a better edit on one GPU?

**Start with one model, a few relevant files and an observable result.** Give the model another turn when a check reveals something it can fix. For a visual app, the most valuable check might be pressing a button twice and seeing whether the app returns to its original state.

This targeted review covers research from January 2025 through 19 December 2026 on improving coding agents without changing model weights. It prioritizes controlled comparisons, executable grading, interactive applications and evidence relevant to Qwen on an RTX 5070 Ti. Many papers are recent preprints. The figures come from the cited studies. The recommendations are proposals to test in Vela.

## Three decisions that matter most

### 1. Keep useful code intact and make room only when needed

The closest comparison used **Qwen3.6-35B-A3B through llama.cpp**. At a 20,480-token limit and 480 seconds per attempt, an agent solved **72 of 169** SWE-bench Verified issues with a bundle of changes, versus **43 of 169** with the full conversation. It shortened older tool results as space ran low, retained the four newest, detected stalls and guarded against common command problems. At 262,144 tokens, the gap nearly disappeared. The study used Q4_K_XL weights and a selected cohort. It did not isolate each change or test the local IQ3_S file. [Same Model, Different Harness, §§2–4](https://arxiv.org/html/2608.26218)

Why avoid trimming on every turn? In a [2025 comparison](https://arxiv.org/html/2508.21433), hiding old tool output competed with model-written summaries at a lower cost than keeping raw history. In a [2026 cache experiment](https://arxiv.org/html/2610.34763), continually keeping only the last five observations cut total prompt volume by 33% but increased uncached input from about 10,000 to 70,800 tokens per attempt on 100 issues. Rewriting the beginning of a prompt can force the server to process everything after that change again. A [20,000-run study](https://arxiv.org/abs/2611.22238) also found that extra context could reduce searches while increasing the modeled bill. Pricing, hardware and the agent's subsequent actions all matter.

**Try locally.** Keep the prompt prefix stable and append new results. Leave space for the next answer. When a turn would exceed the window, shorten old logs first, preserve the current edit and failing assertion, and let the agent retrieve omitted text. Compare the number of tasks finished, actual uncached tokens and elapsed time. Treat missing cache counters as unknown.

### 2. Verify what the person asked for

Imagine asking for a spacebar shortcut on a focus timer. A useful acceptance check is to press Space on the page, observe the countdown, press it again, and verify that the clock stops. Then focus a settings control and confirm that Space activates only that control. A syntax check cannot establish either behavior. [WebUIProof](https://arxiv.org/abs/2610.02617) found many such interaction failures on successfully rendered pages across eight commercial models.

Evidence favors giving a repair attempt specific information. In [BOBA, §5](https://arxiv.org/html/2611.02207), ten agents worked through chains of 20 requests. An external failure signal and a repair opportunity raised average chain completion from 51% to 59%, but the regression rate also rose by 3–9 percentage points. For the two models examined in the repeated-repair comparison, naming the failed test once delivered roughly the benefit of three generic rejections. Hidden benchmark tests supplied the signal. Real projects need their own checks.

**Try locally.** Freeze an existing test or user acceptance rule before editing. On failure, include the failing action, expected result, observed result and location. Permit one targeted repair, then repeat both the check and a neighboring regression check. If the same error recurs on unchanged code, ask for missing information or change strategy. Show which behavior remains unchecked.

### 3. Pay for extra model calls only when their job is clear

| Possible extra work | Evidence and limits | Recommendation for one GPU |
|---|---|---|
| Planning team | On ProgramBench, teams cost 3–7 times as much as solo runs. Delegating planning alone matched broader delegation at roughly half its cost. On Commit0, implementation benefited more. [Scaling Inference-Time Compute with Teams of Coding Agents](https://arxiv.org/html/2610.17471) | Try a brief planning pass for a new app spanning several files. Skip it for a precise correction. |
| Require new tests | Across four models, prompts encouraging or discouraging new test files moved resolved totals by 0–13 out of 500. The differences were statistically inconclusive and meaningful losses remain possible. [Rethinking Agent-Generated Tests](https://arxiv.org/html/2602.07900) | Reuse existing checks. Add an assertion where an important behavior lacks coverage. |
| Independent review | A separate critic with a fresh context and live execution access improved mean accuracy by 3.9–6.6 percentage points on a selected SWE-bench subset. The critic was a hosted Qwen3.7-Plus. [Rethinking Verification](https://arxiv.org/html/2610.34577) | Try it on ambiguous or expensive changes. Ask for a reproducible counterexample before revising. The gain for the same local model acting twice is unknown. |
| Several candidate patches | [CodeMonkeys](https://arxiv.org/abs/2501.14723) combined test voting and a selection run. [S*](https://arxiv.org/abs/2502.14382) used inputs that distinguished competing solutions. Both spent extra inference on selection. | Generate a second candidate only when a test can distinguish alternatives. Score the patch actually delivered. |
| Permanent lessons and skill libraries | A [retry study](https://arxiv.org/abs/2610.41433) found no clear benefit from a model-written lesson over the failed transcript. A [December study](https://arxiv.org/html/2612.26833) found significant gains in 9 of 54 skill-library settings. | Keep project-specific commands, file locations and reproducible failures. Compare them with plain search before adding a memory service. |

## Where a small tool set helps

**Find the right file.** Start with names the user supplied, exact error messages and nearby definitions or callers. A [91-repository study](https://arxiv.org/html/2611.20455) found that adding predicted identifiers to tuned lexical search closed the gap with dense retrieval in its Python pools. [Agent Retrieval Bench](https://arxiv.org/abs/2607.24882) found different winners for first relevant result, top-20 coverage and usefulness within 8,000 tokens. Measure which files reach the editor and which changes pass. Search ranking alone cannot predict that.

**Keep the edit precise.** On 300 SWE-rebench issues, a selector showing intact files beat the strongest tested compressor by 6.3 percentage points with both frontier models. The selector mattered too. [Skip the Compressor](https://arxiv.org/html/2610.21073) supports preserving exact source lines. It does not settle the best output format. A [single-round format comparison](https://arxiv.org/html/2607.21674) found model-specific differences and successes on just one of four projects. Test a unique text replacement against a complete rewrite on the local model. Reject ambiguous matches and recheck the file before applying a change. [SWE-Touch](https://arxiv.org/abs/2608.02499) found a 7.7-point average drop when users introduced conflicting edits.

**Make missing decisions visible.** A concise user request can conceal multiple valid outcomes. [Ambig-SWE](https://arxiv.org/abs/2502.13069) found agents struggled to detect this. A [paired test intervention](https://arxiv.org/html/2607.26244) found Qwen3.8-27B followed both alternative rules in about 66% of paired cases when examples communicated the rule, versus every case when the rule was explicit. Ask a single question when answers lead to incompatible behavior, such as whether a refresh should resume or reset the timer. Otherwise state a reversible assumption and show the result.

## Three experiments worth running next

These are proposed comparisons. The thresholds are starting choices for Vela.

1. **Detect repeated work.** Compare a fixed turn limit with a warning after the same tool request returns the same result twice without a file change. Track repeated calls, premature stops and verified completions.
2. **Preserve previous behavior.** Carry one previously passed user-visible interaction into each follow-up request. Compare against checking only the latest request on five-step edits. Count how often the last version still satisfies all five requests.
3. **Choose the cheapest useful retry.** Compare one retry with a generic failure message, one with the exact failing assertion, and a fresh alternate solution. Measure additional verified fixes per GPU-minute and regressions. Use independent held-out checks for scoring.

For a first screen, use 30 tasks split evenly across focused repairs, multi-file features and UI changes. Run each condition three times in mixed order with matched seeds, fixed model file, template, sampler, runtime and time limit. Include an unchanged baseline rerun because [harness effects can be comparable to normal rerun variation](https://arxiv.org/html/2610.04433). Log protocol failures separately from wrong edits and test failures. [Local tool-use experiments](https://arxiv.org/abs/2609.26693) show serving differences can change whether tool calls even reach execution.

Report **verified tasks per total elapsed hour**, median and 95th-percentile wait, first-pass successes, successful repairs, regressions and timeouts. Include failed-run time, separate cold starts from warm runs, and inspect paired wins and losses by task. A small screen can reject a bad idea. Confirm small gains on fresh tasks before changing the default.
