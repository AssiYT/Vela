# Nine fresh tasks after packaging Vela 0.3

**No regression detected between the two FLYX builds on these tasks.** Each passed five out of nine. All ten model responses, including the repair attempt, had identical SHA-256 hashes. Four failures were identical too. An output can arrive quickly and still be incorrect.

Nine agents independently wrote one task each after the desktop executable was packaged. Each project has one or two local JavaScript modules, a natural-language request and hidden behavioral tests. All reference solutions passed, and all unchanged starters failed. Only the prompt and starter files were made available to the model. The same 27B checkpoint was used with 40,960-token capacity, temperature 0.2, top-p 0.95 and top-k 40. We used one new seed, 1469, and verified the first prompt hash of every task across engines. No prompts, weights, tests or sampling settings were tuned in response to these trials.

| Configuration | Passed | Decode tok/s | Warm median task |
| --- | ---: | ---: | ---: |
| [FLYX 0.3](fresh-flyx.json) | 5/9 | 233.8 | 4.40 s |
| [FLYX 0.2](fresh-prior.json) | 5/9 | 193.5 | 5.33 s |
| [Tuned CUDA](fresh-tuned.json) | 4/9 | 145.9 | 5.62 s |

The responsive gallery passed on both FLYX versions and failed on Tuned CUDA. Both engines failed four tasks. The larger original set favored Tuned by two tasks. Taken together, FLYX passed 24 of 34 tasks and Tuned passed 25. This narrow difference across two small sets is weak evidence for predicting the better engine on a new project. Across both sets, all 37 model response hashes matched between FLYX 0.2 and 0.3. The first 25 tasks used seed 271. These nine used seed 1469.

FLYX 0.3 took 44.228 seconds for 10,342 decode steps over 10 calls. The engine accepted 8,651 of 13,149 proposed tokens and emitted about 6.12 tokens per verification round. The five successful tasks alone averaged 224.0 tok/s. The observed speeds varied with the request. This small, separate set includes verbose and repetitive outputs, so use the [25-task comparison](release-03.md) as the primary measurement.

## What failed

For the tab strip, selecting **B** in **A B C D** and dragging **A** after **C** should give **B C A D**. The first hidden check caught **B C D A**. In a separate replay, dragging **D** before **B** left **D** selected instead of **B**. The model's summary said the selection logic was fixed. The other FLYX failures involved undo across a drag, preservation of subtitle line endings and spaces, and indenting a Markdown section containing a fenced example.

For a complex interaction, describe both the action and what must stay unchanged. A useful request here would be “Move D before B. B must still be selected. Check both the order and the selection after dropping.” Test the actual result before applying. Replay covers clicks and visible text. Drag operations need a manual check.

## Audit the result

Run the following offline commands from the source folder after installing dependencies.

```powershell
node bench/fresh.mjs
node bench/fresh-results.mjs --replay
node bench/evidence.mjs
```

The first command validates the starter and reference implementations. The second reconstructs Vela's requests from the fixtures, checks the recorded prompt and output hashes and grades the responses again in QuickJS. The last validates the earlier 25-task comparison, the desktop scorecard and the saved independent recount against the recorded control outputs. Raw generated edits in these reports are untrusted test data.

To run the new tasks on compatible local models, follow the [engine setup](../engine-lab/README.md) and run `node bench/edits.mjs my-fresh.json 5 1469 fresh 40960 --flyx --record-output`. Omit `--flyx` for the Tuned configuration. The older control used the earlier FLYX executable with its fixed width of five and prompt lookup off.

