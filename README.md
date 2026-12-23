# Vela

Build apps in plain English on Windows. Run a model on your PC, try the result in Preview and review changes before they touch your files.

**Four functions, identical code, 42% less generation time.** On one RTX 5070 Ti and Ryzen 7 9800X3D, Vela Hybrid generated four JavaScript functions in **6.03 seconds**. A conventional 51-layer split took **10.44 seconds**. Both used Qwen3.8 27B and the same seven-token drafts. Both passed all 16 checks.

[![Vela Hybrid generated four functions in 6.03 seconds compared with 10.44 seconds for a 51-layer split](docs/media/Vela.jpg)](https://github.com/AssiYT/Vela/releases/download/v0.6.2-lab.3/Vela-Hybrid-Wide.mp4)

[Download Hybrid for Windows x64](https://github.com/AssiYT/Vela/releases/download/v0.6.2-lab.3/Vela-Hybrid-0.6.2-lab.3-x64.zip) · [Checksums and release notes](https://github.com/AssiYT/Vela/releases/tag/v0.6.2-lab.3) · [44-second trailer](https://github.com/AssiYT/Vela/releases/download/v0.6.2-lab.3/Vela-Hybrid-Wide.mp4) · [Vertical short](https://github.com/AssiYT/Vela/releases/download/v0.6.2-lab.3/Vela-Hybrid-Short.mp4)

## Try Hybrid 24K

1. Extract the entire ZIP and run `Vela.exe`. This is an unsigned experimental build. Use a copy of important projects. The packaged desktop window still needs a live test. The [previous installer](https://github.com/AssiYT/Vela/releases/tag/v0.6.1) remains available.
2. In **Settings**, choose the folder containing `Qwen3.8-27B-UD-Q3_K_XL.gguf`. Model weights are separate.
3. On a supported RTX 5070 Ti, choose **Local engine → Hybrid 24K**. It needs 13,350 MiB of free GPU memory at startup. Choose Standard if the hardware or model layout differs.

Hybrid moves selected feed-forward weights from 17 blocks to the CPU and keeps attention on the GPU. In a separate warm test with 384 output tokens it delivered **32.34 tokens/s** against **20.14** for the same 51-layer control. One of four outputs differed. These short requests exclude model startup.

[Inspect the prompts, timings and generated code or replay the checks offline](bench/hybrid). On three larger project repairs Hybrid passed checkout and saved links but failed to stop a timer at zero. Performance varies with hardware and workload. The [earlier FLYX results](docs/release-speed.md) used different tasks and measured decoding speed separately.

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
