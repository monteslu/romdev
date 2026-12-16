import { PNG } from "pngjs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { imageContent, jsonContent } from "../util.js";

// Transparent index 0 plus three inks. Each strip is in playback order.
const sprites = {
  scout: [
    ["..1111..",".122221.",".123131.",".122221.","..1331..",".132231.","..1221..",".11..11."],
    ["..1111..",".122221.",".123131.",".122221.",".11331..","..12231.","..1211..","..11...."],
    ["........","..1111..",".122221.",".123131.",".122221.",".113311.","..1221..",".11..11."],
    ["..1111..",".122221.",".123131.",".122221.","..13311.",".13221..","..1121..","....11.."],
  ],
  frog: [
    [".11..11.","13111331","11111111","12222221",".133331.","12222221","11222211","11....11"],
    ["..1..1..",".131131.",".111111.",".122221.","..1331..",".122221.","12....21","1......1"],
  ],
  moth: [
    ["11....11","131..131","13211231",".121121.",".121121.","13211231",".11..11.","........"],
    ["........",".1....1.",".131131.",".121121.","..2112..","..3113..",".11..11.","........"],
  ],
  slime: [
    ["........","........","..1111..",".132221.","12212121","12222221","12233221","11111111"],
    ["........","...11...","..1321..",".132221.",".121211.",".122221.",".123321.",".111111."],
  ],
  pear: [
    ["....11..","..11.11.","...11...","..1221..","..1321..",".132221.",".122221.","..1111.."],
    ["...11...","..11.11.","....1...","...121..","...131..","..13221.","..12221.","...111.."],
  ],
  beacon: [
    ["...33...","..3223..","..3223..","...11...","...12...","...12...","..1221..",".111111."],
    ["...33...",".312213.","31233213",".311113.","3..12..3","...12...","..1221..",".111111."],
  ],
  spring: [
    [".111111.","13333331",".111111.","....12..","..21....","....12..","..21....",".111111."],
    ["........","........","........","........","11111111","13333331","..2121..",".111111."],
  ],
  ripple: [
    ["........","........","..333...","33...333","22222222","..22....","....222.","........"],
    ["........","........","33....33","..3333..","22222222","....22..",".222....","........"],
  ],
  comet: [
    ["...11...","..1221..","..1331..",".123321.",".122221.","12211221","11.33.11","...22..."],
    ["...11...","..1221..","..1331..",".123321.",".122221.","12211221","11.22.11","..3..3.."],
  ],
  gem: [
    ["........","..1111..",".133221.","13322221",".122221.","..1221..","...11...","........"],
    ["........","...11...","..1331..","..1321..","..1221..","..121...","...11...","........"],
  ],
};
export const spriteNames = Object.keys(sprites);
const green = ["#00000000","#162c3d","#68bf57","#fff69c"];
const cool = ["#00000000","#201c4b","#377cd6","#8ef3ff"];
export async function pixelArt({ preset, pixels, colors, outputPath, inline }) {
  if (Boolean(preset) === Boolean(pixels)) throw new Error("Choose preset or pixels, exclusively.");
  if (!inline && !outputPath) throw new Error("Use outputPath or inline:true for pixel art.");
  if (outputPath && !path.isAbsolute(outputPath)) throw new Error("Use an absolute outputPath.");
  const frames = pixels ?? sprites[preset];
  const palette = colors ?? (["frog","pear","slime"].includes(preset) ? green : ["ripple","moth","gem"].includes(preset) ? cool : ["#00000000","#30264e","#ff684d","#fff6a4"]);
  const w=frames[0][0].length, h=frames[0].length;
  const png = new PNG({width:w*frames.length,height:h});
  const rgba = palette.map(c=>Buffer.from(c.slice(1)+(c.length===7?"ff":""),"hex"));
  for (const [f,rows] of frames.entries()) {
    if (rows.length!==h) throw new Error("Every frame needs the same height.");
    for (const [y,row] of rows.entries()) {
      if (row.length!==w) throw new Error("Every pixel row needs the same width.");
      for (const [x,c] of [...row].entries()) {
        const color = rgba[c==="." ? 0 : parseInt(c,16)];
        if (!color) throw new Error("Missing palette entry for "+c);
        png.data.set(color,4*(y*png.width+f*w+x));
      }
    }
  }
  const bytes = PNG.sync.write(png);
  if (outputPath) await writeFile(outputPath,bytes);
  const response = jsonContent({outputPath,frames:frames.length,frameWidth:w,frameHeight:h,colors:palette,
    ...(preset ? {pixels:frames}:{}), next:"Use stage tiles with pngPath and platform to encode this sheet."});
  if (inline) response.content.push(imageContent(bytes.toString("base64")));
  return response;
}

