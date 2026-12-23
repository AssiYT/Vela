# Vela Studio

## Build your first app

Choose **Start your own project** under the example, name it and send a description. To make a tracker, try “Make a reading list. I want to add a book, mark it as read and find it again after I close the app.” Open **Preview** and try those steps. If Vela only checked that the page opened, you still need to try its controls. You can also ask it to repeat specific steps.

Choose **Save app** below an edit or in Preview tools. Vela checks the draft at 390 and 1040 pixels before asking for a destination outside the project. Each export goes in a new folder.

For **Browser file**, open **index.html** in a modern browser. This one file includes the app’s code. Check it for private content before sharing it. Browser storage may vary across file locations. A change to a project does not update copies you have already exported.

For **Windows app**, open **App.exe** in the new folder. Keep the three files together. Each copy starts with its own local storage. A saved game or record from Preview stays in Preview. Copying an app to another computer does not transfer your saved data. Moving the original folder on the same supported volume preserves its storage. On filesystems that lack stable file IDs, moving the app can reset that association.

Windows export is for self-contained, offline apps on Windows x64 with [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). Remote assets, servers, live accounts, payments and external APIs need a different delivery process. The public preview is unsigned. Save app writes a separate copy. **Apply** updates the project source.

## Offline imports

For a local module in `index.html`, use `<script type="module" src="./app.js"></script>`. The compiler can also open a standalone `App.jsx` or `App.tsx` that exports a default component. The following packages are built into Preview and both export formats. Import only the ones you need.

| Use | Example |
|---|---|
| 3D scenes | `import * as THREE from 'three'` |
| 2D physics | `import Matter from 'matter-js'` |
| Charts | `import Chart from 'chart.js/auto'` |
| Dates | `import dayjs from 'dayjs'` |
| Decimal arithmetic | `import Decimal from 'decimal.js'` |
| Input validation | `import {z} from 'zod'` |
| React icons | `import {Search} from 'lucide-react'` |

Use named imports for icons. External loaders and package subpaths such as Three.js add-ons are outside the supported set. WebGL support still depends on the device. This does not install arbitrary project dependencies.

## Play your first 3D game

Start with an empty project in Auto and describe a game. The built-in generator covers four types. Each one uses its own rules, local 3D art and controls. It can start without a model download.

| Try this message | Goal |
| --- | --- |
| Make a 3D neon racing game with 4 rivals and 6 checkpoints called “Pulse Circuit”. | Cross the finish first |
| Create a 3D treasure hunt where a fox collects 8 acorns in a forest. | Find the items and reach the gate |
| Create a 3D island platformer with 7 stars and double jump. | Collect the stars and jump through the ring |
| Make a 3D lunar arena shooter with 4 drones and a cyan robot. | Survive the waves |

Select **Play** in Preview. Or choose **Watch**, then move to take over. Practice runs don’t count toward your best score. Use the arrow keys or WASD, Space for the main action, P to pause, R to restart and M for sound. The game shows any additional controls.

Try “Make it faster”, “Give me 4 stages” or “Make it snow”. Changes to supported settings keep the level seed. Send “Playtest this game” to run the checks again. The playtester compares independent control sequences and tries to win every stage. For a customized rule file with its original entry code it can also flag the first difference from the built-in game using the same settings. That difference might be exactly the change you wanted.

The built-in path uses procedural code and rule-based players. Other game types and custom mechanics need a coding model and individual testing. A successful run demonstrates one route through a level. It does not establish that the game is fun, balanced or free of bugs. Choose **Save app** to play outside Vela.


Choose **Show workspace** in the chat header. In **Code**, use **Stage** or **Ctrl+S** to add a manual edit to the project draft. **Apply changes** writes the entire draft to your project folder.

## Fix a button by its label

Start a new chat in Auto with the local Qwen 27B profile. In a large project, leave project memory on and name the area and screen in your own words.

> In storefront cart, fix the “Save changes” button. Put the newest item first, remove older copies of that item and keep at most three items.

Vela looks for visible text, including a literal accessibility label. For a clear match in JSX or TSX, it can read a directly imported handler and a dependency. A submit button can lead to a form callback or an imported hook. You can expand the file activity to see the paths. Dynamic labels, complex wrappers and multiple handlers can leave the match uncertain. Attach a file or name its path to give Vela a stronger starting point.

