import assert from "node:assert/strict";
import { test } from "node:test";
import { disc } from "./build.mjs";

test("Saturn IP and ISO root agree on the executable loaded by HLE", () => {
  const program = Buffer.alloc(32123, 0x5a);
  program.writeUInt32BE(0x01234567, 0);
  program.writeUInt32BE(0x89abcdef, program.length - 4);
  const iso = disc(program);
  assert.equal(iso.toString("ascii",0,16),"SEGA SEGASATURN ");
  assert.equal(iso.readUInt32BE(0xe0),4096);
  assert.equal(iso.readUInt32BE(0xe8),0x060ff000);
  assert.equal(iso.readUInt32BE(0xf0),0x06004000);
  assert.equal(iso.readUInt32BE(0xe08),iso.readUInt32BE(0xf0));
  const volume = 16 * 2048;
  assert.equal(iso.toString("ascii",volume+1,volume+6),"CD001");
  function both(at) {
    const n = iso.readUInt32LE(at);
    assert.equal(n,iso.readUInt32BE(at+4));
    return n;
  }
  assert.equal(iso.length,both(volume+80)*2048);
  assert.equal(iso.readUInt16LE(volume+128),2048);
  const root = both(volume+156+2)*2048;
  const parent = root+iso[root];
  const file = parent+iso[parent];
  assert.equal(iso.toString("ascii",file+33,file+33+iso[file+32]),"GAME.BIN;1");
  assert.equal(both(file+10),program.length);
  const start = both(file+2)*2048;
  assert.deepEqual(iso.subarray(start,start+program.length),program);
  assert.ok(iso.subarray(start+program.length).every(x=>!x));
});

test("Saturn disc rejects absent payloads and programs that would overwrite the stack", () => {
  assert.throws(()=>disc(Buffer.alloc(0)),/program size/);
  assert.throws(()=>disc(Buffer.alloc(0xec001)),/program size/);
});
