#!/usr/bin/env bash
# Build from pinned source in a dedicated, empty working directory.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "${1:?pass an empty work directory}"
cd "$1"
if [[ -e Play || -e build ]]; then echo 'Use a fresh work directory' >&2; exit 1; fi
fetch() {
  mkdir -p "$1"
  curl --retry 2 -fsSL "https://codeload.github.com/$2/tar.gz/$3" |
    tar -xz --strip-components=1 -C "$1"
}
fetch Play jpd002/Play- c15873b58aeaa6ae6dd0e2886b6d4804afa9c76d
fetch Play/deps/CodeGen jpd002/Play--CodeGen a5009f7dca062695b8e5aebbd71e67b4ddfa9251
fetch Play/deps/Dependencies jpd002/Play-Dependencies 8a5f6b1dea0b888b5a42b821e79470142bbea4e3
fetch Play/deps/Framework jpd002/Play--Framework 587f278917acc0026bf5fc34b39f995fc26bd015
fetch Play/deps/Nuanceur jpd002/Nuanceur d96578b5a18edc67a268ed4811f0a035c56de7a0
fetch Play/deps/libchdr jpd002/libchdr 284e38b6e53e0a7270cc234934e45230ed915a25
fetch Play/deps/Dependencies/ghc_filesystem gulrak/filesystem 2a8b380f8d4e77b389c42a194ab9c70d8e3a0f1e
fetch Play/deps/Dependencies/xxHash Cyan4973/xxHash e626a72bc2321cd320e953a0ccf1584cad60f363
fetch Play/deps/Dependencies/zlib madler/zlib 5a82f71ed1dfc0bec044d9702463dbdf84ea3b71
fetch Play/deps/Dependencies/zstd facebook/zstd f8745da6ff1ad1e7bab384bd1f9d742439278e99
cp "$here/InverseDct.cpp" Play/deps/Framework/src/idct/IEEE1180.cpp
node "$here/prepare.mjs" Play
cp "$here/Bridge.cpp" "$here/SoftwareGs.h" "$here/SpuMailbox.h" Play/Source/ui_js/
export EMCC_CORES=${EMCC_CORES:-2}
embuilder build zlib bzip2
emcmake cmake -S Play -B build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_FLAGS_RELEASE="-O1 -DNDEBUG" -DCMAKE_C_FLAGS_RELEASE="-O1 -DNDEBUG" \
  -DWITH_SYSTEM_ZLIB=ON -DBUILD_TESTS=OFF -DUSE_QT=OFF -DBUILD_PSFPLAYER=OFF
cmake --build build --target playprobe_libretro -j2
