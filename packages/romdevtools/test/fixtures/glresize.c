/*
 * glresize: a GL cart (gpu_api 1) that changes its own resolution at runtime
 * (SPEC.md "Resolution changes", GPU carts).
 *
 * It starts at 256x192. A frame that sees a pad 0 button held picks a size:
 *   A (bit 0)  512x384      B (bit 1)  768x432      X (bit 2)  256x192
 * and writes it into wc_info_t at the END of that wc_render: the host
 * re-reads the size after every wc_render and gives the cart a default
 * framebuffer of the new size, so the NEXT frame draws at it.
 *
 * Every frame draws, at the size it is drawn in:
 *   - a RED bar across the TOP edge, a GREEN bar down the LEFT edge,
 *   - a WHITE square in the TOP-LEFT corner,
 *   - a MAGENTA square in the BOTTOM-RIGHT corner,
 * on dark blue. A host that kept the first framebuffer shows a cropped
 * corner of the larger frame: no magenta at the far corner, and the red bar
 * is not at the top.
 *
 * Built a second way with -DDUAL (glresize_dual.wasc): the same cart
 * declaring gpu_api 2 and importing a WebGPU function it never calls on a GL
 * host, as a dual cart (SPEC.md "WebGPU") that the host runs on GL: an
 * engine's one cart for both APIs. Load it with { wgpu: false }.
 *
 * Rebuild: WASI_SDK=<wasi-sdk> sh test/fixtures/glresize.build.sh
 */
#include "wasmcart.h"

__attribute__((import_module("gl"), import_name("glClearColor")))
extern void glClearColor(float r, float g, float b, float a);
__attribute__((import_module("gl"), import_name("glClear")))
extern void glClear(uint32_t mask);
__attribute__((import_module("gl"), import_name("glEnable")))
extern void glEnable(uint32_t cap);
__attribute__((import_module("gl"), import_name("glDisable")))
extern void glDisable(uint32_t cap);
__attribute__((import_module("gl"), import_name("glScissor")))
extern void glScissor(int x, int y, int w, int h);
__attribute__((import_module("gl"), import_name("glViewport")))
extern void glViewport(int x, int y, int w, int h);

#ifdef DUAL
/* what makes the module a WebGPU cart to the host; reached only when the host selected WebGPU, which the tests
 * never do for this fixture (it has no WebGPU renderer) */
__attribute__((import_module("env"), import_name("wgpuCreateInstance")))
extern void *wgpuCreateInstance(const void *descriptor);
#define WC_HOST_FLAG_GPU_WGPU_BIT 0x02
#endif

#define GL_COLOR_BUFFER_BIT 0x4000
#define GL_SCISSOR_TEST     0x0C11

static wc_info_t info;
static wc_pad_t pads[4];
static wc_time_t time_info;
static wc_host_info_t host_info;
static int W = 256, H = 192;

static void fill_rect_topdown(int x, int y_top, int w, int h, float r, float g, float b) {
    glScissor(x, H - (y_top + h), w, h);
    glClearColor(r, g, b, 1.0f);
    glClear(GL_COLOR_BUFFER_BIT);
}

__attribute__((export_name("wc_get_info")))
wc_info_t* wc_get_info(void) {
    info.version = WC_ABI_VERSION;
    info.width = (uint32_t)W;
    info.height = (uint32_t)H;
    info.fb_ptr = 0;
#ifdef DUAL
    info.gpu_api = 2;
#else
    info.gpu_api = 1;
#endif
    info.input_ptr = (uint32_t)pads;
    info.time_ptr = (uint32_t)&time_info;
    info.host_info_ptr = (uint32_t)&host_info;
    info.flags = 0;
    return &info;
}

__attribute__((export_name("wc_init")))
void wc_init(void) {
#ifdef DUAL
    if (host_info.flags & WC_HOST_FLAG_GPU_WGPU_BIT) wgpuCreateInstance(0);
#endif
}

__attribute__((export_name("wc_render")))
void wc_render(void) {
    glViewport(0, 0, W, H);
    glDisable(GL_SCISSOR_TEST);
    glClearColor(0.05f, 0.05f, 0.20f, 1.0f);
    glClear(GL_COLOR_BUFFER_BIT);
    glEnable(GL_SCISSOR_TEST);
    fill_rect_topdown(0, 0, W, H / 8, 1.0f, 0.1f, 0.1f);             /* red, top */
    fill_rect_topdown(0, 0, W / 8, H, 0.1f, 0.9f, 0.1f);             /* green, left */
    fill_rect_topdown(W / 8 + 8, H / 8 + 8, 32, 32, 1.0f, 1.0f, 1.0f); /* white, top-left */
    fill_rect_topdown(W - 32, H - 32, 32, 32, 1.0f, 0.1f, 1.0f);     /* magenta, bottom-right */
    glDisable(GL_SCISSOR_TEST);

    /* the size for the next frame, announced now */
    uint32_t b = pads[0].connected ? pads[0].buttons : 0;
    if (b & 1) W = 512, H = 384;
    else if (b & 2) W = 768, H = 432;
    else if (b & 4) W = 256, H = 192;
    info.width = (uint32_t)W;
    info.height = (uint32_t)H;
}
