# Offline game checks

Run `node bench/game-checks/replay.mjs` from the Vela source folder. Add `--details` for the full input settings, timings and fault results. The command uses only Node and Vela’s built-in simulation modules. It exits unsuccessfully if any design fails or an injected fault escapes its expected check.

The grid covers four modes, six themes and three difficulties. Each of the 72 combinations receives one distinct deterministic seed and three stages. Other design settings use normalized defaults. Each stage has a 120-second simulated pilot budget at 60 Hz. The harness replays packed controls from a fresh start, compares sampled states, probes movement against waiting, applies seeded input changes and validates sampled camera and drawing arguments.

For each mode, nine in-memory mutations run on level one of its first passing design. They disconnect controls, change the restart position, suppress drawing, corrupt the camera, supply invalid geometry, prevent a win, report victory too early, weaken the goal or fabricate progress. Success requires rejecting each fault for the expected reason.

## Compare edited rules

With Electron installed and Vela’s preview bundle built, run `node bench/game-checks/compare.cjs`. An optional final argument selects an installed Electron executable.

There are eight separate edits to each mode. They were written independently after the original route tests and before the comparison was implemented. The harness compiles each version into a disposable preview, applies the recorded controls, waits, steers, taps quickly, changes direction and interrupts a run. At 20-tick intervals it compares compact summaries of movement, health, progress, opponents, abilities, attacks and world state with the built-in version at the same seed. A difference calls for review. The harness cannot decide whether a change was deliberate.

The four unmodified and four presentation-only controls had no alerts. The comparison detected 30 of 32 altered rules. It missed a second jump lost just off a ledge and a repair pickup that disappeared without healing. These tests run only in the four supplied game families. They do not measure error rates on arbitrary games.

## One local CPU run

- 72/72 designs and 216/216 stages passed in 377 ms of timed playtest calls.
- Median per three-stage design was 4.68 ms. The 95th percentile was 11.51 ms.
- 36/36 mutations detected in 61 ms.
- SHA-256 over normalized settings and level results including control tapes was `52be40b0101185157d35f85c7ee3e94c7454e1ce3b11331b8ec7a11ae2bae3c6`.

Timings exclude module loading and report generation and vary by machine. The digest excludes timing. Changes to the physics or pilots can change it. These checks cover sampled simulations and drawing arguments. They cannot establish browser frame rate, visual quality, human difficulty or success for every seed.

## Windows copy check

On Windows with WebView2, install the development dependencies and build Vela’s preview bundle and Windows app host first. Run `node bench/game-checks/windows.cjs` from the Vela source folder or pass the absolute script path from another folder. An optional final argument selects an installed Electron executable.

The runner builds four temporary games in separate workspaces, checks both preview widths, then saves and launches each Windows copy in hidden self-check mode. Instrumentation in each temporary copy drives a controlled frame clock and keyboard events through the recorded pilot route. It checks triangle submission, pause, resume, restart, stage progression and completion. The process fails if any mode fails or is missing. Temporary projects and exports are removed. Replay duration does not measure real-time frame rate.
