import {header,glue} from "./toolbox.mjs";
// A single near-model 68k CODE segment. The frontend previews this exact
// resource, with a restricted set of traps instead of a Macintosh system disk.
export function macBinary(program,data=Buffer.alloc(0)) {
  if(data.length>0x2c0000) throw Error("Mac data fork exceeds the preview RAM budget");
  const padded=Math.ceil(data.length/128)*128;
  if (!program.length || program.length>32764) throw Error("CODE 1 must fit in 32764 bytes");
  // Resource data begins at 256. CODE 0 contains one near-model jump entry.
  const code0=Buffer.from("0000002800000000000000080000002000003f3c0001a9f0","hex");
  const mapAt=256+4+code0.length+8+program.length;
  const fork=Buffer.alloc(mapAt+62);
  [256,mapAt,mapAt-256,62].forEach((v,i)=>fork.writeUInt32BE(v,4*i));
  fork.writeUInt32BE(code0.length,256);
  fork.set(code0,260);
  fork.writeUInt32BE(program.length+4,284);
  fork.writeUInt16BE(1,290);
  fork.set(program,292);
  const map=fork.subarray(mapAt);
  map.set(fork.subarray(0,16));
  map.writeUInt16BE(28,24);
  map.writeUInt16BE(62,26);
  map.write("CODE",30);
  map.writeUInt16BE(1,34);
  map.writeUInt16BE(10,36);
  for(const id of [0,1]){
    const at=38+id*12;
    map.writeUInt16BE(id,at);
    map.writeUInt16BE(65535,at+2);
    map[at+4]=0x14; // locked, preload
    map.writeUIntBE(id?28:0,at+5,3);
  }
  const file=Buffer.alloc(128+padded+Math.ceil(fork.length/128)*128);
  file[1]=6;file.write("Arcade",2);
  file.write("APPLRDV1",65);
  file.writeUInt32BE(data.length,83);
  file.writeUInt32BE(fork.length,87);
  file[122]=file[123]=129;
  let crc=0;
  for(const v of file.subarray(0,124)){
    crc^=v<<8;
    for(let bit=0;bit<8;bit++)crc=((crc<<1)^(crc&32768?0x1021:0))&65535;
  }
  file.writeUInt16BE(crc,124);
  file.set(data,128);
  file.set(fork,128+padded);
  return file;
}
const startup=`.section .start,"ax"
.global _start
_start:
 bsr.w main
 .word 0xa9f4
.global ticks
ticks:
 clr.l -(%sp)
 .word 0xa975
 move.l (%sp)+,%d0
 rts
.global chime
chime:
 move.w #12,-(%sp)
 .word 0xa9c8
 rts
.global keys
keys:
 move.l 4(%sp),-(%sp)
 .word 0xa976
 rts
`;
const linkScript=`ENTRY(_start)
SECTIONS {
 . = 0;
 .text : { *(.start) *(.text .text.*) *(.rodata .rodata.*) }
 .data : { *(.data .data.* .bss .bss.* COMMON) }
 ASSERT(SIZEOF(.data)==0, "Use stack locals or constant data in a single CODE segment")
}`;
export async function build({source,sources,includes={},binaryIncludes={},language="c"},{makeM68kGccTools}){
 const {runCc1m68k,runM68kAs,runM68kLd,runM68kObjcopy}=makeM68kGccTools();
 let log="";
 async function step(p,key){
   const r=await p;
   if(r.log)log+=r.log+"\n";
   if(r.exitCode || !r[key])throw Error("Mac build failed at "+key);
   return r[key];
 }
 try{
   const inputs=source==null?sources:{[language==="c"?"main.c":"main.s"]:source};
   const toolbox=[...Object.values(inputs),...Object.values(includes)].some(c=>c.includes("romdev_mac.h"));
   const objects={"startup.o":await step(runM68kAs({source:startup+(toolbox?glue:"")}),"object")};
   for(const [name,code] of Object.entries(inputs)){
     const asm=/\.c$/i.test(name)?await step(runCc1m68k({
       source:`#line 1 ${JSON.stringify(name)}\n${code}`,headers:{"romdev_mac.h":header,...includes},
       options:["-quiet","-mshort","-Os","-ffreestanding","-fno-builtin","-mpcrel"]
     }),"asmSource"):code;
     objects["unit"+Object.keys(objects).length+".o"]=await step(runM68kAs({source:asm,includes,binaryIncludes}),"object");
   }
   const elf=await step(runM68kLd({objects,linkScript}),"elf");
   const program=await step(runM68kObjcopy({elf}),"binary");
   return {ok:true,binary:macBinary(program,Buffer.from(binaryIncludes["data.bin"]??"", "base64")),log};
 }catch(e){return {ok:false,log:log+e.message};}
}