Check which file changed and try an edge case before applying. For the cart example, save an item that is already second in a list of three. It should move to the front and appear only once.

## Limit edits to selected files

Choose **+** beside the message box to attach existing project files. In Auto, Fast or Deep, switch on **Only edit pinned files** next to the attachments. Send a request such as “Make the checkout form easier to read on my phone.” If you select only `checkout.css`, Vela can look at the page and its scripts while changing just the stylesheet.

The limit applies to this message. The lock under the sent message records the files you picked. You can remove a pin with its ×. Removing the last one turns the limit off. If a pinned file disappears before you send, check the selection and send again.

The lock applies to edits. It leaves reading and model settings unchanged. Earlier draft changes remain in the review list, and **Apply changes** still writes the entire draft. To check a function or run a focused **Fix this** request, use the separate check controls below.

## Try a specific interaction

In Auto, send one line to test an existing page. For example, try a change and its reverse.

> Try: click "More" → see "Score 1" → click "Reset" → see "Score 0" → disabled "Reset"

You can also select a button in Preview. With an empty message and no files pinned, choose **Try** beside the selected element. Type the expected result between the empty quotes. Vela runs the check only when you send it. Use **Ctrl+S** first if you have unsaved code.

The standalone command runs locally even without a model. It uses no web search, creates no edits and starts two fresh previews at 390 and 1,040 pixels. It reports the first failing step by width, with phone first. Expand a successful check and select **Run again** to confirm the same behavior after an edit. Chat mode treats the line as ordinary text.

Use quotes and either `→` or `->` to separate steps. Include at least one action, end with an expected result and use at most 24 steps.

| Step | What it does |
| --- | --- |
| `click "Save"` | Clicks the named button |
| `check "Available"` | Toggles a checkbox once |
| `fill "Note" with "Test"` | Types a simple example value. Use `""` to clear the field |
| `choose "Teal" from "Color"` | Chooses an option in a native dropdown |
| `reopen` | Reopens the app with this test’s local storage |
| `see "Saved"` or `absent "Empty"` | Checks visible page text |
| `enabled "Save"` or `disabled "Save"` | Checks whether the control can be used |

Use public wording and simple test values such as `Test`, `Demo` or `42`. Sensitive inputs, arbitrary personal values, unknown steps and incomplete sequences are rejected. The command appears in local thread history. Do not enter private data.

The small-page path covers a self-contained `index.html` with ordinary local scripts and styles in the project root, up to 12 files and 128,000 bytes. Explicit steps can also use Vela’s compiled preview for supported local modules, React, JSX and TypeScript. The import graph has separate file and byte limits. External services and persistent login state stay outside this check.

To check saved data, try `Try: fill "Title" with "Dune" → click "Add" → reopen → see "Dune"`. One reopen can follow an action. This creates a fresh preview and restores the check’s temporary local storage. It drops session storage and in-memory state. The saved values never come from your live preview.

After a failed local check, “Fix that” can carry the same steps into the repair request. “Run it again” repeats the check without a model. In **Changes**, **Check earlier flows** can offer up to three eligible checks from this project. A failure on the draft that passes on disk is a possible regression. A test that already failed on disk needs separate attention.

## Fix a failed check

When a standalone **Try** check finds a concrete problem, choose **Fix this** beside the reply. Vela prepares an editable two-line message. Nothing runs until you send it.

> Fix this check on the current page.  
> Try: click "More" → see "Score 1" → click "Reset" → see "Score 0"

Use a local model and **Auto** or **Deep** with no attachments. If the message box is already in use, finish or save your message first. A failed manual rerun can be turned into a repair by sending its steps as a standalone **Try** line. An unavailable preview or invalid check needs to be resolved before repair.

1. Vela reproduces the problem on the current page. A check that already passes needs no model call.
2. Vela sends the relevant HTML, directly linked local scripts and styles, your steps and a short failure description to the local model. Web tools stay off. This path supports small plain pages, limited to about 18,000 bytes of repair input depending on context.
3. Vela tries a single focused replacement in a temporary copy. It checks the code and repeats the interaction at 390 and 1,040 pixels. A failed repair leaves your earlier work in place.
4. If there is a recent, different **Try** check in this thread for the same set of files, Vela can protect it too. It tests that earlier interaction on the original page first and rejects a proposed fix that breaks it. A new expectation for the very same actions takes precedence. The earlier test does not enter the model prompt.

