#!/usr/bin/env bash
# The generators read the C++ sources and must stay independent of the runtime core.
set -euo pipefail
. "$(dirname "$0")/_lib.sh"
fetch_pinned snes9x_codegen "$BUILD_DIR/snes9x-codegen/src"
