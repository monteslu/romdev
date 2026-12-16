import test from "node:test";
import assert from "node:assert/strict";
import { link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { dosEntry, dosListing } from "../src/mcp/tools/dos-disasm.js";

test("DOS distinguishes COM origin and MZ entry relative to the load module", () => {
  assert.deepEqual(dosEntry(Buffer.from([0xc3]),1), {format:"COM",fileOffset:0,origin:256,end:1});
  const header = Buffer.alloc(28);
  header.write("MZ");
  header.writeUInt16LE(1,4);
  header.writeUInt16LE(2,8);
  header.writeUInt16LE(3,20);
  header.writeUInt16LE(4,22);
  assert.deepEqual(dosEntry(header,520), {format:"MZ",fileOffset:99,origin:3,relativeCS:4,end:512});
  assert.throws(()=>dosEntry(header,511), /Invalid DOS MZ/);
  assert.throws(()=>dosEntry(header.subarray(0,20),512), /Truncated/);
});

test("DOS listing protects the original executable through alternate paths", async t => {
  const dir = await mkdtemp(join(tmpdir(),"romdev-dos-listing-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path = join(dir,"demo.com"), alias = join(dir,"listing.asm");
  const code = Buffer.from([0xcd,0x20]);
  await writeFile(path,code);
  await link(path,alias);
  for (const outputPath of [path,alias]) {
    await assert.rejects(dosListing({path,outputPath,target:"rom"}), /must differ/);
  }
  assert.deepEqual(await readFile(path),code);
});
