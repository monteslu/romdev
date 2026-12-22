import { readBounded } from "../../cheats/discover.js";
import { LibretroHost } from "romdev-core-host/index.js";
import { ensureCore } from "../../cores/registry.js";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";

export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

// Open each replay independently. Never restore a state from a different build.
export function replayInput(input) {
  // LibretroHost otherwise retains the previous axes when they are omitted.
  return { ports: [0, 1].map((i) => ({ axes: {}, ...input?.ports[i] })) };
}
export async function captureWide({
  platform,
  path,
  steps,
  frames,
  dir,
  label,
  expected,
}) {
  if (
    expected &&
    digest(await readBounded(path, 128 * 1024 * 1024)) !== expected
  )
    throw Error("Replay image changed since selection");
  const core = await ensureCore(platform);
  if (!core) throw Error("No core for " + platform);
  const host = new LibretroHost();
  try {
    const { hwRender, noderawfs, proxied, systemDir, coreOptions } = core;
    await host.loadCore(core.jsPath, core.wasmPath, {
      platform,
      hwRender,
      noderawfs,
      proxied,
    });
    await host.loadMedia({
      platform,
      path: resolve(path),
      systemDir,
      coreOptions,
    });
    let frame = 0;
    const shots = [];
    for (const step of steps) {
      host.setInput(replayInput(step.input));
      for (let i = 0; i < step.frames; i++) {
        host.stepFrames(1);
        host.state.audioRing.length = 0;
        frame++;
        if (!frames.includes(frame)) continue;
        const file = resolve(dir, label + "-" + frame + ".png");
        const { pngBase64, width, height } = host.screenshot();
        const data = Buffer.from(pngBase64, "base64");
        await writeFile(file, data, { flag: "wx" });
        shots.push({ frame, file, width, height, hash: digest(data) });
      }
    }
    return shots;
  } finally {
    host.dispose();
  }
}