const tunes = {
  jump: [["C4",2],["E4",2],["A4",2],["D5",4]],
  spring: [["A3",3],["C4",3],["G4",3],["D5",3],["A5",6]],
  unlock: [["D4",3],["A4",3],["D5",3],["F5",6],["A5",12]],
  win: [["G4",6],["C5",6],["E5",3],["G5",3],["A5",6],["G5",6],["C6",18]],
  dusk: [["A4",9],["C5",3],["E5",12],["B4",6],["D5",6],["G4",12],
         ["F4",9],["A4",3],["C5",6],["E5",6],["D5",9],["B4",3],["E4",12]],
  race: [["E4",3],["G4",3],["A4",6],["E5",3],["C5",6],["A4",3],["D5",6],["B4",3],["G4",3],["D4",6],["B4",6],
         ["C5",6],["A4",3],["F4",3],["A4",6],["C5",6],["E5",3],["D5",3],["B4",6],["G4",3],["B4",3],["D5",6]],
  pickup: [["E5",3],["G5",3],["C6",8]],
  setback: [["G4",5],["F4",5],["D4",6],["C4",12]],
  glide: [["C5",9],["E5",3],["G5",6],["E5",6],["D5",3],["E5",3],["A5",6],["G5",12],
          ["F5",9],["E5",3],["D5",6],["A4",6],["G4",3],["B4",3],["D5",6],["C5",12]],
};
export const tuneNames = Object.keys(tunes);
const bass = {
  glide:["C3","G3","A3","E3","F3","C3","G3","C3"],
  dusk:["A3","E3","G3","D3","F3","C3","E3","B3"],
  race:["A3","E3","G3","D3","F3","C3","G3","E3"],
};
export function presetSong({preset,target,song}) {
  if (song != null) throw new Error("Choose preset or song, exclusively.");
  const rows = tunes[preset];
  if (target==="gb" || target==="gbc") {
    const lead = rows.flatMap(([note,ticks])=>[note,...Array(Math.ceil(ticks/3)-1).fill("-")]);
    const channels = [{rows:lead}];
    if (bass[preset]) channels.push({rows:bass[preset].flatMap(n=>[n,"-",".","."])});
    else lead.push(".");
    return {ticksPerRow:3,channels};
  }
  if (!["spc","gg","sms","c64","lynx","atari7800","sync32"].includes(target))
    throw new Error("Presets require a note driver. Choose spc, gg, sms, c64, lynx, atari7800, gb, gbc or sync32.");
  return {rows:rows.map(([note,ticks])=>note+":"+ticks)};
}

// Synthesize mono samples at SPC native rate. Existing PCM encoders handle resampling.
export const instrumentNames = ["bell","pluck","reed","kick","snare","hat"];
export function instrumentSample(args) {
  const {target,instrument,hz=instrument==="kick" ? 70 : 440,durationMs=instrument==="hat" ? 110 : 360} = args;
  if (!["brr","xgm2pcm","sync32pcm"].includes(target))
    throw new Error("instrument needs brr, xgm2pcm or sync32pcm.");
  if (args.loop || args.preset || args.song || args.wavPath || args.pcmPath || args.wavBase64 || args.pcmBase64)
    throw new Error("Choose instrument alone for a one-shot sample.");
  const n=durationMs*32;
  const buffer=Buffer.alloc(n*2);
  let seed=137, previous=0;
  for (let i=0;i<n;i++) {
    const t=i/32000, u=i/(n-1), phase=2*Math.PI*hz*t;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/2147483648-1;
    let value;
    switch(instrument) {
      case "bell": value=(Math.sin(phase)+0.38*Math.sin(phase*2.71)*Math.exp(-4*u)+0.19*Math.sin(phase*4.08))*Math.exp(-3*u); break;
      case "pluck": value=(Math.sin(phase)+0.48*Math.sin(phase*2)*Math.exp(-9*u)+0.25*noise*Math.exp(-60*u))*Math.exp(-5*u); break;
      case "reed": value=(Math.sin(phase+0.14*Math.sin(36*t))+0.31*Math.sin(3*phase)+0.15*Math.sin(5*phase))*Math.min(1,t*70)*(1-u*u); break;
      case "kick": value=1.5*Math.sin(phase+18*(1-Math.exp(-52*t)))*Math.exp(-6*u); break;
      case "snare": value=(noise+0.5*Math.sin(phase)*Math.exp(-9*u))*Math.exp(-5*u); break;
      case "hat": value=(noise-previous)*0.8*Math.exp(-7*u); break;
    }
    previous=noise;
    buffer.writeInt16LE(Math.round(value*18500*Math.min(1,i/24,(n-1-i)/100)),i*2);
  }
  const data=buffer.toString("base64");
  return target==="brr" ? {...args,pcmBase64:data} : {...args,format:"pcm16",pcmRate:32000,wavBase64:data};
}
