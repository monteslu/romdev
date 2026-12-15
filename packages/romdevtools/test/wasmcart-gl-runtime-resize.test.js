// A GL cart that changes its own resolution while it runs (wasmcart SPEC.md
// "Resolution changes", GPU carts) must get frames of the new size, whole.
//
// The cart writes the new size into wc_info_t at the end of a wc_render and
// draws the next frame at it, into its default framebuffer, which on this host
// is the cart host's redirect framebuffer. That framebuffer has to take the
// new size between the two frames. When it kept the size the cart had at
// load, a cart that grew drew its larger frame into the old one and every
// reader (screenshot, frame hash, window) got the bottom-left corner of the
// picture; a cart that checks its frame after a change (cartwheel's Display
// resolution setting) found the old frame and took the setting back.
//
// Fixture: glresize.wasc (test/fixtures/glresize.c, from wasmcart's tests).
// 256x192 at load; pad A asks for 512x384, B for 768x432 (another aspect),
// X for 256x192 again. It paints a red bar across the top, a green bar down
// the left, a white square top-left and a magenta square in the bottom-RIGHT
// corner, at whatever size it is: the far corner says whether the whole frame
// arrived. glresize_dual.wasc is the same cart declaring gpu_api 2 (an
// engine's one cart for GL and WebGPU), run here on GL.

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CartHost } from "wasmcart";
import { WasmcartHost } from "../src/host/WasmcartHost.js";
import { followGpuResize } from "../src/host/wasmcart-gpu-resize.js";

// These need a real GL context; a machine without one skips (see wasmcart-gl.test.js).
import { glStackAvailable } from "romdev-core-host/glOptionalDep.js";
let _glReady = true;
try { await import("webgl-node"); } catch { _glReady = false; }
if (_glReady) _glReady = await glStackAvailable();
const GUARD = _glReady ? {} : { skip: "no usable GL stack here (headless CI) - GL carts cannot load" };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CART = path.join(HERE, "fixtures", "glresize.wasc");
const DUAL = path.join(HERE, "fixtures", "glresize_dual.wasc");

// wasmcart's A/B/X are south/east/west (WasmcartHost translates by position)
const GROW = { south: true };   // 512x384
const WIDE = { east: true };    // 768x432
const SMALL = { west: true };   // 256x192

const at = (f, x, y) => { const i = (y * f.width + x) * 4; return { r: f.pixels[i], g: f.pixels[i + 1], b: f.pixels[i + 2] }; };
const isRed = (p) => p.r > 200 && p.g < 90 && p.b < 90;
const isGreen = (p) => p.g > 200 && p.r < 90;
const isWhite = (p) => p.r > 200 && p.g > 200 && p.b > 200;
const isMagenta = (p) => p.r > 200 && p.b > 200 && p.g < 90;
const isBlue = (p) => p.b > p.r && p.b > p.g && p.b < 100;

/** Every mark of the picture, where a w x h frame has it (f is top-down). */
function picture(f, w, h) {
  const inside = f.width >= w && f.height >= h;
  return {
    size: [f.width, f.height],
    bytes: f.pixels.length === f.width * f.height * 4,
    redTop: inside && isRed(at(f, w >> 1, 4)) && isRed(at(f, w - 5, 4)),
    greenLeft: inside && isGreen(at(f, 4, h >> 1)) && isGreen(at(f, 4, h - 5)),
    whiteTopLeft: inside && isWhite(at(f, (w >> 3) + 24, (h >> 3) + 24)),
    magentaFarCorner: inside && isMagenta(at(f, w - 5, h - 5)) && isMagenta(at(f, w - 28, h - 28)),
    blueMiddle: inside && isBlue(at(f, w >> 1, h >> 1)),
  };
}
const WHOLE = (w, h) => ({ size: [w, h], bytes: true, redTop: true, greenLeft: true, whiteTopLeft: true, magentaFarCorner: true, blueMiddle: true });

/** Hold `pad` for the frame that announces a size, then draw one frame at it. */
function resize(h, pad) {
  h.setInput({ ports: [pad] });
  h.stepFrames(1);
  h.setInput({ ports: [{}] });
  h.stepFrames(1);
}

async function load(cart = CART, options = {}) {
  const h = new WasmcartHost();
  await h.loadMedia({ platform: "wasmcart", path: cart, ...options });
  return h;
}

test("a GL cart that changes size at runtime gets frames of the new size, whole", GUARD, async () => {
  const h = await load();
  try {
    assert.equal(h.status.gpu, "gl");
    h.setInput({ ports: [{}] });
    h.stepFrames(2);
    assert.deepEqual(picture(h.getFramebuffer(), 256, 192), WHOLE(256, 192), "the frame at load");

    resize(h, GROW);
    assert.deepEqual([h.status.fbWidth, h.status.fbHeight], [512, 384], "status reports the new size");
    assert.deepEqual([h.getInfo().width, h.getInfo().height], [512, 384], "the cart host reports the new size");
    assert.equal(h.status.displayAspect, 512 / 384);
    assert.deepEqual(picture(h.getFramebuffer(), 512, 384), WHOLE(512, 384), "the first frame at 512x384");

    // it stays whole on later frames, not only on the first
    h.stepFrames(5);
    assert.deepEqual(picture(h.getFramebuffer(), 512, 384), WHOLE(512, 384), "five frames on");

    // another aspect, then back down
    resize(h, WIDE);
    assert.deepEqual(picture(h.getFramebuffer(), 768, 432), WHOLE(768, 432), "768x432");
    assert.equal(h.status.displayAspect, 768 / 432);
    resize(h, SMALL);
    assert.deepEqual(picture(h.getFramebuffer(), 256, 192), WHOLE(256, 192), "back at 256x192");
  } finally { h.destroy(); }
});

