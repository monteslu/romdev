// ca65 and ld65 run through romdev's isolated WASM workers. The "none"
// target supplies only generic 6502 helpers. The cartridge owns startup.
const flat = `MEMORY {
  ZP: start=$0080, size=$0080, type=rw, file="";
  RAM: start=$0400, size=$3C00, type=rw, file="";
  CART: start=$4000, size=$8000, type=ro, fill=yes, fillval=$FF, file=%O;
}
SEGMENTS {
  ZEROPAGE: load=ZP, type=zp, optional=yes;
  BSS: load=RAM, type=bss, optional=yes;
  CODE: load=CART, type=ro;
  RODATA: load=CART, type=ro, optional=yes;
  FOOTER: load=CART, type=ro, start=$BFE8, optional=yes;
}`;

export async function build({source,sources,includes,asmIncludes,binaryIncludes,linkerConfig},
                            {runCa65,runLd65}){
  let log="";
  const objects={};
  for (const [name,text] of Object.entries(source==null?sources:{"main.s":source})) {
    const result=await runCa65({source:text,includes:{...includes,...asmIncludes},binaryIncludes,target:"atari5200"});
    log+="--- ca65 ("+name+") ---\n"+result.log;
    if(result.exitCode || !result.object)return {ok:false,log};
    objects["unit"+Object.keys(objects).length+".o"]=result.object;
  }
  const result=await runLd65({objects,target:"none",linkerConfig:linkerConfig||flat});
  log+="--- ld65 ---\n"+result.log;
  if(result.exitCode || !result.binary)return {ok:false,log};
  const {binary}=result;
  if(![4,8,16,32,40,64,128,256,512].includes(binary.length/1024))
    return {ok:false,log:log+"\nExpected a raw 4/8/16/32/40/64/128/256/512 KiB Atari 5200 cartridge."};
  return {ok:true,binary,log,map:result.map};
}
