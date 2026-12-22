import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from "node:fs/promises";
import path from "node:path";
import {pack} from "./scripts/catalog.mjs";
import {build, readProject} from "./build.mjs";

test("both DOS assembly tools match the pinned NASM release", async () => {
  const recipe = await readFile(new URL("./scripts/build.sh", import.meta.url), "utf8");
  const [,version] = recipe.match(/releasebuilds\/([0-9.]+)\/nasm-/);
  for (const name of ["nasm","ndisasm"]) {
    const output = [];
    const print = line => output.push(line);
    const factory = (await import(`./wasm/${name}.js`)).default;
    const tool = await factory({print, printErr:print});
    assert.equal(tool.callMain(["-v"]), 0);
    assert.ok(output.join("\n").includes(`${name.toUpperCase()} version ${version} `), output.join("\n"));
  }
});

test("flat COM assembly, errors and image size", async () => {
  const code = await build({source:"bits 16\norg 100h\nmov ax,4c00h\nint 21h"});
  assert.deepEqual([...code.binary],[184,0,76,205,33]);
  assert.equal((await build({source:"notanopcode ax,dx"})).ok,false);
  assert.equal((await build({source:"times 65536 db 0"})).ok,false);
});

test("assemble project-relative text and binary inputs in private MEMFS", async () => {
  const result = await build({
    sources:{"main.asm":'bits 16\norg 100h\n%include "lib/colors.inc"\nincbin "tiles/map.dat"'},
    asmIncludes:{"lib/colors.inc":'db 5,9'},
    binaryIncludes:{"tiles/map.dat":"AP8A"},
  });
  assert.deepEqual([...result.binary],[5,9,0,255,0]);
  for (const [name,reason] of [["../escape","Invalid DOS"],["/dev/null","Invalid DOS"],["MAIN.ASM","Duplicate DOS"]]) {
    const bad = await build({source:"db 0",includes:{[name]:"db 1"}});
    assert.equal(bad.ok,false);
    assert.match(bad.log,new RegExp(reason));
  }
  const missing = await build({source:'%include "lib/colors.inc"'});
  assert.equal(missing.ok,false);
});

