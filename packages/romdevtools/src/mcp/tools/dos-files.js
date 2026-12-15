// Stage only explicitly selected files in the same disposable MEMFS directory
// as GAME.COM/GAME.EXE. No recursive host mount and no guest-selected paths.
import path from "node:path";
import {open} from "node:fs/promises";
import {constants} from "node:fs";

export async function stageDosFiles(host, files) {
  const mod = host.mod;
  if (host._noderawfs || !mod?.FS || !mod._romdev_dos_keyboard) {
    throw new Error("dosFiles requires a DOS MEMFS core with keyboard support");
  }
  const seen = new Set(["GAME.COM","GAME.EXE"]);
  const entries = Object.entries(files);
  if (entries.length > 256) throw new Error("dosFiles allows at most 256 files");
  let bytes = 0;
  const staged = [];
  for (const [name, src] of entries) {
    const parts = name.split("/");
    if (name.length > 80 || parts.some(part =>
      !/^[a-z0-9_$~-]{1,8}(?:\.[a-z0-9_$~-]{1,3})?$/i.test(part) ||
      /^(con|nul|prn|aux|com[1-9]|lpt[1-9])(\.|$)/i.test(part))) {
      throw new Error(`Invalid DOS 8.3 path: ${name}`);
    }
    const dest = name.toUpperCase();
    for (const other of seen) {
      if (dest === other || dest.startsWith(other+"/") || other.startsWith(dest+"/")) {
        throw new Error(`DOS file collision: ${name}`);
      }
    }
    seen.add(dest);
    if (!path.isAbsolute(src)) throw new Error(`dosFiles requires absolute source paths: ${name}`);
    const file = await open(src, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new Error(`DOS asset must be a regular file: ${name}`);
      bytes += stat.size;
      if (bytes > 32 * 1024 * 1024) throw new Error("dosFiles exceeds 32 MiB");
      const data = Buffer.alloc(stat.size);
      for (let offset = 0; offset < data.length;) {
        const {bytesRead} = await file.read(data, offset, data.length - offset, offset);
        if (!bytesRead) throw new Error(`Truncated DOS asset: ${name}`);
        offset += bytesRead;
      }
      staged.push(["/game/"+dest,data]);
    } finally {
      await file.close();
    }
  }
  for (const [dest, data] of staged) {
    mod.FS.mkdirTree(path.posix.dirname(dest));
    mod.FS.writeFile(dest,data);
  }
}
