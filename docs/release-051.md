# Vela 0.5.1

## Catch a mistake while the draft is still open

[Try a specific interaction](studio.md#try-a-specific-interaction) runs on the current draft with no model or network call. Pick a button in Preview or type a short test. This one checks whether an edit survives a second action.

> Try: click "Kick" → click "Snap" → click "Flip" → click "Repeat" → see "Pattern: SKK"

A generated drum machine passed its one-click check but inserted spaces between hits. The longer check exposed the difference. Eight new synthetic pages were tested at two widths. All passed a basic first action. Seven passed the longer test. Neither result establishes complete coverage.

- Across 25 saved successful checks, running two fresh previews in parallel cut the median paired check from 655 ms to 327 ms on this PC. Serial and parallel ordering alternated. All 25 produced the same results. Total time fell from 15.975 to 8.119 seconds.
- On 80 existing synthetic drafts, the startup check found no uncaught errors. It detected all 80 deliberate startup failures on copies. A successful startup reveals little about later interactions. A missing linked script or stylesheet prevents a verified result.
- Desktop checks cover an obscured control, an invisible checkbox with a visible linked label, an uncaught promise rejection and a button broken only on desktop. Saved checks require the current files and revision. Vela reports an incomplete check when it cannot verify the result.

The [check records](checks-051.json) contain synthetic data only. Recalculate the counts with `node --test test/release-051.test.mjs`.

## Keep the right subject after a search

A short follow-up now stays next to its preceding exchange after long tool output is compacted. In a controlled stress test, a scripted search inserted unrelated timer text. The local model then answered questions about gravity, rainbows, sourdough and sound. At two prompt budgets of 12,288 and 24,576 tokens, subject matches went from 0/8 to 8/8. The engine retained its 40,960-token window throughout. This check looks for the expected subject and excludes timer terms. Read the actual answers in the [records](checks-051.json).

In the normal 14-turn physics conversation the first reply contained 100 words. “Why?” and “why not” stayed on physics. No tools were used. One later Polish answer still confused translation symmetry and rotation symmetry. Staying on topic does not guarantee factual accuracy.

Project search preserves selected files, uses recent staged changes and connects visible labels to likely source locations. In a 2,003-file test with 2,000 listed files, the model edited exactly the intended definition and caller and passed six examples. The original files remained untouched. [Project memory](project-memory.md) explains the retrieval limits.

## Local engine measurements

One RTX 5070 Ti, Qwen3.8 27B UD-Q3_K_XL, FLYX, FP8 cache, 40,960 tokens, adaptive multi-token prediction. Both versions used the same weights and 42 synthetic coding tasks with seeds 42 and 733. Failed attempts and retries are included.

| Metric | [0.5.0](desktop-05.json) | [0.5.1](desktop-051.json) |
| --- | ---: | ---: |
| Completed task checks | 62/84 | 62/84 |
| Model responses | 91 | 91 |
| Decode tokens per second | 206.56 | 206.29 |
| Tokens per second including warm prompt processing and checks | 178.66 | 173.86 |
| Tokens per second including the two cold starts | 166.12 | 161.88 |

All 91 response hashes matched. The new build decoded 50,751 post-first tokens in 246.02 seconds. It used 9,178 verification rounds and accepted 41,573 predicted tokens. The short-prompt suite took 292.44 seconds warm, 314.06 including loads and warm-up. Warm throughput fell about 2.7%. The longest input contained only 1,417 tokens, too short to trigger the extra checkpoint. These are measurements of the engine on this task mix. Additional interface changes were validated separately.

[Longer repeated edits](../bench/staged-next/README.md) include a new checkpoint opportunity after switching projects. The engine only stores a checkpoint when it has evidence of a substantial match. Reuse requires matching tokens. All 124 completed paired turns produced identical outputs and grades, across 41 distinct serialized prompts. Only eight pairs reused more tokens, on three distinct prompts. Overall agent time fell 5.74% on one fixture and 8.43% on another. With startup included the reductions were 2.98% and 1.82%. Short timings also varied on unchanged turns.

**Known issue.** A separate attempt stopped on a CUDA illegal memory access in the 0.5.0 control. Its cause is unresolved. The failed attempt has no timing score. The desktop now retires a worker reporting a fatal CUDA error so a future request can start cleanly. The interrupted request is never silently replayed. Recovery was tested with simulated failures. The underlying fault may recur.

## Verify the build

Use the [development setup](../README.md#development-and-evidence). These commands need no model. The last runs isolated Electron diagnostics on Windows.

```powershell
npm test
node bench/staged-next/run.mjs --verify
node bench/staged-next/run.mjs --smoke
node scripts/verify-windows.mjs "./node_modules/electron/dist/electron.exe" --dev --renderer
```

