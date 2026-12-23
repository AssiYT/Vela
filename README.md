# Vela

A Windows workspace for building small apps and playable 3D games in plain English. Describe what you want, try the draft and decide which changes to keep.

[Download the Windows preview](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Setup-0.6.1-x64.exe) · [Play the four examples](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Browser-Games.zip) · [Release notes and checksums](https://github.com/AssiYT/Vela/releases/tag/v0.6.1)

[![Vela trailer, showing a cyan car racing towards a neon city](docs/media/Vela.jpg)](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Wide.mp4)

[Watch the 44-second trailer](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Wide.mp4) · [Watch the vertical short](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Short.mp4)

**0.6.1 is an unsigned public preview for Windows x64.** This release was checked with CPU tests and software rendering. The installer, desktop window and model inference still need a live test on the target machine. Use a copy of important projects. [What we tested and what we missed](docs/release-061.md)

## Play something first

Want to try the games without installing Vela? Extract the examples ZIP and open a game's `index.html` in a modern browser. Use a keyboard. Choose **Watch** to see a winning route.

To build the racing game from the trailer, open **Start your own project** in Vela. Give the empty project a name, leave **Auto** on and send this prompt.

> Make a 3D neon racing game with 4 bots, 6 checkpoints and a cyan car called "Pulse Circuit".

Open **Preview**. Press **W** to accelerate, **A** and **D** to steer and **Space** to boost. Try “Make the car red and add rain.” Choose **Apply** to update the project. Choose **Save app** to export a copy.

Vela's built-in game generator supports racing, treasure hunts, platformers and drone arenas. It uses procedural scenes and a simulated player, so these four paths work without a model download. It cannot build arbitrary game mechanics this way.

## Build an app with a model

Choose a GGUF folder in **Settings** or set up a compatible API endpoint. Then try this request in a new project.

> Make a reading list. I want to add a book, mark it as read, and see how many I have left. Remember my books when I reopen the page.

- Open **Preview** to try your app. Inspect proposed edits in **Review** before applying them.
- Next time you edit a saved app, use **Changes → Try controls**. Vela compares how the saved app and the draft respond. When it finds a repeatable difference, it can sometimes offer a small fix to try in the draft.
- Use **Save app** for self-contained front ends. Choose **Browser file** for a single HTML file or **Windows app** for a folder containing `App.exe`, `app.vela` and notices. Keep the three Windows files together.

[Studio walkthrough](docs/studio.md) · [Coverage and limitations](docs/release-061.md) · [Earlier measurements](docs/results.md)

## Requirements and privacy

- The Windows export uses [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). Offline export does not package backends, account systems, payments or external services.
- Model weights are separate. The optional Qwen 27B download is about 13.15 GB. The packaged llama.cpp build targets NVIDIA CUDA and needs compatible drivers, CUDA 13 cuBLAS and the x64 Visual C++ runtime. The experimental FLYX profile targets one RTX 5070 Ti at 40K with the supported Qwen file. Hardware compatibility and performance vary.
- Local project memory is stored unencrypted on your machine. With a local model and web access off, you can work offline after setup. An API model can receive your prompt, project context, history and tool output. Web search sends queries to external services. Use trusted providers and projects.
- Preview executes project scripts in a restricted frame. Keep credentials outside projects. Review changes and exported files before sharing. Vela does not get unrestricted shell access.

## Run from source

Use Node.js 24 or later. From the project root run the following commands.

```sh
npm ci
npm test
npm run desktop
```

Source builds need a compatible local server or API for general model requests. Set `VELA_LLAMA` to a compatible llama-server executable, `VELA_MODELS` to a GGUF folder, or set `VELA_BASE_URL`, `VELA_MODEL` and `VELA_API_KEY` for a compatible streaming Chat Completions endpoint. Set these in your environment and keep keys out of Git.

To build export support on Windows, install Visual Studio C++ Build Tools and a Windows SDK, then run `pwsh -NoProfile -File scripts/build-app-host.ps1`. The build can fetch the pinned WebView2 SDK or accept the package via `-Package`. To package Vela, prepare the standard engine with `scripts/engine.ps1`, set `VELA_ENGINE` to its relative directory and run `npm run dist`. See [the engine lab](engine-lab/README.md) for experimental builds. This preview includes standard llama.cpp and the FLYX build. The optional tuned llama.cpp executable is omitted.

See [third-party notices](docs/third-party.txt) and the bundled engine licenses. The public repository does not grant an additional open-source license for Vela's original code.
