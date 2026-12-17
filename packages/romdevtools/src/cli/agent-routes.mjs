// Fixed input fixtures live outside the editable game directory. A changed level,
// palette or control scheme may need a different route, never infer a win.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";

const profiles={
  gbc:{
    five:{x:56,y:136,color:"fffbff",rows:"7c40780404443800",
      digits:["38444c5464443800","1030101010103800","3844040810207c00","7c08100804443800","081828487c080800"]},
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
    five:{x:96,y:0,color:"ffffff",rows:"7e607c0606663c00",
      digits:["3c666e7666663c00","1838181818187e00","3c66060c18307e00","3c66061c06663c00","0c1c3c6c7e0c0c00"]},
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
export function pickupCount({data,width,height},{x,y,color,rows,bars,digits=[]}) {
  function lit(col,row) {
    const i=4*(row*width+col);
    return col<width && row<height && data.subarray(i,i+3).toString("hex")===color;
  }
  if (bars) {
    if(width<=602 || height<=22) return null;
    const count=[0,1,2,3,4].filter(i=>lit(490+28*i,22)).length;
    return count || null; // cannot distinguish zero bars from a changed palette
  }
  if(x+8>width || y+8>height) return null;
  let glyph="";
  for(let j=0;j<8;j++) {
    let bits=0;
    for(let i=0;i<8;i++) bits=bits*2+Number(lit(x+i,y+j));
    glyph+=bits.toString(16).padStart(2,"0");
  }
  if(glyph===rows) return 5;
  const count=digits.indexOf(glyph);
  return count===-1 ? null : count;
}

export function hasFive(image,spec) {
  return pickupCount(image,spec)===5;
}

export async function verifyRoutes(call,args,dir,profile) {
  const checks=[];
  for(const objective of ["victory","defeat"]) {
    const boot=await call("build",{...args,output:"run",frames:profile.boot,screenshotPath:dir && join(dir,objective+"-boot.png")});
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
      const path=dir && join(dir,objective+"-"+state+".png");
      const shot=await call("frame",{op:"screenshot",path});
      if (shot.error) return {passed:false,checks,reason:"Could not capture "+state};
      const expected=state==="restart" ? "restart" : objective;
      const screen=dir ? PNG.sync.read(readFileSync(path)) : shot.screen;
      const match=matchScreen(screen,profile.points?.[expected]??profile.point,profile.colors[expected]);
      if (state==="outbound") {
        match.pickups=pickupCount(screen,profile.five);
        match.fivePickups=match.pickups===5;
        match.pass=match.fivePickups && !match.flat && match.actual!=="outside frame" && match.actual!==match.expected;
        match.expected="five pickups and a screen different from #"+match.expected;
      }
      checks.push({objective,state,frame,path,steps,...match});
      if(!match.pass) break;
    }
  }
  const failed=checks.find(c=>!c.pass);
  if(!failed) return {passed:true,checks};
  const {objective,state,frame,expected,actual,flat}=failed;
  const failure={objective,state,frame,expected,actual};
  let detail=`Expected #${expected}, got #${actual}.`;
  if(state==="outbound") {
    failure.pickups=failed.pickups;
    detail=failed.pickups===null ? "Could not read the five-pickup HUD. Check its position, font and palette." :
      failed.pickups<5 ? `HUD shows ${failed.pickups}/5 pickups. Check game.h positions against the platformer jump path.` :
      "HUD shows 5/5 but the victory screen probe already matched. Check RETURN_HOME.";
  }
  // Reproduce the first failure from a fresh boot, discarding the other route.
  // A late restart may exceed build.play's eleven-step contact sheet limit.
  const steps=checks.filter(c=>c.objective===objective).flatMap(c=>c.steps);
  const replay={build:{...args,output:"run",frames:profile.boot,play:{steps:steps.slice(0,11)}}};
  if(steps.length>11) replay.input={op:"sequence",steps:steps.slice(11)};
  return {passed:false,checks,failure,replay,
    reason:`Starter route mismatch on ${objective} (${state}) at frame ${frame}. ${flat?"Blank screen. ":""}${detail}`};
}
