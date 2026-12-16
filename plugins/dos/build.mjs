import {lstat, opendir, readFile} from "node:fs/promises";
import path from "node:path";
import nasm from "./wasm/nasm.js";

const maxFiles = 256;
const maxBytes = 4 * 1024 * 1024;
const textFile = /\.(asm|inc|nasm|mac|s|c|h)$/i;
const dataFile = /\.(bin|pal|dat|raw)$/i;

function checkName(name) {
  const parts = name.split("/");
  if (name.length > 240 || parts.length > 16 ||
      parts.some(p => !/^[a-zA-Z0-9_-][a-zA-Z0-9_. -]*$/.test(p) || /[ .]$/.test(p))) {
    throw new Error(`Invalid DOS project path "${name}". Use relative names and / separators.`);
  }
}

// Bound the entire project before copying to the assembler. Preserve filenames
// in MEMFS, while rejecting ambiguous inputs on case-insensitive filesystems.
function fileBudget() {
  let bytes = 0;
  const seen = new Set();
  return (name, size) => {
    checkName(name);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate DOS project file: ${name}`);
    seen.add(key);
    bytes += size;
    if (seen.size > maxFiles || bytes > maxBytes) {
      throw new Error(`DOS assembly inputs exceed ${maxFiles} files or 4 MiB`);
    }
  };
}

export async function readProject(dir, {entry, exclude = []} = {}) {
  if (entry == null) {
    const candidates = await Promise.all(["main.asm","main.c"].map(async name =>
      (await lstat(path.join(dir,name)).catch(() => null))?.isFile() ? name : null));
    if (candidates.every(Boolean)) throw new Error("Both main.asm and main.c exist. Set entry explicitly.");
    entry = candidates.find(Boolean) ?? "main.asm";
  }
  checkName(entry);
  if (!textFile.test(entry)) throw new Error("DOS entry must be a C or assembly source");
  const sources = Object.create(null);
  const asmIncludes = Object.create(null);
  const binaryIncludes = Object.create(null);
  const count = fileBudget();
  let visited = 0;
  async function visit(prefix) {
    const folder = await opendir(path.join(dir, prefix));
    for await (const item of folder) {
      if (++visited > 4096) throw new Error("Too many directory entries. Choose a smaller DOS project folder.");
      const name = prefix + item.name;
      if (item.name.startsWith(".") || item.isSymbolicLink() ||
          exclude.some(glob => path.matchesGlob(name, glob))) continue;
      if (item.isDirectory()) {
        if (["node_modules","build","dist"].includes(item.name)) continue;
        checkName(name);
        await visit(name + "/");
        continue;
      }
      if (!item.isFile()) continue;
      const text = textFile.test(name);
      if (!text && !dataFile.test(name) && !name.startsWith("assets/")) continue;
      const file = path.join(dir, name);
      const stat = await lstat(file);
      if (!stat.isFile()) continue;
      count(name, stat.size);
      if (text) {
        const target = name === entry ? sources : asmIncludes;
        target[name] = await readFile(file, "utf8");
      } else {
        binaryIncludes[name] = await readFile(file, "base64");
      }
    }
  }
  await visit("");
  if (!(entry in sources)) throw new Error(`DOS entry "${entry}" missing. Use main.asm, main.c or set entry.`);
  return {sources, asmIncludes, binaryIncludes};
}

// Preserve the raw compiler output alongside navigable project diagnostics.
function failed(stage, lines, exitCode) {
  const log = lines.join("\n"), issues = [];
  for (const m of log.matchAll(/^Error in "(?:\.\/)?([^"\n]+)" \((\d+):(\d+)\)\r?\n(.+)$/gm)) {
    issues.push({stage, severity:"error", file:m[1], line:Number(m[2]), col:Number(m[3]), message:m[4]});
  }
  for (const m of log.matchAll(/^(?:\.\/)?(.+?):(\d+): (error|warning|fatal): (.+)$/gm)) {
    issues.push({stage, severity:m[3] === "fatal" ? "error" : m[3], file:m[1], line:Number(m[2]), message:m[4]});
  }
  return {ok:false, stage, log, issues, exitCode};
}

export async function build({source, sourceName, sources, language, includes, asmIncludes, binaryIncludes}) {
  const lines = [];
  const output = line => lines.push(line);
  const asm = await nasm({ print:output, printErr:output });
  const count = fileBudget();
  const projectNames = Object.keys(sources ?? {});
  const onlySource = source == null && projectNames.length === 1 ? projectNames[0] : undefined;
  const entry = sourceName ?? onlySource ?? (language === "c" || (sources?.["main.c"] && !sources["main.asm"]) ? "main.c" : "main.asm");
  const isC = /\.c$/i.test(entry) || language === "c";
  const cc = isC ? await (await import("./wasm/smlrc.js")).default({ print:output, printErr:output }) : null;
  const fs = asm.FS;
  const filesystems = cc ? [fs, cc.FS] : [fs];
  for (const target of filesystems) {
    target.mkdir("/project");
    target.chdir("/project");
  }
  function stage(name, value) {
    count(name, Buffer.byteLength(value));
    const parent = path.posix.dirname(name);
    for (const target of filesystems) {
      if (parent !== ".") target.mkdirTree(parent);
      target.writeFile(name, value);
    }
  }
  try {
    if (source != null) stage(entry, source);
    for (const group of [sources,includes,asmIncludes]) {
      for (const [name, text] of Object.entries(group ?? {})) stage(name, text);
    }
    for (const [name, data] of Object.entries(binaryIncludes ?? {})) {
      if (typeof data !== "string" || data.length > Math.ceil(maxBytes/3)*4 ||
          !/^[a-zA-Z0-9+/]*={0,2}$/.test(data) || data.length % 4 === 1) {
        throw new Error(`Invalid or oversized base64 data in ${name}`);
      }
      stage(name, Buffer.from(data, "base64"));
    }
    checkName(entry);
    if (!fs.analyzePath(entry).exists || !fs.isFile(fs.stat(entry).mode)) throw new Error("Missing DOS source " + entry);
  } catch (error) {
    return {ok:false, log:error.message};
  }
  const previous = process.exitCode;
  let exitCode;
  try {
    let program = "./" + entry;
    if (cc) {
      exitCode = cc.callMain(["-seg16","-nobss","-no-externs","-I",".",program,"/generated.asm"]);
      if (exitCode) return failed("smallerc", lines, exitCode);
      // DOS loads a COM at CS:0100 with all segments equal. Call the C entry,
      // then pass its low return byte to DOS. No external CRT or linker.
      const start = "bits 16\norg 100h\nsection .text\ncld\ncall _main\nmov ah,4ch\nint 21h\n";
      program = "/generated.asm";
      fs.writeFile(program, start + cc.FS.readFile(program,{encoding:"utf8"}));
    }
    exitCode = asm.callMain(["-f", "bin", "-o", "/game.com", program]);
  } finally {
    process.exitCode = previous;
  }
  if (exitCode) return failed("nasm", lines, exitCode);
  const binary = fs.readFile("/game.com");
  if (!binary.length || binary.length > 0xff00) {
    return {ok:false, log:"A DOS COM image must occupy 1 to 65280 bytes"};
  }
  return {ok:true, binary, log:lines.join("\n")};
}

// A fresh MEMFS keeps NDISASM's file handles and option state per request.
export async function disassemble(bytes, origin) {
  if (!bytes.length || bytes.length>65536) throw Error("Expected 1 to 65536 DOS code bytes");
  const {default:ndisasm} = await import("./wasm/ndisasm.js");
  const lines = [], errors = [];
  const tool = await ndisasm({print:s=>lines.push(s),printErr:s=>errors.push(s)});
  tool.FS.writeFile("/code.bin",bytes);
  if (tool.callMain(["-b","16","-o",String(origin),"/code.bin"])) {
    throw Error(errors.join("\n") || "NDISASM failed");
  }
  return lines.join("\n")+"\n";
}
