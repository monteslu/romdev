import {ridgeTargets} from "../scene/ridge/targets.js";
import { starterIntent } from "./starter-guide.js";
import { pluginFor, plugins } from "../plugins/catalog.js";
// Discoverability is independent of installed payloads. Keep this module free
// of host/toolchain imports so clients can orient before opening a session.
import { CORES } from "../cores/registry.js";

export function supportedSystems(cores = CORES) {
  return "Supported systems include those needing extra packages. Approved plugins install on first use. " +
    Object.entries(cores).map(([id, core]) => {
      const name = core.displayName.split(" (")[0];
      return name === id ? name : id + "=" + name;
    }).join(", ") + ". Also runs wasmcart and jsgame.";
}

export const toolSummary = {
  catalog: "Search tasks, get tool help, recover session status",
  platform: "All supported systems, plugin status, toolchains and hardware guides. resolve installs an approved release.",
  examples: "New game? Use op=list with platform and query (gameplay idea). Use returned fork with name and absolute path. For repairs read the existing project. Continue show with offset=nextOffset. slim:false restores detail.",
  build: "Built-in compiler and emulator. Compile, run and save the ROM together. Use output=run, path and the requested outputPath. Use fork.testGameplay for checks. Compare the saved file with output=verifyDelivery.",
  loadMedia: "Load a ROM, disk, game or cart in the built-in emulator",
  frame: "Screenshot PNG or stepAndShot (inline:true or path), advance frames, record MP4 with audio, verify output or measure timing",
  input: "Controller, keyboard, mouse, sequences with review checks and contact sheets, reactive bots",
  host: "Play live, pause, resume, reset or unload",
  playtest: "Open a playable window for a human",
  state: "Save, restore and compare states, SRAM and disk files",
  recordSession: "Sample screenshots and memory over time. For MP4 use frame op=video",
  regression: "Capture or check a golden reference",
  cpu: "Read CPU registers, set a register or call a routine",
  memory: "Read, write, search and compare RAM",
  symbols: "Look up symbols, addresses and program structure",
  breakpoint: "Break on execution, reads or writes",
  watch: "Trace memory, PC, DMA and copies",
  runUntil: "Advance to a debugger condition",
  disasm: "Disassemble, find references, decompile or recompile",
  decomp: "Manage matching decompilation and skill updates",
  background: "Inspect tilemaps, layers and render state",
  tiles: "Read or preview tile graphics",
  sprites: "Inspect, capture and extract sprites",
  palette: "Read live colors and platform palettes",
  importArt: "Import assets from editor files or ROMs",
  encodeArt: "Create pixel sprites, PNG tiles, palettes, tilemaps, playable GLB scenes, Ridge adventures and 3D turntables",
  encodeAudio: "Generate music, cues and instrument samples or convert sound to platform formats",
  audioDebug: "Inspect sound chips or record audio",
  videoDebug: "Inspect video hardware and registers",
  wasm: "Inspect cart ABI, debug state, events and exports",
  files: "Read, write and list files",
  cheats: "Cheat codes, ROM hacking lab, ISO mods, mashups and 16:9 widescreen",
  romPatch: "Patch ROM bytes, pointers, headers and graphics",
  assembleSnippet: "Assemble short code snippets to bytes",
  cart: "Identify, extract and wrap cartridge or disk formats",
  pack: "Package wasmcart or jsgame projects",
  text: "Find, learn and encode game text",
  feedback: "Record and review romdev feedback",
};

export const nextActions = {
  screenshot: 'frame({"op":"screenshot","inline":true})',
  play: 'input({"op":"press","button":"start","frames":2})',
  video: 'frame({"op":"video","frames":480,"path":"/absolute/game.mp4"})',
};

