# Vela

Build apps in plain English with a local AI model on Windows. Preview a change, compare it with the saved app and try a fix before it touches your files.

**How fast is local coding?** In an [earlier 25-task benchmark](docs/release-speed.md), Qwen3.8 27B on one RTX 5070 Ti decoded **173.5 tokens/s** with FLYX and passed **19 of 25 tasks**. The tuned CUDA configuration passed 21 at 151.5 tokens/s. These are Vela 0.2 measurements on short prompts. The 0.6.1 download includes FLYX and standard llama.cpp.

[Download the Windows preview](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Setup-0.6.1-x64.exe) · [Release notes and checksums](https://github.com/AssiYT/Vela/releases/tag/v0.6.1)

[![Vela trailer with an illustrated example of a broken Undo control](docs/media/Vela.jpg)](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Wide.mp4)

[Watch the 44-second trailer](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Wide.mp4) · [Watch the vertical short](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Short.mp4)

**0.6.1 is an unsigned public preview for Windows x64.** This release was checked with CPU tests and software rendering. The installer, desktop window and model inference still need a live test on the target machine. Use a copy of important projects. [What we tested and what we missed](docs/release-061.md)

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
