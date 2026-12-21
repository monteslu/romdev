// ca65 and ld65 run through romdev's isolated WASM workers. The "none"
// target supplies only generic 6502 helpers. The cartridge owns startup.
const flat = `MEMORY {
  ZP: start=$0080, size=$0080, type=rw, file="";
  RAM: start=$0400, size=$3C00, type=rw, file="";
  CART: start=$8000, size=$4000, type=ro, fill=yes, fillval=$FF, file=%O;
}
SEGMENTS {
  ZEROPAGE: load=ZP, type=zp, optional=yes;
  BSS: load=RAM, type=bss, optional=yes;
  CODE: load=CART, type=ro;
  RODATA: load=CART, type=ro, optional=yes;
  FOOTER: load=CART, type=ro, start=$BFFA, optional=yes;
}`;

export async function build({source,sources,includes,asmIncludes,binaryIncludes,linkerConfig},
                            {runCa65,runLd65}){
  let log="";
  const objects={};
  for (const [name,text] of Object.entries(source==null?sources:{"main.s":source})) {
    const result=await runCa65({source:text,includes:{...includes,...asmIncludes},binaryIncludes,target:"atari"});
    log+="--- ca65 ("+name+") ---\n"+result.log;
    if(result.exitCode || !result.object)return {ok:false,log};
    objects["unit"+Object.keys(objects).length+".o"]=result.object;
  }
  const result=await runLd65({objects,target:"none",linkerConfig:linkerConfig||flat});
  log+="--- ld65 ---\n"+result.log;
  if(result.exitCode || !result.binary)return {ok:false,log};
  const {binary}=result;
  // Atari CART type numbers are format-specific, not a capacity field.
  const type = new Map([[8,1],[16,2],[512,110],[1024,42]]).get(binary.length/1024);
  if(!type)return {ok:false,log:log+"\nExpected an 8/16 KiB standard, 512 KiB J(atari)Cart or 1 MiB AtariMax payload."};
  const cart=Buffer.alloc(binary.length+16);
  cart.write("CART");
  cart.writeUInt32BE(type,4);
  cart.writeUInt32BE(binary.reduce((sum,b)=>sum+b,0)>>>0,8);
  cart.set(binary,16);
  return {ok:true,binary:cart,log,map:result.map};
}
