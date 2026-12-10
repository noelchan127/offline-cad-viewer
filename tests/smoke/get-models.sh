#!/bin/bash
# Downloads public sample models (from the occt-import-js test suite) used by the smoke tests.
set -e
OUT="${1:-models}"
mkdir -p "$OUT"
BASE=https://raw.githubusercontent.com/kovacsv/occt-import-js/main/test/testfiles
curl -sSfL -o "$OUT/as1-oc-214.stp" "$BASE/cax-if/as1-oc-214/as1-oc-214.stp"
curl -sSfL -o "$OUT/cube.stl" "$BASE/cube-10x10mm/Cube%2010x10.stl"
ls -la "$OUT"
