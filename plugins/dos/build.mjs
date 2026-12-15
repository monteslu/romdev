import {readFile} from "node:fs/promises";
import path from "node:path";
import nasm from "./wasm/nasm.js";

export async function readProject(dir) {
  const source = await readFile(path.join(dir, "main.asm"), "utf8");
  return { sources: { "main.asm": source }, includes: {}, binaryIncludes: {} };
}

export async function build({source}) {
  if (!source) return {ok:false, log:"Expected a single NASM source file (main.asm)"};
  const lines = [];
  const output = line => lines.push(line);
  const asm = await nasm({ print:output, printErr:output });
  asm.FS.writeFile("/main.asm", source);
  const previous = process.exitCode;
  let exitCode;
  try {
    exitCode = asm.callMain(["-f", "bin", "-o", "/game.com", "/main.asm"]);
  } finally {
    process.exitCode = previous;
  }
  if (exitCode) return {ok:false, log:lines.join("\n"), exitCode};
  const binary = asm.FS.readFile("/game.com");
  if (!binary.length || binary.length > 0xff00) {
    return {ok:false, log:"A DOS COM image must occupy 1 to 65280 bytes"};
  }
  return {ok:true, binary, log:lines.join("\n")};
}
