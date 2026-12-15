#pragma once
#include "iop/Iop_Spu2.h"
#include <cstring>

// Minimal high-level IOP service for these freestanding EE images.
// The guest supplies four 28-sample looping ADPCM blocks once, then sets
// pitch, pan/volume, ADSR and key events in a command slot for each voice.
// Play!'s emulated SPU2 performs decoding, pitch conversion and mixing.
class SpuMailbox {
  bool ready = false;

public:
  void update(CPs2VmJs& vm) {
    auto* data = vm.m_ee->m_ram + 0x200200;
    auto word = [data](unsigned offset) {
      uint32 result;
      std::memcpy(&result, data + offset, 4);
      return result;
    };
    if (word(0) != 0x32555053) return; // "SPU2" in EE RAM
    auto& chip = vm.m_iop->m_spu2;
    using Core = Iop::Spu2::CCore;
    if (!ready) {
      chip.WriteRegister(Core::CORE_ATTR, 0xC000);
      for (unsigned i=0; i<4; ++i) {
        unsigned address = 0x10000 + 16*i;
        std::memcpy(vm.m_iop->m_spuRam + address, data + 80 + 16*i, 16);
        // Force the supplied block to loop within its own 16 bytes.
        vm.m_iop->m_spuRam[address+1] = 3;
        chip.WriteRegister(Core::VA_SSA_HI + 12*i, 0);
        chip.WriteRegister(Core::VA_SSA_LO + 12*i, address/2);
        chip.WriteRegister(Core::VA_LSAX_HI + 12*i, 0);
        chip.WriteRegister(Core::VA_LSAX_LO + 12*i, address/2);
      }
      ready = true;
    }
    for (unsigned i=0; i<4; ++i) {
      auto off = 16+16*i;
      auto env = word(off+8);
      auto volume = word(off+4);
      chip.WriteRegister(Core::VP_PITCH + i*16, word(off)&0x3FFF);
      chip.WriteRegister(Core::VP_VOLL + i*16, volume&0x3FFF);
      chip.WriteRegister(Core::VP_VOLR + i*16, (volume>>16)&0x3FFF);
      chip.WriteRegister(Core::VP_ADSR1 + i*16, env&65535);
      chip.WriteRegister(Core::VP_ADSR2 + i*16, env>>16);
    }
    if (word(8)&15) chip.WriteRegister(Core::A_KOFF_HI,word(8)&15);
    if (word(4)&15) chip.WriteRegister(Core::A_KON_HI,word(4)&15);
    std::memset(data+4,0,8);
  }
};
