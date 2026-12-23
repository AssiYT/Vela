# Grouped repair trial

This is a local, synthetic evaluation of **Auto** on 24 small JavaScript repairs. Run `node bench/grouped-repairs/replay.mjs` from the Vela source folder after installing the dependencies. It runs the archived programs in Vela’s separate QuickJS interpreter. It checks all reference and original programs before grading both builds. A GPU, model, network connection and project folder are unnecessary for replay.

## What was measured

Every task names one file and asks for its tests to pass. Six tasks use positional test tables, six use local literal constants, six store a call result before checking it and six call the export directly. Each test file presents 12 checks. Six more inputs per task are reserved for the grader. A solution must change only the requested file and pass all 18 checks. Each build had the same opportunity for a single feedback-driven correction within Auto.

Only the original source and the visible assertions went into the relevant files in the workspace. The independent grader ran after generation. The 4,722-file workspace included 4,650 unrelated widget files and 24 distractor test files. The targets and their test files were all beyond the first 2,000 listed paths. For **empty**, the search index was unavailable for the whole run. For **index**, it was ready before the first question.

The prompts, broken programs, reference programs and grading examples were fixed before testing either build on these tasks. The selection rule was developed on a different set of 24 UI functions. No reference answer, held-out example or task ID was used to route a repair. Two seeds (633 and 942) repeat the same tasks. Each condition contains 48 attempts at 24 distinct tasks. These results cover small, self-contained files with useful tests. They cannot establish a success rate for whole projects.

## What is reproducible

- `cases.json` contains the exact prompts, project tests, original files, solutions and grading calls.
- `trials.json` holds the output files, recorded grades, elapsed milliseconds, model call counts and token counts. The replay verifies the task and check digests and recalculates the grades. It sums the recorded timings and token counts. It does not rerun inference.
- The timer covered each agent turn after model warmup. It excluded initial model startup, workspace generation, index construction and grading. Timing varies with desktop load and memory placement.
- Both controllers used the same local `Qwen3.8-27B-UD-Q3_K_XL.gguf` file, the 40,960-token profile and the **0.5.12 FLYX binary** with SHA-256 `a0000fa25bcaa553c24c08276f0f9865ecc4bfd08bc01f5b56369c9b22bf19c7`. This isolates the controller changes. The [release notes](../../docs/release-0513.md) report separate engine measurements.

Archive checksums identify the test population. A passing result says nothing about behavior outside the 18 inputs.

