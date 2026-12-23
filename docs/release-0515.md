# Vela 0.5.15

## Fix a helper through the screen that calls it

A request such as `Fix label in screens/line.js. Only edit the underlying helper.` can be followed by one to six explicit input and output examples. See the [time-label example](studio.md#fix-a-helper-using-screen-examples). Start a new Auto conversation with the local Qwen 27B profile. Existing drafts, project memory in the prompt, attachments and tool requests keep the normal workflow.

Vela reproduces the failure before narrowing the edit. A second run marks entry into the eligible functions inside an isolated QuickJS interpreter. Vela requires one consistent helper across the calls, with the original outputs intact. It declines to narrow the edit if loading the modules calls one of those functions. Two changes to the helper's return value then test whether the screen output actually depends on the result. This catches ignored return values, unrelated imports and routing through two eligible helpers. It is evidence for choosing context. The caller itself can still contain the bug. A probe that cannot run, a side effect during module loading or a failed check of the original source keeps the normal tools.

The check accepts a bounded graph of local JS and TS modules with at most eight files, 128 KiB of source and two eligible single-function JavaScript helpers. The model sees the relevant code and failing results, and is asked for one additional boundary example before writing the fix. That suggestion is never treated as a user-supplied test. Vela checks the actual draft through the original caller and can ask for one correction. A changed import invalidates the original evidence. The review stays with the user. For a strict write boundary, select the file and enable **Only edit pinned files**.

## Measured repairs

The comparisons below use the same local RTX 5070 Ti, Qwen3.8 27B UD-Q3_K_XL weights and 40,960-token context. Each pair uses a matched prompt, project, seed and index condition. The two versions use their respective native engines. Differences measure the whole workflow. Elapsed time sums the repair turns after warmup, excluding initial indexing and offline grading.

| Synthetic project | Index and seed | 0.5.14 | 0.5.15 | Time before | Time after |
|---|---|---:|---:|---:|---:|
| Screens, 4,481 files | Empty, 386 | 13/16 | 15/16 | 51.55 s | 31.59 s |
| Screens, 4,481 files | Ready, 917 | 11/16 | 15/16 | 39.54 s | 25.23 s |
| Grouped logic, 4,514 files | Empty, 507 | 15/24 | 17/24 | 71.50 s | 43.97 s |
| Grouped logic, 4,514 files | Ready, 398 | 15/24 | 16/24 | 63.99 s | 38.05 s |

Each screen task reveals five examples. A pass requires changing only the intended helper and satisfying all twelve checks through the original caller. Both seeds together improved from 24 to 30 successes across 32 attempts, with six gains and no losses. Held-out checks rose from 192 to 218 out of 224. Total model input fell from 66,133 to 32,271 tokens and output from 12,270 to 6,104.

The second project uses 24 earlier logic problems behind new screens. A pass requires all 18 checks, five shown and 13 unseen. Three original screens already pass the five shown examples. Across 48 attempts Vela gained seven passes and lost four. The `actions` task regressed on both seeds, `subtitle` on 398 and `suffix` on 507. The last six unseen checks per task rose from 222 to 255 out of 288. The prompts and small helper modules target this feature. These results cannot predict performance on arbitrary repositories.

## Transfer to public JavaScript problems

We used 50 previously selected [HumanEvalPack](https://huggingface.co/datasets/bigcode/humanevalpack) bugs with a new 3,467-file project, four calling conventions and five request styles. The underlying bugs had been used for earlier repair experiments. The screens and prompts were new. Neither screen nor helper appeared in the initial 2,000-file list. Each task had one to three visible examples and two to six withheld. All 295 reference checks passed, and all 50 originals failed a visible check.

| Index and seed | Passes before | Passes after | Time before | Time after |
|---|---:|---:|---:|---:|
| Empty, 269 | 25/50 | 42/50 | 158.92 s | 111.53 s |
| Ready, 438 | 29/50 | 47/50 | 162.46 s | 131.56 s |

These are 50 unique bugs attempted twice. Across the two runs 36 previous failures passed and one previous success regressed (`nextSmallest`, seed 269). All the net improvement came from the 40 requests per run that explicitly scoped the edit to an implementation, where the score rose from 40/80 to 75/80. The other ten requests per run asked to keep the API stable. Both versions scored 14/20 there, even when allowing changes to the caller and its modules. The main score requires every visible and withheld check through the screen and only the intended helper edited.

Eleven unmodified helpers already passed every unseen check. Looking only at the 39 that originally failed at least one unseen check, complete repairs rose from 47/78 to 72/78. Across all tasks, the strict score counted 207/378 unseen cases before and 346/378 after. See the [score ledger](../bench/project-repairs/transfer.json). This measures selected functions in constructed projects, with no external agents or hosted models in the comparison.

## Staying on topic

Short acknowledgements like “That makes sense” no longer switch from a general chat back to the last project request. The regression test starts with timer shortcuts, switches to physics, inserts an acknowledgement and checks that “why?” carries the physics exchange. A new task or web request still gets routed to its tools.

## Faster loading on the RTX 5070 Ti

The [sixth engine patch](../engine-lab/overlap-load.patch) overlaps work that used to happen in sequence. The CPU can prepare model data as the GPU receives access to later memory ranges. Transfers wait for the full destination, including padding. The patch also waits for the worker and both transfer streams during error cleanup. Paths that cannot establish this layout retain the original behavior. The weights, arithmetic, draft strategy and active context limit stay the same.

The startup comparison used the same build with `VELA_OVERLAP_LOAD=0` and `1`. The app enables it for the accelerated profile. To opt out, close Vela, set the variable to `0` and relaunch. The table shows milliseconds from starting a fresh model worker until the first request could start, including local readiness checks. It excludes program startup, model download and response generation.

| Profile | Previous order, ms | Overlapped, ms | Median reduction |
|---|---|---|---:|
| 1 GB reserve | 10038, 10468, 10081 | 7424, 7309, 7686 | 26.4% |
| Standard | 10111, 10220, 10202 | 7152, 7385, 7278 | 28.7% |

One initial launch with overlap took 14,732 ms. It is excluded from the twelve repeated launches, where the model files could already be cached by Windows. The reserve runs used off, on, on, off, on, off. Standard runs reversed that order. Each worker answered a warmup, a JavaScript clock task and a follow-up. All 36 responses had matching prompt and output digests and output token counts. Peak sampled whole-board memory stayed at or below 14,488 MiB with the reserve and 14,738 MiB on standard.

In two longer runs the new engine reproduced all 18 previous replies. It found all 36 requested values in 12 structured retrieval tests, including a prompt of 38,400 tokens. Those tests measure recall of explicit facts in structured prompts. Model context remains finite.

## Decoding and limits

A paired 112-problem subset of [MultiPL-E](https://huggingface.co/datasets/nuprl/MultiPL-E) used seeds 785 and 216 with the loader switch reversed between seeds. Both orders produced identical text for 225 model responses and identical drafts across 224 attempts. Both passed 159 tasks and 521 of 692 individual checks. Total turn time was 178.21 s before and 179.20 s after. Decoding was 193.47 and 192.14 tokens/s respectively. These rates use the sum of decoded tokens after the first token of each response divided by total server decode time. They exclude loading, prompt processing and tools. Startup improved. There was no measured decoding gain here.

The short pasted-error suite retained 95 of 100 correct repairs and 369 of 378 held-out checks. All 103 replies matched the earlier build. An earlier run averaged 297.32 tokens/s. This run used the standard profile and averaged 281.06. A matched standard-profile rerun with the same executable and reversed order by seed reached 296.83 with the old loader and 298.54 with overlap. It took 110.60 and 108.69 seconds respectively and produced identical drafts. This small difference reversed direction on MultiPL-E. The same 21 conversation turns averaged 122.93 tokens/s and preserved the earlier text. Short code repairs with repeated source and free-form answers have different draft acceptance rates.

## Reproduce the checks

After installing the source dependencies, run `node --test test/*.test.mjs` for the application tests. Run `node bench/project-repairs/replay.mjs` to regrade the 64 screen repairs in `helpers.json` and 248 earlier attempts offline. This archive covers screen and class examples. The script also checks matched pairs and recalculates the public totals from recorded scores. It contains neither public benchmark code nor model weights. See the [native build instructions](../engine-lab/README.md) for the patched engine and host checks.

The app is unsigned. A previous long run on an older control build encountered a CUDA illegal memory access. Vela retires the failed worker and does not replay a partially displayed answer automatically. The cause remains under investigation.

