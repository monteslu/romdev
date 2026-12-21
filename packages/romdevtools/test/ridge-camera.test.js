import test from "node:test";
import assert from "node:assert/strict";
import { view, heights, fox } from "../src/scene/ridge/world.js";

test("Ridge orbit lifts and returns with projected actors and masks in bounds", () => {
  const samples = {};
  const pose = (angle) => {
    const { project } = view(angle, 60, true, null, samples);
    for (const [i, p] of project.entries()) {
      if (!p) {
        assert.equal(heights[i], 255);
        continue;
      }
      assert.ok(p.x >= 0 && p.x < 768 && p.y >= 0 && p.y < 512);
      assert.ok(p.size >= 0 && p.size <= 15 && p.masks.length === 3);
    }
    return { project, depth: samples.depthScale, slope: samples.clipSlope };
  };
  const low = pose(0);
  const mid = pose(15);
  const high = pose(30);
  assert.ok(low.depth < mid.depth && mid.depth < high.depth);
  assert.ok(low.slope < mid.slope && mid.slope < high.slope);
  assert.ok(low.project.some(p => p && p.size > 8));
  assert.ok(high.project.every(p => !p || p.size === 0));
  assert.ok(mid.project.some(p => p && p.masks.some(m => m > 0 && m < 255)));
  assert.ok(Math.abs(pose(45).depth - mid.depth) < 1e-12);
  assert.deepEqual(pose(60).project, low.project);
});

test("Ridge compact fox fits the 24 by 40 pose block at every size", () => {
  for (let size = 0; size < 16; size++) {
    for (let dir = 0; dir < 8; dir++) {
      const still = fox(size, 0, dir);
      assert.equal(still.length, 960);
      assert.ok(still.some(Boolean));
      assert.notDeepEqual(fox(size, 1, dir), still);
      assert.notDeepEqual(fox(size, 2, dir), still);
    }
  }
});

test("Closer cameras preserve the walkable rim, depth masks and seamless orbit", () => {
  const center = 16 * 32 + 16;
  for (const angle of [0, 15, 30, 45]) {
    const plain = view(angle, 60).project;
    for (const zoom of [1.34, 1.7, 2.1]) {
      const camera = view(angle, 60, true, null, null, zoom);
      const span = positions => {
        const target = positions[center + (angle % 30 ? 32 : 1)];
        return Math.abs(positions[center].x - target.x);
      };
      assert.ok(span(camera.project) > span(plain) * (zoom - 0.1));
      for (const [i, p] of camera.project.entries()) {
        assert.equal(Boolean(p), Boolean(plain[i]));
        if (!p) continue;
        assert.ok(p.x >= 24 && p.x < 744 && p.y >= 24 && p.y < 500);
        assert.equal(p.masks.length, 3);
      }
    }
  }
  const orbit = angle => view(angle, 60, true, null, null, 1.7);
  const first = orbit(0), last = orbit(60);
  assert.deepEqual(first.project, last.project);
  assert.ok(Buffer.from(first.light.buffer).equals(Buffer.from(last.light.buffer)));
});
