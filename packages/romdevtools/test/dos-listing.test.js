import test from "node:test";
import assert from "node:assert/strict";
import { link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { dosEntry, dosListing, executableRange } from "../src/mcp/tools/dos-disasm.js";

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


function mzFixture() {
  // Two paragraphs of header, one relocation at 0001:0001, two trailing
  // bytes outside the declared module and a MOV AX,0003h at CS:IP.
  const file = Buffer.alloc(66);
  file.write("MZ");
  for (const [offset,value] of [[2,64],[4,1],[6,1],[8,2],[22,1],[24,28],[28,1],[30,1]]) {
    file.writeUInt16LE(value,offset);
  }
  file.set([0xb8,3,0,0xcd,0x20],48);
  return file;
}
function inspect(file,args) {
  return executableRange((off,len)=>Buffer.from(file.subarray(off,off+len)),file.length,args);
}

test("MZ load simulation maps the entry and separates relocated bytes from disk", async () => {
  const file = mzFixture();
  const {location,bytes} = await inspect(file,{loadSegment:0x1234,length:3});
  assert.equal(location.entryCS,0x1235);
  assert.equal(location.entryIP,0);
  assert.equal(location.linear,0x12350);
  assert.equal(location.fileOffset,48);
  assert.equal(location.diskHex,"b80300");
  assert.deepEqual(location.relocations,{total:1,hits:1,fileOffsets:[49]});
  assert.equal(bytes.toString("hex"),"b83712");
  assert.equal((await inspect(file,{length:3})).bytes.toString("hex"),"b80300");
  const edge = await inspect(file,{fileOffset:50,length:1,loadSegment:0x1234});
  assert.equal(edge.bytes[0],0x12);
  assert.equal(edge.location.relocations.hits,1);
  assert.equal((await inspect(file,{fileOffset:32})).location.origin,0);
  assert.equal((await inspect(file,{fileOffset:63})).bytes.length,1);
});

test("reject MZ metadata and ranges that escape their declared regions", async () => {
  const file = mzFixture();
  for (const fileOffset of [0,31,64]) await assert.rejects(inspect(file,{fileOffset}), /outside the load image/);
  await assert.rejects(inspect(file,{loadSegment:0x9fff}), /conventional memory/);
  file.writeUInt16LE(15,28);
  await assert.rejects(inspect(file,{length:1}), /relocation word/);
  file.writeUInt16LE(2,6);
  await assert.rejects(inspect(file,{}), /table outside header/);
});

test("COM addresses include the PSP and preserve the original bytes", async () => {
  const {location,bytes} = await inspect(Buffer.alloc(128,0x90),{loadSegment:0x1200,fileOffset:3});
  assert.equal(location.entryIP,0x100);
  assert.equal(location.entryCS,0x1200);
  assert.equal(location.linear,0x12103);
  assert.equal(location.diskHex,"90".repeat(64));
  assert.equal(bytes.length,125);
});
