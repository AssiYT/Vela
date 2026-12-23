# Control comparisons

Run from the Vela source folder after installing its dependencies and building the renderer with `node build.mjs`. These checks use a separate desktop profile and synthetic projects. They do not call a model. Leave enough time for two sizes and repeated trials.

| Command | What it exercises |
| --- | --- |
| `node bench/control-checks/replay.cjs --smoke` | Three pairs of pages. Fails if a reference repair is missing or a control is flagged. |
| `node bench/control-checks/replay.cjs --standard` | 40 seeded behavior changes, 40 paired edits and 8 additional controls. |
| `node bench/control-checks/replay.cjs --mixed` | 18 intentional feature edits, each also tested with a separate defect. |
| `node bench/control-checks/replay.cjs --extra` | 6 two-file React projects with and without a defect, plus 6 cases where the check should abstain. |

Omitting the flag runs the full set. Optionally supply an absolute path to the Electron executable after the flag. Processing is sequential. Desktop load affects timing. Read the JSON lines before the completion message for individual outcomes and aggregate counts.

## Read the results

The runner builds a temporary project and stages an edit. It invokes the same comparison and suggestion code as the desktop app. The expected good draft and bug description are available to the scorer only. The runner stages any suggestion in the temporary workspace and verifies that the saved files did not change. It never applies an edit to a real project.

* `changed` indicates a repeated observed difference. It might be intentional. `same` covers only the paths that ran. `uncertain` includes skipped controls and comparisons without a clear conclusion.
* `failed` reports a preview problem. An infrastructure or harness error fails the run. The guard cases have explicit expectations and are counted separately.
* `detected` counts changed responses on deliberately defective drafts. `falseAlerts` counts changes on intended edits, even when the response correctly describes a difference. `offers` counts suggested edits on either kind of draft.
* `fix.exact` requires all the edited text to match the reference. `correct` also accepts matching parsed inline JavaScript with identical surrounding markup or a matching esbuild transform of each changed React or TypeScript source. This checks the chosen reference. It can miss alternative valid fixes.
* The longer suites measure coverage. They do not fail solely because a comparison is inconclusive, a regression is missed or an intentional change is detected.

These are development examples, including deliberate edge cases. Keep new, independent tests separate. See [the release notes](../../docs/release-061.md) for what was measured.
