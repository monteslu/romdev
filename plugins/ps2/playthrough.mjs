// Run against a freshly loaded Prism Relay ELF. Counts are guest RAM values,
// so a frozen game cannot pass by merely delivering video callbacks.
import assert from "node:assert/strict";

export function checkAudio(host, silent) {
  let samples = 0, left = 0, right = 0, stereo = 0;
  for (const pcm of host.state.audioRing) {
    assert.equal(pcm.length % 2, 0);
    for (let i = 0; i < pcm.length; i += 2) {
      left = Math.max(left, Math.abs(pcm[i]));
      right = Math.max(right, Math.abs(pcm[i + 1]));
      if (pcm[i] !== pcm[i + 1]) stereo++;
      samples++;
    }
  }
  assert.ok(samples > 2000);
  if (silent) assert.equal(left + right, 0);
  else {
    assert.ok(Math.min(left, right) > 1000 && Math.max(left, right) < 32767);
    assert.ok(stereo > samples / 4);
  }
}

function checkTrack(host) {
  const { rgba, width, height } = host.screenshotRgba();
  assert.equal(width, 320);
  assert.equal(height, 240);
  const colors = new Set();
  for (let y = 140; y < 184; y++) {
    for (let x = 110; x < 210; x++) {
      const p = (y * width + x) * 4;
      colors.add((rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2]);
    }
  }
  assert.ok(colors.size > 300, "Gouraud gradients on the ship");
  // The near road's texture has a purple stripe tinted blue by the GS.
  let stripe = 0;
  for (let p = 222 * width * 4; p < rgba.length; p += 4) {
    if (rgba[p] === 51 && rgba[p + 1] === 39 && rgba[p + 2] > 102) stripe++;
  }
  assert.ok(stripe > 100, "Modulated panel texture");
}

export function playPrism(host) {
  checkAudio(host, false);
  checkTrack(host);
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
  assert.equal(width, 320);
  assert.equal(height, 240);
  // Cyan victory banner, distinct from the magenta failure state.
  assert.deepEqual([...rgba.slice((90 * width + 100) * 4, (90 * width + 101) * 4)], [68, 247, 244, 255]);
}
