import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wideDemo } from "../src/analysis/wide/demo.js";
import {
  scanProjection,
  patchProjection,
} from "../src/analysis/wide/projection.js";
import { pluginFor } from "../src/plugins/catalog.js";
import { installed } from "../src/plugins/install.js";

for (const platform of ["ps1", "n64", "dreamcast", "ps2", "psp"]) {
  for (const motion of [false, true])
    test(
      "Hor+ camera " + (motion ? "motion" : "still") + " on " + platform,
      { timeout: 120000 },
      async (t) => {
        const plugin = pluginFor(platform);
        if (plugin && !installed(plugin))
          return t.skip("Optional " + platform + " plugin is not installed");
        const dir = await mkdtemp(join(tmpdir(), "wide-demo-"));
        t.after(() => rm(dir, { recursive: true, force: true }));
        const outputDir = join(dir, "trial");
        const result = await wideDemo({ platform, outputDir, motion });
        assert.equal(result.motion, motion);
        const original = await readFile(result.beforePath);
        const expanded = await readFile(result.afterPath);
        assert.ok(original.length > 1024);
        assert.equal(original.length, expanded.length);
        const { candidates, sourceHash } = scanProjection(original, {
          platform,
        });
        if (platform === "psp") {
          assert.deepEqual(candidates, []);
          assert.ok(original.equals(expanded));
        } else {
          const target = candidates.find(
            (c) => c.offset === result.projection.offset,
          );
          assert.ok(
            target,
            "The projection scanner should find the guest's lens",
          );
          assert.equal(
            original.toString("ascii", target.offset - 4, target.offset),
            "LENS",
          );
          assert.equal(target.kind, "inverseAspect");
          assert.equal(target.value, 0.75);
          const { bytes } = patchProjection(original, {
            platform,
            sourceHash,
            targets: [result.projection],
          });
          assert.ok(!original.equals(expanded));
          assert.ok(
            bytes.equals(expanded),
            "Patching the projection should reproduce the independently compiled image",
          );
        }
        assert.deepEqual(
          result.verifyOptions,
          platform === "psp" ? { native: true } : { anamorphic: true },
        );
        await assert.rejects(wideDemo({ platform, outputDir }), /EEXIST/);
      },
    );
}
