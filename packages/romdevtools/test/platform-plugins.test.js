import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { c } from "tar";

// One process, two real host workers, no HTTP port and no registry traffic.
test("approved platform packages install lazily and work on the original tool surface", {timeout:60000}, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "romdev-plugins-"));
  t.after(() => rm(root, { recursive:true, force:true }));
  const pkg = path.join(root, "package");
  const file = async (name, contents) => {
    const full = path.join(pkg, name);
    await mkdir(path.dirname(full), { recursive:true });
    await writeFile(full, contents);
  };
  const core = path.dirname(fileURLToPath(import.meta.resolve("romdev-core-fake08")));
  await cp(path.join(core, "wasm"), path.join(pkg, "wasm"), { recursive:true });
  const cart = 'pico-8 cartridge // http://www.pico-8.com\nversion 18\n__lua__\nfunction _draw() cls(8) end\n';
  const platform = "tiny8";
  const meta = { type:"module", name:"@test/romdev-tiny8", version:"1.0.0", romdev:{api:1, platform},
    scripts:{ postinstall:"exit 1" } };
  await file("assets/metadata.txt", "demo");
  await file("package.json", JSON.stringify(meta));
  await file("build.mjs", `
    import {readFile} from "node:fs/promises";
    import path from "node:path";
    export async function readProject(dir) {
      return { sources: {"virtual.p8": await readFile(path.join(dir, "main.p8"), "utf8")}, includes:{}, binaryIncludes:{} };
    }
    export function build({source}) { return {ok:true, binary:Buffer.from(source)}; }
  `);
  await file("src/platforms/tiny8/MENTAL_MODEL.md", "Example system guide");
  await file("src/platforms/tiny8/lib/data.dat", Buffer.from([255,0,129]));
  await file("src/platforms/tiny8/lib/pixel.h", "void pixel(void);");
  await file("examples/tiny8/start.p8", cart);
  const archive = path.join(root, "tiny.tgz");
  await c({ cwd:root, file:archive, gzip:true }, ["package"]);
  const digest = data => "sha512-" + createHash("sha512").update(data).digest("base64");
  const row = { platform, pkg:meta.name, version:meta.version, archive, api:1,
    integrity:digest(await readFile(archive)), displayName:"Tiny Eight", coreName:"fake08",
    systemDir:"assets", coreOptions:{tiny8_test:"enabled"},
    language:"lua", toolchain:"tiny-pack", extension:".p8",
    templates:{ default:{ main:"start.p8", describe:"Paint the screen red", runtime:[{src:"lib/data.dat",dst:"assets/data.dat"},{src:"lib/pixel.h",dst:"include/pixel.h"}] } } };
  const catalog = path.join(root, "allowed.json");
  const home = path.join(root, "cache");
  process.env.ROMDEV_PLUGIN_CATALOG = catalog;
  process.env.ROMDEV_PLUGIN_DIR = home;
  process.env.ROMDEV_PLUGIN_MAX_RSS_MB = "1234";
  process.env.ROMDEV_PLUGIN_OFFLINE = "1";
  // Reject unapproved sources and unsafe paths at catalog load, before I/O.
  for (const [index, bad] of [
    { ...row, archive:"relative.tgz" },
    { ...row, pkg:"https://example.com/pack.tgz" },
    { ...row, templates:{ default:{ main:"../escape", describe:"bad" } } },
    { ...row, api:2 },
    { ...row, systemDir:"../outside" },
  ].entries()) {
    await writeFile(catalog, JSON.stringify([bad]));
    await assert.rejects(import(`../src/plugins/catalog.js?invalid=${index}`), { name:"ZodError" });
  }
  await writeFile(catalog, JSON.stringify([row]));
  const { buildToolRegistry, runTool } = await import("../src/http/tool-registry.js");
  const { createHostRunnerPool } = await import("../src/mcp/host-runners.js");
  const { ensureInstalled, installed, installationStatus } = await import("../src/plugins/install.js");
  const { fallbackFor, packageDir } = await import("../src/plugins/catalog.js");
  const { liveSkillDoc } = await import("../src/http/skill-doc.js");
  const { clearHost } = await import("../src/mcp/state.js");
  const key = "plugin-integration";
  const registry = buildToolRegistry(key);
  const call = async (name, args) => {
    const result = await runTool(registry.get(name), args, key);
    assert.ok(result.ok, result.error);
    return result.result;
  };
  const pool = createHostRunnerPool();
  try {
    assert.match(await liveSkillDoc(), /tiny8=Tiny Eight/);
    assert.match(await liveSkillDoc(), /saturn=Sega Saturn/);
    assert.match(await liveSkillDoc(), /amiga=Amiga 500/);
    assert.match(await liveSkillDoc(), /mac=Macintosh II/);
    assert.match(await liveSkillDoc(), /atari5200/);
    assert.match(await liveSkillDoc(), /atari800/);
    const status = () => call("platform", {op:"list", platform, slim:true});
    assert.equal((await status()).plugin.installed, false);
    const all = await call("platform",{ op:"list", slim:true });
    for (const id of ["dos","psp","ps2","nds","saturn","amiga","mac","atari5200","atari800"]) {
      const entry=all.platforms.find(p=>p.platform===id);
      assert.equal(entry.plugin.source,"official",id);
      assert.equal(entry.plugin.status,"offline",id);
      assert.equal(entry.plugin.installed,false,id);
      const {examples} = await call("examples",{op:"list",platform:id});
      for (const genre of ["platformer","shmup","puzzle","sports","racing"]) {
        const game = examples.find(item=>item.example===id+"/"+genre);
        assert.equal(game?.genre,genre,id+"/"+genre);
        assert.equal(game.players,1);
      }
    }
    assert.equal(all.platforms.find(p => p.platform === platform).plugin.starters,undefined);
    assert.equal((await call("platform",{op:"list",platform:"dos"})).plugin.package,"romdev-plugin-dos");
    await assert.rejects(call("platform",{op:"resolve",platform:"nds"}), /offline/i);
    const discovery = (await status()).plugin;
    assert.equal(discovery.status, "local");
    assert.deepEqual(discovery.starters,[{example:"tiny8/default",language:"lua"}]);
    const starters = await call("examples",discovery.examples);
    assert.equal(starters.examples[0].language,"lua");
    assert.deepEqual((await status()).plugin.prefetch, {op:"resolve",platform});
    assert.equal(installationStatus(fallbackFor("pico8")), "offline");
    await rename(archive,archive+".paused");
    const blocked = (await status()).plugin;
    assert.equal(blocked.status,"archive-unavailable");
    assert.equal(blocked.installOnUse,false);
    assert.match(blocked.remedy,/Restore/);
    assert.equal(blocked.prefetch,undefined);
    assert.equal(blocked.examples,undefined);
    await rename(archive+".paused",archive);
    assert.equal((await call("platform",{op:"capabilities", platform})).ops.run,true);
    assert.equal((await call("examples",{op:"list",platform})).fork.example, "tiny8/default");
    assert.equal((await call("catalog",{op:"search",platform,query:"compile"})).matches[0].example.platform, platform);
    const lookup = await call("catalog",{op:"search",query:"pixel.h header video fill sound source file"});
    assert.deepEqual(lookup.matches[0].example,{op:"show",example:"tiny8/default",file:"include/pixel.h"});
    assert.equal(lookup.matches[0].tool,"examples");
    const other = await call("catalog",{op:"search",platform:"nes",query:"pixel.h header"});
    assert.ok(!other.matches.some(match => match.example?.file === "include/pixel.h"));
    assert.equal(existsSync(home), false);
    await assert.rejects(ensureInstalled(fallbackFor("pico8")), /OFFLINE/);
    await assert.rejects(call("build",{output:"run",platform:"unlisted",source:cart}),/no core/);
    assert.equal(existsSync(home), false);
    await assert.rejects(ensureInstalled({...row, integrity:digest("wrong")}), /integrity mismatch/);
    await assert.rejects(ensureInstalled({...row, version:"1.0.1"}), /version mismatch/);
    await assert.rejects(ensureInstalled({...row, platform:"wrong"}), /incompatible/);
    assert.equal(installed(row),false);
    // A valid package alongside an unrelated file is still an invalid archive.
    await writeFile(path.join(root, "outside.txt"), "extra");
    const dirty = path.join(root, "dirty.tgz");
    await c({ cwd:root, file:dirty, gzip:true }, ["package", "outside.txt"]);
    await assert.rejects(ensureInstalled({...row, archive:dirty, integrity:digest(await readFile(dirty))}), /Unsafe path/);
    assert.deepEqual(await readdir(path.dirname(packageDir(row))), []);
    // Both calls must install and continue in the same invocation.
    const pending = Promise.all(["first","second"].map(k =>
      pool.call(k, "build", {output:"run", platform, source:cart, frames:30})));
    assert.deepEqual(pool.info().map(r => r.maxRssMb), [1234,1234]);
    const results = await pending;
    for (const result of results) {
      assert.ok(!result.isError, result.content[0]?.text);
      assert.ok(result.content.some(c => c.type === "image"), result.content[0]?.text);
    }
    assert.deepEqual(pool.info().map(r => r.maxRssMb), [1234,1234]);
    assert.deepEqual(await readdir(path.dirname(packageDir(row))), [path.basename(packageDir(row))]);
    assert.equal((await status()).plugin.installed, true);
    assert.equal((await call("platform",{op:"toolchains",id:"tiny-pack"})).installed,true);
    await rm(path.join(packageDir(row), "build.mjs"));
    assert.equal(installed(row), false);
    await ensureInstalled(row);
    assert.equal(installed(row), true);
    const { resolveCore } = await import("../src/cores/registry.js");
    const resolved = resolveCore(platform);
    assert.equal(resolved.systemDir, path.join(packageDir(row), "assets"));
    assert.equal(resolved.coreOptions.tiny8_test, "enabled");
    await rm(archive);
    assert.equal((await status()).plugin.status, "ready");
    assert.equal((await call("platform",{op:"doc",platform,name:"mental_model"})).contents,"Example system guide");
    const shown = await call("examples",{op:"show",example:"tiny8/default"});
    assert.equal(shown.source,cart);
    assert.deepEqual(shown.headers,["include/pixel.h"]);
    assert.equal((await call("examples",lookup.matches[0].example)).source,"void pixel(void);");
    await assert.rejects(call("examples",{op:"show",example:"tiny8/default",file:"lib/pixel.h"}), /can.t read/);
    await assert.rejects(call("examples",{op:"show",example:"tiny8/default",file:"../../package.json"}), /escapes/);
    const project = path.join(root, "project");
    const resolvedPlugin = (await call("platform",discovery.prefetch)).plugin;
    assert.equal(resolvedPlugin.status,"ready");
    assert.deepEqual(resolvedPlugin.starters,discovery.starters);
    const fork = await call("examples",{...starters.fork,name:"Red",path:project});
    assert.deepEqual(fork.build,{output:"run",platform,path:project,frames:60});
    assert.equal(await readFile(path.join(project,"MENTAL_MODEL.md"),"utf8"),"Example system guide");
    assert.deepEqual(await readFile(path.join(project,"assets/data.dat")),Buffer.from([255,0,129]));
    assert.match(await readFile(path.join(project,".gitignore"),"utf8"), /!main\.p8/);
    const rerun = await pool.call("first", "build", fork.build);
    assert.ok(rerun.content.some(c => c.type === "image"), rerun.content[0]?.text);
    const { outputPath } = fork.exportRom;
    assert.equal(outputPath,path.join(project,"romdev-export.p8"));
    const built = await call("build",fork.exportRom);
    assert.equal(built.ok,true);
    assert.equal(await readFile(outputPath, "utf8"),cart);
    assert.equal((await call("loadMedia",{platform,path:outputPath})).loaded,true);
    await call("input",{op:"press",button:"a",frames:20});
    const shot = path.join(root, "screen.png");
    await call("frame",{op:"screenshot",path:shot});
    const {PNG} = await import("pngjs");
    const png = PNG.sync.read(await readFile(shot));
    assert.equal(png.width,128);
    assert.ok(png.data[0] > 200 && png.data[1] < 100, "PICO-8 red screen");
  } finally {
    clearHost(key);
    await pool.shutdownAll();
  }
});

