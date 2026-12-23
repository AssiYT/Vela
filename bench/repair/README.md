# Local page repair replay

Eight small synthetic pages each contain a realistic interaction fault. The pages, exact `Try:` lines and stronger follow-up checks were frozen before the first repair run. The agent received the current page and `Fix this check on the current page.` followed by the public line. The model never saw the private checks. Those checks use different inputs, boundary cases and repeated interactions. They span 122 steps per width.

Run from the Vela source root with dependencies already installed and `public/try-page.js` built.

```sh
node bench/repair/replay.mjs
node bench/repair/replay.mjs --agent
```

Both commands use isolated, hidden Electron previews at 390 and 1040 pixels with hardware acceleration off. Each walkthrough starts from a fresh page. The runner makes no model requests and requires no network. A task passes only if the public and private walks both succeed at both widths. The two widths count as one task.

| Run | Passed | What changed |
| --- | ---: | --- |
| Untouched pages | 0/8 | Each fails the public and the longer private check. |
| Archived first run | 7/8 | The default command reconstructs the original staged edits from recorded replies and verifies their hashes. |
| Updated parser replay | 8/8 | `--agent` passes the very same replies through the agent and verifies every staged HTML hash. The parser now accepts the single final JSON block following explanatory prose on R15-06. |

Only the first repair run was blind. The parser change followed inspection of the rejected reply. The 8/8 replay measures that change on known data. These eight examples cannot estimate a general repair rate.

`cases.json` contains the synthetic files, public lines and private steps. `evidence.json` preserves each model reply, the public line and staged file hashes, the original private step counts before and after repair, elapsed agent milliseconds and token counts. The first run used local `Qwen3.8-27B-UD-Q3_K_XL.gguf` on FLYX, Auto mode, context 40960 and seed 42. Each repair used one model call. Offline replays do not measure inference speed.

Both commands support `--compare FILE` for exact task, prompt hash and staged file comparison against a saved `{rows:[{task,promptHash,files}]}` report. Use `--out NEWFILE` to save replay results or `--root DIRECTORY` to select another Vela source tree.
