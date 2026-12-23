# Replay class and screen repairs

After installing Vela’s dependencies, run `node bench/project-repairs/replay.mjs` from the source folder. The script runs entirely offline. It needs no model. The printed times come from the original agent runs.

- `classes.json` includes the broken code, reference, six project examples, six hidden examples and drafts for 23 independent tasks. Each task was attempted in two index conditions with seeds 481 and 923 for each version. The class grader replays the original test statements in a separate QuickJS interpreter. It only provides the test and equality functions used by these fixtures.
- `screens.json` includes 16 projects with named page exports, the reachable graph of modules, references, five prompt examples and seven hidden examples. The seed was 503. Each check invokes the original screen with the staged helper through Vela’s isolated local example runner. It checks all references and verifies that the unmodified screen fails in both partitions.
- `helpers.json` reuses the 16 screens with a fresh request that explicitly limits the change to the implementation. It compares 0.5.14 and 0.5.15. Seed 386 used an empty index and 917 a ready index for both versions. Compare the versions within each pair. The earlier screen wording used a negative example cue and targets a different behavior.
- A draft only qualifies if it edits exactly the intended implementation. Empty drafts, extra edits and unsupported output score zero. A repair must pass all 12 checks. The recorded input and output totals include all inference calls within the turn.
- The archive omits unrelated filler files, runtime logs and generated chat text. It can regrade the 312 recorded attempts. It cannot reproduce retrieval, GPU timing or model generation. These synthetic fixtures test specific limitations and do not estimate success on a random project.

The separate `transfer.json` ledger records 50 [HumanEvalPack](https://huggingface.co/datasets/bigcode/humanevalpack) IDs, scope, case counts, prompt and draft digests, and per-attempt scores and timing. The script checks the pairing and recomputes totals. External code and the generated edits for those public exercises are omitted, so those rows cannot be independently regraded from this archive. The ledger reports the stricter single-helper score. Rechecking the ten less restrictive tasks per seed with other edits to their own modules allowed gave the same pass counts.

See [0.5.14](../../docs/release-0514.md) and [0.5.15](../../docs/release-0515.md) for scope and measured outcomes.
