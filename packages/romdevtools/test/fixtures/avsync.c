/*
 * avsync - the frame({op:'video'}) fixture: a moving "kart" whose screen box
 * and world position the cart publishes as debug fields, and a cue that lights
 * a small corner square and starts a tone burst on the SAME frame.
 *
 * Rebuild (needs emcc + the wasmcart repo checkout for the headers):
 *   emcc avsync.c -O2 -I<wasmcart>/include -s STANDALONE_WASM=1 --no-entry \
 *     -s EXPORTED_FUNCTIONS='["_wc_init","_wc_render","_wc_get_info","_wc_debug_state"]' \
 *     -s ERROR_ON_UNDEFINED_SYMBOLS=0 -o avsync.wasm
 *   npx wasmcart-pack --wasm avsync.wasm --name avsync -o avsync.wasc
 *
 * Contract the tests rely on:
 *   - 320x240 XRGB8888, 48 kHz stereo F32, exactly 800 samples a frame.
 *   - The kart (28x16, orange) drives a loop in a 1000x700 world; the camera
 *     follows it most of the way, so it moves on screen and stays on it. Left/right on the pad
 *     widen or narrow the loop, so a different schedule gives other frames.
 *   - Debug fields: kart.box (I32 x, y, w, h in screen pixels), kart.world
 *     (F32 x, y, 0: the kart's middle), cam.vp (F32 4x4 column-major: world to
 *     clip, ndc y up), cue.on (I32 1 on a cue frame), cue.count, frame.
 *   - A cue every 90 frames from frame 45: the 20x20 square at (290,10) goes
 *     white for 4 frames (small and slow: well under the flash bounds) and a
 *     1 kHz burst plays for the same 4 frames; silence otherwise.
 */
#include "wasmcart.h"
#include "wc_cart.h"
#include <math.h>

#define WIDTH 320
#define HEIGHT 240
#define RATE 48000
#define SPF (RATE / 60)
#define AUDIO_CAP 4096

static uint32_t framebuffer[WIDTH * HEIGHT];
static float audio_ring[AUDIO_CAP * 2];
static uint32_t audio_write_cursor;
static wc_pad_t pads[4];
static wc_time_t time_info;
static wc_info_t info;
static wc_host_info_t host_info;

static int32_t frame_no;
static int32_t kart_box[4];
static float kart_world[3];
static float cam_vp[16];
static int32_t cue_on, cue_count, cue_left;
static float loop_r = 1.0f, tone_phase;

WC_DEBUG_FIELDS(
    WC_DBG_ARR("kart.box", kart_box, WC_DBG_I32, 4),
    WC_DBG_ARR("kart.world", kart_world, WC_DBG_F32, 3),
    WC_DBG_ARR("cam.vp", cam_vp, WC_DBG_F32, 16),
    WC_DBG("cue.on", cue_on, WC_DBG_I32),
    WC_DBG("cue.count", cue_count, WC_DBG_I32),
    WC_DBG("frame", frame_no, WC_DBG_I32)
)

__attribute__((export_name("wc_get_info")))
wc_info_t *wc_get_info(void) {
    info.version = WC_ABI_VERSION;
    info.width = WIDTH;
    info.height = HEIGHT;
    info.fb_ptr = (uint32_t)framebuffer;
    info.audio_ptr = (uint32_t)audio_ring;
    info.audio_cap = AUDIO_CAP;
    info.audio_write_ptr = (uint32_t)&audio_write_cursor;
    info.input_ptr = (uint32_t)pads;
    info.time_ptr = (uint32_t)&time_info;
    info.host_info_ptr = (uint32_t)&host_info;
    info.flags = WC_FLAG_AUDIO_F32 | WC_FLAG_DEBUG;
    info.audio_sample_rate = RATE;
    return &info;
}

__attribute__((export_name("wc_init")))
void wc_init(void) { audio_write_cursor = 0; }

static void rect(int x, int y, int w, int h, uint32_t c) {
    for (int r = y; r < y + h; r++) {
        if (r < 0 || r >= HEIGHT) continue;
        for (int k = x; k < x + w; k++) if (k >= 0 && k < WIDTH) framebuffer[r * WIDTH + k] = c;
    }
}

__attribute__((export_name("wc_render")))
void wc_render(void) {
    uint32_t b = pads[0].buttons;
    if (b & WC_BTN_LEFT) loop_r -= 0.004f;
    if (b & WC_BTN_RIGHT) loop_r += 0.004f;
    if (loop_r < 0.4f) loop_r = 0.4f;
    if (loop_r > 1.3f) loop_r = 1.3f;

    float t = frame_no * 0.021f;
    float wx = 500.0f + 330.0f * loop_r * cosf(t), wy = 350.0f + 210.0f * loop_r * sinf(t * 1.3f);
    /* the camera follows the kart most of the way: the kart moves on screen too, and stays on it */
    float camx = 340.0f + (wx - 500.0f) * 0.8f, camy = 230.0f + (wy - 350.0f) * 0.8f;
    kart_world[0] = wx, kart_world[1] = wy, kart_world[2] = 0;
    for (int i = 0; i < 16; i++) cam_vp[i] = 0;
    cam_vp[0] = 2.0f / WIDTH, cam_vp[12] = -2.0f * camx / WIDTH - 1.0f;
    cam_vp[5] = -2.0f / HEIGHT, cam_vp[13] = 2.0f * camy / HEIGHT + 1.0f;
    cam_vp[10] = 1, cam_vp[15] = 1;

    /* the ground: a grid that scrolls with the camera */
    for (int y = 0; y < HEIGHT; y++) {
        int gy = (int)(y + camy);
        for (int x = 0; x < WIDTH; x++) {
            int gx = (int)(x + camx);
            uint32_t c = (gx % 40 == 0 || gy % 40 == 0) ? 0x00405060 : 0x00202a33;
            framebuffer[y * WIDTH + x] = c;
        }
    }
    int sx = (int)floorf(wx - camx), sy = (int)floorf(wy - camy);
    kart_box[0] = sx - 14, kart_box[1] = sy - 8, kart_box[2] = 28, kart_box[3] = 16;
    rect(kart_box[0], kart_box[1], 28, 16, 0x00ff8a1e);
    rect(kart_box[0] + 4, kart_box[1] + 6, 20, 4, 0x00301008);

    /* the cue: square and burst start on the same frame */
    if (frame_no >= 45 && (frame_no - 45) % 90 == 0) { cue_left = 4; cue_count++; }
    cue_on = cue_left > 0;
    rect(290, 10, 20, 20, cue_on ? 0x00ffffff : 0x00303030);

    for (int i = 0; i < SPF; i++) {
        float s = 0;
        if (cue_on) {
            s = 0.3f * sinf(tone_phase * 6.2831853f);
            tone_phase += 1000.0f / RATE;
            if (tone_phase >= 1.0f) tone_phase -= 1.0f;
        }
        uint32_t idx = (audio_write_cursor % AUDIO_CAP) * 2;
        audio_ring[idx] = s, audio_ring[idx + 1] = s;
        audio_write_cursor++;
    }
    if (cue_left > 0) cue_left--;
    if (!cue_left) tone_phase = 0;
    frame_no++;
}
