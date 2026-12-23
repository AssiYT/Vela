# Vela 0.5.3

## Protect a working feature

Send `Try: click "Long break" → see "15:00"` on the starter timer. After it passes, select **Protect**. Ask for a redesign in another chat. Vela will keep the earlier draft if the new design breaks the check at either width. [See the limits and removal steps](studio.md#protect-a-check). You can save up to three checks for small, self-contained pages.

The desktop diagnostic types this check, protects it, opens the list and removes it. Automated tests cover restart, a regression at desktop width only, successful edits, stopping during verification and changes while a check runs. These are targeted checks. They say little about the rate of false positives on real designs.

## What got faster

On one Windows PC with an RTX 5070 Ti (16 GB), the [new GPU layout](../engine-lab/README.md) kept more weights in place as the engine switched between reading the prompt and generating tokens. We adapted the [upstream FLYX change](https://github.com/enwove/flyx/commit/df25b2d30a9e1bf2c5931e9d8b7505911e560bdd). It required no retraining, model replacement or reduction in context size.

We ran the 0.5.2 agent with each engine on the same 42 coding tasks, twice, in reverse order for the second seed. The first pair used seed 42, then 733 for the second pair. Both ran the same Qwen3.8 27B UD-Q3_K_XL GGUF with built-in multi-token prediction, a 40,960-token context and one active request. Each session warmed the model before timing tasks. Across the four sessions loading took 9.97 to 10.40 seconds each.

| Metric across the paired runs | Previous layout | New layout |
| --- | ---: | ---: |
| Attempts passing the task checks | 62/84 | 62/84 |
| Total agent time | 308.77 s | 280.26 s |
| Median agent time per attempt | 3.23 s | 2.82 s |
| Median time to first token per request | 687 ms | 337 ms |
| Total prompt processing time reported by FLYX | 58.86 s | 28.47 s |
| Generated tokens per second after the first token | 206.60 | 205.04 |

The layout saved 9.2% of total warm agent time. Generation after the first token was slightly slower. All 91 prompt hashes, output hashes and cached input counts matched. All 84 grades matched, including the 22 failures. The same 42 tasks have informed development, so these results cannot predict performance on new projects.

A separate test used 20 turns on nine projects and 22 turns on five projects, at seed 733. Each series ran twice per layout, with the layout order reversed between series. All 168 turns passed. The two sets of 84 turns took 160.53 and 146.63 seconds in total. Prompts, answers and staged project hashes matched within each series. Some cache counts differed. These were agent runs on the development version without user-protected checks. They exclude UI time and model loading.

## Which setup to use

We also ran the full 0.5.3 agent with the new layout and tried [Ignis 0.12.1](https://github.com/gpillon/ignis/releases/tag/v0.12.1) using [the Trellis 3-bit Qwen3.8 27B build](https://huggingface.co/gpillon/Qwen3.8-27B-trellis-3bpw-ignis). We sent identical initial messages in all 84 attempts, kept the context size, temperature (0.2) and top-p (0.95) fixed, and disabled thinking. One extra FLYX run requested the same top-k as Ignis. Repairs could lead to different later messages.

| Configuration | Passed | Model calls | Tokens after the first | Decode tokens/s | Total warm agent time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vela 0.5.3, FLYX, top-k 40 | 62/84 | 91 | 51,070 | 205.78 | 279.76 s |
| Vela 0.5.3, FLYX, top-k 20 | 62/84 | 91 | 51,070 | 206.04 | 279.44 s |
| Vela agent, Ignis, top-k 20 | 45/84 | 97 | 45,004 | 194.87 | 258.13 s |

Ignis finished sooner and generated fewer tokens. It passed four attempts that the default setup missed and failed 21 that the default passed. Different weight formats, server templates and sampling implementations prevent attributing the difference to an engine alone. The extra setup is experimental and is excluded from the desktop package.

Tokens/s uses total output tokens minus one per call, divided by total decode time. For Ignis, that time comes from each server request duration less its time to first token. FLYX supplies decode time directly. Total agent time includes tool use during each task, excludes the external grader and counts failed attempts. Times vary with system load. [Inspect the sanitized per-task records](inference-053.json) and run `node --test test/release-053.test.mjs` to check the arithmetic and paired hashes offline. The archive contains no user code or generated programs. This is a local stack comparison. See [the platform comparison](comparison.md) for what it can establish about competing products.

## Bugs and limits

- The compiler now flags new writes to constants and imported bindings. An existing warning can remain advisory. In one six-task Ignis trial a read-only assignment broke a page. After inspecting that failure and adding the check, a repeat with the same seed passed six instead of five, using one extra model call. This is a retest of a known defect.
- [Web evidence](web.md#how-sources-fit-into-a-conversation) now keeps addresses intact. In 480 offline search fixtures, complete JSON rose from 405 to 480 and partial addresses fell from 20 to zero. A scripted reader opened and confirmed the requested page in 705 of 960 cases, up from 653, with no wrong-page opens. In a separate set of 480 direct prompts, 16 exceeded input limits in both versions. All 464 accepted prompts preserved the beginning of the passage, up from 426. This left room for 99 fewer navigation links. These generated examples test the evidence available to a reader. They do not measure live search quality or answer accuracy.
- A [previous GPU error](release-051.md) in a 0.5.0 control remains unexplained. It was outside the comparisons here. These completed trials cannot rule out another failure. Save your work and use a different backend if the model worker reports a GPU fault.

