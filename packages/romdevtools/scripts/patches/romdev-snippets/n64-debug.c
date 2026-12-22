/* romdev live-debug instrumentation for N64 (R4300) - 0.80.0: now a THIN per-core
   shim over the shared romdev_debug.c (the same lib the 10 classic cores link). All
   the watchpoint/readwatch/range/coverage/pcbreak/watchdog state + the host-probed
   romdev_* exports live in the shared lib; this file keeps only the R4300 register
   snapshot + the adapter hooks the core's call sites invoke (write_rdram_dram, the
   pure-interpreter step). Big-endian R4300; RDRAM is mirrored, so addresses are
   masked to the physical window before the shared compare. Appended by
   build-parallel-n64.sh into mupen64plus-core/src/device/r4300/. */
#include <stdint.h>
#include <stdbool.h>
#include "romdev_debug.h"
#include <stdlib.h>

#include "../device.h"
extern struct device g_dev;
static uint32_t cur_pc(void) {
   return *r4300_pc_struct(&g_dev.r4300) ? *r4300_pc(&g_dev.r4300) : 0;
}

/* romdev at-hit register snapshot (R4300) - per-core. Fills the shared
   romdev_snap_regs[] in the romdev_getreg regId order the host's getRegSnapshot
   reads: [0]=v0 [1..4]=a0-a3 [5..8]=t0-t3 [9..12]=s0-s3 [13]=sp [14]=ra [15]=gp
   [16]=fp [17]=lo [18]=pc(low32). The shared lib packs out[1]=19 + out[2..20]. */
static void romdev_n64_snap(int kind){
   int64_t *reg = r4300_regs(&g_dev.r4300);
   int i; for(i=0;i<19;i++) romdev_snap_regs[i]=0;
   romdev_snap_regs[0]=(uint32_t)reg[2];
   romdev_snap_regs[1]=(uint32_t)reg[4]; romdev_snap_regs[2]=(uint32_t)reg[5];
   romdev_snap_regs[3]=(uint32_t)reg[6]; romdev_snap_regs[4]=(uint32_t)reg[7];
   romdev_snap_regs[5]=(uint32_t)reg[8]; romdev_snap_regs[6]=(uint32_t)reg[9];
   romdev_snap_regs[7]=(uint32_t)reg[10]; romdev_snap_regs[8]=(uint32_t)reg[11];
   romdev_snap_regs[9]=(uint32_t)reg[16]; romdev_snap_regs[10]=(uint32_t)reg[17];
   romdev_snap_regs[11]=(uint32_t)reg[18]; romdev_snap_regs[12]=(uint32_t)reg[19];
   romdev_snap_regs[13]=(uint32_t)reg[29]; romdev_snap_regs[14]=(uint32_t)reg[31];
   romdev_snap_regs[15]=(uint32_t)reg[28]; romdev_snap_regs[16]=(uint32_t)reg[30];
   romdev_snap_regs[17]=(uint32_t)*r4300_mult_lo(&g_dev.r4300); romdev_snap_regs[18]=cur_pc();
   romdev_snap_kind=kind;
}

/* RDRAM mirror canon - match the physical window so a host-set $00xxxxxx watch
   catches the mirrored access (and vice versa). */
#define ROMDEV_N64_CANON(x) ((uint32_t)((x) & 0x7FFFFF))

/* ── the call-site adapters the core invokes (named romdev_n64_* so they don't
      collide with the shared lib's own romdev_on_write/on_read/on_dispatch) ───── */

/* write_rdram_dram → romdev_n64_write(address, value). The N64 write path doesn't read
   back the pre-write byte, so cond-watchpoints get oldv=0 (informational; the plain
   watch + range-write still work). */
void romdev_n64_write(uint32_t mem, uint32_t val){
   if(romdev_on_write(ROMDEV_N64_CANON(mem), 0, (unsigned char)val, cur_pc(), 0xFFFFFFFFu))
      romdev_n64_snap(3);
}

/* pure_interpreter step → romdev_n64_step(PC->addr). Returns 1 to FREEZE (the caller
   ends the frame). Asks the shared lib (coverage + watchdog + pc-break/step). */
int romdev_n64_step(uint32_t pc){
   if(romdev_on_dispatch(pc)){
      romdev_n64_snap(romdev_pc_hit_kind()==2 ? 2 : 1);
      return 1;
   }
   return 0;
}

/* End this frame without ending the emulation thread. */
extern int retro_return(bool just_flipping);
void romdev_n64_yield(void){ retro_return(false); }
