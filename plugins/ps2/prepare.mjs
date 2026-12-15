// Adapt Play!'s browser VM for the synchronous libretro host. Run on a fresh
// pinned checkout. Every edit checks its anchor so upstream drift fails early.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
function patch(file, changes) {
  const path = join(root, "Source", file);
  let data = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  for (const [from, to] of changes) {
    if (data.split(from).length !== 2) throw Error("Unexpected Play! source in " + file + ": " + from);
    data = data.replace(from, () => to);
  }
  writeFileSync(path, data);
}
patch("PS2VM.h", [["void Initialize();", `void Initialize();
  void StepFrame();
  void BootLocal(const char*, CGSHandler::FactoryFunction, CPadHandler::FactoryFunction, CSoundHandler::FactoryFunction);
  void StopLocal() { DestroyImpl(); DestroyVM(); }`]]);
patch("PS2VM.cpp", [
  ["void CPS2VM::EmuThread()\n{\n\tCreateVM();", `void CPS2VM::EmuThread() {}
void CPS2VM::BootLocal(const char* file, CGSHandler::FactoryFunction gs, CPadHandler::FactoryFunction pad, CSoundHandler::FactoryFunction sound)
{
  CAppConfig::GetInstance().SetPreferenceBoolean(PREF_PS2_LIMIT_FRAMERATE, false);
  CreateVM();
  CreateGsHandlerImpl(gs);
  CreatePadHandlerImpl(pad);
  CreateSoundHandlerImpl(sound);
  Reset();
  m_ee->m_os->BootFromFile(file);
  ResumeImpl();`],
  ["m_frameLimiter.BeginFrame();\n\twhile(1)", `m_frameLimiter.BeginFrame();
}

void CPS2VM::StepFrame()
{
  while(true)`],
  ["std::this_thread::sleep_for(std::chrono::milliseconds(100));", "return;"],
  ["m_cpuUtilisation = CPU_UTILISATION_INFO();", "m_cpuUtilisation = CPU_UTILISATION_INFO();\n\t\t\t\t\t\treturn;"],
]);
// Execute GS commands inline. No GS worker is available to service mailboxes.
patch("gs/GSH_Null.h", [["\tCGSH_Null() = default;", "\tCGSH_Null() : CGSHandler(false) {}"]]);
patch("gs/GSHandler.cpp", [
  ["m_mailBox.SendCall(function, waitForCompletion);", "function();"],
  ["m_mailBox.SendCall(std::move(function));", "function();"],
]);
const cmake = join(root, "Source/ui_js/CMakeLists.txt");
const project = readFileSync(cmake, "utf8");
const proxies = project.match(/-sEXPORTED_FUNCTIONS=\[.*?('_EmptyBlockHandler'.*?)\]/)[1];
const exports = "api_version init deinit set_environment set_video_refresh set_audio_sample set_audio_sample_batch set_input_poll set_input_state get_system_info get_system_av_info load_game unload_game run reset serialize_size serialize unserialize cheat_reset cheat_set get_memory_data get_memory_size get_region set_controller_port_device".split(" ").map(n => "'_retro_" + n + "'");
writeFileSync(cmake, project.slice(0, project.indexOf("if(NOT TARGET ui_shared)")) + `
add_executable(playprobe_libretro Bridge.cpp Ps2VmJs.cpp ../ui_libretro/PH_Libretro_Input.cpp)
target_link_libraries(playprobe_libretro PRIVATE PlayCore)
target_link_options(playprobe_libretro PRIVATE
  "--bind" "-sMODULARIZE=1" "-sEXPORT_ES6=1" "-sENVIRONMENT=node"
  "-sALLOW_TABLE_GROWTH" "-sALLOW_MEMORY_GROWTH" "-sINITIAL_MEMORY=268435456"
  "-sWASM_BIGINT" "-sFORCE_FILESYSTEM" "-sINVOKE_RUN=0"
  "-sEXPORTED_FUNCTIONS=['_malloc','_free',${exports},${proxies}]"
  "-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','addFunction','removeFunction','HEAPU8','HEAPU16','HEAPU32','HEAP16','HEAP32','HEAPF32','UTF8ToString','stringToUTF8','lengthBytesUTF8','getValue','setValue','FS']")
`);