export const firstSteps = [
  "Use romdev first. NEVER install a host compiler, assembler, linker, emulator or debugger for game development. These are built in. Use build, loadMedia, cpu, memory, breakpoint and watch.",
  "Use frame for screenshots and video. Never write your own capture, compiler, emulator, debugger or asset tools for supported tasks.",
  'Before making a helper, try catalog({"op":"search","query":"your task"}) or catalog({"op":"help","tool":"frame"}).',
  "PNG via " + nextActions.screenshot + ' or frame({"op":"stepAndShot","frames":60,"path":"/absolute/game.png"}).',
  "MP4 with audio via " + nextActions.video + ". recordSession samples images and memory.",
  supportedSystems(),
  'On demand: dreamcast, dos, psp, ps2, nds, saturn, amiga, mac, atari5200, atari800. See platform({"op":"list","slim":true}). Edit rules first. Build output=run to outputPath or .romdev/game.<ext>. Check with output=verifyDelivery, path and outputPath.',
  'Target guide platform({"op":"doc","platform":"nes","name":"mental_model","slim":true}). Page via offset and limit.',
  'Run existing projects first. For new games use examples({"op":"list","platform":"nes","query":"gameplay idea"}) and fork one. Keep identifiers. After small edits use build({"output":"run","platform":"nes","path":"/absolute/project"}) for a screenshot. Fix errors first.',
  'Build with fork.testGameplay or play:{steps,review}. Check gameplay.passed or review.passed and review.diagnostics. For visual regression use review.baseline="record", then replay with those hashes.',
  'Benj Edwards BX3D: fork nes/3d or encodeArt stage scene3d. Use ridge or sprint (20 builds each), flight (NES/Atari 2600).',
  'Debug with cpu({"op":"read"}) and memory({"op":"regions"}). Convert PNG graphics with encodeArt, music with encodeAudio. Check fps with frame({"op":"timing","frames":120}).',
  'Test input({"op":"sequence","steps":[{"input":{"ports":[{"right":true}]},"frames":20}],"review":{"expect":["changed"],"inline":true}}). Check motion with review.track on a unique player pixel {x,y} and expect ["right"]. Verify victory, loss and restart. Try encodeArt({"stage":"pixel","intent":"homebrew","preset":"comet","inline":true}) or encodeAudio({"target":"gbc","preset":"glide"}).',
  'Drive input with ' + nextActions.play + '. Open playtest({}) for a human. Use host({"op":"play","seconds":60}) for live playback.',
  'After losing context use catalog({"op":"status"}). For debugging, assets or music use platform({"op":"doc","platform":"guide","name":"debugging"}) or substitute assets or music. Before a ROM hack read the romhacking playbook.',
].join("\n");

