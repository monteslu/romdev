// SPDX-License-Identifier: MIT
// Port of spimdisasm/elf32/Elf32ProgramHeaders.py (Decompollaborate).
import { unpackFrom, endianFmt } from "./_util.js";

export class Elf32ProgramHeaderEntry {
  constructor(type, offset, vaddr, paddr, filesz, memsz, flags, align) {
    Object.assign(this, { type, offset, vaddr, paddr, filesz, memsz, flags, align });
  }

  static fromBytearray(bytes, offset = 0) {
    return new Elf32ProgramHeaderEntry(...unpackFrom(endianFmt() + "8I", bytes, offset));
  }
}

export class Elf32ProgramHeaders {
  constructor(bytes, phoff, phnum) {
    this.phoff = phoff;
    this.phnum = phnum;
    this.headers = Array.from({ length: phnum }, (_, i) =>
      Elf32ProgramHeaderEntry.fromBytearray(bytes, phoff + 32 * i));
  }

  [Symbol.iterator]() { return this.headers[Symbol.iterator](); }
  get length() { return this.headers.length; }
}
