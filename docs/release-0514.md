# Vela 0.5.14

## Repairing classes

Ask `Fix src/counter.js so its tests pass. Only change that file.` in Auto with the local Qwen 27B profile. Vela looks for one unambiguous nearby test file. If it finds no matching function examples, it can read short sequences for a named class. These can construct an instance, save local values, call methods and check a final property or result. [See the counter example](studio.md#check-a-class-across-several-steps).

Vela extracts data from the syntax tree. The test file never runs in this shortcut. An isolated QuickJS interpreter evaluates the candidate with a time and memory limit. Each sequence gets fresh input, including mutable constructor data. Vela checks each sequence in isolation, in order, and with the order reversed. It also checks the effect of running each sequence once, since duplicate calls can undo state changes.

The shortcut accepts up to 24 short sequences for one class, 12 statements per sequence, 2,600 bytes of formatted examples and 6,144 bytes of implementation. It needs a failure on the current draft. It skips unsupported assertions and sources. Coverage can therefore be partial. Expand **Examples** to see which lines were checked. Run the regular test suite before relying on the change.

## Following imports

For a local model, give Vela the file behind a feature and name the relevant export or ask it to trace imports. For example, try `Trace priceLabel in shop/ui/summary.ts and fix the rounding in its helper.` Vela can follow the usual two imports and up to three more through forwarding modules of at most 8,192 bytes each. It follows named re-exports, including renamed bindings. It uses at most eight initial files, leaves priority attachments in place and stops on ambiguous paths. Indexing and the model’s context limit are unchanged.

Following an import supplies context. It does not by itself prove the repair works through the caller. In the benchmark below a separate grader checks the original screen and its actual dependencies with the draft helper inserted.

## Local measurements

All runs used the installed RTX 5070 Ti, Qwen3.8 27B UD-Q3_K_XL, 40,960-token context and the same FLYX executable as 0.5.13. No weights changed. These are synthetic projects, built to test specific behaviors. A successful repair changes only the intended file and passes both the examples and the held-out cases. Timings cover agent turns after model startup. An empty index means the search service supplies no results. A ready index can return up to six paths.

| Workload | Index | Attempts | 0.5.13 | Candidate | Total time |
| --- | --- | ---: | ---: | ---: | ---: |
| Class methods | Empty | 46 | 19 | 43 | 44.1 → 39.0 s |
| Class methods | Ready | 46 | 42 | 43 | 70.4 → 38.9 s |
| Screen helpers | Empty | 16 | 0 | 12 | 25.5 → 44.6 s |
| Screen helpers | Ready | 16 | 1 | 13 | 29.4 → 42.4 s |

The class set used 23 tasks at two seeds in a 4,248-file fixture. A 24th task had a path rejected by the sensitive-file filter and was excluded in both versions. Six checks per task were in the project and six were held out. The candidate passed 269 of 276 held-out checks in each index condition. It missed the slides task twice and the label task once. The class runs preceded the last checks for contradictory fixtures, shared state and partial failure messages. Offline replay of supported drafts found no disagreement with the independent grader.

The screen set used 16 fresh tasks at one seed in a 4,481-file fixture with three to five import edges. Every original implementation failed at least one shown example and at least one held-out example. Each task had five shown examples and seven held out. The candidate supplied the target in the first prompt on all 16 tasks with either index. It passed 96 of 112 held-out checks with no index and 106 with a ready index. Jobs, rewards and inbox still failed with a ready index. The extra time came with more generated output. Results may differ on larger projects, other languages and different requests.

## Preparing a focused repair

Vela can delay listing the whole project when you name one implementation file and ask to fix its tests. For an exact four-line failure report it first checks whether the project has more than one file. It restores the normal listing if the shortcut does not apply or a tool needs it.

With a fresh workspace object on every turn in a 4,722-file fixture, 24 grouped repairs at two seeds took 96.897 seconds before and 64.611 seconds after the change. All 53 prompt and response hashes and 48 draft hashes matched. Both versions repaired 45 of 48 attempts. The pre-indexed project and the usual warm file list are different conditions. This experiment deliberately discarded the list between requests. A separate offline warm-list replay of 24 first prompts took 0.93 seconds before and 0.57 seconds after, excluding generation.

## Reproduce the checks

After installing the source dependencies, run `node bench/project-repairs/replay.mjs` to regrade the archived class and screen edits without a GPU. See the [replay notes](../bench/project-repairs/README.md) for what the archive covers. Use `node --test test/*.test.mjs` for the application tests.

This build keeps the [0.5.13 engine and its limitations](release-0513.md). The startup experiment is separate. The executable is unsigned, and the download does not contain model weights.
