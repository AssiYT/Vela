# Hybrid 24K on one RTX 5070 Ti

A Ryzen 7 9800X3D and RTX 5070 Ti (16 GB) generated four JavaScript functions in **6.03 seconds** with Hybrid and **10.44 seconds** with a conventional 51-layer split. Both used seven-token drafts. All four outputs matched byte for byte and passed 16 checks. One of the four separate fixed-length outputs differed.

| Configuration | Max draft | Seconds for 384 tokens | Output tokens/s | Seconds for four functions |
|---|---:|---:|---:|---:|
| 51 layers | 7 | 19.062 | 20.14 | 10.44 |
| Hybrid | 7 | 11.875 | 32.34 | 6.03 |
| Hybrid repeat | 7 | 11.766 | 32.64 | 5.95 |
| 51 layers | 5 | 35.235 | 10.90 | 17.16 |
| Hybrid | 5 | 15.421 | 24.90 | 8.20 |
| Hybrid | 3 | 13.843 | 27.74 | 8.47 |

The trailer uses the first seven-token pair. Giving the control the same draft length matters. It also improved substantially when moving from five to seven. The five-token configuration was the previous lab setting.

## Replay offline

From the repository root with Node 24+ and the project dependencies installed, run `node bench/hybrid/replay.mjs`. No GPU, model or network is needed.

The script recomputes both metrics from [recorded requests](results.json), checks output hashes and exact string equality, then runs the four approved functions from each configuration in isolated QuickJS runtimes. The checks cover ties and object identity, Unicode truncation, numeric ordering, unusual account names, empty inputs and mutation. Replay cannot independently validate clock readings or reproduce model generation.

## Measurement

- All runs used Qwen3.8-27B-UD-Q3_K_XL.gguf, llama.cpp b12986, driver 621.47, a single 24,576-token slot, Q8 KV, Flash Attention, MTP drafts as listed above, batch 256 and microbatch 128. The prompts were short. 24K describes capacity.
- Control used `-ngl 51`. Hybrid used `-ngl 66` and moved the gate, up and down feed-forward weights of 17 blocks to the CPU. The block numbers, prompt text and chat template are in the JSON.
- Each run started with an excluded 12-token warm-up. Eight sequential, non-streaming local completion requests used temperature 0, seed 271, reasoning off and prompt caching disabled. Wall time includes prompt processing and response transfer. It excludes server startup and grading.
- Cases 0–3 ignored end-of-sequence and stopped at 96 tokens each. Divide 384 by their combined wall time. These outputs may be incomplete and were ungraded. Cases 4–7 allowed natural stopping up to 180 tokens each. Sum their wall times before rounding. The GPU weight buffers measured about 9,721 MiB for the control and 9,655 MiB for Hybrid. CPU speed and memory bandwidth matter.

## Agent failures and limits

A separate warm Auto run used temperature 0.2 and seed 271 on the first three [project tasks](../projects.mjs). Seven-token Hybrid passed Shop checkout and Saved links. Focus timer failed to stop at zero. Five-token Hybrid missed a minute boundary. The five-token control failed the timer and its memory guard stopped checkout. No seven-token control project run was made. The replay checks recorded summaries only for these projects.

These are short, previously used prompts on one PC. Only seven-token Hybrid had a repeat. These measurements cannot establish general coding accuracy, long-context performance or a lead over other platforms.
