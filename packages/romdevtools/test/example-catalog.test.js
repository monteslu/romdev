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

test("every platform has the five common genres and each starter forks with its guides", {timeout:process.env.ROMDEV_RIDGE_ALL ? 900000 : 120000}, async t => {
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
  const adventures = catalog.filter(row => row.genre === "3d");
  assert.equal(adventures.length,18);
  for (const {example} of adventures) {
    const platform=example.split("/")[0];
    const ranked=await examples({op:"list",platform,query:"3D adventure",slim:true});
    assert.equal(JSON.parse(ranked.content[0].text).fork.example,example);
  }
  for (const {example,genre} of catalog) {
    // The release matrix bakes the banked landscapes. Keep a compact fork here
    // for the usual catalog gate, alongside the controller tests in fox-*.test.js.
    if (genre==="3d" && example!=="atari2600/3d" && !process.env.ROMDEV_RIDGE_ALL) continue;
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
    if (genre==="3d") {
      assert.ok(files.includes(".ridge"));
      const source = await readFile(receipt.sourceFile,"utf8");
      assert.ok(source.length > 1000);
      assert.ok(receipt.controls && receipt.goal);
      if (example==="atari2600/3d") {
        const shown = await examples({op:"show",example,limit:320});
        assert.equal(JSON.parse(shown.content[0].text).source,source.slice(0,320));
      }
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