test("project bounds, explicit entry, ignore rules and symlink isolation", async t => {
  const root = await mkdtemp(path.join(import.meta.dirname,"build.test-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,"src"));
  const entry = "src/boot.asm";
  await writeFile(path.join(root,entry),"db 1");
  await writeFile(path.join(root,"skip.inc"),"db 2");
  await symlink(path.join(root,"src"),path.join(root,"alias"),"junction");
  const data = await readProject(root,{entry,exclude:["skip.*"]});
  assert.deepEqual(Object.keys(data.sources),[entry]);
  assert.deepEqual([...(await build(data)).binary],[1]);
  await writeFile(path.join(root,"src/game.c"),"int main(void) { return 0; }");
  const compiled = await build(await readProject(root,{entry:"src/game.c"}));
  assert.ok(compiled.ok,compiled.log);
  assert.deepEqual(Object.keys(data.asmIncludes),[]);
  await assert.rejects(readProject(root),/entry.*missing/);
  await assert.rejects(readProject(root,{entry:"../out.asm"}),/Invalid DOS project/);
  await writeFile(path.join(root,"huge.bin"),Buffer.alloc(4 * 1024 * 1024));
  await assert.rejects(readProject(root,{entry}),/exceed/);
});

test("Smaller C emits a COM entry and surfaces compiler errors",async () => {
  const ok = await build({language:"c",source:"int main(void) { return 7; }"});
  assert.ok(ok.ok,ok.log);
  assert.deepEqual([...ok.binary.slice(0,2)],[0xfc,0xe8]);
  const bad = await build({language:"c",source:"int main(void) { return ; bad }"});
  assert.equal(bad.ok,false);
  assert.ok(bad.log.length);
});

test("DOS source diagnostics preserve nested filenames and positions", async () => {
  const badC = await build({sources:{"src/play.c":"int main(void) {\n return unknown;\n}"}});
  assert.equal(badC.ok,false);
  assert.deepEqual(badC.issues[0],{severity:"error",stage:"smallerc",file:"src/play.c",
    line:2,col:17,message:"Undeclared identifier 'unknown'"});
  const badAsm = await build({source:'bits 16\n%include "src/test.inc"',
    asmIncludes:{"src/test.inc":"db 5\nmov ax,missing"}});
  assert.equal(badAsm.ok,false);
  assert.deepEqual(badAsm.issues[0],{severity:"error",stage:"nasm",file:"src/test.inc",
    line:2,message:"symbol `missing' not defined"});
});

test("cold install, ASM and C examples, keyboard, mouse, registers and companion files", async t => {
  const root = await mkdtemp(path.join(import.meta.dirname,"build.test-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  process.env.ROMDEV_PLUGIN_DIR = path.join(root,"cache");
  process.env.ROMDEV_PLUGIN_OFFLINE = "1";
  process.env.ROMDEV_PLUGIN_CATALOG = await pack(root);
  const {buildToolRegistry,runTool} = await import("../../packages/romdevtools/src/http/tool-registry.js");
  const {getHost,clearHost} = await import("../../packages/romdevtools/src/mcp/state.js");
  const key = "dos-offline-test";
  const registry = buildToolRegistry(key);
  const platform = "dos";
  const call = async (name,args) => {
    const response = await runTool(registry.get(name),args,key);
    assert.ok(response.ok, response.error);
    return response.result;
  };
  try {
    const status = () => call("platform",{op:"list",platform,slim:true});
    assert.equal((await status()).plugin.installed,false);
    for (const id of ["shmup","sports","racing","puzzle"]) {
      const dir = path.join(root,id);
      const fork = await call("examples",{op:"fork",example:"dos/"+id,name:"Trial",path:dir});
      await call("build",fork.build);
      const h = getHost(key);
      const before = Buffer.from(h.screenshotRgba().rgba);
      h.state.audioRing.length=0;
      await call("input",{op:"sequence",steps:[{keys:["space","right","up"],frames:16},{keys:[],frames:16}]});
      assert.ok(!before.equals(h.screenshotRgba().rgba),id+" frozen");
      assert.ok(h.state.audioRing.some(chunk=>chunk.some(v=>Math.abs(v)>100)),id+" silent");
      if (process.env.DOS_SHOTS) await call("frame",{op:"screenshot",path:path.resolve(process.env.DOS_SHOTS,id+".png")});
    }
    const project = path.join(root,"project");

    await call("examples",{op:"fork",example:"dos/default",name:"Skywire",path:project});
    assert.equal((await status()).plugin.installed,true);
    assert.match(await readFile(path.join(project,"main.asm"),"utf8"),/SKYWIRE/);
    // Force the whole offline workflow through a nested NASM include and
    // binary asset, then compare its ROM with the original single-file build.
    const source = await readFile(path.join(project,"main.asm"),"utf8");
    const expected = await build({source});
    await mkdir(path.join(project,"lib"));
    await mkdir(path.join(project,"assets"));
    await writeFile(path.join(project,"lib/ship.inc"),source + '\nincbin "assets/test.gfx"\n');
    await writeFile(path.join(project,"main.asm"),'%include "lib/ship.inc"\n');
    await writeFile(path.join(project,"assets/test.gfx"),Buffer.from([0,128,255]));
    await call("build",{output:"run",platform,path:project,frames:30});
    const host = getHost(key);
    // Pink wing pixels identify the player's horizontal position.
    const playerX = () => {
      const {width,height,rgba} = host.screenshotRgba();
      const y = Math.floor(height * 168 / 200);
      for(let x=0;x<width;x++){
        const i = (y*width+x)*4;
        if(rgba[i]>220 && rgba[i+1]<120 && rgba[i+2]>180) return x;
      }
      throw new Error("No hovercraft on screen");
    };
    const initial = playerX();
    await call("frame",{op:"screenshot",path:path.join(root,"screen.png")});
    assert.ok((await readFile(path.join(root,"screen.png"))).length > 512);
    await call("input",{op:"press",button:"right",frames:6});
    const moved = playerX();
    assert.ok(moved > initial);
    host.stepFrames(8);
    const stopped = playerX();
    host.stepFrames(8);
    assert.equal(playerX(),stopped);
    await call("input",{op:"sequence",steps:[{keys:["a"],frames:6},{keys:[],frames:8}]});
    assert.ok(playerX()<stopped);
    await call("input",{op:"sequence",steps:[{keys:["a","right"],frames:6}]});
    const neutral = playerX();
    await call("input",{op:"sequence",steps:[{keys:["a","right"],frames:6}]});
    assert.equal(playerX(),neutral);
    await call("input",{op:"set",keys:[]});
    const outputPath = path.join(root,"game.com");
    const result = await call("build",{output:"rom",platform,path:project,outputPath});
    assert.ok(result.ok,result.log);
    assert.deepEqual(await readFile(outputPath),Buffer.concat([expected.binary,Buffer.from([0,128,255])]));
    await call("loadMedia",{platform,path:outputPath});
    const fresh = getHost(key);
    fresh.state.audioRing.length=0;
    fresh.stepFrames(120);
    assert.ok(fresh.state.audioRing.some(chunk => chunk.some(v => Math.abs(v)>100)));
    assert.equal(fresh.readMemory("system_ram",0,128).length,128);
    // Check clipping through the actual 16-bit COM, down to the last pixel.
    const dosHeader = await readFile(path.join(import.meta.dirname,"src/platforms/dos/lib/dos.h"),"utf8");
    const musicHeader = await readFile(path.join(import.meta.dirname,"src/platforms/dos/lib/music.h"),"utf8");
    // Exercise each sound device in isolation so an audible FM track cannot
    // mask a missing Sound Blaster effect or vice versa.
    for (const cue of ["note(0,514,4);","effect(1);"]) {
      const isolated = await build({language:"c",includes:{"dos.h":dosHeader,"music.h":musicHeader},
        source:'#include "dos.h"\n#include "music.h"\nint main(void){video(19);music_start(); for(;;){wait_vga();'+cue+'}}'});
      assert.ok(isolated.ok,isolated.log);
      await call("loadMedia",{platform,base64:Buffer.from(isolated.binary).toString("base64")});
      const synth = getHost(key);
      synth.stepFrames(40);
      synth.state.audioRing.length=0;
      synth.stepFrames(24);
      assert.ok(synth.state.audioRing.some(chunk=>chunk.some(v=>Math.abs(v)>100)),cue+" silent");
    }
    const clip = await build({language:"c",includes:{"dos.h":dosHeader},source:`
#include "dos.h"
int main(void) {
  video(19);
  fill(0,0,320,200,0);
  fill(-2,-3,3,4,4);
  fill(319,199,32767,32767,1);
  fill(0,1,100,0,4);
  fill(7,7,-5,9,4);
  fill(-40,-40,39,40,4);
  fill(320,0,5,8,4);
  for (;;) {}
}`});
    assert.ok(clip.ok,clip.log);
    await call("loadMedia",{platform,base64:Buffer.from(clip.binary).toString("base64")});
    const clipped = getHost(key);
    clipped.stepFrames(30);
    const frame = clipped.screenshotRgba();
    const pixel = (x,y) => {
      const offset = 4*(Math.floor(y*frame.height/200)*frame.width + Math.floor(x*frame.width/320));
      return [...frame.rgba.slice(offset,offset+3)];
    };
    assert.deepEqual(pixel(0,0),[170,0,0]);
    assert.deepEqual(pixel(1,0),[0,0,0]);
    assert.deepEqual(pixel(0,1),[0,0,0]);
    assert.deepEqual(pixel(7,7),[0,0,0]);
    assert.deepEqual(pixel(319,199),[0,0,170]);
    const plasma = path.join(root,"plasma");
    await call("examples",{op:"fork",example:"dos/plasma",name:"Aurora",path:plasma});
    await call("build",{output:"run",platform,path:plasma,frames:90});
    const aurora = getHost(key);
    const a = aurora.screenshotRgba();
    aurora.stepFrames(8);
    const b = aurora.screenshotRgba();
    assert.notDeepEqual([...a.rgba.slice(0,3)],[...b.rgba.slice(0,3)]);
    await call("input",{op:"press",button:"a",frames:3});
    aurora.stepFrames(6);
    const paused = aurora.screenshotRgba().rgba;
    aurora.stepFrames(8);
    assert.deepEqual(paused,aurora.screenshotRgba().rgba);
    assert.equal((await call("platform",{op:"capabilities",platform})).ops.cpuState,true);
    const languages = (await status()).languages.languages.map(x => x.language);
    assert.deepEqual(languages,["asm","c"]);
    const comet = path.join(root,"comet");
    await call("examples",{op:"fork",example:"dos/comet",name:"Comet",path:comet});
    const built = await call("build",{output:"rom",platform,path:comet,outputPath:path.join(root,"comet.com")});
    assert.ok(built.ok,built.log);
    await call("build",{output:"run",platform,path:comet,frames:40});
    const game = getHost(key);
    const wing = () => {
      const {width,height,rgba} = game.screenshotRgba();
      for(let x=0;x<width;x++) {
        const i=(Math.floor(172*height/200)*width+x)*4;
        if(rgba[i]>225 && rgba[i+1]<130 && rgba[i+2]>210) return x;
      }
      throw new Error("Comet ship missing");
    };
    const start = wing();
    const keys = await call("input",{op:"set",keys:["lshift","b"]});
    assert.equal(keys.keyboard,true);
    await call("input",{op:"set",keys:[]});
    const state = await call("cpu",{op:"read"});
    assert.equal(state.pc,state.registers.CS_BASE + state.registers.EIP);
    assert.equal(typeof state.flags.IF,"boolean");
    const listing = target => ({target,platform,inline:true,length:24});
    const live = await call("disasm",listing("range"));
    assert.equal(live.linear,state.pc);
    assert.equal(live.origin,state.registers.EIP);
    assert.ok(live.asm.length>10);
    await assert.rejects(call("disasm",{...listing("rom"),path:path.join(root,"exit.com")}),/ENOENT/);
    const exit = Buffer.from([0xb8,0,0x4c,0xcd,0x21]);
    const exitFile = path.join(root,"exit.com");
    await writeFile(exitFile,exit);
    const flat = await call("disasm",{...listing("rom"),path:exitFile});
    assert.equal(flat.origin,256);
    assert.match(flat.asm,/00000100 +B8004C +mov ax,0x4c00/);
    assert.match(flat.asm,/int byte 0x21/);
    const raw = await call("disasm",{...listing("bytes"),base64:exit.toString("base64"),startAddress:32768});
    assert.match(raw.asm,/00008000 +B8004C/);
    const mz = Buffer.alloc(53);
    mz.write("MZ"); mz[2]=53; mz[4]=1; mz[8]=2; mz[22]=1;
    exit.copy(mz,48);
    await writeFile(exitFile,mz);
    const exe = await call("disasm",{...listing("rom"),path:exitFile});
    assert.equal(exe.fileOffset,48);
    assert.equal(exe.origin,0);
    assert.match(exe.asm,/int byte 0x21/);
    await writeFile(exitFile,mz.subarray(0,20));
    await assert.rejects(call("disasm",{...listing("rom"),path:exitFile}),/Truncated DOS/);
    await assert.rejects(call("disasm",{target:"decompile",platform,path:exitFile}),/DOS supports/);
    await call("input",{op:"sequence",steps:[{keys:["d"],frames:4},{keys:[],frames:4}]});
    assert.ok(wing()>start);
    const stoppedX = wing();
    game.stepFrames(6);
    assert.equal(wing(),stoppedX,"release must stop the ship");
    const hold = async keys => call("input",{op:"sequence",steps:[{keys,frames:6}]});
    await hold(["f1","left","space"]);
    const indicators = game.screenshotRgba();
    const lamp = x => {
      const i = 4 * (Math.floor(indicators.height * 27 / 200) * indicators.width + Math.floor(x * indicators.width / 320));
      return indicators.rgba.slice(i,i+3);
    };
    assert.ok(lamp(14)[2]>220 && lamp(24)[0]>220 && lamp(34)[0]<180,
      "F1 shows left and brake held, right released");
    assert.equal(wing(),stoppedX,"space must override steering");
    await hold(["left","right"]);
    assert.equal(wing(),stoppedX,"opposite directions cancel");
    await hold(["left"]);
    assert.ok(wing()<stoppedX,"release one half of a chord");
    await hold([]);
    assert.ok(game.state.audioRing.some(chunk => chunk.some(v => Math.abs(v)>100)));
    await call("input",{op:"pointer",x:100,y:330,left:true});
    game.stepFrames(5);
    assert.ok(wing()<start);
    await call("input",{op:"pointer",x:100,y:330});
    await assert.rejects(call("input",{op:"set",ports:[{}],keys:["f24"]}),/scancode/);
    // Verify actual gameplay from the packed C platformer, including
    // release before Space to retry. Check the panel and its disappearance.
    const ferry = path.join(root,"ferry");
    await call("examples",{op:"fork",example:"dos/platformer",name:"Ferry",path:ferry});
    assert.match(await readFile(path.join(ferry,"game.h"),"utf8"), /GAME_TITLE "FERRY"/);
    await call("build",{output:"run",platform,path:ferry,frames:180});
    const panel = () => {
      const {width,height,rgba} = getHost(key).screenshotRgba();
      const i = 4*(Math.floor(height*72/200)*width+Math.floor(width/4));
      return [...rgba.slice(i,i+3)];
    };
    const play = (...steps) => call("input",{op:"sequence",
      steps:steps.map(([frames,...keys]) => ({frames,keys}))});
    const sky = panel();
    await play([105,"right","space"],[15],[120,"left","space"],[32]);
    assert.deepEqual(panel(),[52,243,158]);
    await play([5,"space"],[50]);
    assert.deepEqual(panel(),sky);
    await play([120,"right"],[32]);
    assert.deepEqual(panel(),[255,56,28]);
    await play([5,"space"],[50]);
    assert.deepEqual(panel(),sky);

    // Open a companion file through DOS, paint the screen with its byte
    // and leave the result on screen until the next cold boot.
    const payload = await build({source:`bits 16
org 100h
mov ax,13h
int 10h
mov ax,3d00h
mov dx,name
int 21h
jc paint
mov bx,ax
mov ah,3fh
mov cx,1
mov dx,color
int 21h
paint:
mov ax,0a000h
mov es,ax
xor di,di
mov al,[color]
mov cx,64000
rep stosb
jmp $
name db 'DATA',92,'COLOR.BIN',0
color db 1`});
    const com = path.join(root,"loader.com");
    const file = path.join(root,"color.bin");
    await writeFile(com,payload.binary);
    await writeFile(file,Buffer.from([4]));
    const run = dosFiles => call("loadMedia",{platform,path:com,dosFiles});
    await run({"DATA/color.bin":file});
    getHost(key).stepFrames(25);
    assert.deepEqual([...getHost(key).screenshotRgba().rgba.slice(0,3)],[170,0,0]);
    await call("loadMedia",{platform,base64:Buffer.from(payload.binary).toString("base64")});
    getHost(key).stepFrames(25);
    assert.deepEqual([...getHost(key).screenshotRgba().rgba.slice(0,3)],[0,0,170]);
    await assert.rejects(run({"../x":file}),/8.3/);
    await assert.rejects(run({"DATA.BIN":file,"data.bin":file}),/collision/);
  } finally {
    clearHost(key);
  }
});
