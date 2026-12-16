# Repeatable game benchmarks

Run each trial in its own fresh directory. Use a configured OpenCode provider and the shared romdev server. Keep the model settings, romdev version and server configuration fixed within a trial series. Run one at a time within your machine's resource limits.

```sh
node src/cli/agent-benchmark.mjs run gbc beacon here/local-coder /tmp/beacon-01
node src/cli/agent-benchmark.mjs run gbc beacon here/local-coder /tmp/beacon-02
node src/cli/agent-benchmark.mjs summary /tmp/beacon-01 /tmp/beacon-02
```

A failed trial exits nonzero. Include its directory in the summary. The summary reads the saved reports without contacting a model. It checks the prompt against the benchmark and groups trials by model, system, task, prompt hash, romdev package version and OpenCode configuration hash. Provider-side inference settings are outside that hash. Avoid combining runs with different settings.

- `passed` requires source edits and a successful final verification. `repaired` counts passes on the automatic recovery attempt.
- `smokePassed` counts successful input-versus-idle checks. `routesChecked` counts final gameplay checks, and `routesPassed` counts successful routes. A game can respond to movement and still fail to reach victory. A starter can pass gameplay without any model edits.
- `generated` totals output tokens. `peakContext` is the largest reported context across the group.
- `failures` identifies failed trials by start time. `compare` returns the full saved details.

## Reproducing a route mismatch

```sh
node src/cli/agent-benchmark.mjs verify gbc /tmp/beacon-01/game /tmp/beacon-check - beacon
```

The beacon checks use the stock NES, Game Boy Color, Genesis and DOS platformer routes. In the verification directory, open `result.json` and inspect `gameplay.failure` for the first failed screen check. Send `gameplay.replay.build` to romdev's build tool and, if present, `gameplay.replay.input` to input in that same session. This replays from boot through the failed checkpoint, including earlier successful phases on the same route. The replay contact sheet helps inspect movement. Re-run verification to check the objective after editing.

A count of 2/5 at Game Boy Color frame 272 means the reference path collected two lights. Compare the pickup coordinates in game.h and landing platforms in main.c with the original jump path. The recovery prompt includes these starter arrays for GBC. A different layout can need different inputs even when playable. The HUD reader recognizes the stock NES and GBC digits 0 through 5, the Genesis five and bright DOS bars. An unreadable glyph or no detectable bars returns null. Changes to fonts, palette, layout or timing can invalidate the probes.
