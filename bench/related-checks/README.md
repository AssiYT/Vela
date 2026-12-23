# Related checks replay

From the Vela source folder, with development dependencies installed and `public/try-page.js` built, run `node bench/related-checks/replay.cjs`. Optionally append the path to an installed Electron executable. The replay uses a temporary profile, hidden software-rendered previews and local files. It prints a JSON report to stdout.

Each of ten synthetic React projects starts with a known bug on disk. Two hand-written edits fix the immediate request. One also breaks a separate behavior. The replay runs each walkthrough at 390 and 1040 pixels and stores successful original checks in separate simulated chat threads. An expectation that already failed on disk cannot become a prior success.

The report separates regressions caught by the original checks from those caught with additional walks designed after inspecting the faulty edits. It also lists misses and any flags on the intended fixes. A missed regression can mean the saved history never exercised that behavior. This benchmark measures check selection and comparison. It does not run or score a model.

`flows.cjs` generates the projects and intended fixes. `mutants.cjs` supplies the faulty edits and extra expectations. `walks.json` identifies the original click sequences and archived final-state fingerprints. All pass and failure decisions come from fresh preview runs.
