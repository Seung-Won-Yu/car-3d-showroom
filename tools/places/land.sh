#!/bin/bash
# 길 하나의 땅을 만들어 public/places/이름/에 넣는다.  사용: tools/places/land.sh pass|dust|city|coast [trees]
# 길의 모양은 src/route.js에서 읽는다. 나무 그림은 trees를 붙였을 때만 다시 찍는다.
# 필요한 것: Blender 5.1 이상(다른 곳에 있으면 BLENDER=경로), Node.js
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
place=${1:?길 이름을 적어 주세요: pass, dust, city, coast}
out="$here/../../public/places/$place"
work=${WORK:-$(mktemp -d)}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { "$blender" -b --factory-startup --python-exit-code 1 --python "$@" 2>&1 | { grep -E "^(나무|땅|물건|trees)|Error|line [0-9]+, in" || true; }; }
tidy() { npx --yes -p @gltf-transform/cli@4.5.1 gltf-transform "$@" > /dev/null; }
# 값을 짧게 적은 뒤에 같은 점을 합쳐야 Blender가 잘게 나눠 적은 점이 하나로 모인다
pack() {
  local small=(--quantize-position 14 --quantize-normal 8 --quantize-generic 12)
  tidy quantize "$1" "$work/small.glb" "${small[@]}"
  tidy weld "$work/small.glb" "$work/small.glb"
  tidy meshopt "$work/small.glb" "$2" --level high "${small[@]}"
}

mkdir -p "$out"
node --input-type=module -e '
  const { routeOf } = await import(process.argv[1]);
  const { half, length, line } = routeOf(process.argv[2]);
  console.log(JSON.stringify({ half, length, line: line.map((p) => [p.x, p.y, p.z, p.heading, p.along, p.bend]) }));
' "$here/../../src/route.js" "$place" > "$work/route.json"
[ "${2:-}" = trees ] && run "$here/trees.py" -- "$out" "$place"
run "$here/$place.py" -- "$work/route.json" "$work"
[ -e "$work/raw.glb" ] && pack "$work/raw.glb" "$out/land.glb"
[ -e "$work/things.glb" ] && pack "$work/things.glb" "$out/things.glb"
cp "$work/light.webp" "$work/plan.json" "$out/"
ls -l "$out" | awk 'NR > 1 { print $5, $9 }'
