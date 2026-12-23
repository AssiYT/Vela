# Repeated edits after a project switch

This companion to ../staged compares two builds of the same engine on one RTX 5070 Ti. Both use the normal 98304+spare profile. The candidate can save a checkpoint when all learned edit positions fall inside an already reused prefix. It requires a substantial exact match with the preceding text. Future reuse still checks the actual tokens.

**All 124 completed turn pairs matched** on prompts, model output, stop reasons, lengths, staged files and task checks. A separate attempt stopped on a CUDA fault and has no score.

| Workload | Paired turns | Control A | Candidate B | Change |
|---|---:|---:|---:|---:|
| Original, 20 turns on nine projects | 80 | 157.17 s | 148.14 s | −5.74% |
| Original, four targeted edits | 4 | 9.95 s | 5.95 s | −40.24% |
| Varied, 22 turns on five projects | 44 | 76.87 s | 70.39 s | −8.43% |
| Varied, six targeted edits | 6 | 12.91 s | 6.59 s | −48.99% |

Target rows are subsets. On the original fixture, only Studio turn 8 gained reuse, from 160 to 2,208 tokens. Other turns ran 3.41% faster despite unchanged reuse, indicating timing variation. The varied targets were JavaScript, CSS and JSON edits at turns 4, 8 and 12. CSS and JSON each reused an extra 4,096 tokens. The JavaScript edit and both negative controls kept the same counts. Other turns differed by 0.18%.

Agent time includes tools and inference. Including startup and warmup, the original totals were 201.77 and 195.76 seconds. The varied totals were 98.67 and 96.87 seconds. Decode rates were 189.11 and 190.93 tokens/s on the original, 211.25 and 213.78 on the varied fixture. The first generated token belongs to prefill and is excluded from that rate. These short synthetic edits measure prompt reuse. They cannot establish general model quality or throughput.

## Recheck the results

Run from the Vela source root with Node.js. The first command verifies the stored evidence and recalculates both tables. The second runs the real workspace, context and syntax checks with scripted model replies and Vela's installed dependencies.

    node bench/staged-next/run.mjs --verify
    node bench/staged-next/run.mjs --smoke

The measured profile used Qwen3.8-27B-UD-Q3_K_XL.gguf, 40,960-token context, FP8 cache, exact KV method and adaptive MTP depth 5. Each arm started a fresh engine and one warmup. Seed 733 used ABBA. Seed 42 used BAAB. Both seeds completed the original workload. Only seed 733 completed the varied workload. The controls compare source, model filename, size, modification time, arguments, executable identity and fixture digests. The measured runs used a frozen server snapshot. The companion uses the current checkout and requires its source to stay fixed across arms.

The file results.json contains numeric rows and a digest over the matched input and output hashes, warmup response, token counts, stops, staged hashes, answers and check counts. The offline report checks digest agreement. Full comparisons require live runs. The driver stops on a failed arm and prints the directory containing the raw reports.

## Run a paired comparison

Close existing inference sessions. Use the same Windows desktop model folder, or set VELA_MODELS explicitly. Use the default desktop cache setting. Supply the two executables with their adjacent FLYX-notices directories. Exact hashes, source trees and all 20 notice hashes are in sources.json.

    $env:VELA_TUNED_BINARY = 'C:\path\to\Vela\resources\engine\blackwell\llama-server.exe'
    $a = 'D:\pair\control\flyx-standalone.exe'
    $b = 'D:\pair\candidate\flyx-standalone.exe'
    node bench/staged-next/run.mjs --live original 733 $a $b
    node bench/staged-next/run.mjs --live original 42 $a $b
    node bench/staged-next/run.mjs --live varied 733 $a $b

For a local rebuild, use VS 2022 x64 Developer PowerShell, CUDA 13, CMake and Ninja. Supply an existing local FLYX checkout containing revision 5595ce5ff910d9738073adb59568f3c9ac1bd2c3 and a fresh destination.

    pwsh -NoProfile -File bench/staged-next/build-pair.ps1 -Source D:\source\flyx -Destination D:\pair -Jobs 3

The build uses engine-lab/flyx-vela.patch and applies or reverses already-reused.patch to obtain the other source tree. It checks both tree IDs before compilation. Keep rebuild.json with those outputs. Rebuilt executable hashes may differ from the measured pair. The report labels local builds separately.

## Unscored CUDA failure

The varied seed-42 attempt completed the first candidate arm. The subsequent control stopped at Harbor turn 16, counting from zero, after 16 completed turns. The worker reported cudaErrorIllegalAddress at cudaEventRecord(m->prefill_ev, s->st). CUDA can report an earlier asynchronous error at that point. The failing kernel and root cause remain unknown. The control did not contain the new signature change. No timing comparison is reported for this attempt.

To investigate this specific workload in isolation, the command below requests the same BAAB order. A failure invalidates the run. Restart the affected worker before other requests.

    node bench/staged-next/run.mjs --live varied 42 $a $b
