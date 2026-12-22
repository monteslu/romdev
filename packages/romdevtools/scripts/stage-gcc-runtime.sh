#!/usr/bin/env bash
# Stage runtime objects and target headers used by the game builders. Run after
# build-{arm,m68k,mips,sh}-toolchain.sh, before build-sdk-seeds.mjs.
set -euo pipefail
. "$(dirname "$0")/_lib.sh"
. "$(dirname "$0")/_versions.sh"

version="$(pin_version heavy_toolchains.gcc)"
case "${1:-}" in
  arm) target=arm-none-eabi; out="$PROJECT_DIR/../romdev-platform-gba/share/gba/lib/arm-archives" ;;
  m68k) target=m68k-elf; out="$PROJECT_DIR/../romdev-toolchain-m68k-gcc/share/genesis/lib/c" ;;
  mips) target=mips-elf; out="$PROJECT_DIR/src/toolchains/mips-c/lib/be" ;;
  sh) target=sh-elf; out="$PROJECT_DIR/src/toolchains/sh-c/lib" ;;
  *) echo 'Usage: stage-gcc-runtime.sh arm|m68k|mips|sh' >&2; exit 2 ;;
esac
prefix="$BUILD_DIR/$1-toolchain/install"
gcc="$prefix/lib/gcc/$target/$version"
lib="$prefix/$target/lib"
mkdir -p "$out"
cp "$lib/libc.a" "$gcc/libgcc.a" "$out/"
if [[ $1 == arm ]]; then
  cp "$lib/libnosys.a" "$out/"
else
  cp "$lib/libm.a" "$out/"
fi
case "$1" in
  arm)
    for sdk in libgba libtonc; do
      cp "$gcc"/crt{begin,end,i,n}.o "$out/../$sdk/"
    done
    # Both SDKs share one flat include path. Preserve the devkitPro
    # iosupport.h, statvfs.h and the _COND_T addition in sys/lock.h.
    headers="$out/../libgba/sysinclude"
    tar -C "$prefix/$target/include" --exclude='./sys/lock.h' \
      --exclude='./sys/iosupport.h' --exclude='./sys/statvfs.h' -cf - . |
      tar -C "$headers" -xf -
    # Keep newlib's stdint.h. GCC's wrapper needs a second search path
    # for #include_next, which the in-memory compiler does not provide.
    cp "$gcc/include"/{float,iso646,limits,stdarg,stdbool,stddef,tgmath,varargs}.h "$headers/"
    ;;
  m68k) cp "$gcc"/crt{begin,end}.o "$out/" ;;
  mips)
    mkdir -p "$out/../el"
    cp "$prefix/el/$target/lib"/lib{c,m}.a "$out/../el/" ;;
esac
if [[ $1 == arm || $1 == m68k ]]; then
  "$prefix/bin/$target-strip" -D --strip-debug "$out/libgcc.a"
fi
