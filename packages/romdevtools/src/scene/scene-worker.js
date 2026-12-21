import { workerData, parentPort } from "node:worker_threads";
import { bakeTurntable } from "./turntable-bake.js";
const { platform, mesh, views, mode } = workerData;
// The platform is checked against the closed set in compileScene before starting a worker.
if (mode === "sprint") {
  const { makeProject } = await import("./sprint/" + platform + ".js");
  parentPort.postMessage(await makeProject());
} else if (mode === "flight") {
  const { makeProject } = await import("./flight/" + platform + ".mjs");
  parentPort.postMessage(makeProject(workerData.options));
} else if (mode === "ridge") {
  const { route } = await import("./ridge/world.js");
  route();
  const { makeProject } = await import("./ridge/" + platform + ".js");
  parentPort.postMessage(await makeProject(workerData.options));
} else if (platform === "nes") {
  const result = bakeTurntable(mesh, views);
  parentPort.postMessage(result, [result.maps.buffer, result.chr.buffer, result.nt.buffer]);
} else {
  const { makeProject } = await import("./ports/" + platform + ".js");
  parentPort.postMessage(await makeProject());
}
