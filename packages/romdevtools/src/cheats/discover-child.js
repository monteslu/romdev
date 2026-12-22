// A single trial owns the core, its in-memory cartridge, and all SRAM.
// The parent owns the watchdog. A blocked retro_run cannot service JS timers.
import { LibretroHost } from "romdev-core-host/index.js";
import { createHash } from "node:crypto";
import { lookupSite } from "./redirect.js";

function digest(data) {
  return createHash("sha256").update(data).digest("hex").slice(0, 24);
}

async function run({
  core,
  platform,
  bytes,
  map,
  state,
  warmup,
  steps,
  codes,
  scan,
  watch,
  capture,
  bank,
  clipStart,
  pinned,
}) {
  const host = new LibretroHost();
  await host.loadCore(core.jsPath, core.wasmPath, { io: false });
  await host.loadMedia({ platform, bytes });
  function step(input) {
    host.setInput(input);
    host.stepFrames(1);
    return host.state.audioRing.splice(0);
  }
  if (!state) {
    for (const s of warmup) for (let i = 0; i < s.frames; i++) step(s.input);
    state = host.serializeState();
  }
  host.unserializeState(state);
  host.state.audioRing.length = 0;
  codes.forEach((code, i) => host.setCheat(i, code, true));
  const ramSize = host.regionSize("system_ram");
  if (watch.some((o) => o >= ramSize)) throw Error("Watch offset outside available system_ram");
  const ram = () => host.readMemory("system_ram", 0, ramSize);
  const seen = new Set(),
    sites = [],
    changed = new Set(),
    frames = [];
  const gb = platform === "gb" || platform === "gbc";
  let previous = ram(),
    lost = 0,
    cursor = 0,
    image;
  const clip = [];
  let clipBytes = 0;
  const status = { coreFps: host.status.coreFps, audioSampleRate: host.status.audioSampleRate };
  if (scan) host.setTrace({ capacity: 65536, registers: true });
  for (const s of steps)
    for (let i = 0; i < s.frames; i++) {
      const sound = step(s.input);
      const f = host.screenshotRgba(),
        memory = ram();
      // Only pixels and PCM cross back to the video encoder. Never give the
      // disposable emulator write permission or permission to launch FFmpeg.
      if (clipStart && frames.length + 1 >= clipStart && clip.length < 90) {
        clipBytes += f.rgba.byteLength + sound.reduce((n, b) => n + b.byteLength, 0);
        if (clipBytes <= 24 * 1024 * 1024) clip.push({ f, sound });
      }
      const audio = createHash("sha256");
      for (const chunk of sound) audio.update(chunk);
      const pixels = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, f.width * f.height);
      const row = {
        flat: pixels.every((v) => v === pixels[0]),
        behavior: digest(memory),
        visual: [f.width, f.height, digest(f.rgba)].join("/"),
        audio: audio.digest("hex").slice(0, 24),
        values: watch.map((offset) => memory[offset]),
      };
      if (scan) {
        for (let k = 0; k < Math.min(map.ramSize, ramSize) && changed.size < 256; k++) {
          if (memory[k] !== previous[k]) changed.add(k + map.ramBase);
        }
        previous = memory;
        const trace = host.readTrace(cursor);
        cursor = trace.to;
        lost += trace.lost;
        for (let k = 0; k < trace.pc.length && sites.length < 128 && seen.size < 65536; k++) {
          const address = trace.pc[k];
          if ((pinned !== undefined && address !== pinned) || seen.has(address)) continue;
          seen.add(address);
          const db = trace.regs?.db?.[k];
          if (platform === "snes" && db !== undefined && (db & 127) >= 64 && db !== 126) continue;
          const site = lookupSite(platform, bytes, map, address, gb ? (bank ?? 1) : undefined);
          if (!site) continue;
          const index =
            site.kind === "read-x"
              ? trace.regs?.x?.[k]
              : site.kind === "read-y"
                ? trace.regs?.y?.[k]
                : undefined;
          sites.push({ ...site, index, db, frame: frames.length + 1 });
        }
      }
      frames.push(row);
      if (capture === frames.length) image = host.screenshot().pngBase64;
    }
  host.dispose();
  return { frames, image, clip, status, ...(scan ? { state, sites, changed: [...changed], lost } : {}) };
}

process.once("message", async (job) => {
  try {
    const result = job.study ? await (await import("./mechanic.js")).observe(job) : await run(job);
    process.send({ result }, () => process.exit(0));
  } catch (e) {
    process.send({ error: String(e.message).slice(0, 500) }, () => process.exit(1));
  }
});
