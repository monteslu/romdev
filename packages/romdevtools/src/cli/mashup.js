import { dirname, resolve } from "node:path";
import { initResampler, resampleS16Stereo } from "romdev-audio-resampler";
import { readBounded } from "../cheats/discover.js";
import { createMashup, mashup } from "../analysis/mashup.js";

const help = `romdevtools mashup demo <new-directory>
romdevtools mashup run <plan.json> [new-report-directory]
romdevtools mashup play <plan.json>

ROM paths are relative to the plan file. Play uses live controller input instead
of steps and branches. Use trusted games. Close the window to quit.
For the rule format see platform({op:'doc',platform:'romhacking',name:'lab'}).`;

export async function readPlan(file) {
  const plan = JSON.parse((await readBounded(file, 256 * 1024)).toString("utf8"));
  if (!Array.isArray(plan?.games)) throw Error("Expected a mashup plan with games");
  for (const game of plan.games) {
    if (!game?.path || typeof game.path !== "string") throw Error("Each game needs a ROM path");
    game.path = resolve(dirname(file), game.path);
  }
  return plan;
}

// Present one controller and audio device to the normal playtest loop. A
// switch can change both the framebuffer shape and the native sample rate.
export async function interactiveHost(session) {
  if (!await initResampler()) throw Error("Cannot initialize mashup audio");
  let paused = false, input = { ports: [{}] }, frameCount = 0;
  const state = { audioRing: [] };
  return {
    state,
    get status() {
      return { ...session.getHost().status, audioSampleRate: 48000, paused, frameCount };
    },
    getFramebuffer: () => session.getHost().getFramebuffer(),
    screenshot: () => session.getHost().screenshot(),
    pause() { paused = true; },
    resume() { paused = false; },
    setInput(next) { if (next.ports) input = { ports: next.ports }; },
    stepFrames(n) {
      if (paused) return 0;
      for (let i = 0; i < n; i++) {
        session.step(input);
        frameCount++;
        const host = session.getHost();
        const rate = host.status.audioSampleRate || 48000;
        const blocks = host.state.audioRing;
        if (!blocks.length) continue;
        const pcm = Buffer.concat(blocks.map(b => Buffer.from(b.buffer, b.byteOffset, b.byteLength)));
        const out = resampleS16Stereo(pcm, rate, 48000);
        state.audioRing.push(new Int16Array(out.buffer, out.byteOffset, out.length / 2));
        // Limit backlog if SDL has no audio device.
        if (state.audioRing.length > 16) state.audioRing.shift();
        blocks.length = 0;
      }
      return n;
    },
  };
}

export async function mashupMain(args) {
  const [op, file, outputDir] = args;
  if (!op || op === "--help" || op === "-h") return console.log(help);
  if (!file || args.length > (op === "run" ? 3 : 2)) throw Error(help);
  if (op === "demo") {
    const { mashupDemo } = await import("../analysis/mashup-demo.js");
    console.log(JSON.stringify(await mashupDemo(file)));
    return;
  }
  if (!["play","run"].includes(op)) throw Error(help);
  const plan = await readPlan(file);
  if (op === "run") {
    console.log(JSON.stringify(await mashup({ plan, outputDir })));
    return;
  }
  const { playtest } = await import("../playtest/playtest.js");
  const session = await createMashup(plan);
  try {
    const host = await interactiveHost(session);
    const window = await playtest({ host, title: "Romdev Mashup" });
    await window.closed;
  } finally {
    session.dispose();
  }
}