// Examples use template paths. Search only returns data and never calls a tool.
const tasks = [
  ["frame", "screenshot screenshots screen shot capture png look at game grab screen see picture snapshot framebuffer preview", {op:"screenshot", path:"/absolute/game.png"}],
  ["frame", "advance step frames then screenshot stepandshot", {op:"stepAndShot", frames:60, inline:true}],
  ["frame", "record video mp4 footage movie clip gameplay with audio sound recording", {op:"video",frames:480,path:"/absolute/game.mp4"}],
  ["frame", "performance benchmark timing fps", {op:"timing", frames:120}],
  ["recordSession", "timeline sample screenshots memory every interval", {frames:120,sampleEvery:30,outputDir:"/absolute/shots"}],
  ["build", "build compile compiler assemble assembler link linker toolchain run source code cc65 sdcc rgbds sgdk gbdk nasm gcc", {output:"run",platform:"nes",path:"/absolute/project"}],
  ["build", "export save deliver binary artifact cartridge rom file", {output:"run",platform:"nes",path:"/absolute/project",outputPath:"/absolute/game.nes"}],
  ["build", "verify delivery stale compare rebuild checksum sha256", {output:"verifyDelivery",platform:"nes",path:"/absolute/project",outputPath:"/absolute/game.nes"}],
  ["input", "visual regression baseline hashes", {op:"sequence",steps:[{frames:30,input:{ports:[{right:true}]}}],review:{baseline:"record"}}],
  ["build", "platformer pickups victory defeat restart", {output:"run",platform:"nes",path:"/absolute/project",verify:"platformer"}],
  ["loadMedia", "emulate emulator boot launch load play rom", {platform:"nes",path:"/absolute/game.nes"}],
  ["input", "controller press button simulate player gamepad start", {op:"press",button:"start",frames:2}],
  ["wasm", "debug snapshot wildcard fields selected changed only deltas", {op:"debugState",fields:["player.*"],changedOnly:true}],
  ["input", "assertions assert field event until trace", {op:"sequence",steps:[{frames:60}],trace:{fields:["cw.tick"],until:{field:"cw.tick",atLeast:30}}}],
  ["platform", "cartwheel simulation replay checkpoint rollback branching scrub divergence minimize reload", {op:"doc",platform:"guide",name:"wasmcart"}],
  ["input", "automate scripted inputs sequence playtesting automated playtest test gameplay controls stuck visual review contact sheet", {op:"sequence",steps:[{frames:30,input:{ports:[{right:true}]}}],review:{expect:["changed"],inline:true}}],
  ["cheats", "mod iso rebuild injection mips remap controller patch composition physics regression", {op:"mod",platform:"ps2",path:"/absolute/game.iso",plan:{action:"scan"}}],
  ["cheats", "widescreen wide horizontal fov camera projection frustum cropping hor 16:9 pnach", {op:"widescreen",platform:"dreamcast",path:"/absolute/game.elf",plan:{action:"scan"}}],
  ["cheats", "lab romhacking rom hacking edits sweep compare patch experiments ips", {op:"lab",platform:"nes",path:"/absolute/game.nes",outputDir:"/absolute/new-lab",plan:{steps:[{frames:30,input:{ports:[{a:true}]}}],redirect:{limit:4}}}],
  ["cheats", "mashup mashups shared health inventory link games cross console switch", {op:"mashup",demo:true,outputDir:"/absolute/new-relay"}],
  ["cheats", "cheat cheats game genie redirect lookup table pointer discovery experiment", {op:"discover",platform:"snes",path:"/absolute/game.sfc",strategy:"redirect",trials:8}],
  ["encodeArt", "bx3d water jetski racer sprint reef rush jumps ramps tile inspector", {stage:"scene3d",sceneMode:"sprint",intent:"homebrew",platform:"nes",outputDir:"/absolute/sprint"}],
  ["encodeArt", "flight river shooter scrolling terrain sky estuary camera path", {stage:"scene3d",sceneMode:"flight",intent:"homebrew",platform:"nes",outputDir:"/absolute/flight"}],
  ["encodeArt", "benj edwards bx3d ridge fox rotating 3d adventure terrain hills souper", {stage:"scene3d",sceneMode:"ridge",intent:"homebrew",platform:"nes",outputDir:"/absolute/ridge"}],
  ["encodeArt", "teapot turntable rotating object 3d", {stage:"scene3d",sceneMode:"turntable",intent:"homebrew",platform:"nes",outputDir:"/absolute/teapot"}],
  ["encodeArt", "scene3d 3d glb model orbit mmc5 superfx easyflash mbc5 supergame maria", {stage:"scene3d",intent:"homebrew",platform:"nes",outputDir:"/absolute/island"}],
  ["encodeArt", "generate create pixel sprite animation preset", {stage:"pixel",intent:"homebrew",preset:"comet",inline:true}],
  ["encodeAudio", "generate melody jingle cue preset", {target:"gbc",preset:"glide"}],
  ["memory", "inspect variables peek read ram memory", {op:"read",region:"system_ram",offset:0,length:16}],
  ["memory", "poke write ram", {op:"write",region:"system_ram",offset:0,hex:"01"}],
  ["cpu", "debug debugger registers cpu", {op:"read"}],
  ["breakpoint", "breakpoint stop execution pc", {on:"pc",address:32768}],
  ["examples", "starter examples templates sample games create make scaffold fork", {op:"list",platform:"nes"}],
  ["encodeArt", "convert png image tiles tileset sprite sheet graphics assets", {stage:"tiles",intent:"homebrew",platform:"snes",pngPath:"/absolute/art.png",outputDir:"/absolute/tiles"}],
  ["encodeAudio", "instrument synthesizer synthesize bell pluck reed kick snare hat drums", {target:"brr",instrument:"bell",durationMs:350}],
  ["encodeAudio", "convert sound effects samples brr pcm", {target:"brr",pcmPath:"/absolute/effect.pcm"}],
  ["encodeAudio", "music song compose famitone", {target:"famitone",txtPath:"/absolute/music.txt"}],
  ["audioDebug", "capture record audio sound wav", {op:"record",frames:180,path:"/absolute/audio.wav"}],
  ["audioDebug", "inspect sound chip audio debugger", {op:"inspect",chip:"nes"}],
  ["sprites", "extract inspect sprite oam", {op:"inspect"}],
  ["playtest", "playtest window human", {op:"open"}],
  ["disasm", "disassemble disassembly", {target:"rom",platform:"nes",path:"/absolute/game.nes",length:32}],
  ["disasm", "decompile pseudocode", {target:"decompile",platform:"nes",path:"/absolute/game.nes",address:32768}],
  ["disasm", "investigate mechanic replay evidence ram writer", {target:"investigate",platform:"nes",path:"/absolute/game.nes",outputDir:"/absolute/evidence",study:{op:"observe",variant:[{frames:4,input:{ports:[{a:true}]}},{frames:56}]}}],
  ["platform", "supported systems available consoles platforms", {op:"list",slim:true}],
];

