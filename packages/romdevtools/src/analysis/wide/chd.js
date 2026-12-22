import { execFile } from "node:child_process";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
const run = promisify(execFile);

function check(ok, msg) {
  if (!ok) throw Error(msg);
}

async function slice(file, offset, length) {
  const out = Buffer.alloc(length);
  for (let i = 0; i < length; ) {
    const { bytesRead } = await file.read(out, i, length - i, offset + i);
    check(bytesRead, "Truncated CHD sector span");
    i += bytesRead;
  }
  return out;
}

export async function openChd(input) {
  const path = resolve(input);
  async function command(...args) {
    try {
      return (
        await run("chdman", args, {
          timeout: 30000,
          maxBuffer: 256 * 1024,
          killSignal: "SIGKILL",
        })
      ).stdout;
    } catch (e) {
      if (e.code === "ENOENT")
        throw Error(
          "CHD lookup requires chdman on PATH. Alternatively pass a plain disc track.",
        );
      throw Error(
        "chdman failed to read the CHD: " + (e.stderr || e.message).slice(-300),
      );
    }
  }
  const info = await command("info", "-i", path);

  check(
    /Unit Size:\s*2,?448 bytes/.test(info),
    "Expected CHD with 2448-byte sectors",
  );
  return {
    info,
    readRaw: async (at, n) => {
      check(
        Number.isInteger(n) &&
          n > 0 &&
          n <= 8192 &&
          Number.isInteger(at) &&
          at >= 0 &&
          at + n <= 551000,
        "Invalid CHD read range",
      );
      const dir = await mkdtemp(join(tmpdir(), "romdev-chd-"));
      try {
        const out = join(dir, "span.bin"),
          length = n * 2448;
        await command(
          "extractraw",
          "-i",
          path,
          "-o",
          out,
          "-isb",
          String(at * 2448),
          "-ib",
          String(length),
        );
        const part = await open(out, "r");
        try {
          check(
            (await part.stat()).size === length,
            "Incorrect CHD extraction length",
          );
          return await slice(part, 0, length);
        } finally {
          await part.close();
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
