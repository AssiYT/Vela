# Project memory and file search

Vela can carry a project convention from one thread to another and find a function in a file outside the file list. It does this by searching two local indexes and fitting selected excerpts into the model’s current context window. When individual terms are common, the source index can also try up to three combinations to find files containing both terms. Existing indexes support this without a rebuild. **Retrieval is bounded.** A relevant detail can be missed, clipped or misunderstood.

## Give Vela a rule it can use

1. Open **Project memory** in the sidebar. Add one specific convention, such as “Aurora delays are measured in seconds and capped at 47 seconds. Keep the existing minutes-to-seconds conversion.”
2. Choose **Prioritize** for a rule that matters across the project. Use **When relevant** for a detail tied to a particular feature. A short note with the exact function or screen name is easier to find.
3. In a new thread in the same project, ask “In `calculateAuroraDelay`, apply our saved limit and preserve the function signature.” Check **Recall** and **Read** in the activity stream. Recall reports candidates. Read shows which files Vela opened.
4. Review the draft and try a boundary case before applying it. If retrieval misses a file, use **Reindex** after external edits, name an exact symbol or quoted UI label, or pin the file from **Code**.

The latest request takes precedence over a saved convention. Past requests and prior changes are historical clues. The prompt tells the model to verify those against current code. Notes do not grant permission to run extra tasks or tools.

## Finding the right version

For a visual change, quote a short label from the screen and name the file if you know it. For example, “Change the ‘Ready in’ message in screens/ticket.js and keep the seconds calculation consistent.” Vela can use the label to choose a relevant line inside a long file, then look for the matching implementation. An attached file takes priority. Staged text can be retrieved before you apply it, including after a restart.

