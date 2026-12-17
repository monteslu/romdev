import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { imageContent } from "../util.js";

// Validate the replay before a build replaces the current host.
export function validateReview(steps, options = {}) {
  const file = options.path;
  if (file && !path.isAbsolute(file)) throw new Error("review.path needs an absolute PNG path.");
  if (!steps.length || steps.length > 11 || steps.some(s => !Number.isInteger(s?.frames) || s.frames < 1) ||
      steps.reduce((n,s) => n+s.frames,0) > 3600)
    throw new Error("review needs 1–11 positive steps totaling at most 3600 frames.");
  for (const {from,to} of options.checks ?? []) {
    if (from >= to || to > steps.length) throw Error("review.checks needs 0 <= from < to <= step count.");
  }
  if (Array.isArray(options.baseline) && options.baseline.length!==steps.length+1)
    throw Error("review.baseline needs one digest for boot and each step.");
  const expectations = options.expect ?? [];
  if (expectations.length && expectations.length !== steps.length)
    throw new Error("review.expect needs one check per step (use 'any' to skip).");
  if (expectations.some(e=>["left","right","up","down","visible","hidden"].includes(e)) && !options.track)
    throw new Error("Direction and visibility checks require review.track (a unique #RRGGBB or {x,y} on the player).");
}

