# Replay the public browser games

The 0.6.1 release includes four self-contained HTML games. This optional CPU test checks the actual exported scripts against the built-in rules. It refuses to run a game whose SHA-256 digest differs from the release fixture. Keep that check in place. JSDOM is not a security boundary.

Extract the [games ZIP](https://github.com/AssiYT/Vela/releases/download/v0.6.1/Vela-Browser-Games.zip) into a temporary directory. From the repository root, use Node 24 or later.

```sh
npm ci --prefix bench/browser-games --ignore-scripts
node bench/browser-games/replay.mjs "path/to/Browser Games"
```

Pass the directory containing **Start here.html** and the four game folders. No model or Electron launch is required. The simulation forces software rendering, presses Play, tests pause, resume and restart, replays recorded keyboard inputs and checks the end of each stage. The expected total is 24 stage replays across eight sessions.

The test executes the exact bundled script body in strict mode with a synthetic clock. It does not validate browser module loading, layout, sound, touch input, the Windows launcher or real-time performance.
