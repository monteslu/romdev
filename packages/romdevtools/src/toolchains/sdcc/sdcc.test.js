import { test } from "node:test";
import assert from "node:assert/strict";
import { buildZ80C } from "./sdcc.js";

// Both volatile operands force a runtime library call in each backend.
for (const port of ["z80", "z180", "sm83", "ez80", "ez80_z80"]) {
  test(`SDCC ${port} links long division with its stock crt0 and runtime`, async () => {
    const result = await buildZ80C({
      port, codeLoc: 0x200, romSize: 0x8000,
      source: `
        #include <stdint.h>
        volatile uint32_t x, y;
        void main(void) { x = x / y; }
`,
    });
    assert.equal(result.exitCode, 0, result.log);
    assert.match(result.map, /divulong/);
  });
}

test("SM83 can write an I/O register inside a switch in an endless loop", async () => {
  const result = await buildZ80C({
    port: "sm83", codeLoc: 0x200, romSize: 0x8000,
    source: `
      __sfr __at 0xff43 scroll;
      volatile unsigned char mode;
      void main(void) {
        for (;;) {
          switch (mode) {
            case 1: scroll = 12; break;
            case 2: scroll = 37; break;
            default: scroll = 0; break;
          }
        }
      }
    `,
  });
  assert.equal(result.exitCode, 0, result.log);
});