// Keep only the preceding native frame plus a bounded, chronological contact sheet.
export function sequenceReview(host, steps, options) {
  if (!options) return null;
  const { inline, path: file, region } = options;
  validateReview(steps, options);
  const expectations = options.expect ?? [];
  let first = host.screenshotRgba();
  const { width, height } = first;
  const { x=0, y=0, w=width, h=height } = region ?? {};
  if (!width || !height || x+w>width || y+h>height) throw new Error("review region outside frame. Step through boot first.");
  // Store only digests. A lives check can span several jumps without
  // retaining more full framebuffers or mixing in scrolling scenery.
  const rules = (options.checks ?? []).map(rule=>({...rule,region:rule.region ?? {x,y,w,h}}));
  for (const {name,region:r} of rules) {
    if (r.x+r.w>width || r.y+r.h>height) throw Error("review.checks region outside frame: "+name);
  }
  const baselines = new Map(), checks = [];
  const target = options.track;
  let color;
  if (typeof target === "string") color = parseInt(target.slice(1),16);
  else if (target) {
    if (target.x<x || target.x>=x+w || target.y<y || target.y>=y+h) throw new Error("Tracking pixel outside review region.");
    const i = 4*(target.y*width+target.x);
    color = (first.rgba[i]<<16)|(first.rgba[i+1]<<8)|first.rgba[i+2];
  }
  const cols = Math.min(3, steps.length+1);
  const scale = Math.min(1,320/width,240/height);
  const tw = Math.max(1,Math.round(width*scale)), th = Math.max(1,Math.round(height*scale));
  const sheet = inline || file ? new PNG({width:cols*tw, height:Math.ceil((steps.length+1)/cols)*th}) : null;
  let previous;
  const samples = [], diagnostics = [], baseline = [], differences = [];
  const warn = (frame,code,hint) => diagnostics.push({frame,code,hint});
  function capture(frame, shot = host.screenshotRgba()) {
    if (shot.width !== width || shot.height !== height) throw new Error("Frame size changed during review. Retry after boot.");
    const index = samples.length, data = shot.rgba;
    for (const rule of rules) {
      const {name,from,to,expect,region:r} = rule;
      if (index!==from && index!==to) continue;
      const hash = createHash("sha256");
      for (let y=r.y;y<r.y+r.h;y++) {
        const start=4*(y*width+r.x);
        hash.update(data.subarray(start,start+4*r.w));
      }
      const digest=hash.digest("hex");
      if (index===from) baselines.set(rule,digest);
      else {
        const actual=baselines.get(rule)===digest ? "unchanged" : "changed";
        checks.push({name,from,to,frame,expect,actual,pass:expect===actual});
      }
    }
    let changed = 0, flat = true, count = 0, sx = 0, sy = 0;
    const origin = 4*(y*width+x);
    for (let row=y;row<y+h;row++) for (let col=x;col<x+w;col++) {
      const i = 4*(row*width+col);
      if (color !== undefined && ((data[i]<<16)|(data[i+1]<<8)|data[i+2]) === color) {
        count++;
        sx += col;
        sy += row;
      }
      if (data[i]!==data[origin] || data[i+1]!==data[origin+1] || data[i+2]!==data[origin+2]) flat=false;
      if (previous && (data[i]!==previous[i] || data[i+1]!==previous[i+1] || data[i+2]!==previous[i+2])) changed++;
    }
    if (sheet) for (let j=0;j<th;j++) for (let i=0;i<tw;i++) {
      const src = 4*(Math.floor(j*height/th)*width+Math.floor(i*width/tw));
      const dst = 4*((Math.floor(index/cols)*th+j)*sheet.width+(index%cols)*tw+i);
      sheet.data.set(data.subarray(src,src+4),dst);
    }
    const expect = expectations[index-1] ?? "any";
    if (options.baseline) {
      const hash = createHash("sha256").update(JSON.stringify([width,height,x,y,w,h,frame]));
      for (let row=y; row<y+h; row++) {
        const offset = 4*(row*width+x);
        hash.update(data.subarray(offset,offset+4*w));
      }
      const actual = hash.digest("hex");
      baseline.push(actual);
      if (Array.isArray(options.baseline) && actual!==options.baseline[index])
        differences.push({index,frame,expected:options.baseline[index],actual});
    }
    const centroid = count ? {x:+(sx/count).toFixed(2),y:+(sy/count).toFixed(2),count} : null;
    const last = samples.at(-1)?.centroid;
    const dx = centroid && last ? centroid.x-last.x : 0;
    const dy = centroid && last ? centroid.y-last.y : 0;
    const pass = {any:true,changed:changed>0,unchanged:changed===0,nonflat:!flat,visible:!!centroid,hidden:!centroid,
      left:dx<0,right:dx>0,up:dy<0,down:dy>0}[expect];
    if (index && flat && expect!=="unchanged" && expect!=="hidden")
      warn(frame,"flat","Solid region. Check display enable, palette and transitions.");
    if (target && !count && expect!=="hidden" && (index || !expectations.includes("visible")))
      warn(frame,"missingColor","Tracked color absent. Check sprite visibility, viewport and palette.");
    if (expect==="hidden" && count) warn(frame,"stillVisible","Tracked color is still visible.");
    if (index && !changed && (expect==="changed" || (steps[index-1].frames>=30 &&
        (steps[index-1].input || steps[index-1].keys?.length) && expect!=="unchanged")))
      warn(frame,"noResponse","Identical endpoints despite input or expected motion. Check the game loop and controller mapping.");
    if (!pass && ["left","right","up","down"].includes(expect) && centroid && last)
      warn(frame,"direction","Player color did not move as expected. Check input, collisions and camera scrolling.");
    samples.push({frame,flat,...(color===undefined?{}:{centroid}),...(previous ? {changedPixels:changed,expect,pass} : {})});
    previous = Buffer.from(data);
  }
  capture(0,first);
  first = null;
  return { capture, async finish(completed) {
    const failures = samples.flatMap((s,i) => s.pass === false ? [i] : []);
    for (const check of checks) if (!check.pass && !failures.includes(check.to)) failures.push(check.to);
    for (const diff of differences) if (!failures.includes(diff.index)) failures.push(diff.index);
    for (const check of checks) if (!check.pass)
      warn(check.frame,"state",check.name+" was "+check.actual+", expected "+check.expect+".");
    failures.sort((a,b)=>a-b);
    const report = {samples, failures, completed,
      ...(diagnostics.length ? {diagnostics} : {}),
      ...(options.baseline ? {baseline, differences} : {}), ...(rules.length ? {checks} : {}),
      ...(color===undefined?{}:{trackedColor:"#"+color.toString(16).padStart(6,"0")}), ...(Array.isArray(options.baseline) || rules.length || expectations.some(e=>e!=="any") ?
      {passed:completed && checks.length===rules.length && !failures.length} : {}),
      note:"Step endpoints only. Animation can change pixels without input. Track a unique player color within a region. Shared colors or scrolling can mislead."};
    let image;
    if (sheet) {
      const png = PNG.sync.write(sheet);
      if (file) await writeFile(file,png);
      if (inline) image = imageContent(png.toString("base64"));
      report.sheet = {columns:cols,order:"row-major from frame 0",...(file ? {path:file}:{})};
    }
    return {report,image};
  }};
}
