# Vela 0.5.6

*21 December 2026 · Windows x64*

## Find the helper behind a screen

Attach a JavaScript or TypeScript file or type its project path. For example, ask “Why is the total in shop/views/receipt.ts too high? Fix the calculation in the shared helper.”

With a local model, Ask, Auto and Deep can follow two relative imports before the first answer. Vela uses up to eight file reads for the initial request, including the files you picked. The tool history shows the files it read. A changed helper still appears in the review draft. A partial excerpt does not authorize a full rewrite.

The selector is most useful when the project index is still building. A project may have hundreds of files called index.ts. Guessing from names can fill the model window with unrelated code.

### What gets followed

- On projects with more than eight candidate files, Vela starts with a named file or attachment. A question about a bug or dependency can also start from the first project index match.
- When a caller uses one named function from a module that exports many, Vela uses [esbuild](https://esbuild.github.io/plugins/) to identify which imports contribute to the selected export. It works on copies of up to two source strings in memory. It never runs project code, configuration or package scripts to choose a file.
- Vela stops when it cannot identify a single supported target. Runtime effects and multiple live dependencies can still matter. The selected files help the model inspect the code. They may cover only part of the dependency graph. Pin a specific helper for ambiguous cases.
- Each parsed file has a 64 KiB limit. Up to four candidates can be analyzed and up to two links followed. The selector skips dynamic imports, package and custom path aliases, Fast mode and remote API models. File size, path and credential restrictions still apply.

Research on [repository views](https://arxiv.org/abs/2611.07286) and [program repair with graph information](https://arxiv.org/abs/2605.03117) motivated testing which context reaches the model. The numbers below come from Vela experiments.

## Measured on this PC

Twelve small maintenance tasks shared a synthetic 3,060-file project. Each prompt named or pinned a screen. The correct helper was two imports away, outside the 2,000-file catalog. Each task had six unseen input checks. Editing any other file failed the task. Two runs per version used Qwen3.8 27B UD Q3_K_XL at 40,960 tokens on an RTX 5070 Ti. Web was off. The paired runs used the same seed within each row. Agent order was reversed for the indexed comparison.

| Project state | Version | Correct changes | Total agent time | Model calls | Input tokens across calls |
| --- | --- | ---: | ---: | ---: | ---: |
| No index matches, seed 462 | 0.5.5 | 0/12 | 19.954 s | 24 | 24,599 |
| No index matches, seed 462 | 0.5.6 | 12/12 | 13.302 s | 13 | 11,944 |
| Ready index, seed 384 | 0.5.5 | 9/12 | 12.195 s | 13 | 13,000 |
| Ready index, seed 384 | 0.5.6 | 10/12 | 10.801 s | 13 | 12,829 |

Time includes retrieval, agent tool use and model calls, with a warm model and file catalog. Initial model load, index construction and independent grading were outside the timer. The no-index condition used an empty lookup even if an index might have finished during a real request. Different seeds mean you should compare versions **within** a project state. The two remaining errors were an unproductive tool request and incorrect reasoning about rounding.

The tasks were written to expose a retrieval failure and share the same project structure. They do not measure performance on arbitrary applications or establish an accuracy lead over another product. The function tracing extension for files with multiple exports was added after the live runs. The final replay matches all 26 linked-context model inputs and resulting edits exactly.

[Task definitions and checks](../bench/linked-project.mjs) · [Local attempts](inference-056.json) · [Regression replay](../test/release-056.test.mjs)

Run `node bench/context-links.mjs` to test 90 first-request selections without a model. In this simulated catalog the selector found the intended leaf in 45/45 unique cases and selected none of the competing leaves in 45/45 ambiguous or unsupported cases. This measures file selection only.

## Independent function checks

Each supported function check gets a fresh [QuickJS WebAssembly module](https://github.com/justjake/quickjs-emscripten). A cleanup failure occurred in a separate test harness that reused a module. A [fault injection test](../test/guest-isolation.test.mjs) verifies that an error in one Vela check leaves the next check usable. Creating a fresh module added about 1.6 ms per check in a local microbenchmark. We have no evidence of a desktop crash from this issue.

The inference executable is unchanged. The earlier [CUDA incident and its limitations](release-053.md) still apply.

