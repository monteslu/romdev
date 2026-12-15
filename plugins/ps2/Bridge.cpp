// Single-threaded Play! adapter for PSMCT32 transfers and GS primitives.
#include "Ps2VmJs.h"
#include "SoftwareGs.h"
#include "SpuMailbox.h"
#include "PS2VM_Preferences.h"
#include "iop/Iop_PadMan.h"
#include "iop/IopBios.h"
#include "ui_libretro/PH_Libretro_Input.h"
#include "ui_libretro/ext/libretro.h"
#include <fstream>
#include <cstring>
#include "AppConfig.h"

fs::path CAppConfig::GetBasePath() const { return "/"; }

static retro_environment_t environment;
static retro_video_refresh_t video;
static retro_audio_sample_batch_t audio;
retro_input_poll_t g_input_poll_cb;
retro_input_state_t g_input_state_cb;
bool libretro_supports_bitmasks = false;
std::map<int, int> g_ds2_to_retro_btn_map;
static CPs2VmJs* vm;
static SpuMailbox mailbox;
static uint32_t pixels[320 * 240];

class SpuOutput : public CSoundHandler {
public:
  void Reset() override {}
  void RecycleBuffers() override {}
  bool HasFreeBuffers() override { return true; }
  void Write(int16* data, unsigned samples, unsigned) override {
    if(audio) audio(data, samples / 2);
  }
};

unsigned retro_api_version() { return RETRO_API_VERSION; }
void retro_set_environment(retro_environment_t cb) { environment = cb; }
void retro_set_input_poll(retro_input_poll_t cb) { g_input_poll_cb = cb; }
void retro_set_input_state(retro_input_state_t cb) { g_input_state_cb = cb; }
void retro_set_video_refresh(retro_video_refresh_t cb) { video = cb; }
void retro_set_audio_sample(retro_audio_sample_t) {}
void retro_set_audio_sample_batch(retro_audio_sample_batch_t cb) { audio = cb; }
void retro_get_system_info(retro_system_info* i) {
  *i = {"Play! EE probe", "1", "elf", false, false};
}
void retro_get_system_av_info(retro_system_av_info* i) {
  const auto width = vm ? static_cast<SoftwareGs*>(vm->GetGSHandler())->width : 128u;
  *i = {{width, width*3/4, 320, 240, 4.f/3}, {59.94, 44100}};
}
void retro_init() {
  const int buttons[] = { RETRO_DEVICE_ID_JOYPAD_UP, RETRO_DEVICE_ID_JOYPAD_DOWN,
    RETRO_DEVICE_ID_JOYPAD_LEFT, RETRO_DEVICE_ID_JOYPAD_RIGHT, RETRO_DEVICE_ID_JOYPAD_SELECT,
    RETRO_DEVICE_ID_JOYPAD_START, RETRO_DEVICE_ID_JOYPAD_Y, RETRO_DEVICE_ID_JOYPAD_X,
    RETRO_DEVICE_ID_JOYPAD_A, RETRO_DEVICE_ID_JOYPAD_B, RETRO_DEVICE_ID_JOYPAD_L,
    RETRO_DEVICE_ID_JOYPAD_L2, RETRO_DEVICE_ID_JOYPAD_L3, RETRO_DEVICE_ID_JOYPAD_R,
    RETRO_DEVICE_ID_JOYPAD_R2, RETRO_DEVICE_ID_JOYPAD_R3 };
  for(unsigned i = 0; i < 16; i++) g_ds2_to_retro_btn_map[PS2::CControllerInfo::DPAD_UP+i] = buttons[i];
}
void retro_unload_game() {
  if(vm) { vm->StopLocal(); delete vm; vm = nullptr; }
}
void retro_deinit() { retro_unload_game(); }
static bool boot() {
  retro_unload_game();
  try {
    vm = new CPs2VmJs();
    mailbox = {};
    CAppConfig::GetInstance().SetPreferenceInteger(PREF_AUDIO_SPUBLOCKCOUNT, 8);
    vm->BootLocal("/probe.elf", [] { return new SoftwareGs(); },
      CPH_Libretro_Input::GetFactoryFunction(), [] { return new SpuOutput(); });
    // The guest has no PS2SDK startup. Pre-open pad 0 in its reserved
    // 128-byte PADMAN area using the same RPC that libpad would send.
    uint32 args[] = {1, 0, 0, 0, 0x200100}, reply[4] = {};
    auto bios = dynamic_cast<CIopBios*>(vm->m_iop->m_bios.get());
    bios->GetPadman()->Invoke(1, args, sizeof(args), reply, sizeof(reply), vm->m_ee->m_ram);
    return true;
  } catch(const std::exception& e) {
    fprintf(stderr, "Play! boot failed: %s\n", e.what());
    retro_unload_game();
    return false;
  }
}
// This probe only boots single-segment images produced by build.mjs. Avoid
// handing unrelated disc files or ELF variants to the HLE loader.
static bool probeImage(const retro_game_info* info) {
  if (!info || !info->data || info->size < 84 || info->size > 2*1024*1024) return false;
  auto p = static_cast<const unsigned char*>(info->data);
  auto word = [p](unsigned pos) {
    uint32_t result;
    std::memcpy(&result, p + pos, sizeof(result));
    return result;
  };
  if (memcmp(p, "\177ELF\1\1\1", 7) || word(16) != 0x00080002 || word(24) != 0x100000 ||
      word(42) != 0x00010020) return false;
  uint32_t ph = word(28);
  if (ph > info->size - 32 || word(ph) != 1 || word(ph+8) != 0x100000) return false;
  uint32_t offset = word(ph+4), size = word(ph+16), memory = word(ph+20);
  return offset <= info->size && size >= 4 && size <= info->size - offset &&
         size <= memory && memory <= 0x100000;
}

