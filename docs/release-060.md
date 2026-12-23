# Vela 0.6.0

## What works today

**Start your own project** leaves the recorded example alone. Local model setup can use an existing GGUF folder or an optional 13.15 GB download. A supported game can start before setting up a model. [Try the first app and game walkthroughs](studio.md#build-your-first-app).

**Save app** writes an offline Windows x64 copy in a new directory. It includes a native host, the self-contained document and notices. No model or Vela installation is required to run it. It does require the [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). Vela checks the draft at narrow and wide sizes before writing. Linked and imported files are revalidated. Changed or missing files can block an export.

These are unsigned local builds. Use trusted projects. The host blocks external navigation, network resources, extra windows, downloads and permission prompts. It does not expose a native scripting bridge. Restrictions reduce exposure and cannot establish that an arbitrary generated app is safe. See [Microsoft’s WebView2 security guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security).

## Measuring playability

The game builder composes four rule sets with seeded maps, 3D geometry, lighting, procedural actors, local scores and optional audio. A player can watch the demonstration and take over. Previews and Windows exports share the same source. The control bots run inside simulations without an LLM. They can read game state, but their actions are limited to player controls.

| Question | Observed result |
| --- | --- |
| Can a simulated player finish and reproduce a run? | 216 of 216 stages across 72 designs. The 72 timed simulations took 377 ms in one CPU run. Loading, rendering and packaging are excluded. |
| Are the built-in checks sensitive to known failures? | 36 of 36 deliberately injected faults rejected. The checks include premature wins and a goal changed during play. |
| Can a game still finish while a specific move is broken? | Yes. Six of 32 independently authored gameplay changes failed the earlier route tests. Including paired control tests detected eight. |
| Does replay against the original design reveal other changes? | 30 of those same 32 were visible in a separate renderer comparison. None of eight controls were flagged. The two misses involved a second jump and a repair pickup. |
| Does the Windows copy accept keyboard controls? | Four temporary exports completed all 12 stages over 8,562 simulation ticks using keyboard events and an accelerated frame clock. This is separate from the Play, pause, movement, resume and restart checks in Preview. |

Use the [game harnesses](../bench/game-checks/README.md) to reproduce the measurements. The behavior comparison needs an original design. It compares specific rules and controls, and cannot infer whether a difference is a defect. It does not cover every game or measure player enjoyment, competitive quality or frame rate.

Public research also separates functional correctness from playability and human preference. See [3D GameDev Arena](https://arxiv.org/abs/2611.24073), [GUI Agents for Continual Game Generation](https://arxiv.org/abs/2605.28258) and [Off-the-Shelf Autonomous Agents for Game Playtesting](https://arxiv.org/abs/2611.31570). The local tests above use different tasks and budgets.

## Coding and everyday apps

- A short follow-up can repeat or request a fix for the latest eligible local check. Explicit journeys support one fresh reopen after an action. Small generated forms can be tried with a sample item and temporary local storage.
- The [earlier-flow benchmark](../bench/related-checks/README.md) distinguishes new regressions from issues already present on disk. Existing history exposed three of ten hand-written faulty edits. Additional checks written after seeing the edits exposed six. None of ten intended changes triggered an alert. This measures check coverage, not model accuracy.
- Supported React checks can map a selected element to its source. For larger local fixes, Vela can replay a failing step in a hidden preview and use [V8 function coverage](https://chromedevtools.github.io/devtools-protocol/tot/Profiler/#method-takePreciseCoverage) and [source maps](https://esbuild.github.io/api/#sourcemap) to locate executed project code.
- In a synthetic dispatch fixture with eight possible paths, the executed handler was found in 12 of 12 cases. An earlier static selector found none. Locating code is only one part of a repair. In the first Qwen 27B CPU run with this locator, five edits passed the immediate checks and only four passed additional inputs. The later context selection includes nearby imported definitions. The result of that change on this sample is unmeasured.

## Models and limits

The default installer does not include model weights. When explicitly confirmed, Vela downloads [Unsloth’s Qwen3.8 27B quantization](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/blob/4af51b3542f775b0a8e4b310bfb3f17e01c306c9/Qwen3.8-27B-UD-Q3_K_XL.gguf). It requires a local volume with hard-link support. It checks 13,146,393,504 bytes and SHA-256 `7b20f0679da6f5c6ec7971e241630f44fe1e123e5c99bfea90c433268b355723` before publication. Cancelled or interrupted transfers need to start again. The release checks used mocked transfers, the existing local file hash and a header-only check of the public URL. No fresh full-model download through the desktop UI was measured.

The 27B runtime remains the same as in 0.5.16. GPU benchmarks were paused after a driver event during experiments. New checks used CPU simulations, software rendering and isolated desktop sessions. There is no new GPU throughput or stability claim in this release. The product still needs public distribution review, signing and wider hardware and user testing.
