import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { hardwareIssue, hardwareRom } from "../src/platforms/n64/boot/export.js";

const key="n64-export";
const tool=buildToolRegistry(key).get("build");
const build=args=>runTool(tool,{output:"project",platform:"n64",...args},key);
const source=`#include "n64.h"
int main(void) {
  n64_init();
  for (;;) {
    n64_clear(RGB(10,20,120));
    n64_rect(32,48,64,32,RGB(232,144,40));
    n64_flip();
  }
}`;

test("N64 project keeps its preview and pairs a signed boot block with the exact LLE payload",async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),"n64-boot-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(path.join(dir,"main.c"),source);
  const project={path:dir,options:["-DROMDEV_N64_LLE"]};
  const r=await build(project);
  assert.ok(r.ok,r.error);
  const {n64,outputPath}=r.result;
  assert.equal(n64.boot,"flashcart",JSON.stringify(n64));
  assert.equal(n64.path,path.join(dir,".romdev","game.flashcart.z64"));
  const preview=await readFile(outputPath), cart=await readFile(n64.path);
  assert.equal(cart.length,0x101000);
  assert.equal(cart.readUInt32BE(8),0x80000400);
  assert.equal(cart.readUInt32BE(0x10),0);
  assert.ok(cart.subarray(4096).equals(preview.subarray(4096)));
  assert.ok(!cart.subarray(64,4096).equals(preview.subarray(64,4096)));
  assert.equal(cart.toString("ascii",59,63),"NRDE");
  const dest=path.join(dir,"both.z64");
  const opts={path:dest,boot:"universal",title:"Sunset",code:"S7"};
  const u=await build({...project,n64Export:opts,saveRom:false});
  assert.ok(u.ok,u.error);
  assert.equal(u.result.outputPath,null);
  const both=await readFile(dest);
  assert.equal(both.toString("ascii",32,52),"SUNSET".padEnd(20));
  assert.equal(both.toString("ascii",59,63),"NS7E");
  assert.equal(both.readUInt32BE(0x11f0),0x35292000);
  assert.ok(both.subarray(8192).equals(preview.subarray(4096)));
  assert.ok(preview.equals(await readFile(outputPath)));
  assert.ok(hardwareIssue(preview.subarray(1)));
  await assert.rejects(hardwareRom(Buffer.concat([preview,Buffer.alloc(4)])),/1 MiB/);
  const duplicate=await build({...project,outputPath:dest,n64Export:opts});
  assert.match(duplicate.error,/separate paths/);
});

test("HLE graphics cannot silently produce a console ROM",async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),"n64-hle-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const args={output:"rom",source:'#include "n64.h"\nint main(void) { n64_init(); for (;;) n64_flip(); }',inline:true};
  const preview=await build(args);
  assert.ok(preview.ok,preview.error);
  assert.match(preview.result.n64.note,/Preview only/);
  const r=await build({...args,n64Export:{path:path.join(dir,"cart.z64")}});
  assert.match(r.error,/RSP forwarder/);
  assert.deepEqual(await readdir(dir),[]);
  assert.equal((await build({...args,platform:"nes",n64Export:{path:path.join(dir,"cart.z64")}})).ok,false);
});
