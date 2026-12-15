// A GPU cart may change its resolution while it runs (wasmcart SPEC.md
// "Resolution changes", GPU carts): it resizes its frame (the GL default
// framebuffer, or its WebGPU surface) and writes the size into wc_info_t,
// which the cart host re-reads after every wc_render.
//
// wasmcart 0.47.2 follows that on GL (CartHost._applyGpuResize). The CartHost
// this package is pinned to is older: its _applyResize takes the numbers (when
// the fb_ptr bound allows it, which is the software-cart rule and says nothing
// about a GPU frame) and leaves the GL redirect framebuffer, the cart's
// default framebuffer, at the size the cart had at load. A cart that grows
// then draws its larger frame into the old one, so every reader gets the
// bottom-left corner of the picture, and a cart that checks its frame after a
// change (cartwheel's Display resolution setting) finds the host kept the old
// size and takes the setting back.
//
// followGpuResize gives such a CartHost the newer behaviour: the redirect
// framebuffer takes the cart's new size between two frames (its GL names are
// kept and their storage specified again, as at load), so the next frame is
// drawn whole at the new size. A CartHost that already has _applyGpuResize is
// left alone. WebGPU carts configure their own surface, so only the reported
// size moves for them.

/** The largest side of a GPU cart's frame a runtime resize may ask for. The
 *  numbers come from cart memory, so they are bounded before a framebuffer
 *  of that size is allocated (the limit wasmcart 0.47.2 uses). */
export const MAX_GPU_FRAME_SIDE = 8192;

/** The cart's frame is on the GPU: it declares gpu_api 1 or 2 and the host
 *  runs it on GL or WebGPU (a dual cart declares 2 and may run on GL). */
function gpuFrame(cart) {
  const api = cart.info?.gpuApi;
  return (api === 1 || api === 2) && !!(cart.usesGL || cart.usesWgpu);
}

/**
 * Make a loaded CartHost follow a GPU cart's runtime resize.
 * @param {object} cart a wasmcart CartHost, after load()
 * @returns {boolean} true if the behaviour was installed here, false if the
 *   CartHost already has it (wasmcart 0.47.2 and later) or cannot take it
 */
export function followGpuResize(cart) {
  if (!cart || typeof cart._applyResize !== "function") return false;
  if (typeof cart._applyGpuResize === "function") return false;
  const softwareResize = cart._applyResize;
  cart._applyResize = function applyResize(newW, newH) {
    if (!gpuFrame(this)) return softwareResize.call(this, newW, newH);
    const max = this.maxGpuFrameSide ?? MAX_GPU_FRAME_SIDE;
    if (!(newW <= max && newH <= max)) {
      if (!this._resizeRejected) {
        // once: a cart asking every frame must not flood the log
        this._resizeRejected = true;
        console.warn(
          `wasmcart: cart requested a ${newW}x${newH} frame, over this host's `
          + `${max} limit per side; keeping ${this.info.width}x${this.info.height}.`);
      }
      return false;
    }
    this.info.width = newW;
    this.info.height = newH;
    if (this.usesGL && this._glRedirected && this._glFuncs?._setupRedirectFBO) {
      this._glFuncs._setupRedirectFBO(newW, newH);
    }
    return true;
  };
  return true;
}