const words = text => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const ignore = new Set(words("a an the of to with at i my for how do on and game"));
const aliases = new Map();
for (const [id, {displayName,aka}] of Object.entries(CORES)) {
  const names = [...displayName.split(" (")[0].split(" / "), ...(aka ?? "").split(",")];
  for (const name of [...names,id]) if (name) aliases.set(words(name).join(""),id);
}
for (const id of ["wasmcart","jsgame"]) aliases.set(id,id);
aliases.set("gameboycolor","gbc");

// Match complete words, preferring Game Boy Color over Game Boy.
function systemFromQuery(terms) {
  for (let size = Math.min(terms.length,5); size; size--) {
    for (let i = 0; i + size <= terms.length; i++) {
      const id = aliases.get(terms.slice(i,i+size).join(""));
      if (id) return id;
    }
  }
}

function taskExample(tool,args,system,score) {
  const native = system === "wasmcart" || system === "jsgame";
  if (native && ["build","examples","disasm","encodeArt"].includes(tool)) return {score:0};
  if (tool==="disasm" && system==="dos") {
    return {score,tool,example:{platform:"dos",target:"rom",path:"/absolute/game.com",length:32,inline:true}};
  }
  if(args.stage==="scene3d" && system) {
    const supported=["ridge","sprint"].includes(args.sceneMode)?Object.hasOwn(ridgeTargets,system):
      args.sceneMode==="flight"?["nes","atari2600"].includes(system):
      ["nes","snes","gbc","c64","atari7800"].includes(system) ||
      (args.sceneMode==="turntable" && ["genesis","pce"].includes(system));
    if(!supported)return {score:0};
  }
  if (tool==="cheats" && system && args.op==="mod") {
    return ["ps1","ps2","psp"].includes(system) ? {score,tool,example:{...args,platform:system}} : {score:0};
  }
  if (tool==="cheats" && system && args.op==="widescreen") {
    const ext = {ps1:"exe",n64:"z64",dreamcast:"elf",psp:"elf",ps2:"elf"}[system];
    return ext ? {score,tool,example:{...args,platform:system,path:"/absolute/game."+ext}} : {score:0};
  }
  if (tool==="cheats" && system) {
    const supported = ["nes","gb","gbc","snes"];
    if (args.op!=="discover") supported.push("sms","gg","genesis");
    if (args.op!=="discover") supported.push("gba");
    if (!supported.includes(system)) return {score:0};
  }
  if (args.verify && system && !["gbc","genesis","nes","dos"].includes(system)) return {score:0};
  const example = {...args};
  if (system && "platform" in example && args.platform !== "guide") {
    example.platform = system;
    if (tool === "loadMedia" || tool === "cheats" || tool === "disasm" || args.outputPath) example[args.outputPath ? "outputPath" : "path"] = "/absolute/game." + ({
      snes:"sfc", genesis:args.outputPath ? "bin" : "md", c64:"prg", n64:"z64", ps1:"exe", dreamcast:"elf", pico8:"p8",
      gametank:"gtr", atari2600:"a26", atari7800:"a78", msx:"rom", lynx:"lnx", sync32:"s32", wasmcart:"wasc",
    }[system] ?? pluginFor(system)?.extension.slice(1) ?? system);
  }
  if (tool==="cheats" && args.op==="lab" && ["sms","gg","genesis","gba"].includes(system)) {
    return {score,tool,example:{op:"lab",platform:system,path:example.path,outputDir:args.outputDir,
      plan:{steps:args.plan.steps,sweep:{offset:65,before:3,values:[4,5]}}}};
  }
  // Avoid presenting a different machine's driver as a recipe for this one.
  if (tool === "encodeAudio" && args.instrument) {
    if (system) example.target = {snes:"brr",genesis:"xgm2pcm",sync32:"sync32pcm"}[system];
    return example.target ? {score,tool,example} : {score:0};
  }
  if (tool === "encodeAudio" && args.preset) {
    if (system) example.target = system==="snes" ? "spc" : system;
    if (!["gb","gbc","sms","gg","c64","spc","atari7800","lynx","sync32"].includes(example.target)) return {score:0};
    return {score,tool,example};
  }
  if (system && ((tool === "encodeAudio" && system !== (args.target === "brr" ? "snes" : "nes")) ||
      (tool === "audioDebug" && args.chip && system !== args.chip))) return {score,tool};
  return {score, tool, example};
}

