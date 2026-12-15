import { createHash } from "node:crypto";

// The bundled FAKE-08 can silently fall back to its cart browser on a Lua
// failure. Match the exact static header and instructions (top 64 rows),
// excluding the blinking cursor and variable cart list below. Unknown
// screens, including a changed BIOS, must never be treated as a match.
const BROWSER_HEADER = "c39086c7f6b3a2f8c6cae4a3edf86bf51a61577f0ff8a304708e9cf92639e04b";

export function pico8BootIssue({ width, height, rgba }) {
  if (width !== 128 || height !== 128) return null;
  const header = rgba.subarray(0, width * 64 * 4);
  if (createHash("sha256").update(header).digest("hex") !== BROWSER_HEADER) return null;
  return {
    check: "fake08CartBrowser",
    detail: "FAKE-08 is showing its cart browser. The game is not running. Inspect Lua syntax and unsupported calls in _init, _update and _draw. See platform({op:'doc',platform:'pico8',name:'troubleshooting'}).",
  };
}
