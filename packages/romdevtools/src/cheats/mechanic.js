// Executed only inside the same disposable, read-limited worker used for cheat trials.
import { LibretroHost } from "romdev-core-host/index.js";
import { getCPUState } from "romdev-core-host/cpu-state.js";
import { createHash } from "node:crypto";

const hash = (b) => createHash("sha256").update(b).digest("hex");
const inputs = (steps) =>
  steps.flatMap(({ frames, input }) =>
    Array(frames).fill(input ?? { ports: [{}] }),
  );

export async function observe({ core, bytes, platform, study }) {
  let host;
  const boot = async () => {
    host = new LibretroHost();
    await host.loadCore(core.jsPath, core.wasmPath, { io: false });
    await host.loadMedia({ platform, bytes });
    for (const input of inputs(study.warmup)) {
      host.setInput(input);
      host.stepFrames(1);
      host.state.audioRing.length = 0;
    }
  };
  const step = (input) => {
    host.setInput(input);
    host.stepFrames(1);
    const digest = createHash("sha256");
    for (const samples of host.state.audioRing) digest.update(samples);
    let variantRegisters;
    if (study.registers.length) {
      const { pc, registers } = getCPUState(host, platform);
      const available = { ...registers, pc };
      variantRegisters = Object.fromEntries(
        study.registers.map((k) => {
          if (!Number.isFinite(available[k]))
            throw Error(
              "Select numeric CPU registers from " +
                Object.keys(available).join(", "),
            );
          return [k, available[k]];
        }),
      );
    }
    const media = {
      variantRegisters,
      audio: digest.digest("hex"),
      pixels: hash(host.screenshotRgba().rgba),
    };
    host.state.audioRing.length = 0;
    return media;
  };
  await boot();
  const state = host.serializeState();
  const total = host.regionSize("system_ram");
  const { start, watch, cpuBase } = study;
  const size = Math.min(study.size, total - start);
  if (!(size > 0) || watch.some((o) => o < start || o >= start + size))
    throw Error(
      "Select system_ram offsets within the scan window. Available RAM bytes: " +
        total,
    );
  const memory = () => host.readMemory("system_ram", start, size);
  const restore = () => {
    host.unserializeState(state);
    host.state.audioRing.length = 0;
  };
  const baseline = inputs(study.control),
    branch = inputs(study.variant);
  restore();
  const control = baseline.map((input) => {
    return { ...step(input), ram: memory() };
  });
  const count = new Uint32Array(size),
    first = new Uint32Array(size);
  const trace = [],
    delta = [];
  // Some cores omit pending mixer samples from save states. Recreate the
  // warm host so a prior branch cannot leak its last audio into this one.
  if (platform === "gba") {
    host.dispose();
    await boot();
  }
  restore();
  const initial = memory();
  for (let i = 0; i < branch.length; i++) {
    const media = step(branch[i]);
    const b = memory(),
      a = control[i].ram;
    let changed = 0;
    for (let j = 0; j < size; j++) {
      if (a[j] === b[j]) continue;
      changed++;
      if (!count[j]++) {
        first[j] = i + 1;
        delta.push(j);
      }
    }

    trace.push({
      frame: i + 1,
      changed,
      variantRam: hash(b),
      controlRam: hash(a),
      ...media,
      controlRegisters: control[i].variantRegisters,
      controlPixels: control[i].pixels,
      controlAudio: control[i].audio,
      control: watch.map((o) => a[o - start]),
      variant: watch.map((o) => b[o - start]),
    });
  }
  // Replay the branch for a single write watch. Verify that instrumentation
  // did not change the observed RAM trajectory before associating PCs with it.
  const offset = watch[0] ?? (delta.length ? start + delta[0] : null);
  const writers = new Map();
  let writeLimit = "",
    lost = 0;
  if (offset == null) writeLimit = "No differing bytes or requested offset";
  else if (cpuBase == null || !host.rangeWatchSupported())
    writeLimit = "No verified CPU mapping or range hook";
  else {
    restore();
    for (let i = 0; i < branch.length; i++) {
      host.setInput(branch[i]);
      const w = host.watchRange(cpuBase + offset, cpuBase + offset, "write", 1);
      host.state.audioRing.length = 0;
      if (hash(memory()) !== trace[i].variantRam) {
        writers.clear();
        writeLimit = "Instrumented replay diverged at frame " + (i + 1);
        break;
      }
      lost += w.total - w.stored;
      for (const { pc, address, value } of w.events) {
        const row = writers.get(pc) ?? {
          pc,
          address,
          firstFrame: i + 1,
          firstValue: value,
          hits: 0,
        };
        row.hits++;
        if (writers.size < 128 || writers.has(pc)) writers.set(pc, row);
        else lost++;
      }
    }
  }
  return {
    stateHash: hash(state),
    start,
    size,
    total,
    watch,
    initial: watch.map((o) => initial[o - start]),
    trace,
    changedOffsets: delta.length,
    changes: delta.slice(0, 256).map((j) => ({
      offset: j + start,
      firstFrame: first[j],
      differingFrames: count[j],
      control: control[first[j] - 1].ram[j],
    })),
    writerOffset: offset,
    writers: [...writers.values()].sort((a, b) => b.hits - a.hits),
    lost,
    writeLimit,
  };
}
