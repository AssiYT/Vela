# Vela 0.5.7

*21 December 2026 · Windows x64*

## Only edit pinned files

If a page looks wrong on a phone, you might want Vela to read the HTML and JavaScript but change only the stylesheet. Attach the stylesheet with **+**, choose **Only edit pinned files**, then describe the change. Review the draft before applying it.

- Auto, Fast and Deep offer the switch when a file is attached. It starts off. Ask and Chat cannot edit. The limit lasts for one submitted request. Vela records the selected paths below that message.
- Vela can still read dependencies. Selecting a preview element may help locate a component, but it does not add that component to the files Vela can change. Web settings and remote model permissions work as before.
- A batch containing an unselected file gets rejected in full. Vela can correct its proposal within the remaining turns. Previously accepted batches on that request can stay staged. A second check compares the actual before and after drafts before accepting any changes.
- You can select up to 100 existing files, including files already staged in the draft. The context window may limit how many files Vela can read. A missing target or a list too large for the available context stops the request. The app preserves a locked unsent draft when switching conversations. Removing the last pin turns the limit off.
- Earlier edits stay in the shared draft. **Apply changes** still writes every item in the review list. Focused repairs use their own check and file selection. Remove attachments before using **Fix this**.

[Step by step](studio.md#limit-edits-to-selected-files) · [Integration tests](../test/edit-integrity.test.mjs)

## Desktop checks

A short notification now appears above the composer. It no longer covers the Send button. The desktop diagnostic attaches a file, turns on the limit, removes the final pin and sends a series of short requests.

Automated tests cover a rejected two-file batch, a corrected second proposal, a new file, a stale pin, a restart, a failed send and a long list of paths. They also check that the user can still inspect an unselected file.

## Measurements

The model and inference engine are unchanged in this build. The [GPU comparison](release-053.md) and [large-project retrieval tests](release-056.md) describe the earlier changes. The [agent comparison](comparison.md) includes the three local agents' results on 43 public exercises. This release adds control over where changes land. It does not claim higher model accuracy or a new decoding speed.
