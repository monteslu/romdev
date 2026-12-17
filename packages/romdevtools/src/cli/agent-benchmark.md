# Repeatable game benchmarks

Run each trial in its own fresh directory. Use a configured OpenCode provider and the shared romdev server. Keep the model settings, romdev version and server configuration fixed within a trial series. Run one at a time within your machine's resource limits.

```sh
node src/cli/agent-benchmark.mjs run gbc beacon here/local-coder /tmp/beacon-01
node src/cli/agent-benchmark.mjs run gbc beacon here/local-coder /tmp/beacon-02
node src/cli/agent-benchmark.mjs summary /tmp/beacon-01 /tmp/beacon-02
```

For a starter-level check outside the benchmark, pass the fork’s `testGameplay` object to `build` and inspect the returned checks. The catch route in `romdev-test.json` assumes the Moon Harvest opening pattern. Keep independent task criteria when testing an agent’s edits. Compare the requested binary with a clean build using `output:"verifyDelivery"` before producing any tester exports.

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

## Tracking delivery over time

Compare `previews`, `editedPreviews`, `unchangedStarters`, `deliveries` and `verifiedDeliveries` within each model, task, version and configuration. A delivery must match the independent rebuild byte for byte in the game root, project or default export folder. Verification disables automatic saves so the grader cannot supply a missing ROM. A verified delivery also requires an edit, an input response and a passing reference route. A tracked starter with no changes cannot qualify. Custom games still need task-specific review.

The regular test shards run offline delivery and gameplay regressions. The **Agent benchmark** workflow runs a separate live GBC trial in a disposable container on manual dispatch. To enable Monday and version-tag trials, set the repository variable `ROMDEV_BENCHMARK_MODEL` to a free OpenCode model such as `opencode/nemotron-3.5-super-vl-free`. This sends the synthetic task and tool responses to the provider. The workflow retains aggregate measurements for 90 days. Compare several runs before drawing conclusions about a model.
