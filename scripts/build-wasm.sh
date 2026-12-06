#!/usr/bin/env bash
# Builds the Rust core to WebAssembly and generates JS bindings.
#   scripts/build-wasm.sh          -> src/wasm (ES module for the app)
#   scripts/build-wasm.sh node     -> target/wasm-node (CommonJS, for scripts/bench-wasm.mjs)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
cargo build --release --target wasm32-unknown-unknown -p kadr-core
WASM=target/wasm32-unknown-unknown/release/kadr_core.wasm
if [ "${1:-web}" = "node" ]; then
  OUT=target/wasm-node
  wasm-bindgen --target nodejs --out-dir "$OUT" --out-name kadr_core "$WASM"
  echo '{"type":"commonjs"}' > "$OUT/package.json"
else
  OUT=src/wasm
  wasm-bindgen --target web --out-dir "$OUT" --out-name kadr_core "$WASM"
fi
ls -l "$OUT"/*.wasm
