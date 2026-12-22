
/* ── romdev: R4300 register snapshot (appended by build-parallel-n64.sh) ──────
 * EMSCRIPTEN_KEEPALIVE so LTO doesn't strip it (nothing calls it internally).
 * out[0..31]=GPR reg[0..31] low32, out[32]=LO, out[33]=HI, out[34]=PC(PC->addr).
 * romdev's getCPUState reads this via host.getMipsRegs(). */
#include <emscripten.h>
EMSCRIPTEN_KEEPALIVE void romdev_mips_regs_get(unsigned int *out)
{
   int64_t *reg = r4300_regs(&g_dev.r4300);
   int i;
   for (i = 0; i < 32; i++) out[i] = (unsigned int)reg[i];
   out[32] = (unsigned int)*r4300_mult_lo(&g_dev.r4300);
   out[33] = (unsigned int)*r4300_mult_hi(&g_dev.r4300);
   out[34] = (*r4300_pc_struct(&g_dev.r4300) ? *r4300_pc(&g_dev.r4300) : 0);
}
