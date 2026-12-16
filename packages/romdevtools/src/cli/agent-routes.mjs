// Fixed input fixtures live outside the editable game directory. A changed level,
// palette or control scheme may need a different route, never infer a win.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";

const profiles={
  gbc:{
    five:{x:56,y:136,color:"fffbff",rows:"7c40780404443800"},
    boot:90,points:{victory:[51,44],defeat:[89,43],restart:[29,99]},
    colors:{victory:"fffbff",defeat:"fffbff",restart:"fffbff"},
    start:[[4,"start"],[80]],
    victory:[[58,"right","a"],[40],[70,"left","a"],[45]],
    defeat:[[500,"right"],[45]],
    restart:[[4,"start"],[45],[4,"start"],[80]],
  },
  genesis:{
    five:{x:280,y:0,color:"efefef",rows:"007e607c06663c00"},
    boot:90,points:{victory:[124,115],defeat:[146,116],restart:[72,192]},
    colors:{victory:"efefef",defeat:"efefef",restart:"efefad"},
    start:[[4,"start"],[80]],
    victory:[[95,"right","a"],[10],[105,"left","a"],[45]],
    defeat:[[72,"right"],[115],[72,"right"],[115],[72,"right"],[115]],
    restart:[[4,"start"],[45],[4,"start"],[80]],
  },
  dos:{
    five:{bars:true,color:"ffd730"},
    boot:180,point:[160,144],colors:{victory:"34f39e",defeat:"ff381c",restart:"080824"},
    start:[],
    victory:[[105,"right","space"],[15],[120,"left","space"],[32]],
    defeat:[[120,"right"],[32]],
    restart:[[5,"space"],[50]],
  },
  nes:{
    // Each NES pickup awards ten points. Read the tens digit of 00050.
    five:{x:96,y:0,color:"ffffff",rows:"7e607c0606663c00"},
    boot:60,point:[32,32],colors:{victory:"005100",defeat:"a60000",restart:"3cbeff"},
    start:[[4,"start"],[110]],
    victory:[[52,"right","a"],[30],[44,"right","a"],[72],[170,"left","a"],[50]],
    defeat:[[27,"right"],[80],[27,"right"],[80],[27,"right"],[80]],
    restart:[[5,"start"],[70],[4,"start"],[110]],
  },
};

export function routeFor(system,task) {
  return task==="beacon" ? profiles[system] : undefined;
}

export function matchScreen(image,point,expected) {
  const {width,height,data}=image;
  const [x,y]=point;
  if(x>=width || y>=height) return {pass:false,expected,actual:"outside frame"};
  const offset=4*(y*width+x);
  const actual=data.subarray(offset,offset+3).toString("hex");
  const flat=!data.some((v,i)=>i%4!==3 && v!==data[i%4]);
  return {pass:!flat && actual===expected,expected,actual,flat};
}

// Compare the visible digit against the starter font, independently of
// the editable game header. DOS draws one bright bar for each pickup.
export function hasFive({data,width,height},{x,y,color,rows,bars}) {
  function lit(col,row) {
    const i=4*(row*width+col);
    return col<width && row<height && data.subarray(i,i+3).toString("hex")===color;
  }
  if (bars) return [0,1,2,3,4].every(i=>lit(490+28*i,22));
  if(x+8>width || y+8>height) return false;
  for(let j=0;j<8;j++) {
    let bits=0;
    for(let i=0;i<8;i++) bits=bits*2+Number(lit(x+i,y+j));
    if(bits!==parseInt(rows.slice(j*2,j*2+2),16)) return false;
  }
  return true;
}

export async function verifyRoutes(call,args,dir,profile) {
  const checks=[];
  for(const objective of ["victory","defeat"]) {
    const boot=await call("build",{...args,output:"run",frames:profile.boot,screenshotPath:join(dir,objective+"-boot.png")});
    if (!boot.ok) return {passed:false,checks,reason:"Route boot failed. "+String(boot.error??boot.logTail??"No build result").slice(0,300)};
    let frame=profile.boot;
    // Stop on the far side before the trip home. A game that already
    // shows victory here has skipped the return part of the objective.
    const phases=objective==="victory" ? ["outbound","victory","hold","restart"] : ["defeat","hold","restart"];
    for(const state of phases) {
      const inputs=state==="restart" ? profile.restart : state==="hold" ? [[30]] :
        state==="outbound" ? [...profile.start,...profile.victory.slice(0,-2)] :
        state==="victory" ? profile.victory.slice(-2) : [...profile.start,...profile.defeat];
      const steps=inputs.map(([frames,...buttons])=>!buttons.length ? {frames} : args.platform==="dos" ?
        {frames,keys:buttons} : {frames,input:{ports:[Object.fromEntries(buttons.map(key=>[key,true]))]}});
      const run=await call("input",{op:"sequence",steps});
      const duration=steps.reduce((n,s)=>n+s.frames,0);
      if(run.framesRun!==duration) return {passed:false,checks,reason:objective+" "+state+" incomplete input"};
      frame+=duration;
      const path=join(dir,objective+"-"+state+".png");
      const shot=await call("frame",{op:"screenshot",path});
      if (shot.error) return {passed:false,checks,reason:"Could not capture "+state};
      const expected=state==="restart" ? "restart" : objective;
      const screen=PNG.sync.read(readFileSync(path));
      const match=matchScreen(screen,profile.points?.[expected]??profile.point,profile.colors[expected]);
      if (state==="outbound") {
        match.fivePickups=hasFive(screen,profile.five);
        match.pass=match.fivePickups && !match.flat && match.actual!=="outside frame" && match.actual!==match.expected;
        match.expected="five pickups and a screen different from #"+match.expected;
      }
      checks.push({objective,state,frame,path,steps,...match});
      if(!match.pass) break;
    }
  }
  const failed=checks.find(c=>!c.pass);
  return {passed:!failed,checks,...(failed ? {reason:
    `Starter route mismatch on ${failed.objective} (${failed.state}) at frame ${failed.frame}. Expected ${failed.state==="outbound" ? "" : "#"}${failed.expected}, got #${failed.actual}${failed.flat?" on a blank screen":""}. Check the objective, controls, layout and restart.`} : {})};
}
