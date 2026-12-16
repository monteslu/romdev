// CI splits whole test files. Put long parity suites first on different workers,
// then distribute every other file in sorted order. The native Node runner
// still handles per-file isolation, timeouts, test selection and reporting.
import { globSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../packages/romdevtools/", import.meta.url));
const files = globSync(["src/**/*.test.js", "test/**/*.test.js", "scripts/psp/build.test.mjs"], {cwd}).sort();
const groups = ["storage", "mappers", "console", "video"];
const shards = Object.fromEntries(groups.map(group => [group, []]));
const heavy = new Map([
  ["genesis/gpgx-storage.test.js", "storage"],
  ["genesis/gpgx-mappers.test.js", "mappers"],
  ["genesis/gpgx-parity.test.js", "console"],
  ["sms/gpgx-parity.test.js", "video"],
  ["snes/snes.test.js", "video"],
]);
let next = 0;
for (const file of files) {
  const priority = heavy.get(file.split("/").slice(-2).join("/"));
  if (priority) shards[priority].unshift(file);
  else shards[groups[next++ % groups.length]].push(file);
}
const assigned = Object.values(shards).flat();
if (!files.length || new Set(assigned).size !== files.length || assigned.length !== files.length)
  throw Error("Invalid test partition");
const group = process.argv[2];
if (group === "--list") console.log(JSON.stringify(shards));
else {
  if (!Object.hasOwn(shards, group)) throw Error("Unknown test group " + group);
  console.log("Testing", group, shards[group].length, "of", files.length, "files");
  const result = spawnSync(process.execPath, ["--test", ...shards[group]], {cwd, stdio:"inherit"});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
