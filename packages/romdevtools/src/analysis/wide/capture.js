import { open } from "node:fs/promises";
import { dcLiveTrial } from "./dc-live.js";
import { LibretroHost } from "romdev-core-host/index.js";
import { ensureCore } from "../../cores/registry.js";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";

export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

export async function imageHash(path, max = 128 * 1024 * 1024) {
  const f = await open(path, "r");
  try {
    const stat = await f.stat();
    if (!stat.isFile() || !stat.size || stat.size > max)
      throw Error("Invalid replay file size");
    const hash = createHash("sha256");
    for await (const chunk of f.createReadStream({
      autoClose: false,
      end: stat.size - 1,
    }))
      hash.update(chunk);
    return hash.digest("hex");
  } finally {
    await f.close();
  }
}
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
  livePatch,
}) {
  if (
    expected &&
    (await imageHash(path, platform === "dreamcast" ? 2 ** 31 : undefined)) !==
      expected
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
    const tick = livePatch ? dcLiveTrial(host, livePatch) : null;
    let frame = 0;
    const shots = [];
    for (const step of steps) {
      host.setInput(replayInput(step.input));
      for (let i = 0; i < step.frames; i++) {
        const live = tick?.(frame + 1);
        host.stepFrames(1);
        host.state.audioRing.length = 0;
        frame++;
        if (!frames.includes(frame)) continue;
        const file = resolve(dir, label + "-" + frame + ".png");
        const { pngBase64, width, height } = host.screenshot();
        const data = Buffer.from(pngBase64, "base64");
        await writeFile(file, data, { flag: "wx" });
        shots.push({
          ...(live ? { live } : {}),
          frame,
          file,
          width,
          height,
          hash: digest(data),
        });
      }
    }
    return shots;
  } finally {
    host.dispose();
  }
}
