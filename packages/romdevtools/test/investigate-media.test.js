// A repeatable comparison can still hide a mixer leak between the two branches.
// Check each raw frame within the observation before replaying that observation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildForPlatform } from "../src/toolchains/index.js";
import { investigate } from "../src/analysis/investigate.js";

const read = file => readFile(join(import.meta.dirname, "..", file), "utf8");

async function example(platform) {
  if (platform === "genesis") {
    return { language: "asm", source: await read("examples/genesis/main.s") };
  }
  const lib = "../romdev-platform-gba/share/gba/lib/c";
  return {
    language: "c",
    sources: {
      "main.c": await read("examples/gba/templates/tonc_hello.c"),
      "gba_sfx.c": await read(join(lib, "gba_sfx.c")),
    },
    includes: {
      "arcade.h": await read("examples/gba/templates/arcade.h"),
      "gba_sfx.h": await read(join(lib, "gba_sfx.h")),
    },
  };
}

for (const platform of ["gba", "genesis"]) {
  test(`investigate: identical ${platform} branches preserve mixer, pixels and RAM`, async t => {
    const outputDir = await mkdtemp(join(tmpdir(), "romdev-study-media-"));
    t.after(() => rm(outputDir, { recursive: true, force: true }));
    const path = join(outputDir, "example." + platform);
    const build = await buildForPlatform({ platform, ...await example(platform) });
    assert.equal(build.ok, true, build.log);
    await writeFile(path, build.binary);

    const run = study => investigate({ platform, path, outputDir, study });
    const branch = [
      { frames: 5, input: { ports: [{ start: true }] } },
      { frames: 7, input: { ports: [{ a: true, b: true, right: true }] } },
    ];
    const { id } = await run({ op: "observe", warmup: [{ frames: 117 }], control: branch, variant: branch });
    const { observation } = JSON.parse(await readFile(join(outputDir, id + ".json"), "utf8"));
    assert.equal(observation.trace.length, 12);
    assert.ok(new Set(observation.trace.map(row => row.audio)).size > 2, "expected changing audio");
    for (const row of observation.trace) {
      assert.equal(row.audio, row.controlAudio, "audio frame " + row.frame);
      assert.equal(row.pixels, row.controlPixels, "pixels frame " + row.frame);
      assert.equal(row.variantRam, row.controlRam, "RAM frame " + row.frame);
    }
    const comparison = await run({ op: "compare", parent: id });
    assert.equal(comparison.agrees, true, JSON.stringify(comparison.first));
  });
}
