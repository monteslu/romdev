// Keep generated files outside the source scan. Only a project-directory
// build has an implicit destination. Inline snippets never write to cwd.
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PLATFORM_VIRTUAL_EXT } from "romdev-core-host/LibretroHost.js";
import { hardwareIssue, hardwareRom } from "../../platforms/n64/boot/export.js";
import { pluginFor } from "../../plugins/catalog.js";

const extensions = { ...PLATFORM_VIRTUAL_EXT, genesis:".bin", n64:".z64", ps1:".exe", dreamcast:".elf", sync32:".s32" };
export function isCrt(platform, binary) {
  return platform === "c64" && binary && Buffer.from(binary.subarray(0, 16)).toString() === "C64 CARTRIDGE   ";
}
export function deliveryPath(dir, platform, binary) {
  if (isCrt(platform, binary)) return path.resolve(dir, ".romdev", "game.crt");
  return path.resolve(dir, ".romdev", "game" + (pluginFor(platform)?.extension ?? extensions[platform] ?? ".bin"));
}

async function metadataDir(dir) {
  const folder = path.resolve(dir,".romdev");
  await mkdir(folder,{recursive:true});
  if (!(await lstat(folder)).isDirectory()) throw Error("Expected a real .romdev directory inside the project.");
  return folder;
}

const digest = data => createHash("sha256").update(data).digest("hex");
const safeName = name => typeof name === "string" && /^[\w.-]+$/.test(name) && !name.startsWith(".");

export async function recordStarter(dir, main, settings) {
  const folder = await metadataDir(dir);
  const files = {};
  const edit = [];
  for (const file of new Set([settings,main])) {
    if (!safeName(file)) continue;
    const bytes = await readFile(path.join(dir,file));
    files[file] = digest(bytes);
    const lines = bytes.toString().split("\n");
    const anchors = [];
    for (const [i,line] of lines.entries()) {
      const match = line.match(/^\s*#define\s+(DROP_TICKS|ROCK_PERCENT|CATCH_POINTS|HIT_RADIUS|PICKUP_NAME|PICKUP_GOAL|RETURN_HOME|JUMP\w*|MOVE_SPEED|START_LIVES|LIVES|SPEED|GRAVITY|START_X)\b/) ??
        line.match(/^\s*(?:static\s+)?(?:void|int|u8|uint8_t)\s+(\w*(?:update|jump|collision|spawn|player|hit|draw_hud|main|begin_life)\w*)\s*\([^;]*$/i);
      const symbol = match?.[1] ??
        line.match(/^\s*(?:local\s+)?function\s+([\w.]+)/)?.[1] ??
        line.match(/^\s*(\w*(?:move|restart|respawn|jump|player|hit|collision|update|input|level)\w*):/i)?.[1] ??
        line.match(/\b(opening|goal_[xy]|plat_row|ledge|span|star_[xy])\s*\[[^\]]*\]\s*=/)?.[1] ??
        line.match(/^\s*(?:if|for|while)\s*\(.*?\b(RETURN_HOME|PICKUP_GOAL|jump|ground|life|lives)\b/)?.[1];
      if (symbol && !anchors.some(a => a.startsWith(symbol+"@"))) anchors.push(symbol+"@"+(i+1));
      if (anchors.length===12) break;
    }
    edit.push({file,lines:anchors});
  }
  const marker = path.join(folder,"starter.json");
  await atomicWrite(marker, JSON.stringify({files})+"\n");
  return edit;
}

async function starterStatus(dir) {
  try {
    const folder = path.resolve(dir,".romdev");
    if (!(await lstat(folder)).isDirectory()) return;
    const marker = path.join(folder,"starter.json");
    const stat = await lstat(marker);
    if (!stat.isFile() || stat.size>4096) return;
    const {files} = JSON.parse(await readFile(marker,"utf8"));
    const names = Object.keys(files);
    if (!names.length || names.length>2 || !names.every(safeName)) return;
    const changed = [];
    for (const name of names) {
      const file = path.join(dir,name);
      if (!(await lstat(file)).isFile()) return;
      if (digest(await readFile(file))!==files[name]) changed.push(name);
    }
    return {tracked:names, changed, hint:changed.length ?
      "Test the requested rule on this build. A successful compile alone does not verify gameplay." :
      "Starter logic files unchanged. Edit the requested mechanic before delivery."};
  } catch { return; } // Older projects and missing optional metadata.
}

async function atomicWrite(file, bytes) {
  const temp = path.join(path.dirname(file),".romdev-"+randomUUID()+".tmp");
  try {
    await writeFile(temp,bytes,{flag:"wx"});
    await rename(temp,file);
  } finally { await rm(temp,{force:true}); }
}

export async function n64Delivery(binary, request, autoPath) {
  const issue = hardwareIssue(binary);
  if (issue) {
    if (request) throw Error(issue);
    return {n64:{note:issue}};
  }
  const target = request?.path ?? autoPath;
  if (!target) return {n64:{note:"RSP forwarder detected. Use n64Export for a separate NTSC console image."}};
  const boot = request?.boot ?? "flashcart";
  try {
    const bytes = await hardwareRom(binary,request);
    await mkdir(path.dirname(target),{recursive:true});
    await atomicWrite(target,bytes);
    return {n64:{boot,path:target,bytes:bytes.length,region:"NTSC-U",
      note:boot==="universal" ? "Experimental dual boot. Verify on hardware and in the target emulator." :
        "Flashcart boot. Keep the preview ROM for parallel_n64."}};
  } catch (error) {
    if (request) throw error;
    return {n64:{exportError:error.message}};
  }
}

export async function deliver({dir, platform, outputPath, saveRom=true, n64Export}, binary) {
  const starter = dir && await starterStatus(dir);
  const info = starter ? {starter} : {};
  if (platform==="n64" && (n64Export || !dir || !saveRom || outputPath))
    Object.assign(info,await n64Delivery(binary,n64Export));
  if (!outputPath && (!dir || !saveRom)) return {...info,outputPath:null};
  const file = outputPath || deliveryPath(dir,platform,binary);
  try {
    if (outputPath) await mkdir(path.dirname(file),{recursive:true});
    else await metadataDir(dir);
    await atomicWrite(file,binary);
    if (platform==="n64" && !n64Export && !outputPath)
      Object.assign(info,await n64Delivery(binary,undefined,path.join(path.dirname(file),"game.flashcart.z64")));
    return {...info,outputPath:file};
  } catch (error) {
    if (outputPath) throw error;
    return {...info,outputPath:null,exportError:"ROM not saved. Pass a writable outputPath. "+error.message};
  }
}

// Rebuild first. Never replace the file under test, even on mismatch.
export async function checkDelivery(file, binary) {
  const result = {path:file, expectedSha256:digest(binary), passed:false};
  const stat = await lstat(file).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!stat) return {...result, reason:"missing"};
  if (!stat.isFile()) return {...result, reason:"not a regular file"};
  if (stat.size !== binary.length) return {...result, reason:"size mismatch", actualBytes:stat.size};
  const actualSha256 = digest(await readFile(file));
  if (actualSha256 !== result.expectedSha256) return {...result, actualSha256, reason:"content mismatch"};
  return {...result, actualSha256, passed:true};
}
