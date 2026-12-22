import { captureWide } from "./capture.js";

process.once("message", async (job) => {
  try {
    const shots = await captureWide(job);
    process.send({ shots }, () => process.exit(0));
  } catch (error) {
    process.send({ error: String(error.message).slice(-800) }, () =>
      process.exit(1),
    );
  }
});
