// Exercise the packaged emulator, linker config, binary assets and CPU inspection.
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildToolRegistry, runTool } from "../../packages/romdevtools/src/http/tool-registry.js";
import { clearHost } from "../../packages/romdevtools/src/mcp/state.js";

const key = "atari800-bank-test";
const tools = buildToolRegistry(key);
async function call(name, args) {
  const response = await runTool(tools.get(name), args, key);
  assert.ok(response.ok && response.result?.ok !== false, response.result?.log || response.error);
  return response.result;
}

const platform = "atari800";
const dir = await mkdtemp(join(tmpdir(), "romdev-atari800-"));
async function boot(path,coreOptions,expected) {
  await call("loadMedia",{platform,path,coreOptions});
  await call("frame",{op:"step",frames:400});
  const cpu=await call("cpu",{op:"read"});
  const ram=await call("memory",{op:"read",region:"system_ram",offset:0x500,length:expected.length,inline:true});
  assert.equal(ram.hex,expected.toString("hex"),path+" PC "+cpu.pcHex);
  assert.equal(cpu.registers.a,"$58");
  console.log(path,coreOptions,"OK");
}
try {
  for(const [type,banks] of [[1,1],[110,64],[42,128]]) {
    // Type 42 boots in the final bank. The other two start at bank zero.
    const data=Buffer.alloc((banks-1)*8192);
    for(let i=0;i<banks-1;i++) data[8192*i]=type===42?i:i+1;
    const bankData=banks>1?'.segment "BANKS"\n.incbin "banks.dat"':'';
    const source=`${bankData}
.segment "CODE"
.byte ${type===42?127:0}
init: rts
start:
  sei
  lda #0
  sta $d40e
  ldx #0
: lda loop,x
  sta $0600,x
  inx
  cpx #done-loop
  bne :-
  jmp $0600
loop:
  ldx #0
: sta $d500,x
  lda $a000
  sta $0500,x
  inx
  cpx #${banks}
  bne :-
  lda #$58
  jmp $0600+(*-loop)
done:
.segment "FOOTER"
.word start
.byte 0,4
.word init`;
    const block="DATA: start=$0000, size="+data.length+", file=%O;";
    const linkerConfig=`MEMORY {
      ${type===42?block:""}
      ROM: start=$A000, size=$2000, file=%O, fill=yes;
      ${type===110?block:""}
    }
    SEGMENTS {
      ${banks>1?"BANKS: load=DATA, type=ro;":""}
      CODE: load=ROM, type=ro;
      FOOTER: load=ROM, type=ro, start=$BFFA;
    }`;
    const path=join(dir,"bank"+type+".car");
    await call("build",{platform,output:"rom",language:"asm",source,linkerConfig,
      binaryIncludes:banks>1?{"banks.dat":data.toString("base64")}:{},outputPath:path});
    const bytes=await readFile(path);
    assert.equal(bytes.length,16+banks*8192);
    assert.equal(bytes.readUInt32BE(4),type);
    assert.equal(bytes.readUInt32BE(8),bytes.subarray(16).reduce((a,b)=>a+b,0));
    const expected=Buffer.from(Array.from({length:banks},(_,i)=>i));
    await boot(path,{atari800_system:"400/800 (OS B)",atari800_ntscpal:"PAL"},expected);
    await boot(path,{atari800_system:"130XE (128K)",atari800_ntscpal:"NTSC"},expected);
  }
  // Poll CONSOL and SKSTAT from inside the machine, not via shadow RAM.
  const inputCart=join(dir,"input.car");
  await call("build",{platform,output:"rom",language:"asm",outputPath:inputCart,source:`
.segment "FOOTER"
.word main
.byte 0,4
.word init
.segment "CODE"
init: rts
main:
  lda $d01f
  and #7
  sta $0500
  lda $d20f
  and #4
  sta $0501
  jmp main`});
  await call("loadMedia",{platform,path:inputCart});
  await call("frame",{op:"step",frames:240});
  for (const [buttons,keys,expected] of [[{},[],"0704"],[{start:true},["a"],"0600"],
    [{select:true},[],"0504"],[{l:true},["space"],"0300"],[{},[],"0704"]]) {
    await call("input",{op:"sequence",steps:[{frames:6,input:{ports:[buttons],keys}}]});
    const ram=await call("memory",{op:"read",region:"system_ram",offset:0x500,length:2,inline:true});
    assert.equal(ram.hex,expected,JSON.stringify({buttons,keys,actual:ram.hex}));
  }
  await call("input",{op:"set",keys:["return"]});
  await call("frame",{op:"step",frames:4});
  const held=await call("memory",{op:"read",region:"system_ram",offset:0x501,length:1,inline:true});
  assert.equal(held.hex,"00");
  await call("input",{op:"set",keys:[]});
  console.log("Console buttons and keyboard press/release OK");
  // A minimal executable and a boot sector. Write X at $0500 and loop.
  const program=Buffer.from([0xa9,0x58,0x8d,0,5,0x4c,0x05,0x20]);
  const xex=join(dir,"test.xex");
  await writeFile(xex,Buffer.concat([Buffer.from([255,255,0,32,7,32]),program]));
  await boot(xex,{},Buffer.from("X"));
  const disk=Buffer.alloc(16+720*128);
  disk.set([0x96,0x02,0x80,0x16,128,0]);
  disk.set([0,1,0xfa,0x1f,0,32],16);
  disk.set(program,22);
  const atr=join(dir,"test.atr");
  await writeFile(atr,disk);
  await boot(atr,{},Buffer.from("X"));
} finally {
  await clearHost(key);
  await rm(dir,{recursive:true,force:true});
}
