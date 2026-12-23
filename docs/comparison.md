# How Vela compares with other coding agents

*21 December 2026 · Vela 0.5.9 for Windows*

For a production application with a backend, migrations and a CI suite, I would choose **Claude Code**. For a small private app on a compatible Windows PC, especially when working offline, I would start with **Vela**. Model quality on the same real projects remains an open question.

## Why Claude Code

[JetBrains surveyed more than 15,000 professional developers](https://blog.jetbrains.com/research/2026/08/ai-coding-agent-adoption-2026/). In May through July 2026, 39% reported using Claude Code at work, followed by GitHub Copilot at 21%, Codex at 16% and Cursor at 12%. Respondents could use multiple products. [Stack Overflow’s 2026 survey](https://survey.stackoverflow.co/2026/ai) also put Claude Code first among coding agents. Its question and respondent group differ. These findings make Claude Code a useful reference for adoption. Neither survey measures which tool produces a correct change faster.

## Choosing a tool

| What you need | Vela | Claude Code |
| --- | --- | --- |
| Work on a private PC without connectivity | The tested setup runs Qwen locally with web access switched off. Setup requires a compatible GPU and model files. | The standard setup connects to a [model provider](https://code.claude.com/docs/en/network-config). Running commands locally still involves sending requests to the provider. |
| Fix a bug in an existing service | The agent can inspect code, propose edits and check supported source files. It cannot run your backend or full project test suite. | [Project tools](https://code.claude.com/docs/en/how-claude-code-works) include shell commands, builds, tests and Git, subject to permissions. |
| Iterate on a small page without writing tests | Describe an interaction, then [protect it](studio.md#protect-a-check). Vela checks later AI edits at two widths and keeps the previous draft if either fails. | The [desktop app](https://code.claude.com/docs/en/desktop) supports previewing changes and running project tools. Test automation can cover broader application types. |
| Try parallel changes | Keep named Takes and switch drafts. One model turn runs at a time. | The [desktop app](https://code.claude.com/docs/en/desktop) can separate concurrent sessions using Git worktrees. |
| Revisit a large project | A local source index, memory and chat retrieval help select what fits. The measured model window held 40,960 tokens. Retrieval can miss relevant facts. | [Claude Code](https://code.claude.com/docs/en/how-claude-code-works) can search, inspect files, use project instructions and compact a long session. |

Also consider [Dyad](https://www.dyad.sh/docs/guides/ai-models/local-models) for app building with local models, and [Lovable](https://docs.lovable.dev/features/browser-testing) for browser testing that involves a signed-in user. Local inference by itself is already available elsewhere.

## Three agents running the same local model

On one RTX 5070 Ti, Vela and Aider 0.86.2 used the same local Qwen3.8 27B file and inference engine. On 30 new small coding tasks at two seeds, Vela 0.5.3 passed 46 of 60 attempts in 112 seconds. Aider passed 49 in 157 seconds. On 42 earlier development tasks at two seeds, Vela passed 62 of 84 attempts in 278 seconds. Aider passed 58 in 325 seconds.

On 43 synchronous JavaScript exercises selected from [Aider Polyglot](https://aider.chat/2024/12/21/polyglot.html), the first attempts were harder. Across two seeds, Vela 0.5.5 passed 7 of 86 attempts in 386 seconds. Aider passed 14 in 639 seconds. The agents saw the instructions and starter code. They received no test results before grading. This was an independent subset with a QuickJS test runner, so these numbers cannot be compared to the full leaderboard.

I also ran Codex CLI 0.179.0-alpha.5.1 using a [custom provider](https://developers.openai.com/codex/config-advanced/) and five [filesystem tools](https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem). All three agents used local Qwen and a warm engine. I gave each failed attempt one retry with its own draft, a short diagnostic and up to two test excerpts.

| Agent | First pass | After feedback | Total time including retries | Decode tok/s |
| --- | ---: | ---: | ---: | ---: |
| Aider 0.86.2 | 14/86 | **32/86** | 19m 51s | 196 |
| Local Codex CLI | 10/86 | 25/86 | 18m 20s | **249** |
| Vela 0.5.5 | 7/86 | 21/86 | **11m 07s** | 205 |

Aider solved the most tasks. Codex CLI had the highest decode rate, but made 784 model calls, versus 205 for Vela. Vela took the least time and left the draft unchanged on 42 of 79 retries. It needs to get better at acting on concrete feedback.

The Codex trial used a local protocol adapter and started a fresh CLI process for each attempt. Aider and Vela kept their runtimes warm. The three agents had different ways to access the starter. Shell and web tools were off. This limited setup cannot predict hosted Codex performance.

The correct solution rate depended heavily on the tasks. The [0.5.6 improvements](release-056.md) concern finding imported helpers in larger projects. A single-file exercise cannot establish whether that feature works.

## Small JavaScript functions

We gave each agent [112 selected MultiPL-E tasks](https://huggingface.co/datasets/nuprl/MultiPL-E) twice. A failed draft got one more chance with a concrete diagnostic. These exercises focus on short functions. They use different seeds, prompts, tests and a different grader from the 43 larger exercises above.

| Agent with local Qwen3.8 27B | First pass | After feedback | Individual checks | Total time | Decode tok/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vela 0.5.9 | 159 / 224 | 205 / 224 | 640 / 692 | 5m 15s | 205 |
| Aider 0.86.2 | 163 / 224 | 202 / 224 | 639 / 692 | 9m 48s | 150 |
| Codex CLI 0.179.0-alpha.5.1 | 154 / 224 | 197 / 224 | 619 / 692 | 14m 23s | 207 |
| Vela 0.5.8 | 159 / 224 | 189 / 224 | 607 / 692 | 6m 13s | 190 |

Vela 0.5.9 and Aider each solved 104 distinct tasks at least once. Counting wins by the number of successful seeds on each task, Vela finished ahead on six, behind on four and tied on 102. The difference in quality is small. Aider led on the first attempt. The largest measured advantage for Vela was total time.

[See the change to Vela's repair workflow](release-059.md). We used the original first-pass measurements for both versions after checking an exact replay. The first seed helped us develop the workflow. The same tasks recur in the second seed. Neither seed constitutes an independent evaluation on unseen projects.

Agent setup and timing differ. Some runs overlapped with CPU work, including a CUDA build during the first round with Codex CLI. The comparison covers a constrained local setup, with full-model loading and separate grading excluded. It provides no performance estimate for hosted Codex or Claude Code.

## How to read the numbers

The [local measurements](release-053.md) cover Qwen on one RTX 5070 Ti. They compare two GPU layouts and an alternative local inference stack. They give no head-to-head score against Claude Code, hosted Codex, Cursor or Copilot. Reported generation speed excludes model loading, prompt processing, tool execution and verification. A faster model can still produce more failed edits.

A useful comparison would start each agent on the same untouched projects. Give both the same request, visible tests, permission budget and time limit. Record the time from the first request to a working change, count extra instructions, and check for regressions with separate tests neither agent sees. Include unsuccessful attempts in the time budget. Measure local and hosted costs separately.

**The strongest opportunity for Vela** is to let people describe a behavior once and preserve it across later changes. The next test is whether those protections catch real regressions on larger projects without rejecting valid redesigns.

