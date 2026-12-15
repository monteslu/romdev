// Run against a freshly loaded Prism Relay ELF. Counts are guest RAM values,
// so a frozen game cannot pass by merely delivering video callbacks.
import assert from "node:assert/strict";

export function playPrism(host) {
  const word = offset => Buffer.from(host.readMemory("system_ram", 0x200000 + offset, 4)).readUInt32LE();
  function advance(frames, input = {}) {
    const tick = word(0);
    host.setInput({ ports: [input] });
    host.stepFrames(frames);
    assert.equal(word(0), tick + frames);
  }
  // Vblank publishes the pad state for the following guest frame.
  function pulse(frames, input) {
    advance(frames, input);
    advance(1);
  }
  const delay = 90 - word(0);
  assert.ok(delay > 0 && delay < 90);
  advance(delay);
  assert.equal(word(8), 1);
  pulse(24, { left: true });
  assert.equal(word(4), 8);
  advance(65);
  assert.equal(word(8), 2);
  advance(270);
  assert.equal(word(12), 0);
  pulse(1, { b: true });
  assert.deepEqual([word(4), word(8), word(12)], [32, 0, 3]);
  advance(89);
  const lanes = [-24, 23, 0, 24, 0, -22, 21, -24, 22, 0, -23];
  for (const [i, lane] of lanes.entries()) {
    const dx = lane - (word(4) - 32);
    pulse(Math.abs(dx), dx < 0 ? { left: true } : { right: true });
    advance(89 - Math.abs(dx));
    assert.equal(word(4), 32 + lane);
    assert.equal(word(8), i + 2);
    assert.equal(word(12), 3);
  }
  advance(1);
  const { rgba, width, height } = host.screenshotRgba();
  assert.equal(width, 128);
  assert.equal(height, 96);
  // Cyan victory banner, distinct from the magenta failure state.
  assert.deepEqual([...rgba.slice((36 * width + 40) * 4, (36 * width + 41) * 4)], [68, 247, 244, 255]);
}
