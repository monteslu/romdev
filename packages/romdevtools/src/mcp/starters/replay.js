// Shared with the public build/play and input/sequence paths. Endpoint 0
// is the settled boot frame. No private emulator controls or test ROMs.
export const courts = {nes:256,gbc:160,genesis:320,snes:256,dos:320};

function step(platform,frames,...buttons) {
  if (!buttons.length) return {frames};
  if (platform==="dos") return {frames,keys:buttons};
  return {frames,input:{ports:[Object.fromEntries(buttons.map(k=>[k,true]))]}};
}

export function catchPlay(platform) {
  const dos = platform==="dos";
  const unit = dos ? 2 : 1;
  const width=courts[platform];
  const start = step(platform,6,dos?"space":"start");
  const steps = [start,{frames:82},step(platform,70,"left"),{frames:65},
    {frames:dos?81:65},{frames:dos?105:130},{frames:166},start,{frames:24}];
  const y=platform==="nes"?14:21;
  const box=(x,w)=>({x:x*unit,y:y*unit,w:w*unit,h:10*unit});
  const points=box(12,24), hearts=box(width-40,28);
  const checks=[];
  const check=(name,region,from,to,expect="changed")=>checks.push({name,region,from,to,expect});
  const floor={nes:191,gbc:120,genesis:192,snes:190,dos:166}[platform];
  const basket=x=>({x:x*unit,y:floor*unit,w:16*unit,h:8*unit});
  check("basket leaves centre",basket(width/2-8),2,3);
  check("basket reaches left",basket(0),2,3);
  check("first fruit scores",points,0,2);
  check("dodge preserves hearts",hearts,0,3,"unchanged");
  check("second fruit scores",points,3,4);
  check("first impact",box(width-40,8),4,5);
  check("second impact",box(width-30,8),5,6);
  check("last heart",box(width-20,8),6,7);
  check("restart restores hearts",hearts,0,9,"unchanged");
  check("restart resets score",points,0,9,"unchanged");
  return {steps,review:{checks,inline:false}};
}

export const previewFrames=platform=>platform==="atari800"?240:platform==="atari5200"?180:platform==="amiga"?850:platform==="mac"?120:60;

export function starterTest(platform,template,path) {
  const run={output:"run",platform,path};
  if (platform==="atari5200" || platform==="atari800") {
    const key=(frames,...keys)=>step(platform,frames,...keys.map(k=>platform==="atari800" && k==="a"?"b":k));
    const steps={platformer:[key(30,"right","a"),key(16)],shmup:[key(60,"a")],
      sports:[key(25,"up")],puzzle:[key(6,"a"),key(20)],racing:[key(60,"a")]}[template] ?? [key(24,"right")];
    return {...run,frames:previewFrames(platform),play:{steps,review:{inline:false,
      checks:[{name:platform+" controller response",from:0,to:steps.length,expect:"changed"}]}}};
  }
  if (platform==="mac" && template==="color") {
    return {...run,frames:previewFrames(platform),play:{steps:[step(platform,24,"right","b")],
      review:{inline:false,checks:[{name:"Aurora moves and warms",region:{x:240,y:155,w:160,h:112},from:0,to:1,expect:"changed"}]}}};
  }
  if (platform==="mac" && template!=="default") {
    const key=(frames,...keys)=>step(platform,frames,...keys);
    const steps={
      platformer:[key(36,"right","b"),key(14)],
      shmup:[key(52,"b")],
      puzzle:[key(6,"b"),key(16)],
      sports:[key(22,"down")],
      racing:[key(76,"b")],
    }[template];
    if(steps)return {...run,frames:previewFrames(platform),play:{steps,review:{inline:false,
      checks:[{name:"Mac arcade response",from:0,to:steps.length,expect:"changed"}]}}};
  }
  if (platform==="mac") {
    return {...run,frames:previewFrames(platform),play:{steps:[step(platform,12,"b"),step(platform,30,"right")],
      review:{inline:false,checks:[{name:"ship leaves centre",region:{x:302,y:397,w:36,h:20},from:0,to:2,expect:"changed"}]}}};
  }
  if (platform==="amiga") {
    const key=(frames,...keys)=>step(platform,frames,...keys);
    const steps={
      platformer:[key(18,"right","b"),{frames:20}],
      shmup:[key(60,"b")],
      puzzle:[key(6,"b"),{frames:130}],
      racing:[key(48,"b")],
      sports:[key(30,"down")],
    }[template] ?? [key(24,"left")];
    return {...run,frames:850,play:{steps,review:{inline:false,
      checks:[{name:"Amiga joystick response",from:0,to:steps.length,expect:"changed"}]}}};
  }
  if (template==="platformer" && ["nes","gbc","genesis","dos"].includes(platform))
    return {...run,verify:"platformer"};
  if (template==="catch_game" && Object.hasOwn(courts,platform))
    return {...run,frames:platform==="snes"?320:180,play:catchPlay(platform)};
  // A smoke test on every other starter. This only asks for a visible
  // response during the controls, without inferring score from motion.
  const press=(frames,...keys)=>step(platform,frames,...keys);
  const fire=platform==="dos"?"space":["n64","ps1","dreamcast","psp","ps2","snes","nes","gb","gbc","gba","nds","sms","gg","genesis","c64","atari2600","atari7800"].includes(platform)?"b":"a";
  const start=platform==="gametank" ? press(20,"start","a") : press(6,platform==="dos"?"enter":"start");
  const intro = [start,{frames:platform==="pce" && template==="platformer" ? 110 : 48}];
  // The race handoff waits for a fresh Start after selecting one player.
  if (platform==="snes" && template==="racing") intro.push(press(6,"start"),{frames:30});
  const action={
    puzzle:[press(6,"left"),press(6,fire),press(20,"down")],
    racing:[press(40,fire,"up"),press(24,fire,"right")],
    shmup:[press(20,"left",fire),press(28,"right",fire)],
    sports:[press(20,"up"),press(24,"right",fire)],
    platformer:[press(12,"right",fire),press(18,"right")],
  }[template] ?? [press(16,fire),press(24,"right")];
  return {...run,frames:platform==="snes"?320:180,play:{
    steps:[...intro,...action],
    review:{inline:false,checks:[{name:"visible response during play",from:intro.length,to:intro.length+action.length,expect:"changed"}]},
  }};
}
