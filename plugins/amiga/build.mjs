// Standard DD floppy with a custom boot block and contiguous raw sectors.
export const diskBytes = 80 * 2 * 11 * 512;
export function checksum(bytes) {
  let sum=0;
  for(let i=0;i<1024;i+=4){
    sum+=bytes.readUInt32BE(i);
    if(sum>0xffffffff)sum-=0xffffffff;
  }
  return (~sum)>>>0;
}
export function adf(boot,payload) {
  if(!boot.length || boot.length>1012 || !payload.length || payload.length>0x30000)
    throw Error("Invalid Amiga boot block or payload size");
  const disk=Buffer.alloc(diskBytes);
  disk.write("DOS\0",0);
  disk.writeUInt32BE(880,8);
  disk.set(boot,12);
  disk.writeUInt32BE(checksum(disk),4);
  disk.set(payload,1024);
  return disk;
}

// trackdisk supplies the open IO request in A1. Allocate the linked address
// before reading, shut down the drive, and take over in supervisor mode.
function loader(length) {
  return `.text
.globl _start
_start:
 move.l 4.w,%a6
 move.l %a1,%a4
 move.l #0x30000,%d0
 move.l #0x40000,%a1
 jsr -204(%a6)
 tst.l %d0
 beq fail
 move.l %a4,%a1
 move.w #2,28(%a1)
 move.l #${length},36(%a1)
 move.l %d0,40(%a1)
 move.l #1024,44(%a1)
 jsr -456(%a6)
 tst.b %d0
 bne fail
 move.l %a4,%a1
 move.w #9,28(%a1)
 clr.l 36(%a1)
 jsr -456(%a6)
 lea enter(%pc),%a5
 jsr -30(%a6)
fail:
 move.w #0xf00,0xdff180
 bra fail
enter:
 move.w #0x2700,%sr
 move.l #0x70000,%sp
 move.w #0x7fff,0xdff09a
 move.w #0x7fff,0xdff096
 move.w #0x7fff,0xdff09c
 jmp 0x40000
`;
}
const startup=`.section .start,"ax"
.global _start
_start:
 lea __bss,%a0
 lea __end,%a1
1:
 cmp.l %a1,%a0
 bcc 2f
 clr.l (%a0)+
 bra 1b
2:
 jsr main
3:
 bra 3b
`;
export async function build({source,sources,includes={},binaryIncludes={},language="c"},{makeM68kGccTools}){
 const {runCc1m68k,runM68kAs,runM68kLd,runM68kObjcopy}=makeM68kGccTools();
 let log="";
 async function step(p,key){
   const r=await p;
   if(r.log)log+=r.log+"\n";
   if(r.exitCode || !r[key])throw Error("Amiga build failed at "+key);
   return r[key];
 }
 async function link(objects,base){
   const linkScript=`ENTRY(_start)
SECTIONS {
 . = ${base};
 .text : { *(.start) *(.text .text.*) }
 .rodata : { *(.rodata .rodata.*) }
 .data : { *(.data .data.*) }
 .bss : { . = ALIGN(4); __bss = .; *(.bss .bss.* COMMON) . = ALIGN(4); __end = .; }
 ASSERT(__end <= 0x6c000, "Amiga program exceeds chip RAM budget")
}`;
   const elf=await step(runM68kLd({objects,linkScript}),"elf");
   return step(runM68kObjcopy({elf}),"binary");
 }
 try{
   const objects={"startup.o":await step(runM68kAs({source:startup}),"object")};
   const inputs=source==null?sources:{[language==="c"?"main.c":"main.s"]:source};
   for(const [name,code] of Object.entries(inputs)){
     const asm=/\.c$/i.test(name)?await step(runCc1m68k({
       source:`#line 1 ${JSON.stringify(name)}\n${code}`,headers:includes,
       options:["-quiet","-mshort","-Os","-ffreestanding","-fno-builtin","-fno-pic"]
     }),"asmSource"):code;
     objects["unit"+Object.keys(objects).length+".o"]=await step(runM68kAs({source:asm,includes,binaryIncludes}),"object");
   }
   const payload=await link(objects,0x40000);
   const boot=await link({"loader.o":await step(runM68kAs({source:loader(Math.ceil(payload.length/512)*512)}),"object")},0);
   return {ok:true,binary:adf(boot,payload),log};
 }catch(e){return {ok:false,log:log+e.message};}
}
