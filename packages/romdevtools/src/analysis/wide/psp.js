// The PSP framebuffer is already wide. Do not interpret wrapper bytes as
// projection constants, or mistake a skipped scan for evidence of 4:3.
export function checkPspInput(bytes) {
  const magic = Buffer.from(bytes.subarray(0, 4)).toString("latin1");
  if (magic === "~PSP" || magic === "~SCE") {
    throw Error(
      "PSP boot file has a " + magic + " wrapper. Encrypted or compressed boot files are unsupported. Use a plain ELF for static analysis or compare matched native 480×272 screenshots with action:'compare'. Only override sourceAspect for a confirmed narrow camera.",
    );
  }
  if (magic === "\0PBP") {
    throw Error(
      "PSP PBP is a package. Use the plain ELF from your build for projection analysis or use action:'compare' on matched screenshots.",
    );
  }
  if (magic === "CISO" || magic === "ZISO") {
    throw Error(
      "Compressed PSP disc. Use a plain ISO with disc:true or a plain ELF from your build.",
    );
  }
}

export function pspScanNote({ alreadyWide }) {
  return alreadyWide
    ? "Projection scan skipped for the wide PSP source aspect. Keep all 272 native lines. Check matched screenshots with action:'compare'. For a confirmed 4:3 camera only, repeat with sourceAspect:1.3333333333333333."
    : "A narrow PSP camera is assumed. Use the same sourceAspect throughout patching and comparison. Check all 272 lines and verify extra scenery on both sides.";
}
