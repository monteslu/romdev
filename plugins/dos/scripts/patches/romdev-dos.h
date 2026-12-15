// Host input arrives between retro_run calls. Merge the held keyboard and
// RetroPad state before generating edges, so a shared key is released once.
#include "keyboard.h"
#include "mouse.h"
#include "regs.h"
#include <emscripten/emscripten.h>

static unsigned char hid[256];
extern "C" EMSCRIPTEN_KEEPALIVE unsigned char* romdev_dos_keyboard() { return hid; }

static const KBD_KEYS usage4[] = {
    KBD_a,KBD_b,KBD_c,KBD_d,KBD_e,KBD_f,KBD_g,KBD_h,KBD_i,KBD_j,KBD_k,KBD_l,KBD_m,
    KBD_n,KBD_o,KBD_p,KBD_q,KBD_r,KBD_s,KBD_t,KBD_u,KBD_v,KBD_w,KBD_x,KBD_y,KBD_z,
    KBD_1,KBD_2,KBD_3,KBD_4,KBD_5,KBD_6,KBD_7,KBD_8,KBD_9,KBD_0,
    KBD_enter,KBD_esc,KBD_backspace,KBD_tab,KBD_space,KBD_minus,KBD_equals,
    KBD_leftbracket,KBD_rightbracket,KBD_backslash,KBD_backslash,KBD_semicolon,
    KBD_quote,KBD_grave,KBD_comma,KBD_period,KBD_slash,KBD_capslock,
    KBD_f1,KBD_f2,KBD_f3,KBD_f4,KBD_f5,KBD_f6,KBD_f7,KBD_f8,KBD_f9,KBD_f10,KBD_f11,KBD_f12,
    KBD_printscreen,KBD_scrolllock,KBD_pause,KBD_insert,KBD_home,KBD_pageup,KBD_delete,
    KBD_end,KBD_pagedown,KBD_right,KBD_left,KBD_down,KBD_up,KBD_numlock,
    KBD_kpdivide,KBD_kpmultiply,KBD_kpminus,KBD_kpplus,KBD_kpenter,KBD_kp1,KBD_kp2,
    KBD_kp3,KBD_kp4,KBD_kp5,KBD_kp6,KBD_kp7,KBD_kp8,KBD_kp9,KBD_kp0,KBD_kpperiod,KBD_extra_lt_gt
};

static void poll_keyboard() {
    static const KBD_KEYS pad[] = {
        KBD_leftctrl, KBD_leftshift, KBD_esc, KBD_enter,
        KBD_up, KBD_down, KBD_left, KBD_right,
        KBD_space, KBD_leftalt, KBD_y, KBD_n,
        KBD_tab, KBD_backspace, KBD_f1, KBD_f2
    };
    static const KBD_KEYS mods[] = {KBD_leftctrl,KBD_leftshift,KBD_leftalt,KBD_NONE,
                                    KBD_rightctrl,KBD_rightshift,KBD_rightalt,KBD_NONE};
    static bool held[KBD_LAST] = {};
    bool down[KBD_LAST] = {};
    for (unsigned i = 0; i < 16; ++i)
        if (input_cb(0, RETRO_DEVICE_JOYPAD, 0, i)) down[pad[i]] = true;
    for (unsigned i = 0; i < sizeof(usage4)/sizeof(*usage4); ++i)
        if (hid[i+4]) down[usage4[i]] = true;
    for (unsigned i = 0; i < 8; ++i)
        if (hid[i+224]) down[mods[i]] = true;
    // Emit modifiers before normal keys for a single-step Shift+letter.
    for (unsigned pass = 0; pass < 2; ++pass)
        for (unsigned i = 1; i < KBD_LAST; ++i) {
            const bool modifier = i >= KBD_leftalt && i <= KBD_rightshift;
            if (modifier != (pass == 0) || held[i] == down[i]) continue;
            KEYBOARD_AddKey((KBD_KEYS)i, down[i]);
            held[i] = down[i];
        }
}

extern "C" EMSCRIPTEN_KEEPALIVE void romdev_dos_pointer(float x, float y, unsigned mask) {
    static unsigned buttons;
    Mouse_CursorMoved(0,0,x,y,false);
    for (unsigned i = 0; i < 2; ++i) {
        const unsigned bit = 1 << i;
        if ((mask ^ buttons) & bit) {
            if (mask & bit) Mouse_ButtonPressed(i);
            else Mouse_ButtonReleased(i);
        }
    }
    buttons = mask;
}

// Called only between emulated frames. The segment base is read separately
// because CS << 4 is not necessarily valid in protected mode.
extern Bitu FillFlags();
extern "C" EMSCRIPTEN_KEEPALIVE const Bit32u* romdev_dos_regs() {
    static Bit32u data[17];
    for (unsigned i = 0; i < 8; ++i) data[i] = reg_32(i);
    data[8] = reg_eip;
    data[9] = FillFlags();
    for (unsigned i = 0; i < 6; ++i) data[10+i] = SegValue((SegNames)i);
    data[16] = SegPhys(cs);
    return data;
}
