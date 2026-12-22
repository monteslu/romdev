import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { recordTrialClip } from "../cheats/discover.js";

// Both captures come from the bounded trial worker. Its byte ceiling can
// shorten a clip, so never advertise a comparison missing the witness frame.
export async function recordLabVideo({ before, after, outputDir, firstFrame, startFrame }) {
  const length = before.clip.length;
  const endFrame = startFrame + length - 1;
  if (
    length < 2 ||
    length !== after.clip.length ||
    before.frames.length !== after.frames.length ||
    before.status.coreFps !== after.status.coreFps ||
    before.status.audioSampleRate !== after.status.audioSampleRate
  )
    throw Error("Lab recordings need two or more synchronized frames");
  if (
    !Number.isInteger(startFrame) ||
    startFrame < 1 ||
    !Number.isInteger(firstFrame) ||
    firstFrame < startFrame ||
    firstFrame > endFrame ||
    endFrame > before.frames.length
  )
    throw Error("Lab recording misses the measured frame");
  const start = startFrame - 1;
  const difference = (field) => {
    const index = before.frames
      .slice(start, endFrame)
      .findIndex((row, i) => row[field] !== after.frames[start + i][field]);
    return index === -1 ? null : startFrame + index;
  };

  // Allocate a private directory so an existing report, video or symlink
  // cannot be overwritten. A failed second encode must not leave a half-pair.
  const root = resolve(outputDir);
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, "video-"));
  const encode = async (result, label) => ({
    ...(await recordTrialClip({ ...result, status: { ...result.status } }, join(dir, label + ".mp4"))),
    sidecar: join(dir, label + ".json"),
  });
  try {
    return {
      startFrame,
      endFrame,
      firstFrame,
      firstVisualFrame: difference("visual"),
      firstAudioFrame: difference("audio"),
      before: await encode(before, "before"),
      after: await encode(after, "after"),
    };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