bool retro_load_game(const retro_game_info* info) {
  retro_pixel_format fmt = RETRO_PIXEL_FORMAT_XRGB8888;
  if(!environment(RETRO_ENVIRONMENT_SET_PIXEL_FORMAT, &fmt)) return false;
  if(!probeImage(info)) return false;
  std::ofstream file("/probe.elf", std::ios::binary);
  file.write(static_cast<const char*>(info->data), info->size);
  file.close();
  return file.good() && boot();
}
void retro_run() {
  if(!vm) return;
  static_cast<CPH_Libretro_Input*>(vm->GetPadHandler())->UpdateInputState();
  auto* gs = static_cast<SoftwareGs*>(vm->GetGSHandler());
  unsigned previous = gs->width;
  vm->StepFrame();
  mailbox.update(*vm);
  const unsigned width = gs->width, height = gs->height();
  if (width != previous) {
    retro_game_geometry geometry{width, height, 320, 240, 4.f/3};
    environment(RETRO_ENVIRONMENT_SET_GEOMETRY, &geometry);
  }
  CGsPixelFormats::CPixelIndexorPSMCT32 fb(gs->GetRam(), 0, width / 64);
  for(unsigned y = 0; y < height; ++y) for(unsigned x = 0; x < width; ++x) {
    uint32_t p = fb.GetPixel(x, y);
    pixels[y * width + x] = ((p & 255) << 16) | (p & 0xff00) | ((p >> 16) & 255);
  }
  video(pixels, width, height, width * 4);
}
void* retro_get_memory_data(unsigned id) {
  return vm && id == RETRO_MEMORY_SYSTEM_RAM ? vm->m_ee->m_ram : nullptr;
}
size_t retro_get_memory_size(unsigned id) {
  return vm && id == RETRO_MEMORY_SYSTEM_RAM ? PS2::EE_BASE_RAM_SIZE : 0;
}
void retro_reset() { if(vm) boot(); }
unsigned retro_get_region() { return RETRO_REGION_NTSC; }
void retro_set_controller_port_device(unsigned, unsigned) {}
size_t retro_serialize_size() { return 0; }
bool retro_serialize(void*, size_t) { return false; }
bool retro_unserialize(const void*, size_t) { return false; }
void retro_cheat_reset() {}
void retro_cheat_set(unsigned, bool, const char*) {}
