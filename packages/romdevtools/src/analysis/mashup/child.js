import { openMashup } from "./runtime.js";

process.once("message", async (job) => {
  try {
    const session = await openMashup(job);
    let result;
    try {
      result = session.replay();
    } finally {
      session.dispose();
    }
    process.send({ result }, () => process.exit(0));
  } catch (e) {
    process.send({ error: String(e.message).slice(0, 500) }, () => process.exit(1));
  }
});
