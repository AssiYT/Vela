# Can we skip the masked part of the draft vocabulary?

**Decision for Vela 0.4** Keep the existing FLYX executable. The smaller CUDA launch is promising, but its repeat advantage was only 0.21%. Normal timing variation can be larger.

Vela 0.3 already limits an approximate screening step to 98,304 leading IDs and 512 terminal IDs. Its CUDA grid still writes negative infinity across the omitted range and reads those positions while selecting draft candidates. The [experimental patch](../engine-lab/experiments/compact-draft.patch) skips both operations, retaining the original token IDs, scanner lanes and tie order. The grid drops from 485 to 193 blocks. This changes neither the model file nor the target verification step.

## Measurements

We built one additional FLYX binary with switchable draft settings. Each row represents six multi-file tasks at seed 271 with the original 0.3 coding instructions. Each run generated 4,384 decode steps from seven calls. All prompt and output hashes matched the [0.3 reference](v3-flyx-create.json) in each of the eight trials. Every setting passed three of six tasks.

| Order | Prefix | Grid | Decode tok/s |
| --- | ---: | --- | ---: |
| Pilot 1 | 98,304 | Masked | 198.13 |
| Pilot 2 | 98,304 | Compact | 208.42 |
| Pilot 3 | 65,536 | Compact | 207.94 |
| Pilot 4 | 49,152 | Compact | 202.01 |
| Repeat 1 | 98,304 | Compact | 209.15 |
| Repeat 2 | 98,304 | Masked | 208.53 |
| Repeat 3 | 98,304 | Masked | 208.03 |
| Repeat 4 | 98,304 | Compact | 208.29 |

The pilot suggested about a 5% gain. Alternating the order with the same vocabulary and combining decoded steps over total decode time gave 208.72 tok/s with the compact launch versus 208.28 with the masked launch. Narrower vocabularies also reduce the chance of proposing some valid tokens, especially in less common languages. The six-task sample cannot rule out quality changes on other inputs.

## Reproduction

The [eight records](draft-experiment.json) contain the raw durations, acceptance counts and hashes. The experimental binary's SHA-256 was `2bc2e0a8b2a30f7b5b7b3c53c849cfcafb1cef3afd698df99ee6ce45f3f2114a`. Build from the same upstream revision as the bundled engine using the [FLYX instructions](../engine-lab/README.md), applying the incremental experimental patch after the standard Vela patch and before building.

For the lab runner, point `VELA_FLYX` to that experimental executable. Use `VELA_LOOKUP=1`, `VELA_ADAPT=1` and `VELA_FLYX_OPTS=draft_weights=nvfp4,mtp_window=0`. Set `VELA_GUIDANCE=0` to select the original coding instructions. Set `VELA_FLYX_VOCAB` to `98304` for the masked control or `compact:98304` for the same prefix without the masked slots. Run `node bench/edits.mjs my-run.json 5 271 create 40960` with a different output path each time. The ordinary packaged binary does not implement these experimental switches.

