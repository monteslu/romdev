// Single-track, Mode 1, 2048-byte sectors. Yabause quickload uses the IP
// entry at 06002e00 and loads the third root record as the first executable.
// This original HLE bootstrap does not include Sega's authentication code.
const base = 0x06004000;
export function disc(program) {
  if (!program.length || program.length>0xec000) throw Error("Invalid Saturn program size");
  const count = Math.max(32,21+Math.ceil(program.length/2048));
  const iso = Buffer.alloc(2048*count);
  const sector = n => iso.subarray(n*2048,(n+1)*2048);
  function both(b,off,val,n=4) {
    b.writeUIntLE(val,off,n);
    b.writeUIntBE(val,off+n,n);
  }
  iso.fill(32,0,224);
  iso.write("SEGA SEGASATURN ");
  iso.write("ROMDEV",0x10);
  iso.write("RD-00001",0x20);
  iso.write("V1.00020261216CD-1/1",0x2a);
  iso.write("JUE",0x40);
  iso.write("J",0x50);
  iso.write("ROMDEV HOMEBREW",0x60);
  iso.writeUInt32BE(4096,0xe0);
  iso.writeUInt32BE(0x060ff000,0xe8);
  iso.writeUInt32BE(base,0xf0);
  // mov.l target,r0 ; jmp @r0 ; nop ; align ; target
  iso.set([0xd0,1,0x40,0x2b,0,9,0,9],0xe00);
  iso.writeUInt32BE(base,0xe08);
  function record(b,at,name) {
    const dir = name.length===1;
    b[at]=(34+name.length)&~1;
    both(b,at+2,dir ? 20 : 21);
    both(b,at+10,dir ? 2048 : program.length);
    b.set([126,12,16,0,0,0,0],at+18);
    b[at+25]=dir ? 2 : 0;
    both(b,at+28,1,2);
    b[at+32]=name.length;
    b.write(name,at+33);
  }
  const pvd=sector(16),end=sector(17);
  for(const b of [pvd,end]){
    b[0]=b===pvd?1:255;
    b.write("CD001",1);
    b[6]=1;
  }
  pvd.fill(32,8,72);
  pvd.write("SEGA SATURN",8);
  pvd.write("ROMDEV",40);
  both(pvd,80,count);
  both(pvd,120,1,2);
  both(pvd,124,1,2);
  both(pvd,128,2048,2);
  both(pvd,132,10);
  pvd.writeUInt32LE(18,140);
  pvd.writeUInt32BE(19,148);
  sector(18).set([1,0,20,0,0,0,1,0,0,0]);
  sector(19).set([1,0,0,0,0,20,0,1,0,0]);
  record(pvd,156,"\0");
  pvd.fill(32,190,813);
  for(const i of [813,830,847,864]) pvd.write(i<=830?"2026121600000000":"0000000000000000",i);
  pvd[881]=1;
  const root=sector(20);
  record(root,0,"\0");
  record(root,34,"\x01");
  record(root,68,"GAME.BIN;1");
  iso.set(program,21*2048);
  return iso;
}

export async function build({source,sources,includes},{makeShGccTools}) {
  const t=makeShGccTools({cc1Flags:["-mb","-m2"],asFlags:["-big","--isa=sh2"],ldFlags:["-EB"],ldScriptName:"sat.ld",outputName:"main.bin"});
  let log="";
  async function step(p,key){
    const r=await p;
    if(r.log) log+=r.log+"\n";
    if(r.exitCode || !r[key]) throw Error("Saturn build failed at "+key);
    return r[key];
  }
  try {
    const objects={};
    const startup=`.section .start,"ax"
.global _start
_start:
 mov.l begin,r0
 mov.l end,r1
 mov #0,r2
1:
 cmp/hs r1,r0
 bt 2f
 mov.l r2,@r0
 add #4,r0
 bra 1b
 nop
2:
 mov.l entry,r0
 jsr @r0
 nop
3:
 bra 3b
 nop
.align 2
begin: .long __bss
end: .long __end
entry: .long _main
.text
.global ___ashrsi3
___ashrsi3:
 mov r4,r0
 tst r5,r5
 bt 5f
4:
 shar r0
 dt r5
 bf 4b
5:
 rts
 nop
${Array.from({length:31},(_,i)=>".global ___ashiftrt_r4_"+(31-i)+"\n___ashiftrt_r4_"+(31-i)+": shar r4").join("\n")}
 rts
 nop
`;
    objects["boot.o"]=await step(t.runAs({source:startup}),"object");
    for (const [name,code] of Object.entries(source==null ? sources??{} : {"main.c":source})) {
      if(!name.endsWith(".c")) throw Error("Expected C source, got "+name);
      const input={source:`#line 1 ${JSON.stringify(name)}\n${code}`,headers:includes,
        options:["-quiet","-Og","-fno-inline","-ffreestanding","-fno-pic","-fno-builtin"]};
      let result=await t.runCc1(input);
      // The WASM SH compiler can trap depending on its argument layout.
      // Retry once without the compiler ID directive, which is stripped
      // from the raw disc payload anyway. Keep source errors intact.
      if (result.exitCode && result.log?.includes("null function or function signature mismatch")) {
        log+="Retrying "+name+" after a SuperH compiler trap (-fno-ident)\n";
        result=await t.runCc1({...input,options:[...input.options,"-fno-ident"]});
      }
      const asm=await step(result,"asmSource");
      objects["unit"+Object.keys(objects).length+".o"]=await step(t.runAs({source:asm}),"object");
    }
    const linkScript=`ENTRY(_start)
SECTIONS {
 . = ${base};
 .text : { *(.start) *(.text .text.*) }
 .rodata : { *(.rodata .rodata.*) }
 .data : { *(.data .data.*) }
 .bss : { . = ALIGN(4); __bss = .; *(.bss .bss.* COMMON) . = ALIGN(4); __end = .; }
 ASSERT(__end <= 0x060f0000, "Saturn image too large")
}`;
    const elf=await step(t.runLd({objects,linkScript}),"elf");
    const raw=await step(t.runObjcopy({elf}),"binary");
    return {ok:true,binary:disc(raw),log};
  } catch(e) { return {ok:false,log:log+e.message}; }
}
