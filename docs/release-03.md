# Vela 0.3 on one RTX 5070 Ti

FLYX delivered **210.5 decode tokens per second** across 25 coding tasks. It passed **19 of 25**. Tuned CUDA passed **21** at 152.6 decode tok/s. For complex edits I would use Tuned CUDA and review the result. For fast iteration on this GPU, FLYX is the new default for the tested 27B checkpoint at 40K. Any explicit engine selection takes priority.

| Workload | FLYX passed | FLYX tok/s | Tuned CUDA passed | Tuned tok/s |
| --- | ---: | ---: | ---: | ---: |
| Project edits | 12/13 | 212.9 | 13/13 | 151.4 |
| Interface edits | 4/6 | 207.5 | 4/6 | 143.3 |
| New code | 3/6 | 208.6 | 4/6 | 159.5 |

The first Tuned run had an [unexplained 169-second delay](v3-initial-tuned-small.json) processing the input of Theme migration. Across the three suites that run averaged 150.9 decode tok/s and had a 3.71 s median task time. We repeated the complete 13-task project suite. The same task’s first token arrived at 500 ms. All 14 response hashes, prompt hashes and all 13 task outcomes matched. The table and desktop scorecard use the repeat with both other suites unchanged. The new Tuned median task time was 3.66 s. The stall did not recur in the repeat and its cause remains unknown.

**After packaging**, we also ran [nine new tasks](fresh.md) from the agents with a different seed. Both FLYX versions passed 5/9 and Tuned CUDA passed 4/9. Across both sets, the two FLYX versions matched on all 37 model responses. Tuned passed one more task across the 34 in total.

## What changed

The same local `Qwen3.8-27B-UD-Q3_K_XL.gguf` file was used throughout. The checkpoint uses Q3_K quantization and occupies 13,146,393,504 bytes. No weights in that file were modified. The new engine uses adaptive multi-token prediction, prompt lookup, an NVFP4 option for eligible draft weights and full-window draft attention. A small CUDA change narrows one draft calculation to the first 98,304 and last 512 token IDs. Verification still uses the full target vocabulary. A draft can be rejected. Languages with many tokens outside that shortlist may see less acceleration.

On the six new-code tasks, moving from a fixed draft width of 7 to 9 reduced the pilot rate from 183.4 to 165.0 tok/s. Using full-window attention at 7 gave 185.9. Adding draft weight optimization and prompt lookup together gave 190.0. Adaptive width gave 198.0. Adding the draft shortlist gave 208.9 in the lab and 208.6 with Vela’s launcher. These were single runs. Several settings changed together, so the timings cannot isolate every contribution. See [the build and launch settings](../engine-lab/README.md).

## How 210 tokens per second is possible