export function searchTasks(query, platform, active) {
  const terms = words(query);
  const tokens = new Set(terms.filter(w => !ignore.has(w)));
  const system = platform ? aliases.get(words(platform).join("")) : systemFromQuery(terms) ?? aliases.get(active);
  if (platform && !system) throw new Error("Unknown system. See platform({op:'list',slim:true}).");
  // A named starter header is a stronger signal than incidental words like
  // "video" or "sound" in a search for the functions declared in that file.
  const headers = new Set(query.toLowerCase().match(/[a-z0-9_.-]+\.(?:h|inc)\b/g));
  if (headers.size) {
    const matches = [];
    searchHeaders: for (const plugin of plugins) {
      if (system && plugin.platform !== system) continue;
      for (const [id, template] of Object.entries(plugin.templates)) {
        const example = plugin.platform + "/" + id;
        for (const {dst} of template.runtime ?? []) {
          if (!headers.has(dst.split("/").at(-1).toLowerCase())) continue;
          matches.push({ tool:"examples", purpose:`Read ${dst}. Fork ${example} into a new directory to get it with the starter.`,
            example:{ op:"show", example, file:dst } });
          if (matches.length === 3) break searchHeaders;
        }
      }
    }
    if (matches.length) return { matches, hint:"Use the matching starter to get the header and its companion files." };
  }
  if (system) tokens.add(system);
  const video = ["mp4","movie","video","footage","clip"].some(t => tokens.has(t)) || (tokens.has("gameplay") && tokens.has("record"));
  const audio = tokens.has("audio") || tokens.has("sound");
  const candidates = [...tasks];
  const native = system === "wasmcart" || system === "jsgame";
  if (system) candidates.push(["platform",system + " hardware docs guide mental model",
    native ? {op:"docs",platform:"guide"} : {op:"doc",platform:system,name:"mental_model"}]);
  const fox = Object.hasOwn(ridgeTargets,system) && /\b(?:fox hollow|3[- ]?d adventure|3[- ]?d platformer)\b/i.test(query);
  const starter = !native && (starterIntent(query) || fox) &&
    !/\b(debug|trace|compile|verify|test|screenshot|video|record|capture|export|playtest|repair|fix)\b/i.test(query);
  const ranked = candidates.map(([tool, keywords, args]) => {
    const tags = new Set(words(keywords));
    let score = 0;
    for (const word of tokens) if (tags.has(word)) score += word === system ? 1 : 3;
    if (tokens.has(tool.toLowerCase())) score += 2;
    if (starter && tool==="examples") score += fox ? 16 : 6;
    if (args.output==="verifyDelivery") {
      score = /\b(delivery|stale|checksum|sha256)\b/i.test(query) ||
        (/\b(verify|compare)\b/i.test(query) && /\b(file|saved|export|binary)\b/i.test(query)) ? 12 : 0;
    } else if (args.outputPath && !["export","deliver","binary","artifact","cartridge"].some(t=>tokens.has(t)) && !(tokens.has("save") && tokens.has("rom"))) score=0;
    if (args.verify && !["platformer","pickups","victory","defeat","restart"].some(t=>tokens.has(t))) score=0;
    if (args.op === "video" && !video && !tokens.has("record") && !tokens.has("recording")) score = 0;
    if (args.op === "video" && video && !tokens.has("screenshot") && !tokens.has("png")) score += 4;
    if (args.op === "screenshot" && (tokens.has("screenshot") || tokens.has("png")) && !tokens.has("convert")) score += 4;
    if (tool === "encodeArt" && (tokens.has("tiles") || tokens.has("tileset"))) score += 3;
    if (tool === "encodeAudio" && args.target === "famitone" && tokens.has("music")) score += 2;
    if (tool === "audioDebug" && args.op === "record" && !video && audio &&
        (tokens.has("capture") || tokens.has("record"))) score += 5;
    return taskExample(tool,args,system,score);
  });
  for (const [tool, description] of Object.entries(toolSummary)) {
    const score = [...tokens].filter(t => words(description).includes(t)).length;
    if (score || tokens.has(tool.toLowerCase())) ranked.push({tool, score:tokens.has(tool.toLowerCase()) ? 2 : score});
  }
  const seen = new Set();
  const matches = [];
  for (const {score,tool,example} of ranked.sort((a,b) => b.score-a.score)) {
    if (!score || seen.has(tool)) continue;
    seen.add(tool);
    if (tool==="examples" && example?.op==="list" && starter) example.query=query;
    matches.push({tool, purpose:toolSummary[tool], ...(example ? {example} : {})});
    if (matches.length === 3) break;
  }
  if (!native && /\b(install|apt|npm|download|which|setup)\b/i.test(query) && /\b(compiler|debugger|emulator|assembler|toolchain|cc65|sdcc|rgbds|sgdk|gbdk|nasm|gcc|romdev|dosbox)\b/i.test(query)) {
    return {matches, hint:"Use romdev tools directly. For new games call examples with op=list, platform and a gameplay query. Use build output=run on source or loadMedia on a binary. The compiler, emulator, debugger and frame capture are built in."};
  }
  return {matches, hint:matches.length ? "Adapt example paths and parameters. Use catalog({op:'help',tool}) for details." : "Try a tool name or catalog({op:'categories'}) before creating a helper."};
}