test("proxied cores unload on the owning thread and release the pthread pool on eviction", async () => {
  const { LibretroHost } = await import("romdev-core-host/LibretroHost.js");
  const host = new LibretroHost();
  const calls = [];
  host._proxied = true;
  host.mod = {
    _retro_unload_game: () => calls.push("wrong thread"),
    _retro_deinit: () => calls.push("wrong thread"),
    _romdev_proxied_unload: () => calls.push("unload"),
    PThread: { terminateAllThreads: () => calls.push("terminate") },
  };
  host.status.loaded = true;
  host.unloadMedia();
  host.status.loaded = true;
  host.dispose();
  host.dispose();
  assert.deepEqual(calls, ["unload", "terminate"]);
});

test("a stalled app thread times out and releases the whole pool", async () => {
  const { LibretroHost } = await import("romdev-core-host/LibretroHost.js");
  const host = new LibretroHost();
  host._proxied = true;
  let stopped = 0;
  host.mod = { PThread: { terminateAllThreads: () => stopped++ } };
  await assert.rejects(host._waitForProxy("GL initialization", () => false, false, 0), /timed out during GL/);
  assert.equal(host.mod, null);
  assert.equal(stopped, 1);
});

test("proxied media preserves streamed paths and honors need_fullpath", async () => {
  const { LibretroHost } = await import("romdev-core-host/LibretroHost.js");
  const bytes = new Uint8Array(256).fill(42);
  for (const mode of ["stream", "path", "buffer"]) {
    const host = new LibretroHost();
    host._proxied = true;
    host._noderawfs = mode === "stream";
    const heap = new Uint8Array(1024);
    const view = new DataView(heap.buffer);
    let next = 16;
    const writes = [];
    host.mod = {
      HEAPU8: heap,
      _malloc(n) { const p = next; next += n; return p; },
      _free() {},
      _retro_get_system_info(p) { heap[p + 12] = Number(mode !== "buffer"); },
      setValue(p, v) { view.setInt32(p, v, true); },
      FS: { writeFile(name, data) { writes.push([name, data]); } },
      _romdev_app_fs_write(p, data, len) { writes.push(["proxy", heap.slice(data, data + len)]); },
      _romdev_proxied_load_game_start(p) {
        assert.equal(view.getInt32(p + 8, true), mode === "buffer" ? bytes.length : 0);
        assert.equal(view.getInt32(p + 4, true) !== 0, mode === "buffer");
      },
      _romdev_proxied_load_state: () => 2,
      _romdev_boot_error: () => 1,
      UTF8ToString: () => "fixture rejected",
    };
    const input = mode === "stream" ? { path:"/fixture.iso" } : { bytes, virtualName:"fixture.iso" };
    await assert.rejects(host.loadMedia({ platform:"psp", ...input }), /romdev: fixture rejected/);
    assert.deepEqual(writes, mode === "stream" ? [] : [[mode === "path" ? "/rom.iso" : "proxy", bytes]]);
    if (mode !== "buffer") assert.ok(next < bytes.length);
  }
});
