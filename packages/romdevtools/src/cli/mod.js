import { dirname, resolve } from "node:path";
import { readBounded } from "../cheats/discover.js";
import { mod } from "../analysis/mod/index.js";
export async function modMain(args) {
  if (args.length !== 1 || ["--help", "-h"].includes(args[0]))
    return console.log(
      'romdevtools mod request.json  (scan, preview, build or compare). See platform({op:"doc",platform:"romhacking",name:"mod"}).',
    );
  const root = dirname(resolve(args[0]));
  const request = JSON.parse(await readBounded(args[0], 4 << 20));
  if (request.op !== undefined && request.op !== "mod")
    throw Error("Expected cheats op=mod");
  for (const k of ["path", "output"])
    if (request[k]) request[k] = resolve(root, request[k]);
  if (request.plan?.action === "compare")
    for (const k of ["before", "after"]) {
      const file = request.plan[k];
      if (typeof file === "string")
        request.plan[k] = JSON.parse(
          await readBounded(resolve(root, file), 8 << 20),
        );
    }
  const report = await mod(request);
  console.log(JSON.stringify(report, null, 2));
  if (report.passed === false) process.exitCode = 1;
}