test("a private-context load (the playtest window's path) follows the size too", GUARD, async () => {
  const h = await load(CART, { presentWindow: true });
  try {
    h.setInput({ ports: [{}] });
    h.stepFrames(2);
    resize(h, GROW);
    assert.deepEqual(picture(h.getFramebuffer(), 512, 384), WHOLE(512, 384));
  } finally { h.destroy(); }
});

test("a dual cart (gpu_api 2) run on GL changes size the same way", GUARD, async () => {
  const h = await load(DUAL, { wgpu: false });
  try {
    assert.equal(h.getInfo().gpuApi, 2);
    assert.equal(h.status.gpu, "gl", "the host picked GL");
    h.setInput({ ports: [{}] });
    h.stepFrames(2);
    assert.deepEqual(picture(h.getFramebuffer(), 256, 192), WHOLE(256, 192));
    resize(h, GROW);
    assert.deepEqual(picture(h.getFramebuffer(), 512, 384), WHOLE(512, 384), "the first frame at 512x384");
  } finally { h.destroy(); }
});

test("a side over the limit is refused, once, and the size before it is kept", GUARD, async () => {
  const h = await load();
  try {
    h.setInput({ ports: [{}] });
    h.stepFrames(1);
    // the fixture has one page of memory and fb_ptr 0: a 512x384 frame does
    // not fit behind fb_ptr, which is the software-cart rule, not this cart's
    assert.ok(512 * 384 * 4 > h.cart.memory.buffer.byteLength, "the fixture is smaller than the frame it asks for");
    assert.equal(h.cart._applyResize(512, 384), true);
    const warned = [];
    const warn = console.warn;
    console.warn = (m) => warned.push(String(m));
    try {
      assert.equal(h.cart._applyResize(70000, 384), false, "a side over the limit is refused");
      assert.equal(h.cart._applyResize(512, 9000), false);
    } finally { console.warn = warn; }
    assert.deepEqual([h.getInfo().width, h.getInfo().height], [512, 384]);
    assert.equal(warned.length, 1, "warned once");
  } finally { h.destroy(); }
});

// ── Controls: the same run on a host from before the fix must NOT show the
// picture, or the tests above prove nothing. ────────────────────────────────

const OLD_HOST = typeof CartHost.prototype._applyGpuResize !== "function";

test("control: the pinned CartHost alone keeps its first frame (no picture at the new size)", { ...GUARD, ...(GUARD.skip || OLD_HOST ? {} : { skip: "this wasmcart follows a GPU resize itself" }) }, async () => {
  // Take the fix off this one host: its CartHost is back to the pinned
  // wasmcart's _applyResize. The fixture's 512x384 does not fit behind
  // fb_ptr, so that one refuses the change and the frame stays 256x192 while
  // the cart draws at 512x384.
  const h = await load();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.ok(Object.hasOwn(h.cart, "_applyResize"), "loadMedia installed the fix on this CartHost");
    delete h.cart._applyResize;
    h.setInput({ ports: [{}] });
    h.stepFrames(2);
    resize(h, GROW);
    const f = h.getFramebuffer();
    const p = picture(f, 512, 384);
    assert.deepEqual(p.size, [256, 192], "the frame kept the size at load");
    assert.notDeepEqual(p, WHOLE(512, 384));
    // what a reader gets is the bottom-left corner of the larger picture: its
    // red top bar and magenta far corner are outside the 256x192 frame
    assert.deepEqual({ redTop: isRed(at(f, 128, 4)), magenta: isMagenta(at(f, 251, 187)), greenLeft: isGreen(at(f, 4, 96)) },
      { redTop: false, magenta: false, greenLeft: true }, "a cropped corner of the 512x384 picture");
  } finally { console.warn = warn; h.destroy(); }
});

test("control: taking the numbers without resizing the redirect framebuffer crops the picture", GUARD, async () => {
  // The other half of the old behaviour, the one a cart with enough memory
  // behind fb_ptr met (cartwheel): the size is reported, the framebuffer is
  // not resized. The reported size and the pixels then disagree.
  const h = await load();
  try {
    h.setInput({ ports: [{}] });
    h.stepFrames(2);
    h.cart._glFuncs._setupRedirectFBO = () => {};
    resize(h, GROW);
    assert.deepEqual([h.getInfo().width, h.getInfo().height], [512, 384], "the numbers moved");
    const f = h.getFramebuffer();
    assert.deepEqual([f.width, f.height], [256, 192], "the framebuffer did not");
    assert.notDeepEqual(picture(f, 512, 384), WHOLE(512, 384));
    assert.deepEqual({ redTop: isRed(at(f, 128, 4)), magenta: isMagenta(at(f, 251, 187)) }, { redTop: false, magenta: false });
  } finally { h.destroy(); }
});

test("followGpuResize leaves a CartHost that already follows GPU resizes alone", () => {
  const own = function applyResize() { return "own"; };
  const newer = { _applyResize: own, _applyGpuResize() { return true; } };
  assert.equal(followGpuResize(newer), false);
  assert.equal(newer._applyResize, own);
  assert.equal(followGpuResize(null), false);
  // a software cart on an older CartHost keeps the fb_ptr rule
  const calls = [];
  const older = { info: { gpuApi: 0, width: 4, height: 4 }, usesGL: false, usesWgpu: false, _applyResize(w, h) { calls.push([w, h]); return "software"; } };
  assert.equal(followGpuResize(older), true);
  assert.equal(older._applyResize(8, 8), "software");
  assert.deepEqual(calls, [[8, 8]]);
});
