import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from "node:fs/promises";
import path from "node:path";
import {pack} from "./scripts/catalog.mjs";
import {build, readProject} from "./build.mjs";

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
    const project = path.join(root,"project");
    const status = () => call("platform",{op:"list",platform,slim:true});
    assert.equal((await status()).plugin.installed,false);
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
    await call("input",{op:"sequence",steps:[{keys:["d"],frames:4},{keys:[],frames:4}]});
    assert.ok(wing()>start);
    await call("input",{op:"pointer",x:100,y:330,left:true});
    game.stepFrames(5);
    assert.ok(wing()<start);
    await call("input",{op:"pointer",x:100,y:330});
    await assert.rejects(call("input",{op:"set",ports:[{}],keys:["f24"]}),/scancode/);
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
