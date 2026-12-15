import {lstat, opendir, readFile} from "node:fs/promises";
import path from "node:path";
import nasm from "./wasm/nasm.js";

const maxFiles = 256;
const maxBytes = 4 * 1024 * 1024;
const textFile = /\.(asm|inc|nasm|mac|s)$/i;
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

export async function readProject(dir, {entry = "main.asm", exclude = []} = {}) {
  checkName(entry);
  if (!textFile.test(entry)) throw new Error("DOS entry must be an assembly source");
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
  if (!(entry in sources)) throw new Error(`DOS entry "${entry}" missing. Use main.asm or set entry.`);
  return {sources, asmIncludes, binaryIncludes};
}

export async function build({source, sourceName, sources, includes, asmIncludes, binaryIncludes}) {
  const lines = [];
  const output = line => lines.push(line);
  const asm = await nasm({ print:output, printErr:output });
  const count = fileBudget();
  const entry = sourceName ?? "main.asm";
  const fs = asm.FS;
  fs.mkdir("/project");
  fs.chdir("/project");
  function stage(name, value) {
    count(name, Buffer.byteLength(value));
    const parent = path.posix.dirname(name);
    if (parent !== ".") fs.mkdirTree(parent);
    fs.writeFile(name, value);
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
    if (!fs.analyzePath(entry).exists || !fs.isFile(fs.stat(entry).mode)) throw new Error("Expected NASM input main.asm");
  } catch (error) {
    return {ok:false, log:error.message};
  }
  const previous = process.exitCode;
  let exitCode;
  try {
    exitCode = asm.callMain(["-f", "bin", "-o", "/game.com", "./" + entry]);
  } finally {
    process.exitCode = previous;
  }
  if (exitCode) return {ok:false, log:lines.join("\n"), exitCode};
  const binary = fs.readFile("/game.com");
  if (!binary.length || binary.length > 0xff00) {
    return {ok:false, log:"A DOS COM image must occupy 1 to 65280 bytes"};
  }
  return {ok:true, binary, log:lines.join("\n")};
}
