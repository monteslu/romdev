import { test } from "node:test";
import assert from "node:assert/strict";
import { buildForPlatform } from "../src/toolchains/index.js";
import { identifyBytes } from "../src/rom-id/identifier.js";
import { inspect3F } from "../src/platforms/atari2600/cartridge.js";
import { buildToolRegistry, runTool } from "../src/http/tool-registry.js";
import { clearHost } from "../src/mcp/state.js";

const platform = "atari2600";
function source(kib) {
  return `    processor 6502
    org 0
    .byte $91
    org ${kib * 1024 - 2048}
    rorg $1800
Start
    sei
    cld
    lda #1
    sta $3f
    lda #0
    sta $3f
    lda $1000
    sta $80
Frame
    lda #2
    sta $40
    sta $42
    sta $42
    sta $42
    lda #0
    sta $40
    ldy #255
Wait
    sta $42
    dey
    bne Wait
    ldx #4
Tail
    sta $42
    dex
    bne Tail
    jmp Frame
    rend
    org ${kib * 1024 - 4}
    .word Start,Start
`;
}

test("Atari 3F build rejects a stranded fixed bank with repair offsets", async () => {
  for (const kib of [88, 92, 94]) {
    const result = await buildForPlatform({ platform, source: source(kib) });
    assert.equal(result.ok, false);
    assert.equal(result.binary, null);
    assert.match(result.log, /3F.*128 KiB.*\$1f800.*\$1fffc/);
    assert.equal(result.issues[0].severity, "error");
  }
  const raw = Buffer.alloc(94 * 1024);
  assert.equal(inspect3F(raw), null);
  assert.equal(identifyBytes(raw, ".bin").platform, "unknown");
});

test("Atari 3F detects a competing CDF signature in terrain data", async () => {
  const build = (table) => buildForPlatform({
    platform, source: source(128).replace(".byte $91", `.byte "${table}"`),
  });
  assert.equal((await build("CDF.CDF")).ok, true);
  const bad = await build("CDF.CDF.CDF");
  assert.equal(bad.ok, false);
  assert.match(bad.log, /3F.*CDF/);
});

test("Atari 3F shipped bytes boot with both 128 and 256 KiB fixed banks", async (t) => {
  const key = "3f-cartridge";
  const reg = buildToolRegistry(key);
  t.after(() => clearHost(key));
  async function call(name, args) {
    const reply = await runTool(reg.get(name), args, key);
    assert.ok(reply.ok, reply.error);
    return reply.result;
  }
  for (const kib of [128, 256]) {
    const { binary, ok, log } = await buildForPlatform({ platform, source: source(kib) });
    assert.ok(ok, log);
    assert.equal(binary.length, kib * 1024);
    assert.equal(identifyBytes(binary, ".bin").mapper, "3F");
    const bytes = Buffer.from(binary);
    const load = (rom) => call("loadMedia", { platform, base64: rom.toString("base64") });
    assert.equal((await load(bytes)).cartridgeWarning, undefined);
    await call("frame", { op: "step", frames: 4 });
    assert.equal(
      (await call("memory", { op: "read", region: "system_ram", offset: 0, length: 1, inline: true })).hex,
      "91",
    );
    if (kib === 128) {
      const legacy = Buffer.concat([bytes.subarray(0, 92 * 1024), bytes.subarray(-2048)]);
      assert.match((await load(legacy)).cartridgeWarning, /94 KiB/);
      const padded = Buffer.alloc(128 * 1024);
      legacy.copy(padded);
      assert.match(inspect3F(padded).warning, /94 KiB/);
    }
  }
});
