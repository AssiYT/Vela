# Customized game replay coverage

Run `node --test test/game-explore.test.mjs` from the Vela source folder. The four CPU-only tests check legal inputs, serialized replay, equivalent headings, cosmetic edits, optional abilities, damage, alternate outcomes and timer expiry. Only the bundled rules plan inputs. The isolated preview receives fixed controls, so an edited pilot cannot steer around a fault.

## Local measurements

The original 32 rule edits ran at seeds 23233, 1, 71, 1729, 2147483647, 33, 1593 and 517924. Default settings used three stages and enabled double jump for platform games. Detections rose from 240 to 256 of 256 edit-seed pairs. A separate local check of 16 new edits across eight other seeds rose from 83 to 127 of 128. It missed a backward dash near the outer quest boundary once. Across 80 simulations with changed hints and cosmetic fields, none reported a difference.

A separate 32-design experiment tested changes to movement, scoring and controls. Each positive case had an independent input sequence demonstrating changed gameplay. It exposed false alerts for equivalent angles and misses after idle or repeated taps. After comparing facing directions and adding a resume sequence, the probe detected 160/160 changes with 0/96 false alarms. A fresh set using different seeds and rules detected 128/128 changes with 0/64 false alarms. These are counts of selected edit-design pairs. They cannot establish general error rates.

For the full development measurements, run these commands from the original workspace’s `work/play118` folder. The lab uses the saved previous probe, local test fixtures and the candidate source. It stays in the development workspace.

```sh
node bench.mjs mutations
node holdout.mjs
node designs.mjs
node designs.mjs --fresh
node timing.mjs
```

Default per-mode medians were 5.7–11.6 ms for planning and reference replay and 6.0–11.1 ms for the simulated draft. The largest observed serialized plan plus reference was under 264 KiB. These Node measurements exclude pilot recording, compilation, desktop startup and rendering. The earlier Electron results in [the benchmark notes](README.md) cover the previous probe.

## Desktop limits

The package includes `server/**/*`. The probe source grew from 3,274 to 9,453 bytes. A five-stage design allows up to 36,000 recorded ticks, 27,982 generic ticks including timer expiry and 10,642 extra scenario ticks. At 20 ticks per summary, even allowing for partial windows, fewer than 3,800 rows fit comfortably in the existing eight-digit response. The seven observation groups and duration code are unchanged.

The 2 MiB compiler input limit includes the generated probe and imported draft modules. A large custom dependency graph can exhaust that budget. The desktop preview retains its 8 MiB transfer limit and 5.6-second audit timeout. An inconclusive preview cannot establish a match. Packaged size and desktop timing still require a separate build and Electron run.
