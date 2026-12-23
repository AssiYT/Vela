# Vela 0.5 verification

The Windows app uses the same local Qwen3.8 27B UD-Q3_K_XL weights. Unless stated otherwise, inference measurements use one desktop RTX 5070 Ti, FLYX, the 40,960-token FP8 cache and adaptive multi-token prediction. A short warm-up loads the model. Time to the first token includes prompt work. Decode rate divides the sum of generated tokens after each first token by the sum of decode seconds.

## A faster end to a reply

A device trace over six interface edits and one warm-up found an empty round queued after all seven completions. The new CUDA path lets that round publish its completion without another model evaluation. It also avoids drafting further tokens past a proposed stop. The full model still verifies that position and can choose a different token.

| Alternating runs in control, trial, trial, control order | Replies per side | Time before | Time after | Median saving per reply | Equal output hashes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Short text, tool JSON and short code | 48 | 6.133 s | 5.071 s | 25.5 ms | 48 |
| Six small interface edits, twice | 12 | 30.509 s | 30.015 s | 43.5 ms | 12 |
| 42 coding tasks, two seeds including retries | 91 | 280.417 s | 278.061 s | 20 ms | 91 |

These are summed inference call times on a warm model. Short replies averaged five tokens. Their total first-token time was almost unchanged at 2.606 s and 2.607 s. The interface edits averaged 196.85 and 200.73 decode tokens per second. For the 42-task suite we used one build with the optimization switched off and on, reversing the order for the second seed. Decode throughput rose from 205.15 to 207.14. Elapsed time dropped by 0.84%. Other local processes, including packaging during one trial, may have affected timings. Treat small differences cautiously. The output comparison checks the same sampled prompts, seed, completion type, token count and byte hashes. A finite comparison cannot establish equivalent behavior on every prompt. The source patch, build instructions and runtime switches are in [the engine lab](../engine-lab/README.md).

### What to expect in a coding session

Across 42 programming tasks repeated with seeds 42 and 733, the new engine passed 62 of 84 attempts, including three that needed a retry. The older build passed exactly the same cases. Outputs matched byte for byte on 67 attempts. The difference in hashes between builds also appeared with the new optimization disabled. The same-build experiment in the table isolates that switch. Equal pass counts on this suite cannot rule out quality changes on other requests.

The pooled decode rate was **205.83 tokens/s**. From the 10th to 90th percentile, individual task rates ran from 172.19 to 234.04, with a median of 200.15. Including prompt processing, retries and checks brought warm throughput to 185.10 tokens/s, or 13.22 passing tasks per minute. Including warm-up brought it to 173.69 tokens/s. The broader comparison shows no clear overall speedup over the previous build. The gains above are specific to how much work remains when a reply ends. A chat answer, a large project and a generated page can differ substantially.

The [91-call record](throughput-05.json) explains how that rate is possible on this GPU. There were 9,328 target-model verification rounds in 252.57 seconds. Those rounds contributed one token each and accepted 42,659 draft tokens. That is 36.93 rounds/s × 5.57 tokens/round. We counted 51,987 post-first output tokens. The draft model proposed 69,446 tokens in total, so treating every proposal as output would overstate speed. The offline checks verify these totals from the per-call records. They cannot establish accuracy against a higher-precision model.

### Release engine retest

The [release engine records](desktop-05.json) use the same tasks and the final FLYX executable. The pooled rate was **206.56 decode tokens/s** and **178.66 tokens/s** including warm prompt processing, retries and checks. This counts 9,173 verification rounds and 41,578 accepted proposals over 245.69 seconds of decoding. All 84 pass or fail decisions matched the prior 0.5 build, with 62 passes. Output bytes matched on 80 attempts. The longest input was 1,417 tokens, so none qualified for the new long-prompt optimization. These runs measure the engine. Some subsequent changes to app validation were checked separately with offline tests.

## Repeated edits in a large project

