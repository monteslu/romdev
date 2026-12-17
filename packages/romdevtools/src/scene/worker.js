import { Worker } from "node:worker_threads";
// Keep CPU-intensive baking off the server thread and free its working set at exit.
export function bakeInWorker(workerData) {
  const worker = new Worker(new URL("./scene-worker.js", import.meta.url), {
    workerData,
    execArgv: [],
  });
  return new Promise((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      reject(Error("Scene worker stopped: " + code));
    });
  });
}
