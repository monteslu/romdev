// CPU-only test with romdev's MIPS wrappers. No PPSSPP or graphics device needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

test("PSP project links helper C and assembly units with headers and binary data", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "psp-build-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  for (const file of ["build.mjs", "imports.s"]) await copyFile(path.join(import.meta.dirname,file), path.join(root,file));
  const mips = await import("../../src/toolchains/mips-elf-gcc/gcc.js");
  const {readProject,build:compile} = await import(pathToFileURL(path.join(root,"build.mjs")));
  const build = args => compile(args,{mips});
  const includes = {"arcade.h":await readFile(path.join(import.meta.dirname,"arcade.h"),"utf8")};
  for (const sourceName of ["sunset.c", "ridge.c", "display.s", "platformer.c", "shmup.c", "sports.c", "puzzle.c"]) {
    const source = await readFile(path.join(import.meta.dirname,sourceName),"utf8");
    const starter = await build({sourceName,source,includes});
    assert.ok(starter.ok,starter.log);
    assert.equal(Buffer.from(starter.binary).toString("hex",0,4),"7f454c46");
  }
  const dir = path.join(root,"game");
  const add = async (name,text) => {
    const file = path.join(dir,name);
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,text);
  };
  await add("main.c", '#include "lib/game.h"\nvolatile int score; void _start(void) { score = points(); for (;;) {} }');
  await add("lib/game.h", "int points(void);\n");
  await add("src/game.c", '#include "lib/game.h"\nextern unsigned char sprite[]; int points(void) {return sprite[0];}');
  await add("src/data.s", '.data\n.globl sprite\nsprite: .incbin "art/ship.bin"\n');
  const sprite = Buffer.from([0xf1,0xe2,0xd3,0xc4,0xb5,0xa6,0x97,0x88]);
  await add("art/ship.bin",sprite);
  await add("src/ignore.c","bad syntax");
  await add("build/duplicate.h","ignored");
  await add("main.s","ignored");
  await symlink(path.join(dir,"src"),path.join(dir,"alias"),"junction");
  const project = await readProject(dir,{exclude:["src/ignore.*"]});
  assert.deepEqual(Object.keys(project.sources),["main.c","src/data.s","src/game.c"]);
  assert.deepEqual(Object.keys(project.includes),["lib/game.h"]);
  assert.deepEqual(Object.keys(project.binaryIncludes),["art/ship.bin"]);
  const result = await build(project);
  assert.ok(result.ok,result.log);
  assert.equal(Buffer.from(result.binary).toString("hex",0,4),"7f454c46");
  assert.ok(Buffer.from(result.binary).includes(sprite));
  const bad = await build(await readProject(dir));
  assert.equal(bad.ok,false);
  assert.match(bad.log,/src\/ignore\.c/);
  const assembly = await readProject(dir,{entry:"main.s",exclude:["src"]});
  assert.deepEqual(Object.keys(assembly.sources),["main.s"]);
  await assert.rejects(readProject(dir,{entry:"../main.c"}),/entry missing/);
  await add("huge.raw",Buffer.alloc(8*1024*1024));
  await assert.rejects(readProject(dir),/8 MiB/);
});

test("PSP pack preflight names missing files before writing a preview", async t => {
  const {execFileSync} = await import("node:child_process");
  const root = await mkdtemp(path.join(tmpdir(), "psp-preflight-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  const out = path.join(root,"out");
  const pack = () => execFileSync(process.execPath,[path.join(import.meta.dirname,"pack.mjs"),root,out],{stdio:"pipe"});
  await mkdir(path.join(root,"wasm"));
  assert.throws(pack,/Missing ppsspp_libretro.js/);
  await writeFile(path.join(root,"wasm/ppsspp_libretro.js"),"");
  assert.throws(pack,/Missing ppsspp_libretro.wasm/);
  await writeFile(path.join(root,"wasm/ppsspp_libretro.wasm"),"");
  assert.throws(pack,/Missing assets\/PPSSPP\/compat.ini/);
  await assert.rejects(readFile(path.join(out,"catalog.json")),{code:"ENOENT"});
});
