// Exercise the public registry and actual file copy paths. No emulation
// required, so this also catches missing companion files on headless CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { portInputToMask } from "romdev-core-host/types.js";
import { getInputLayoutCore } from "../src/mcp/tools/input-layout.js";
import { starterArchives } from "./helpers/starter-archives.js";

const genres = ["shmup", "sports", "platformer", "puzzle", "racing"];

test("every registered platform has all five game genres and each starter forks with its guides", {timeout:120000}, async t => {
  const fixtures = await mkdtemp(path.join(tmpdir(),"romdev-starters-"));
  t.after(() => rm(fixtures,{recursive:true,force:true}));
  process.env.ROMDEV_PLUGIN_CATALOG ||= await starterArchives(fixtures);
  process.env.ROMDEV_PLUGIN_DIR = path.join(fixtures,"cache");
  process.env.ROMDEV_PLUGIN_OFFLINE = "1";
  const { registerProjectTools } = await import("../src/mcp/tools/project.js");
  let examples;
  registerProjectTools({
    tool(name, description, schema, handler) {
      if (name === "examples") examples = handler;
    },
  }, z);
  const response = await examples({op:"list"});
  const catalog = JSON.parse(response.content[0].text).examples;
  for (const id of ["mac/default","mac/color"]) assert.ok(catalog.some(row=>row.example===id),id);
  const games = new Set(catalog.filter(row => row.kind === "game").map(row => row.example));
  const { CORES } = await import("../src/cores/registry.js");
  for (const p of Object.keys(CORES)) {
    for (const g of genres) assert.ok(games.has(p + "/" + g), p + "/" + g);
  }
  const root = await mkdtemp(path.join(tmpdir(), "romdev-catalog-"));
  t.after(() => rm(root, {recursive:true, force:true}));
  for (const {example} of catalog) {
    const dir = path.join(root, example);
    const result = await examples({op:"fork", example, path:dir, name:"Aurora"});
    assert.ok(!result.isError, example + " " + result.content[0].text.slice(0,250));
    const files = await readdir(dir);
    const receipt = JSON.parse(result.content[0].text);
    const testSpec = JSON.parse(await readFile(path.join(dir,"romdev-test.json"),"utf8"));
    assert.deepEqual(testSpec,{...receipt.testGameplay,path:"."});
    if (example.startsWith("mac/") && genres.includes(example.split("/")[1])) {
      assert.ok(files.includes("arcade.h"),example);
      assert.equal(testSpec.play.review.checks[0].name,"Mac arcade response");
    }
    if (example==="mac/color") {
      assert.match(await readFile(path.join(dir,"README.md"),"utf8"),/Aurora uses the 32-bit screen/);
      assert.equal(testSpec.play.review.checks[0].name,"Aurora moves and warms");
    }
    assert.ok(testSpec.verify || (testSpec.play.steps.length && testSpec.play.review.checks.length),example);
    assert.ok(files.some(f => /^main\.(c|asm|s|p8)$/.test(f)), example);
    for (const file of ["README.md", "MENTAL_MODEL.md", "TROUBLESHOOTING.md"]) {
      assert.ok(files.includes(file), example + " missing " + file);
    }
    const [platform] = example.split("/");
    if (games.has(example) && ["n64", "ps1", "dreamcast"].includes(platform)) {
      const readme = await readFile(path.join(dir, "README.md"), "utf8");
      assert.ok(readme.includes('button:"start"'), example + " start command");
      assert.ok(readme.includes('Use b for '), example + " primary action");
    }
    await rm(dir, {recursive:true});
  }
});

test("3D example input layouts agree with RetroPad and the active-high pad helpers", () => {
  for (const [platform, primary, bit] of [
    ["n64", "a", 0x8000], ["ps1", "cross", 0x4000], ["dreamcast", "a", 4], ["saturn", "a", 64],
  ]) {
    const layout = getInputLayoutCore({platform});
    assert.equal(layout.hardwareBits[primary], bit);
    assert.equal(layout.faceButtons.south, "b");
    assert.equal(portInputToMask({south:true}, platform), 1 << layout.libretroJoypadIds.b);
    assert.equal(portInputToMask({west:true}, platform), 1 << layout.libretroJoypadIds.y);
  }
});

test("Amiga fire uses RetroPad B and the joystick port 2 guide", () => {
  const layout = getInputLayoutCore({platform:"amiga"});
  assert.match(layout.register,/JOY1DAT/);
  assert.equal(portInputToMask({south:true},"amiga"),1 << layout.libretroJoypadIds.b);
});
