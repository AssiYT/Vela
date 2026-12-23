# Screen repair replay

From the source folder with dependencies installed, run `node bench/screen-repairs/replay.cjs`. An optional first argument specifies the Electron executable. The replay uses the checked-in synthetic sources and saved drafts. It does not start a language model, use a GPU for rendering or require internet access.

The two projects each contain many similar screens. The archive retains the relevant source graph per case, input values, a reference edit, the recorded drafts and prompt hashes. Seeds 171 and 624 cover the first project. Seeds 537 and 822 cover the second. The pilot was a development version of the controller. See [release notes](../../docs/release-0516.md) for what changed afterwards.

The runner checks the fixture digest, bundles the provided sources with esbuild, and mounts the resulting controls in a hidden sandboxed Chromium window. For each input it verifies the labels and hit area, invokes the DOM button, and compares the stored value, update count and input mutation against the reference. It checks adjacent controls against the original. A successful attempt requires a nonempty edit within the relevant view, handler or helper and a match on every target input. Unedited attempts score zero. Negative controls deliberately disable or hide a button.

The JSX adapter supplies native buttons and a small synchronous state store. There is no React runtime, external stylesheet or server. This is a replay of archived edits. It cannot regenerate a model reply, measure current GPU speed or tell you how a new controller would perform on different prompts.
