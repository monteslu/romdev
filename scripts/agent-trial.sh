#!/usr/bin/env bash
# Container entry point. No checkout credentials, model API keys or host sockets.
set -euo pipefail
[[ "$MODEL" =~ ^opencode/[a-zA-Z0-9.-]+-free$ ]] || { echo 'Choose an opencode/*-free model.' >&2; exit 2; }
npm install -g opencode-ai@1.18.25 --no-fund --no-audit
opencode models --refresh | grep -Fx "$MODEL"
cd /rd/packages/romdevtools
export ROMDEV_NO_GL=1 ROM_DEV_WASM_POOL_SIZE=1 ROMDEV_MAX_HOSTS=2
export OPENCODE_DISABLE_AUTOUPDATE=true OPENCODE_DISABLE_DEFAULT_PLUGINS=true
node --experimental-vm-modules --no-wasm-code-gc src/mcp/server.js --host 127.0.0.1 --port 7331 >/tmp/server.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
curl -fsS --retry 15 --retry-delay 1 --retry-connrefused http://127.0.0.1:7331/healthz
cli=src/cli/agent-benchmark.mjs
status=0
node "$cli" run gbc beacon "$MODEL" /tmp/agent-trial >/tmp/report.json || status=$?
node "$cli" summary /tmp/agent-trial >/reports/summary.json
# A preview or an independent tester export alone cannot pass the live gate.
node -e 'if (require("/reports/summary.json")[0]?.verifiedDeliveries !== 1) process.exit(1)'
exit "$status"
