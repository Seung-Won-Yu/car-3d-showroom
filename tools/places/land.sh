#!/bin/bash
# 산길의 땅과 나무를 만들어 public/places/pass/에 넣는다.  사용: tools/places/land.sh [trees]
# 길의 모양은 src/route.js에서 읽는다. 나무 그림은 trees를 붙였을 때만 다시 찍는다.
# 필요한 것: Blender 5.1 이상(다른 곳에 있으면 BLENDER=경로), Node.js
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../../public/places/pass"
work=${WORK:-$(mktemp -d)}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { "$blender" -b --factory-startup --python-exit-code 1 --python "$@" 2>&1 | { grep -E "^(나무|땅|trees)|Error" || true; }; }

mkdir -p "$out"
node --input-type=module -e '
  const { routeOf } = await import(process.argv[1]);
  const { half, length, line } = routeOf("pass");
  console.log(JSON.stringify({ half, length, line: line.map((p) => [p.x, p.y, p.z, p.heading, p.along, p.bend]) }));
' "$here/../../src/route.js" > "$work/route.json"
[ "${1:-}" = trees ] && run "$here/trees.py" -- "$out"
run "$here/pass.py" -- "$work/route.json" "$work"
test -s "$work/raw.glb"
npx --yes -p @gltf-transform/cli@4.5.1 gltf-transform meshopt "$work/raw.glb" "$out/land.glb" --level high --quantize-position 14 --quantize-normal 8 --quantize-generic 8 > /dev/null
cp "$work/light.webp" "$work/pass.json" "$out/"
ls -l "$out" | awk 'NR > 1 { print $5, $9 }'