Vela can now keep a checkpoint near a file the user explicitly names in a long prompt. If the next edit changes that file and the initial tokens still match, the engine can resume before the changed text. It uses an existing prefill boundary. It reads no additional files and requires no change to the conversation. The approach draws on [sparse prefix caching for hybrid models](https://arxiv.org/abs/2605.05219).

We compared the same release binary with this feature disabled, enabled, enabled and disabled, in that order. Each run used the same deterministic 20-turn workload at seed 733. The paired checks required identical inputs, output hashes, token counts, stopping conditions, final edits and checks. All 40 paired turns matched. The table shows summed agent times with the model warm. It measures latency, separate from raw decode speed.

| Workload | Paired turns | Original | With file checkpoints | Time change |
| --- | ---: | ---: | ---: | ---: |
| Repeated file edits | 12 | 27.35 s | 17.28 s | −36.81% |
| All other turns | 28 | 60.00 s | 58.86 s | −1.89% |
| Whole session | 40 | 87.35 s | 76.14 s | −12.82% |

Across the 14 isolated requests within that session, time rose 0.66%. One isolated task lost a previous 160-token checkpoint and cost 128 ms more per attempt. The other six isolated tasks retained their prior checkpoint in both repetitions. The repeated file edits drove the gain. This small, repeated workload cannot predict savings in every repository. Set `VELA_FILE_CHECKPOINTS=0` before launch to revert to ordinary checkpoint selection while keeping the end-of-reply optimization. Both profiles use the same weights and verification.

## Prompt changes we declined

A short planning field before the edits looked encouraging on initial trials. On two sets of previously unseen JavaScript exercises it passed 31 out of 40 attempts, compared with 27 for the established strategy. Time fell from 146.63 s to 106.77 s. A wider test showed the risk.

| Same 42 tasks, different sampling seed | Established strategy | Short plan |
| --- | ---: | ---: |
| 42 | 28 | 30 |
| 733 | 34 | 23 |
| 1201 | 29 | 30 |
| All 126 attempts | **91** | **83** |
| Warm elapsed time | 419.02 s | 365.70 s |
| Decode tokens per second | 206.06 | 225.04 |

The first control is the [0.4 paired run](release-04.md). These trials predate the change to queued GPU work. Separate repeats used identical tasks and sampling settings. The 126 attempts reuse just 42 tasks. The faster prompt lost too many cases to become the default. Another experiment adding a second opinion to the original 42 drafts gained no passes. On a smaller set, selecting among three implementations using expected behavior reached 17 of 20 instead of 14. It cost about 2.6 times as much inference and needed hand-built input generators. That approach stays in the lab.

On twelve other JavaScript tasks, temperatures 0, 0.08 and 0.2 each passed eight. They took 35.71, 36.86 and 42.99 seconds. Temperature 0.35 had the highest measured decode rate at 256.47 tokens/s, but took 49.79 seconds, passed seven and generated a long repetitive failed attempt. No sampling change was made from that small trial.

## Blank web apps

The new guidance for plain web projects asks for exact control labels, a single source of state and updates at every transition. It leaves existing projects, libraries, explicitly named frameworks and Fast mode alone. We compared the first drafts on 20 local apps at seeds 42 and 733 with no automatic browser repair. A pass requires the entire scenario at both 390 and 1,040 pixels.

| Group | Previous guidance | New guidance |
| --- | ---: | ---: |
| 10 development tasks, seed 42 | 8 | 8 |
| Same tasks, seed 733 | 8 | 9 |
| 10 independent tasks, seed 42 | 4 | 8 |
| Same tasks, seed 733 | 3 | 5 |
| All 40 attempts | 23 | **30** |
| Average time per draft | 8.45 s | 10.81 s |
| Passing drafts per minute | 4.08 | 4.16 |

We used the second group to compare multiple candidates, so these results are exploratory. The new instructions produced more styling code. Requiring a short response dropped the second group's total to 10/20. We kept the longer version for Auto and Deep. In a separate offscreen layout check at 320 pixels on the second group at seed 42, one previous page had horizontal overflow and no new page did. This checks layout, not visual preference.

## Testing an app in Preview

Static checks first flag duplicate attributes and IDs on newly created plain HTML pages. Existing or templated documents receive advice. A label with a missing or unsuitable target also gets a warning, since JavaScript may add its control later. On 80 generated drafts, all 80 original pages passed without warnings. Injecting three separate defects per page produced 160 duplicate errors and 80 missing-target warnings. These are synthetic checks for three specific failure types.

A page can compile while the controls do the wrong thing. The check derives actions from the original request in a separate call that cannot see the generated files. Tests use public control names, synthetic input and the actual isolated preview. They can check text, availability, typing, choices and clicks. A mistake in a proposed check is possible. Vela retains a copy of the original staged page during any repair.

We tested 10 small pages with explicit labels. Each independent reference page passed both 390 px and 1,040 px tests, covering 780 actions and observations. Each page was generated three ways. Handwritten tests failed five of the 30 drafts although static checks had passed them. A sixth suspected error disappeared after both test systems learned to recognize the visible value of a read-only text area. The request-only check ran on 27 drafts at 390 px. It flagged those five, passed 22 and skipped three. It also passed the nine reference pages it could check. One checkbox scenario produced a contradictory prediction and was excluded for every version. These figures measure detection on development fixtures, with one plan per task reused across variants. They do not measure repairs or unrestricted user prompts.

### Live repairs in the desktop app

We ran the complete generation and testing loop on 20 requests at two seeds. The first model response matched the previous draft byte for byte in all 40 cases. Independent, handwritten tests at both widths passed **30 of 40 first drafts** and **34 of 40 final drafts**. Four improved and none of the previously passing pages failed. Both attempts on one task account for two of the gains. The [paired records](apps-05.json) contain hashes, elapsed milliseconds and the number of completed steps at each width.

Vela attempted to plan a test 38 times. It ran a check on 28 pages, had two inconclusive results and tried five repairs. Four repairs passed. All 25 successful checks also passed a fresh two-width replay of their own steps. The independent tests still found a defect in one of those 25 pages. A caption editor allowed an empty post with a tag. Its generated test had only added the tag to nonempty text. A passed check covers that particular sequence of actions.

Warm agent time rose from 432.32 to 510.78 seconds across the 40 requests, about two additional seconds per app. This includes the automatic check and repair, with the independent grading and optional replays timed separately. The two batches ran at different times with different builds, so this is an observed cost, not a precise isolation of the checker. The experiment predates the final uncaught-error guard. The packaged diagnostic separately tests startup errors, failed click handlers and a handled exception.

### Testing repairs

We replayed seven real failed drafts covering three distinct tasks and six more pages with one intentionally introduced JavaScript defect each. The same browser steps and independent checks at both widths verified five of the seven real repairs and all six seeded repairs. The two remaining issues involved the same grid puzzle. Vela kept the original draft in each case. We used the failures to refine the method, so the repair rate is a development result. It cannot predict how many issues Vela will fix in another project.

For a new plain page, the repair can use a focused script edit with related observations grouped between actions. A disabled-state problem can require several event handlers and a shared condition, so that case can replace the script. The focused call can edit only `app.js` and cannot browse. When a project has relevant history or notes, the usual repair conversation keeps them available. A saved successful check can be run again locally without another inference request.

The separate test design draws on [WebUIProof](https://arxiv.org/abs/2610.02617) and [research on bias when a model sees code before writing tests](https://arxiv.org/abs/2607.05139). The experiment comparing multiple implementations was informed by [DiffCodeGen](https://arxiv.org/abs/2605.20473). Our measurements use our own fixtures and do not reproduce the papers’ full experiments.

## Conversation, project memory and safe edits

- A live 14-turn chat began in the timer project with “explain physics in 100 words”, followed by “why?” and “why not”. It made no tool calls, left the draft intact and produced 100 and 50 words where requested. The later explanation mixed up spatial translations and rotations. Topic continuity does not guarantee scientific accuracy. Exact-length requests can miss the count when trimming would remove a qualification or a key example.
- A separate live nine-turn conversation mixed a button edit, thanks, why, physics, a correction and two further edits. All routes, topic checks and the exact 100-word request passed. Undo and redo twice preserved the other pending file. An interrupted attempt during Windows idle sleep was excluded and rerun in full.
- In an offline 60-turn fixture with 24 pinned notes, all 12 old named rules appeared in their respective prompts after a restart and a thread switch, up from zero. The lookup prioritizes a matching code identifier without increasing the six-memory selection. This measures retrieval. The model can still disregard a rule.
- In a live large-project check with 2,001 distracting references, the model found the defining module and a caller across a restart. All six hidden behavior checks on the two staged files passed. The working directory stayed unchanged.
- A five-page synthetic web comparison with missing usage counts previously retained only the final page. Bounded receipts preserved excerpts from all five without another search. The test used a simulated network. Website availability, dynamic rendering and the model's interpretation remain separate concerns.
- Tests simulate interrupted writes, stale editor versions, switches during pending requests, cancelled generation and independent previews. If files change externally, always review the latest contents. There is no filesystem-wide transaction across an interrupted multi-file write.

## Research notes

- The [whole-file selection study](https://arxiv.org/abs/2610.21073) motivates measuring how often the model can see the exact text that needs editing. We retain complete files when they fit and mark partial reads. A selected passage can still omit a needed caller.
- [Token Reduction Is Not Cost Reduction](https://arxiv.org/abs/2607.12161) separates saved tokens from costs that include cache activity and retries. We track passing tasks per minute alongside raw decoding and measure the first token separately.
- [TokenEconomizer](https://arxiv.org/abs/2610.22732) examines repeated costs across tasks. We tested early stops on repetitive model output. Simple rules would have cut off valid edits, including two that passed their original tests, so we left them out.

These papers study other models and workloads. The numbers above come from Vela's local tests.

## Repeating checks

Use Node 24 or later and the development dependencies. The source package does not include model weights or inference executables.

- `node --test test/*.test.mjs` runs the offline tests.
- `node bench/portfolio.mjs docs/paired-04.json --replay` checks the historical records and grades the edits in QuickJS.
- `node --test test/endings.test.mjs` recalculates all three rows of the timing table from [recorded timings and hashes](endings-05.json). `node bench/endings.mjs control1.json control2.json trial1.json trial2.json` compares fresh matched inference logs.
- `node bench/apps-run.mjs drafts.json 42` generates the first five pages on a configured FLYX installation. `node bench/apps-grade.mjs drafts.json grades.json` exercises them at both widths in hidden Electron windows. Append `--more` to both commands for five additional pages or `--holdout` for the ten independent tasks. Run with `VELA_GUIDANCE=0` for the earlier instructions and unset the variable for the new default. Use fresh filenames.
- `node bench/mixed.mjs mixed.json --flyx`, `node bench/followups.mjs chat.json --flyx --long` and `node bench/large5.mjs big.json --flyx` perform the live checks on synthetic projects. Run one job at a time.
- `node bench/apps-desktop.mjs drafts.json 42` runs the same app generation with the hidden checker. Pass the same suite flags to the grader. `node --test test/apps-release.test.mjs` verifies the paired draft results offline.
- `node bench/staged/run.mjs --verify` recalculates the staged-edit timings. Use `--smoke` for offline scripted checks. See [the benchmark notes](../bench/staged/README.md) for a live engine comparison.
- `node scripts/verify-windows.mjs "../Vela Desktop/Vela.exe" --engines --renderer` uses a temporary Windows profile and scripted completions to verify the packaged UI. It catches a disabled control or broken interaction in a counter and checks that the proposed repair actually works. It does not load a model.