An exact relative path can work beyond the 2,000 listed files, even before indexing finishes. The same workspace access limits still apply. In the [0.5.1 project test](release-051.md#keep-the-right-subject-after-a-search), both intended files were staged and the six examples passed.

Name the actual symbol or put a button’s exact label in quotes. Vela can prioritize one matching pinned rule among many notes. It also reserves room for fresh source matches when older change records mention several files. For supported JavaScript and TypeScript, the first selection can include both an exported definition and a likely caller. A large file may be excerpted around a label or use of an imported name.

Memory search filters unrelated pins. Clear the query to see recent notes again. If another window deleted a note while you were editing it, save the text as a new note. Check conflicting instructions manually. Vela does not merge them automatically.

## What survives a restart

| Record | What Vela retains | How to manage it |
|---|---|---|
| Note | Your filtered text, up to 2,000 characters. Pinned notes get priority. | Add, edit, pin, unpin or forget in Project memory. |
| Past request | Up to 800 characters of filtered request text from eligible completed turns, with links to files changed in the draft when available. | Forget the individual record. Discarding a draft leaves its request record. |
| Applied change | Up to 800 characters describing an applied draft, usually taken from its request, plus eligible file paths. | Undo removes the matching applied-change record when tracked. Its earlier request may still exist. |
| Source index | Project-relative paths, file metadata and hashed lookup terms for names, definitions, imports, labels and references. | Reindex after changes or clear the project memory. |

Automatic records can link up to 32 paths within a combined 2,048-byte allowance. The panel lists the latest 80 records and returns up to 50 for a search, with prioritized notes first. The indexes are scoped to a project. Threads in the same project share its draft and memory.

### Forgetting and pausing

- **Forget** removes the selected memory’s text, paths and search terms. An identifier remains to prevent the same record from being reimported. A separate record containing the same fact can still match.
- **Clear project memory** removes this project’s remembered records and clears its source index. If memory stays enabled, Vela can rebuild the source index and collect new records on subsequent activity.
- **Memory off** pauses automatic recall and recording, cancels queued or active scans, and keeps previously committed records. A scan already committing can finish. You can still manage notes manually. Turn memory off before clearing if you want indexing to stay paused.

**The original chats, project files, pending edits and undo data are separate.** Forgetting or clearing memory leaves them intact. Recent messages from the active thread can still supply an old fact. Start a new thread to omit that conversation. Neither action guarantees forensic erasure from the device or backups.

### Long histories

For one explicit code name, Vela can prioritize a recent applied change if repeated references in the project history and a current indexed path agree. It also looks for related phrases to retain older exceptions. Pinned instructions still take priority. Historical entries can disagree, so the current file is the best way to verify what the app actually does. Searching the Memory panel and choosing notes for the model use separate rankings.

In a synthetic replay with 96,000 background records, 72 of 72 requested facts reached the model input, up from 24. Median lookup fell from 58.82 ms to 10.55 ms. This fixture repeatedly mentions the same identifiers, and the gain may be smaller in other projects. The test checked retrieval, not whether a model used each fact correctly.

## Where retrieval stops

| Stage | Limits and behavior |
|---|---|
| File list and literal scan | Up to 2,000 text files, a 32 MiB disk scan budget and 10,000 visited entries. Staged text takes precedence. The workspace collects up to 50 lines per literal. After merging extra matches, the agent sends at most 20 lines per query, subject to space. |
| Background source index | Up to 100,000 candidate files or 500,000 visited entries, with up to 24 path segments and 512 KiB per text file. Per-file term limits can drop some symbols. **Scan limit reached** means coverage is partial. |
| Source lookup | The worker indexes disk files incrementally. A lookup weighs up to 12 query terms, probes up to 48 matches per term and category, and checks file metadata for the top 40 candidates. The agent requests up to six paths per lookup. |
| Project records | SQLite full-text search uses up to 24 terms to rank identifiers, word fragments and linked paths. For a request, Vela asks for up to 12 records, skips recent duplicate requests and keeps up to six after deduplication. Many pinned notes can crowd out other matches. |
| Initial context | Up to seven file hints from memory and source lookup join normal ranking and file pins. Vela considers up to eight initial files. Large files can be excerpted. A linked memory can be skipped if none of its paths is among the files read. |
| Note excerpts | A pinned note can contribute up to 1,200 UTF-8 bytes of text. Other records contribute up to 450 bytes each. The combined memory section has its own budget, starting at up to 1,800 bytes and growing with larger windows outside Fast mode. |
| Recent conversation | With the base budget or Fast mode, Vela considers the latest six messages. Expanded budgets can consider up to 20. Recent messages have a separate byte limit. |

Opening a project or sending a request can trigger a background refresh, normally at most once per 90 seconds. Applying, undoing, re-enabling memory or pressing **Reindex** requests a fresh scan. Changed files can disappear from results until the scan catches up. The worker reuses unchanged entries. The editor checks live files before staging, applying and undoing.

The source index searches names and words. It can miss synonyms, generated code and references that require understanding the program. A larger model window gives excerpts more room but leaves the retrieval limits in place.

## Privacy and file safety

The Windows desktop profile defaults to `%APPDATA%\Vela\workspace`. A development server uses its own `data` folder. `VELA_DATA` overrides the location. Keep this folder private.

- `history.json` contains chats, tool details, pending file contents and the prior contents needed to undo the last apply. `recall.sqlite` stores remembered prose and linked paths. These are readable on disk.
- `source-index/` contains SQLite databases with paths, metadata and hashed terms. Common identifiers can be guessed. Hashing provides no confidentiality guarantee.
- The source worker excludes hidden paths, common dependency and build folders, private and AppData subfolders, recognized credentials, links, binary data and oversized files. The private and AppData exclusions apply to indexing. Ordinary workspace tools can still see supported files in those subfolders. Open a narrowly scoped project folder.
- Memory filters skip recognized credentials, fenced code and some pasted logs. They can miss sensitive text or remove useful material. Keep secrets out of prompts and notes. If you choose a remote model, relevant conversation, memory and file excerpts can be sent to that provider.
- Edits stay staged until **Apply**. The most recent apply can be undone after restart if no draft is pending and its saved checkpoint still matches. External modifications can block apply or undo. Multi-file rollback is best effort. Keep backups or use version control.

## Evidence from this PC

**Saved-note coding trial.** An isolated 2,401-file TypeScript fixture placed `zz-last-module.ts` beyond the 2,000-file list. The test saved one prioritized 47-second rule, restarted the service and asked Qwen 3.8 27B to apply it without repeating the value.

In the [first run](product.json), Vela found both the note and the file. The model asked for confirmation and staged nothing. After the prompt separated user-saved constraints from historical requests, the [retest](product-retest.json) staged one edit to the intended file. It capped the converted value at 47 and left the original file untouched. An isolated QuickJS evaluation passed all five inputs, including two cases the original failed. This single replay demonstrates the workflow. It does not establish a general success rate or isolate the effect of the prompt change.

**Storage and lookup tests.** All 36 dedicated workspace, recall and source-index tests passed in the expanded suite on Windows with Node 26.14.0 and an AMD Ryzen 7 9800X3D. These synthetic tests used no model.

| Test | Result |
|---|---|
| 10,000 applied-change records | Inserts and selected lookups together took 811–1,530 ms across three serial runs. The test found the exact requested filename, checked project separation, cleared every record and confirmed the deletion after reopening. |
| Original 2,003-file fixture | A background scan took 1,103 ms initially and 173 ms on an unchanged refresh. All files were reused. Median lookup across 25 warm queries was 0.81 ms. The definition ranked first despite 2,001 references. The test also found the label, import and path. |
| Expanded 2,004-file fixture in the source package | The test added an event handler and followed a button label to the handler and then the function definition. The scan took 1,081 ms initially and 118 ms on an unchanged refresh. Median warm lookup across 25 queries was 0.48 ms. These tiny files are a favorable workload. |

**Batched literal searches.** The [workspace benchmark](../bench/workspace.mjs) compares three independent searches against one pass for the same three queries using the same installed implementation. Each timed sequence lists files, reads four, searches for three sparse terms, stages one edit, lists again and discards. It checks matching output and alternates execution order over seven pairs. File opens are counted separately.

| Synthetic project | Sequential median | Batched median | File opens |
|---|---:|---:|---:|
| 320 files, 1.96 MiB | 354.00 ms | 130.99 ms | 966 → 326 |
| 1,800 files, 24.87 MiB | 2,157.68 ms | 808.83 ms | 5,406 → 1,806 |

This sequence ran about **2.7× faster** with batching. The benefit depends on several searches arriving in one tool round. A common term can hit the result cap quickly. These timings exclude inference, source indexing, the interface and the time to finish a real coding task.

### Reproduce the local measurements

Run these commands from the Vela source folder using Node 26. The tests and benchmark create temporary fixtures. They require no model, API key or network access.

```powershell
node --test --test-concurrency=1 test/workspace.test.mjs test/recall.test.mjs test/source-index.test.mjs
node bench/workspace.mjs 7
```

The [separate coding trial](../bench/product.mjs) requires the local 27B checkpoint and Vela’s installed dependencies. Its recorded results above are independent of these two commands.
