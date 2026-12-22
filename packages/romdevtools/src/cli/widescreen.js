import { dirname, resolve } from "node:path";
import { readBounded } from "../cheats/discover.js";
import { widescreen } from "../analysis/wide/index.js";

const usage = `romdevtools widescreen demo <ps1|n64|dreamcast|ps2|psp> <new-dir> [--replay] [--motion]
romdevtools widescreen <request.json>
romdevtools widescreen lrps2 <request.json> (trusted Linux CLI, configured native LRPS2 + BIOS)
Use the cheats op=widescreen JSON fields platform, path, outputDir and plan.
Paths resolve relative to the request. Live RAM operations require a loaded MCP/HTTP session.
See platform({op:'doc',platform:'romhacking',name:'widescreen'}).`;

export async function widescreenMain(args) {
  if (args[0] === "lrps2") {
    const { lrps2Main } = await import("../analysis/wide/lrps2.js");
    return lrps2Main(args.slice(1));
  }
  if (!args.length || ["--help", "-h"].includes(args[0]))
    return console.log(usage);
  let request;
  if (
    args[0] === "demo" &&
    args.length >= 3 &&
    args.slice(3).every((f) => ["--replay", "--motion"].includes(f))
  ) {
    request = {
      platform: args[1],
      outputDir: args[2],
      plan: {
        action: "demo",
        replay: args.includes("--replay"),
        motion: args.includes("--motion"),
      },
    };
  } else if (args.length === 1) {
    const path = resolve(args[0]);
    request = JSON.parse(
      (await readBounded(path, 256 * 1024)).toString("utf8"),
    );
    if (request.op !== undefined && request.op !== "widescreen")
      throw Error(usage);
    for (const [obj, key] of [
      [request, "path"],
      [request, "outputDir"],
      [request.plan, "afterPath"],
    ]) {
      if (obj?.[key]) obj[key] = resolve(dirname(path), obj[key]);
    }
  } else throw Error(usage);
  console.log(JSON.stringify(await widescreen(request), null, 2));
}
