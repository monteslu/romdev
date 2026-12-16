// GPU test for a compiled starter. Run one fresh process per ELF.
import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { LibretroHost } from "romdev-core-host/LibretroHost.js";
import { ensureCore } from "../../src/cores/registry.js";

const [id,elf,out] = process.argv.slice(2);
// Travel 4 pixels per tick and launch from each edge. Test all five
// pickups, the bell and a replay on the next Cross press.
const climb = f=>({
  right:(f>=10&&f<37)||(f>=54&&f<84)||(f>=90&&f<124),
  left:(f>=125&&f<157)||(f>=168&&f<197)||(f>=210&&f<238),
  b:[21,64,96,137,177,219,270].includes(f),
});
// First flip the middle node. Exercise undo in lock two, then visit
// the remaining nodes of each reversible scramble.
const actions = new Map([[16,"b"],[24,"left"],[36,"up"],[46,"b"],[71,"a"]]);
let step = 83;
for(const mask of [0x40040,0x104100,0x8842,0x1080841,0x411114]){
  let x=mask===0x40040?1:2, y=x;
  const press=key=>{actions.set(step,key);step+=4;};
  for(let i=0;i<25;i++)if((mask>>i)&1){
    while(x!==i%5){press(x<i%5?"right":"left");x+=x<i%5?1:-1;}
    while(y!==Math.floor(i/5)){press(y<Math.floor(i/5)?"down":"up");y+=y<Math.floor(i/5)?1:-1;}
    press("b");
  }
}
actions.set(step+18,"b");
const controls = {
  platformer:climb,
  sports:f=>({b:f===16||f===88,right:f>24&&f<40}),
  shmup:f=>({b:true,right:f>32&&f<52,a:f===66}),
  puzzle:f=>actions.has(f)?{[actions.get(f)]:true}:{},
  racing:f=>({b:true,a:f>45,right:f>=50&&f<57}),
  default:f=>({b:f===18,right:f>27&&f<40,a:f>=48&&f<70}),
};
assert.ok(Object.hasOwn(controls,id)&&elf,"usage: node arcade-test.mjs GENRE FILE.elf [OUTPUT_DIR]");
if(out)await mkdir(out,{recursive:true});
const host=new LibretroHost();
const core=await ensureCore("psp");
try {
  await host.loadCore(core.jsPath,core.wasmPath,core);
  await host.loadMedia({platform:"psp",bytes:await readFile(elf),virtualName:id+".elf",systemDir:core.systemDir,coreOptions:core.coreOptions});
  let first;
  const win = id==="platformer"?255:id==="puzzle"?step+9:0;
  const total=win?win+30:105;
  for(let f=1;f<=total;f++){
    host.setInput({ports:[controls[id](f)]});
    host.stepFrames(1);
    if(![10,52,105,win,total].includes(f))continue;
    const {width,height,rgba}=host.screenshotRgba();
    assert.deepEqual([width,height],[480,272]);
    const pixels=Buffer.from(rgba);
    const changed=first&&pixels.reduce((n,v,i)=>n+(first[i]!==v),0);
    if(out)await writeFile(path.join(out,id+"-"+f+".png"),Buffer.from(host.screenshot().pngBase64,"base64"));
    assert.ok(new Set(pixels).size>8,id+" blank");
    if(win&&(f===win||f===total)){
      const offset=(480*101+100)*4;
      const stripe=id==="platformer"?[255,217,108]:[122,247,255];
      assert.equal(pixels.subarray(offset,offset+3).equals(Buffer.from(stripe)),f===win,id+" win and restart");
    }
    if(f===10)first=pixels;
    if(f===52)assert.ok(changed>100,id+" static");
  }
  assert.ok(host.state.audioRing.some(chunk=>chunk.some(v=>v!==0)),id+" silent");
  console.log(id,total,"frames with movement and sound");
} finally { host.dispose(); }