[NVIDIA specifies 896 GB/s of memory bandwidth](https://blogs.nvidia.com/blog/studio-ai-geforce-rtx-5070-ti-gpu-dlss/) for the 16 GB RTX 5070 Ti. Reading a 13.15 GB file's worth of weights on every output step would give a rough scale of 68 steps per second before overhead. The file size is only a proxy for memory traffic. We measured the same FLYX binary with multi-token prediction disabled as a direct control.

[Speculative decoding](https://proceedings.mlr.press/v202/leviathan23a.html) lets the large model check multiple proposed tokens in one pass. On this coding mix the engine accepted 10,891 of 18,061 proposals. Accepted predictions accounted for about 81% of 13,376 decoded steps, roughly five output tokens per verification round. Only actual completion tokens count toward throughput. A rejected proposal adds work and contributes no output.

- **Engine** The 27 calls, including both repairs, produced 13,403 output tokens. Subtract the first token of each call, which comes from prefill. Dividing 13,376 by 63.557 seconds of generation gives 210.46 tok/s.
- **Client** The independent client clock measured 63.863 seconds from the first text in each response through stream completion and timing retrieval. That gives 209.45 tok/s using the same numerator.
- **Whole tasks** The 25 warm tasks took 84.079 seconds, including input and tools, a median of 3.08 seconds per task. The rate across this whole interval was 159.4 generated tok/s. This includes JSON, repairs and output from failed tasks. It excludes the separate grader and the 10–15 seconds of model startup at the beginning of each suite.
- **General conversation** Six [separate prose prompts](v3-prose.json) averaged 115.0 decode tok/s. “Explain physics in 100 words” ran at 92 tok/s, showed its first text at 508 ms and finished in 2.16 s warm. The word-count editor can omit sentences from a longer draft. Generated token counts include that work. In a separate [test in the starter timer thread](v3-followups.json) the physics answer, “why?” and “why not” stayed on topic with no project tools and an unchanged draft.

## Quality and limits

**Turning speculation off** reduced the rate to 56.3 tok/s with the same model, 40K window, FP8 cache and sampling parameters. It took 237.569 seconds to decode the same number of steps. All 27 response hashes and all 25 pass or fail outcomes matched the fast run. Only four interface tasks reused a prompt prefix in either run. The two configurations produced the same six failures. These results isolate the speedup within FLYX. They do not prove every possible prompt will produce the same result.

The [speculation comparison](v3-speculation.json) covers all 25 tasks. The control reports contain the generated text for [project edits](v3-plain-small.json), [interface edits](v3-plain-fair.json) and [new code](v3-plain-create.json). All outputs are synthetic test material. An [independent token recount](v3-recount.json) used llama.cpp b12986 in vocabulary-only mode with the same GGUF, no added special tokens, and the raw UTF-8 strings. Each response had one fewer token than FLYX reported, consistent with a terminal token that is absent from visible output. The 27 strings totaled 13,376 tokens. The recount and throughput formula deduct one token per call for different reasons. The latter deducts the first token because it arrived during prefill.

Both FLYX versions produced identical response hashes on all 27 model calls, including the two repair attempts. Vela 0.2 used 77.098 s to decode those same 13,376 steps at 173.5 tok/s. That makes the upgrade a 21.3% increase in throughput for this workload. The older reports did not record prompt hashes. See the [earlier measurements](release-speed.md).

Tuned CUDA and FLYX passed 18 tasks in common. FLYX alone passed Help disclosure. Tuned alone passed Studio bookings, Ticket picker and Warehouse pick lists. Different engines, cache formats and floating-point execution can produce different answers from one checkpoint. A 25-task run cannot establish a general quality guarantee. These examples informed development. They are small engineering checks, with 593–917 input tokens per call, far below the selected 40,960-token capacity. Web tools and examples were off. The task grader checked hidden behavior using isolated fixtures.

Every 0.3 coding profile used the same 25 first prompts, verified by hashes, seed 271, temperature 0.2, top-p 0.95 and top-k 40. Tuned uses a Q8 cache. FLYX uses FP8. Four interface tasks reused 448 prefix tokens each under FLYX. The llama.cpp adapter requested no prompt cache for each task’s first call. Wall times reflect these settings. Prefix reuse receives no credit as generated tokens.

The [desktop comparison](v3-compare.json) includes raw timing summaries and matched prompt hashes. Source measurements are [FLYX project edits](v3-flyx-small.json), [interface edits](v3-flyx-fair.json), [new code](v3-flyx-create.json), [Tuned project edits](v3-tuned-small.json), [interface edits](v3-tuned-fair.json) and [new code](v3-tuned-create.json).

## Reproduce

From the source folder with Node dependencies installed, follow [engine-lab](../engine-lab/README.md) to set the three local executable paths. Use an idle GPU. These commands create new reports in the current directory. The positional 5 selects the standard profile for the 27B model. FLYX logs its actual adaptive depth.

```powershell
foreach ($suite in 'small','fair','create') {
  node bench/edits.mjs "my-tuned-$suite.json" 5 271 $suite 40960
  node bench/edits.mjs "my-flyx-$suite.json" 5 271 $suite 40960 --flyx
}
node bench/compare.mjs my-tuned-small.json my-tuned-fair.json my-tuned-create.json my-flyx-small.json my-flyx-fair.json my-flyx-create.json
node bench/conversation.mjs my-prose.json dense 5 40960 --flyx
node bench/followups.mjs my-followups.json --flyx
```

For the control, use a separate PowerShell session with the same executable paths, set `$env:VELA_FLYX=$env:VELA_FLYX_BINARY` and run `node bench/edits.mjs my-plain-create.json 0 271 create 40960 --record-output`. Repeat for small and fair. This lab adapter sets `--no-spec`. These synthetic examples can be saved with model output to verify independently. Run `node bench/scorecard.mjs` to validate the two desktop profiles in the included reports.