The checks cover the steps you specified. Review the staged edit and try other interactions before applying. A passing example alone does not establish that the general behavior is correct.

## Try controls

1. Open a saved local app. Ask Vela for a change or edit a file in **Code** and stage it.
2. Open **Review → Changes** and choose **Try controls**. This option needs the same app entry in the saved project and the draft. For a new unsaved project, use Preview first. For a Vela game, use its playtest.
3. Read the steps and the comparison. A different result can be intentional. If you asked for a higher price or an extra screen, keep that in mind.
4. If Vela offers an earlier response, expand **Review edit** to see the file and changed text. Choose **Try this fix in draft** to try it without changing your project files. Use **Undo suggested fix** to return to the last draft before making other edits. Recheck the new feature in Preview before choosing **Apply changes**.
5. After Vela saves the edits to your project, choose **Save app**, pick a format and select a folder. You can also find this action in the Preview tools later. Each export is a new copy with its own local data.

Each run starts with empty sample data. It can type, click, change a selection, and reopen a temporary preview with that run’s local sample storage. It skips recognized sensitive forms. It has no access to the data in a running copy of your exported app. It can miss a bug and it can flag an intentional change. For an important behavior, also [tell Vela exactly what to try](#try-a-specific-interaction).

## Compare behavior before applying

Open **Review** and select the flask on an existing JavaScript or TypeScript file. Check the suggested call or enter your own, such as `minutes(90)`. Use a named export with JSON arguments. Suggestions come from a report naming that exact file or an unambiguous supported test. Opening the form runs no project code.

Select **Compare** to try the call on both the saved file and the draft. Vela also changes one argument at a time to try up to seven more inputs. For example, it might try 89, 91 and 0. The first row is your input. The table highlights differences. Either result may be wrong. Some extra inputs may fall outside the function’s intended domain.

Select a JSON result in **Before** or **Draft** to prepare a `Try:` message. Review the value and send it if it describes the behavior you want. You can protect a passing check or ask Vela to fix a failure. No check is saved or sent automatically.

This runs locally in four fresh QuickJS environments with memory and time limits. It checks each result twice, then repeats the calls in reverse order. It supports small, self-contained synchronous functions in files up to 32 KiB. Imports, browser APIs, async work, changing input values and unstable results can prevent comparison. An unavailable extra input is counted separately. Undefined results and plain errors are shown without a check button. Object key order is ignored. A match on sampled inputs cannot establish equivalence.

## Check a function

In Auto, send a message like this one. Replace the path, function and values with yours.

```text
Try: src/math.ts
sum(2, 3) -> 5
sum(-1, 1) -> 0
```

For a single example, `Try: src/math.ts → sum(2, 3) → 5` also works. This checks the current draft without loading a model or searching the web. Use JSON values with double quotes for strings. Enter one to six calls to the same exported function. Vela compares each actual result with the value you entered. Expand a passing result and choose **Run again** after a manual edit.

Use a project-relative path with forward slashes and simple file names. Use a named export when the file exports more than one function. A stand-alone **Try** can follow explicit relative imports such as `../lib/sum.js` in a separate interpreter. Expand the check to see which files were involved. Supported modules end in `.js`, `.mjs`, `.ts` or `.mts`. The limit is eight files, 64 KiB each and 128 KiB total. Packages, aliases, extensionless or dynamic imports, asynchronous functions, random values, clocks and browser or system APIs are unsupported. Some TypeScript features require project-specific compilation and cannot be checked here.

A passing check can be protected. When the AI proposes a change to that file, Vela checks the same inputs and expected values. If an example fails or cannot be checked, Vela discards the entire proposal and keeps your earlier draft. An example in an edit request can also be protected when the **Examples** result confirms it passed. Only verified examples from your own request qualify.

## Fix a file using its tests

Suppose `src/clock.js` exports a function named `minutes`. Its tests in `src/clock.test.js` include `expect(minutes(90)).toBe(1)`. In **Auto** with local Qwen 27B, send this message.

```text
Fix src/clock.js so its tests pass. Only change that file.
```

Name one small JavaScript file. A single pinned file with **Only edit pinned files** also sets the edit limit. Vela checks nearby test files for a direct import and simple examples. When a failure reproduces, Vela checks its proposed fix against the same examples. Expand **Examples** to see the test file and line numbers.

Vela can also read a local `const` with a literal value, a named result such as `const result = minutes(90)`, or a literal `test.each` or `it.each` table with positional columns. Vela reads the file as text. It never runs the test runner here.

**Code** offers up to six examples at a time. For a direct repair request, Vela can check up to 48 examples of one function if the groups fit its limits. Separate groups run together in a fresh interpreter, then again in reverse order. If input order changes the results, Vela skips this shortcut. See [the limits and test results](release-0513.md).

This runs selected function calls in isolation. Vela skips the rest of the test suite. A passing result covers just the examples shown. Use your normal checks for the whole project. To save particular cases, [choose them in Code](#use-examples-from-tests) and send the **Try** message yourself. [See supported locations and limitations](release-0510.md#scope).

### Check a class across several steps

Suppose a counter test creates an instance, changes it twice and checks the result.

```js
import { Counter } from './counter.js'

test('undo removes just the last change', () => {
  const count = new Counter(4)
  count.add(3)
  count.undo()
  expect(count.value).toBe(4)
})
```

Ask `Fix src/counter.js so its tests pass. Only change that file.` Vela can replay up to 24 short examples like this one. It runs each sequence in isolation and checks for differences when the order changes. Expand **Examples** for the test path, checked lines and any failures. Vela skips unsupported patterns such as setup hooks, asynchronous tests and computed method names.

### Find a helper behind a screen

Try `Trace priceLabel in shop/ui/summary.ts and fix the rounding in the helper. Leave the screen unchanged.` Vela follows unambiguous relative imports from files already in the request. Naming the export helps when a module contains several features. Vela can follow up to three extra links through small files that only forward values. If more than one file could match, name or attach the next file. Import tracing helps Vela find context. Use the project’s own checks to confirm the screen works.

### Fix a helper using screen examples

For example, a time label might show `90h` where you expected `1h`. Start an Auto conversation with local Qwen 27B and write the request on one line. Follow it with up to six calls to the same exported function.

```text
Fix label in screens/line.js. Only edit the underlying helper.
label(90) → "1h"
label(120) → "2h"
```

Vela runs the examples on the original code. If all the calls reach one supported JavaScript helper and changing what it returns affects every example, Vela can send the relevant files and observed results to the model. It checks the draft through the original screen. A failing example can guide a second attempt. A passing result offers **Run again** and **Protect**. Both follow imports, so you can also catch a change to the caller later.

This works for small, deterministic exports with relative imports and JSON inputs. It cannot run a component that needs a browser, a live database or a package dependency. When the evidence is ambiguous, Vela keeps the usual editing tools. Use the review panel to confirm which files changed. To enforce a specific file boundary, pin that file and use **Only edit pinned files**.

## Use examples from tests

1. In **Code**, open the source file such as `src/math.js` or the test itself such as `src/math.test.js`. If Vela finds usable examples, it shows **Examples from tests** beside the pin button. Stage any unsaved editor changes first.
2. Click the flask to see the cases and source lines. From a source file, check the test path. If multiple tests might match, open the test you want directly. Choose **Use in chat**. An existing message and its attachments stay available under **Switch drafts** or **Recover unsent prompt**.
3. Review the new **Try** message. Check the file, expected values and inputs before sending. The command appears in the conversation, so avoid sensitive values.
4. Send to run just those examples in a local interpreter. No model is needed for the check. **Protect** saves the selected values for later edits. If the file's tests change, review the saved check and select fresh examples.

For example, a test with `import {sum} from './math.js'` and `test('adds', () => expect(sum(2, 3)).toBe(5))` can offer this message.

```text
Try: src/math.js
sum(2,3) → 5
```

Vela reads a [limited set of synchronous assertions](release-058.md). Many tests use setup or fixtures. If there is no flask, type your own example. A single check can pass while other tests fail.

## Paste a failing example

Suppose `basket.js` contains a function called `sum` that always returns zero. Choose local Qwen3.8 27B in **Auto** and send this message.

```text
Fix basket.js. Only change that file.
Add all the numbers. An empty list should return zero.
For example:
>>> sum([])
0

Failing test
sum([3,5])
Expected: 8
Actual: 0
```

In a large project you can also send just four lines in **Auto** with local Qwen 27B. Use the exact path and the name of the function in the file.

```text
Fix src/clock.js.
minutes(90)
Expected: 1
Actual: 90
```

If the reported result can be reproduced on a supported small script, Vela can [focus on the named file](release-0511.md). A stale report or a more complex module keeps the usual tool workflow.

Use the actual output from the current file. Finish the message with the function call and the two values. Use JSON literals, including double quotes for strings. Omit the transcript starting with `>>>` if you have no working examples to preserve.

For supported functions, **Examples** shows whether the draft passed. Vela can retry a failing repair. A matching example only covers the input you provided. Review the change, test other inputs and use **Protect** for behavior you want to keep across requests. [See which files and reports qualify](release-059.md#scope).

**Run again** checks the expected result on the current draft. **Protect** saves the check for future edits, including any working examples confirmed in the original result. Earlier successful reports from Vela 0.5.9 also work.

## Fix a function

Suppose a function returns the wrong delivery charge at a cutoff. Send a few examples on both sides of the cutoff.

```text
Try: cart.js
shipping(2499) -> 400
shipping(2500) -> 0
shipping(2501) -> 0
```

With a local model selected in Auto or Deep, clear any attachments and finish pending manual edits. On a real mismatch, choose **Fix this**. Check the numbers in the message and send it. Vela tries the examples again. If they now pass, the model stays idle.

When the failure repeats, Vela gives the local model the checked files, the examples and the observed failure. A proposal can make two exact replacements in those files. If the examples still disagree, Vela can try once more from the original draft with the new result. A failed, incomplete or unverifiable proposal leaves your earlier work intact. A successful proposal still needs your review. Focused repairs require a smaller input than checks and can decline large files.

## Protect a check

After a passing **Try** or **Fix this** request, choose **Protect**. Vela confirms the behavior on your current draft, then saves the check for this project. For example, on the starter timer, try this line.

> Try: click "Long break" → see "15:00"

Open another chat in the same project and ask for a new design. Before Vela stages an AI change to a page or a supported module used by a protected check, it runs every protected page check on the proposed draft at 390 and 1,040 pixels. A failure at either width, an unavailable check or a stopped run leaves your previous draft intact. No model call is needed for these checks.

Choose the shield beside the chat title to review the checks or **Remove** one. You can protect up to three checks in each project, shared between pages and functions. Remove a check before intentionally changing the behavior it describes. Checks persist across restarts. Page checks use the original saved steps and have the same limits as **Try**. Function checks apply to their exact file, including in subdirectories. Checks marked **with imports** run whenever the AI changes a supported module. This covers new helpers after a refactor. If a manual change makes a protected example fail, that can also block an unrelated module change. Remove the check or fix the behavior before continuing.

Manual edits, restoring Takes, undoing an edit and applying a draft do not run the checks. Use **Run again** to verify a manual change.

## Check a new page

In an empty project with a local model, try this in Auto or Deep.

> Build a local webpage with a "More" button and "Score 0" under it. Every click adds one. "Reset" should go back to "Score 0". Disable "Reset" whenever the score is zero.

To test a specific interaction during generation, add a **Try** line at the end of the request. Vela uses those exact steps and skips the extra planning call. If the check fails, Vela can attempt a repair and must pass the same steps. Use plain text for the request, without code fences.

For other requests, after the initial checks, Vela can make one extra model call inside the existing turn budget. This call sees the request alone. Vela checks proposed steps against labels in the request, then tries up to 24 steps in a fresh 390-pixel preview. A mismatch can trigger a repair and a repeat of the same steps. If that repair fails, the original staged page stays available. A prediction can be mistaken. Always check the important interactions yourself.

After a successful check, expand **Tried … steps** under that reply. **Run again** repeats those actions on the latest saved or staged versions of the same files at 390 and 1,040 pixels. This is useful after a redesign, a manual edit or a restore. It takes no model tokens and leaves the draft unchanged. The result belongs to that run. It does not update the earlier check or automatically propose a fix. Pages that have moved or now load different files may need a new test.

If no usable steps are available, a small page with a script may still get a startup check. This looks for uncaught errors as the page opens. It says nothing about buttons or later behavior. Missing linked scripts or styles prevent a successful check.

A simple form can also get a sample item and a restart check when the request mentions saving. A changed label confirms only that the screen reacted. Automatic checks work for small, new, self-contained index.html projects with ordinary CSS and JavaScript. Imported modules, existing projects, externally hosted models and Fast mode skip it. The check never writes files to the project. Its input values and results are visible locally in activity details when a mismatch occurs.

## Undo only one reply

**Undo this edit** under the latest editing reply switches the project back to its previous draft. **Redo this edit** returns to the edited version. Other threads share the same files. Chatting doesn't clear the pair. Another change to the draft, applying, discarding, restoring a Take or quitting does. Use Takes to keep alternatives longer. **Undo apply** works separately on saved files.

## Save an alternative with Takes

1. Wait for Vela to finish and stage any open edit. Choose **Project takes** or press **Ctrl+Shift+S**.
2. Name the draft and choose **Save take**. Try another version and save it too.
3. Choose **Restore** on the version you want. **Replace draft** discards current staged edits. Restoring an empty take clears the draft.

Restore requires unchanged original files. Applying edits can make older takes unavailable. Each project holds six takes, up to 2 MiB each and 8 MiB total. **Remove** → **Remove take** permanently deletes a saved take.

## Branch a conversation

Under a completed reply, choose **Continue from here in a new thread**. **Branch · …** copies the conversation through that reply. The original stays in the sidebar. Both threads share the current files, draft, and project memory. Save a take before exploring another design.

## Find the code behind an element

In **Preview**, choose **Select element**, then click the item or press **Esc** to cancel. Its description and up to two likely source locations appear above your message. Hover over a match for an excerpt. Click it to select that line in **Code**.

Generated markup or repeated labels can confuse the search. Even without a match, you can send the selection with your request. Click the attachment to remove it.

## Test a sequence with Replay

1. Open **Preview tools** (•••) → **Replay** → **Record clicks**. The page reloads. Click up to eight controls.
2. Choose **Check text** and click a short, visible result. After eight clicks this step starts automatically. In Still, try clicking **Start** and checking for **Pause**.
3. Choose **Run replay**. Vela reloads the page, repeats the clicks, and shows **Passed** or the first failed step and reason.

Replay skips forms and editable fields. The live preview handles local form events such as Enter, validation and submit. Navigation and external submissions stay blocked. Scripts can use temporary localStorage and sessionStorage, each limited to 4,096 keys and 524,288 UTF-16 code units. Each preview or reload starts fresh. **Clear replay** removes the recording. The latest completed recording stays in memory for its project and page until you clear it, record a replacement, or quit Vela.

## Compare the saved page and your draft

Open an existing page with a staged edit, then **Preview tools** → **Compare changes**. Hold **Hold for original** with the pointer or focus it and hold Space. Release to return to the same draft, including the interaction you were testing. Use **Esc** to close the comparison.

The saved version loads in its own sandbox. It follows the draft’s page scroll position when possible. Form values, nested scroll positions and app state stay separate. A brand new page has no saved version to compare. For two versions of an entirely new page, use Takes.

## Check layout at different widths

Choose **Preview tools** → **Fit check**. Vela loads fresh copies at 320, 390, and 768 pixels plus the current preview width. Findings show the element, width, and estimated clipping or overflow in pixels. Vela can also flag controls missing an accessible name, very small click targets and faint text on simple backgrounds. These hints are not a full accessibility audit. Review intentional scrolling and incomplete checks manually. Choose **Recheck** after edits.

For layout findings or a failed replay, **Send to Vela** adds a report to your message. Review it and press **Enter** to send. Selecting an element or adding a report switches **Chat** to **Auto**.

## Review dependencies before applying

Open **Changes** → **What uses these files?** Click a result to inspect its reference in **Code**. **direct** marks a file using a staged file. **via** names an intermediate file.

The scan checks up to 240 files and lists up to 40 matches. Dynamic imports and custom aliases can escape detection. Check important flows even when the list is empty. **Apply changes** and **Discard** affect staged edits across all threads.

The same panel checks for removed exports that other files still import, along with missing HTML targets such as labels, local links and literal DOM selectors. Click a warning to inspect its location. This additional check is limited to 160 candidate reads, 4 MiB and 32 script blocks. A generated selector can escape detection.

For supported JavaScript and TypeScript edits, **Check** may also flag a lost state field, a spread that overwrites an update, or a stale list position after an item moved. These are review hints. Read the referenced lines and try the interaction yourself before applying.
