# Vela 0.6.1 public preview

The main change is what happens between asking for an edit and accepting it. You can compare the saved app with a draft, check whether a control still works and try a suggested correction while your original files stay unchanged.

## Try it

1. Save a working app. Ask Vela for a change.
2. Before applying the change, open **Review → Changes → Try controls**. Read the steps and confirm whether the new behavior is intentional.
3. When Vela finds a small edit that restores the earlier result, review it and choose **Try this fix in draft**. Retest the feature you asked for and the one that broke. You can undo the suggestion.
4. Choose **Save app**. Choose **Windows app** for a folder containing a WebView2 launcher, or **Browser file** for a single offline HTML file.

The comparison repeats a difference before reporting it. A changed response can be intentional. Missing controls and ambiguous changes can make the check inconclusive. The [control test notes](../bench/control-checks/README.md) describe the earlier desktop work.

## Changes in this preview

- New local React and HTML module drafts can be compiled during a coding turn. A concrete import or export error can use the existing repair budget. No code runs during compilation. Projects with their own package manager or server keep their own build process.
- Seven [built-in libraries](studio.md#offline-imports) support browser and Windows exports. Vela resolves known import names to pinned code. A project cannot use this feature to install arbitrary packages.
- Game replays cover more movement, idle, dash and repeated input cases. Comparing angles as directions avoids treating a complete turn as a difference.
- A failed walkthrough can lead to one more proposal when the first edit did nothing or the same failure remains. Small JSON imports and shared settings can supply missing context.
- When two proposed edits fix different examples in separate functions, Vela can test the pair together. It offers the combined draft only after the supplied examples and project checks pass. The examples still cover only the behavior you specified.
- Checks now warn about some record and field losses in CSV, TSV and JSON. Review is advisory. Without reliable identifiers, a same-size replacement can go undetected. Nested lists use bounded counts, and CSV headings are inferred.
- More independent questions stay in chat after project work. A follow-up such as “why?” should use the current subject. Ambiguous requests can still route incorrectly.

## Evidence

These measurements describe local development fixtures. Several cases share templates, so counts should not be read as probabilities for a new project.

| Check | Result | What it measures |
| --- | --- | --- |
| New app compilation | Earlier static checks caught 7 of 43 bad builds. Combined checks caught 43. Both accepted all 43 valid counterparts. | Constructed missing modules and exports. Run `node bench/new-apps.mjs` after `npm test`. |
| Game rule changes | 83 of 128 detected before, 127 after. No alert in 80 visual-only changes. | Sixteen new rule edits repeated over eight seeds. One boundary dash was missed. [Details](../bench/game-checks/coverage.md) |
| Browser examples | All 24 stage replays completed across four games at two simulated sizes. | Exported scripts, synthetic keyboard events and software canvas. No browser layout, audio, touch or real-time performance check. |
| Data review | 382 of 382 loss edits warned. All 382 controls stayed quiet. | Constructed edits to 124 JSON files from projects and public fixtures. The 67 nested row removals went undetected before this change. |
| Combining two proposed repairs | 6 of 6 staged, up from 0, and 12 held-back calls passed. | Handwritten fixtures, scripted model responses and actual QuickJS evaluation. No live model was involved. |
| Question routing | 19 of 109 chat cases routed correctly before, 79 after. All 178 project and web controls and 68 coding controls retained their routes. | Routing and context selection only. This does not score answer quality. |

The CPU suite runs with `npm test`. The [standalone browser game replay](../bench/browser-games/README.md) runs separately on the four HTML files in the release ZIP. Some exploratory comparisons used local research fixtures outside this repository. Historical model measurements in older notes refer to their named builds and hardware. This release has no fresh tokens-per-second or model accuracy result.

## Before you install

The Windows installer and app are unsigned. This preview has no live installer, Electron, WebView2 or GPU inference sign-off. The software-rendered trailer shows real generated game scenes and an illustrated edit based on a recorded test. It compresses the workflow and makes no real-time generation claim.

Try the HTML examples first. Use a backup or source control. Include the version, a minimal sample, expected behavior and actual result when reporting a problem. Keep private prompts, credentials, personal file paths and proprietary code out of public issues.
