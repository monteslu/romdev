import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { templates } from "./templates.js";

export function raceInfo(id) {
  const atoll = ["gba", "mac", "maccolor", "amiga"].includes(id);
  const controls = id.startsWith("mac") ? "Up, Space or Z accelerates. Arrow keys steer. Space or Z spends turbo."
    : id === "amiga" ? "Fire or Up accelerates. Steer with the joystick. Fire spends turbo."
    : id === "gba" ? "Up or A accelerates. Left/Right steer. B spends turbo."
    : id === "nes" ? "Up or A accelerates, Left/Right steer, Select toggles chase height. Center the ski on the red ramps."
    : "Hold Up or the primary action button to accelerate. Steer with Left and Right. Release to coast.";
  return {
    course: atoll ? "Crater Atoll" : "Breakwater Bay",
    ...(id === "nes" ? { views: 72, elevations: 3, waterPhases: 12 } : {}),
    controls,
    goal: atoll ? "Beat five rivals over three laps. Chain clean buoy passes to charge turbo."
      : id === "nes" ? "Clear nine of twelve gates on each of three laps."
      : "Clear the gate quota on each lap. Line up with the striped ramps and straighten before landing.",
  };
}

// Only ship the selected hardware's local dependencies to the editable project.
export async function exportSprint(out, id, layout) {
  const dir = join(out, ".sprint");
  await mkdir(dir);
  for (const f of ["LICENSE.txt", ...templates[id]])
    await copyFile(new URL(f, import.meta.url), join(dir, f));
  await writeFile(join(dir, "package.json"), '{"private":true,"type":"module"}');
  await writeFile(join(dir, "bake.js"), `import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeProject } from "./${id}.js";
const out = process.argv[2];
if (!out) throw Error("Use node .sprint/bake.js ../new-course");
await mkdir(out);
const { asm, cfg, files, sources, banks } = await makeProject();
const entries = { ...files, ...(sources ?? { [cfg ? "main.s" : "main.asm"]: asm }) };
if (cfg) entries[${JSON.stringify(layout ?? "unused")}] = cfg;
if (banks) entries["sprint.banks"] = banks;
for (const [name, data] of Object.entries(entries))
  await writeFile(join(out, name), data, { flag: "wx" });
`);
}
