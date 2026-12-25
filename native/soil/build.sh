#!/usr/bin/env bash
# Build the WASM soil kernel into src/simulation/ecosystem/kernels/generated/ (git-ignored).
# Needs Emscripten on the PATH, at the version in native/emsdk-version.txt (CI installs that one).
set -euo pipefail
cd "$(dirname "$0")/../.."

want=$(cat native/emsdk-version.txt)
have=$(emcc --version | head -1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
[ "$have" = "$want" ] || echo "warning: emcc $have, the pinned version is $want" >&2

out=src/simulation/ecosystem/kernels/generated
mkdir -p "$out"
# SINGLE_FILE puts the (few kB of) wasm inside the ES module: one lazy chunk, no asset URL or MIME type to get
# wrong on a static host, and the tests load it in node as the app does in a worker. No -ffast-math: see the source.
emcc native/soil/soil_kernel.cpp -o "$out/soil_kernel.mjs" \
  -std=c++17 -O3 -msimd128 -fno-exceptions -fno-rtti -ffp-contract=off -Wall -Wextra -Werror \
  --no-entry -sENVIRONMENT=web,worker -sMODULARIZE -sEXPORT_ES6 -sSINGLE_FILE -sSTRICT -sFILESYSTEM=0 \
  -sINITIAL_MEMORY=4MB -sSTACK_SIZE=64KB -sALLOW_MEMORY_GROWTH=0 -sMALLOC=none \
  -sEXPORTED_RUNTIME_METHODS=HEAPF32,HEAP32,HEAPF64
echo "built $out/soil_kernel.mjs ($(wc -c < "$out/soil_kernel.mjs") bytes)"