// Keep the full definitions for per-tool help. Only the MCP listing changes.
// Both SDK generations validate against the original Zod shape.
const originals = new WeakMap();
// The small listing retains field names, selectors and common call shapes.
// catalog help and both SDK validators still use the original schemas.
const listingSelectors = new Set(["verify","op","output","target","on","stage","sceneMode","ridgeVariant","intent","view","session"]);
function smallProperties(name, properties) {
  const result = {};
  for (const [key, field] of Object.entries(properties)) {
    if (listingSelectors.has(key) || (name === "build" && key === "play") ||
        (name === "input" && key === "review")) result[key] = field;
    else if (field.type === "array") result[key] = {type:"array", items:field.items?.type ? {type:field.items.type} : {}};
    else result[key] = field.type ? {type:field.type} : {};
  }
  return result;
}

export function compactListing(server, z, {modern = false, small = false} = {}) {
  for (const [name, entry] of Object.entries(server._registeredTools)) {
    const schema = entry.inputSchema;
    if (!schema?.meta || !toolSummary[name] || name === "catalog") continue;
    originals.set(entry, {schema, description:entry.description});
    entry.description = toolSummary[name];
    // Match each SDK's schema dialect so tuples keep items vs prefixItems.
    const target = modern ? "draft-2020-12" : "draft-7";
    const full = z.toJSONSchema(schema, {io:"input", target});
    const brief = JSON.parse(JSON.stringify(full, (key, value) =>
      key === "description" && typeof value === "string" ? undefined : value));

    entry.inputSchema = schema.meta({properties:small ? smallProperties(name,brief.properties) : brief.properties});
  }
}

export function toolHelp(server, z, name, fields, detail, platform) {
  if (!name || !Object.hasOwn(server._registeredTools ?? {},name)) throw new Error("Choose a registered tool, e.g. catalog({op:'help',tool:'frame'}).");
  const entry = server._registeredTools[name];
  const original = originals.get(entry);
  const schema = z.toJSONSchema(original?.schema ?? entry.inputSchema, {io:"input"});
  const description = original?.description ?? entry.description;
  if (detail) return {tool:name, description, schema};
  const props = schema.properties ?? {};
  const options = Object.keys(props);
  for (const field of fields ?? []) {
    if (!Object.hasOwn(props,field)) throw new Error(`Unknown ${name} field '${field}'. Options: ${options.join(", ")}`);
  }
  const system = platform ? aliases.get(words(platform).join("")) : undefined;
  if (platform && !system) throw new Error("Unknown system. See platform({op:'list',slim:true}).");
  const examples = [];
  for (const [tool,,args] of tasks) {
    if (tool !== name) continue;
    const example = system ? taskExample(tool,args,system,1).example : args;
    if (example && !examples.some(item=>JSON.stringify(item)===JSON.stringify(example))) examples.push(example);
  }
  const selectors = Object.fromEntries(["op","target","on","output","stage","view","intent","source"]
    .filter(key => props[key]?.enum).map(key => [key,props[key].enum]));
  return {tool:name, purpose:toolSummary[name], required:schema.required ?? [], selectors,
    ...(fields?.length ? {fields:Object.fromEntries(fields.map(f => [f,props[f]]))} : {options,examples}),
    hint:"Use fields for individual parameters, or detail:true for the full manual and schema."};
}


// An explicit preference beats client detection. Other clients keep the
// full listing and all clients validate calls with the original schemas.
export function smallContext(headers, body) {
  const preference = headers["x-romdev-context"];
  if (preference) return preference==="small";
  const client = body?.method==="initialize" ? body.params?.clientInfo?.name : "";
  return /^opencode(?:$|[-/ ])/i.test(client) || /^opencode(?:$|[-/ ])/i.test(headers["user-agent"] ?? "");
}
