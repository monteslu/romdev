import { basename } from "node:path";

// Use only the generated PNG names and measured numbers. No input paths,
// user-provided strings, network requests or embedded source programs.
export function comparisonPage(before, variants, options) {
  const width = options.native
    ? 100
    : (((options.sourceAspect ?? 4 / 3) * 9) / 16) * 100;
  const choices = [];
  for (const [i, v] of variants.entries()) {
    for (const [j, p] of (v.pairs ?? []).entries()) {
      const src = (file) => encodeURIComponent(basename(file));
      choices.push(
        `<option data-before="${src(before[j].file)}" data-after="${src(p.after.file)}">Variant ${i + 1} · Frame ${before[j].frame} · ${!p.check.verified ? "Check failed" : options.strict ? "Checks passed" : "Probes incomplete"}</option>`,
      );
    }
  }
  if (!choices.length) return null;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Romdev · Camera comparison</title>
<style>
body{background:#0b1020;color:#f0f3ff;margin:4vh auto;padding:0 4vw;max-width:1040px;font:16px/1.5 system-ui}
header,footer{display:flex;flex-wrap:wrap;gap:1em;align-items:center;justify-content:space-between}h1{font-size:1.4rem}p{color:#bdcbe8}
select{padding:.5em;font:inherit;border:1px solid #657499;border-radius:.4em;background:#181e34;color:inherit}
figure{margin:1rem 0;position:relative;aspect-ratio:16/9;background:#030512}
img{width:100%;height:100%;position:absolute;image-rendering:pixelated}
#original{left:${(100 - width) / 2}%;width:${width}%;opacity:.5}
#guides{position:absolute;inset:0 ${(100 - width) / 2}%;border-inline:1px dashed #73ffdf;pointer-events:none}
input{accent-color:#73ffdf;vertical-align:middle}input[type=range]{width:min(38vw,400px)}
a{color:#73ffdf}</style>
<header><h1>Romdev · ${options.native ? "Native PSP check" : "16:9 camera check"}</h1><select aria-label="Comparison" id="pair">${choices.join("")}</select></header>
<figure><img id="wide" alt="Candidate at display aspect"><img id="original" alt="Matched original"><div id="guides"></div></figure>
<footer><label>Original opacity <input type="range" id="mix" min="0" max="100" value="50"></label><label><input type="checkbox" id="lines" checked> Original frame edges</label><a href="report.json">Measurements</a></footer>
<p>Move the slider to check whether the skyline, ground and HUD line up. ${options.native ? "The full PSP image should stay visible." : "The dashed lines mark the original field of view. Look for new scenery beyond each line."}</p>
<script>
const get=id=>document.getElementById(id);
function show(){const data=get('pair').selectedOptions[0].dataset;get('wide').src=data.after;get('original').src=data.before}
get('pair').onchange=show;get('mix').oninput=e=>get('original').style.opacity=e.target.value/100;get('lines').onchange=e=>get('guides').hidden=!e.target.checked;show();
</script></html>`;
}
