import { LibretroHost } from "romdev-core-host/index.js";

const neutral = { ports: [{}] };
const region = "system_ram";
function matches(rule, before, source) {
  switch (rule.on) {
    case "always": return true;
    case "equals": return before !== source && source === rule.value;
    case "change": return before !== source;
    case "rise": return before < source;
    case "fall": return before > source;
  }
}

// One logical tick per core. Keep all source reads ahead of writes. For
// simultaneous actions, apply in rule order (add accumulates, last switch wins).
export async function openMashup(plan) {
  const hosts = new Map();
  let active = plan.active, frame = 0, previous;
  function dispose() {
    for (const host of hosts.values()) host.dispose();
    hosts.clear();
  }
  const read = ref => hosts.get(ref.game).readMemory(region, ref.offset, 1)[0];
  const sources = () => plan.rules.map(r => read(r.from));
  try {
    for (const { id, core, bytes, platform, warmup } of plan.games) {
      const host = new LibretroHost();
      hosts.set(id, host);
      await host.loadCore(core.jsPath, core.wasmPath, { io: false });
      await host.loadMedia({ platform, bytes });
      host.setInput(neutral);
      for (let i = 0; i < warmup; i++) {
        host.stepFrames(1);
        host.state.audioRing.length = 0;
      }
    }
    for (const ref of [...plan.watch, ...plan.rules.flatMap(r => r.to ? [r.from, r.to] : [r.from])]) {
      if (ref.offset >= hosts.get(ref.game).regionSize(region))
        throw Error(ref.game + " offset outside system_ram: " + ref.offset);
    }
    previous = sources();
  } catch (err) {
    dispose();
    throw err;
  }

  function step(input = neutral) {
    if (!hosts.size) throw Error("Mashup disposed");
    frame++;
    for (const [id, host] of hosts) {
      host.state.audioRing.length = 0;
      if (id !== active && plan.pauseInactive) continue;
      host.setInput(id === active ? input : neutral);
      host.stepFrames(1);
    }
    const current = sources(), events = [];
    plan.rules.forEach((r, rule) => {
      const before = previous[rule], source = current[rule];
      if (!matches(r, before, source)) return;
      const event = { frame, rule, before, source };
      if (r.to) {
        const value = r.add === undefined ? (r.set ?? source)
          : Math.max(0, Math.min(255, read(r.to) + r.add));
        hosts.get(r.to.game).writeMemory(region, r.to.offset, Uint8Array.of(value));
        event.written = value;
      }
      if (r.switchTo) active = r.switchTo;
      events.push({ ...event, active });
    });
    // Bidirectional links must not treat our own write as a game event next tick.
    previous = events.length ? sources() : current;
    return { frame, active, events, values: plan.watch.map(read) };
  }

  function run(steps) {
    const samples = [], events = [];
    let frames = 0, eventCount = 0;
    for (const s of steps) for (let i = 0; i < s.frames; i++) {
      const row = step(s.input);
      frames++;
      if (plan.watch.length) samples.push({ frame: row.frame, active, values: row.values });
      eventCount += row.events.length;
      for (const e of row.events) if (events.length < 256) events.push(e);
    }
    return { frames, active, events, omittedEvents: eventCount - events.length, samples };
  }

  function replay() {
    const result = { ...run(plan.steps), branches: [] };
    if (!plan.branches.length) return result;
    const checkpoint = Array.from(hosts.values(), h => [h, h.serializeState()]);
    const origin = { frame, active, previous };
    for (const branch of plan.branches) {
      for (const [host, state] of checkpoint) host.unserializeState(state);
      ({ frame, active, previous } = origin);
      result.branches.push({ id: branch.id, ...run(branch.steps) });
    }
    return result;
  }
  return { step, getHost: () => hosts.get(active), dispose, replay };
}
