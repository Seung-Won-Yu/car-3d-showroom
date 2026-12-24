#!/bin/bash
# 직접 모델링한 차를 만들어 public/cars/에 넣는다.  사용: tools/cars/build.sh sedan
# 필요한 것: Blender 5.1 이상(다른 곳에 있으면 BLENDER=경로), Node.js
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
id=$1
out="$here/../../public/cars/$id"
work=$(mktemp -d)
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}

"$blender" -b --factory-startup --python-exit-code 1 --python "$here/$id.py" -- "$work" | grep -E "MODEL|PUBLISH|Error" || true
test -s "$work/raw.glb"
mkdir -p "$out"
cp "$work/ao.webp" "$work/floor.webp" "$out/"
cd "$work"
gltf() { npx --yes @gltf-transform/cli@4.5.1 "$@" > /dev/null; }
# 삼각형 수는 줄이지 않는다. 위치 오차만 보고 줄여서 차체 반사가 찢어진다.
gltf weld raw.glb weld.glb
gltf meshopt weld.glb car.glb --level high --quantize-position 14 --quantize-texcoord 13 --quantize-normal 10
cp car.glb "$out/car.glb"
ls -l "$out" | awk 'NR > 1 { print $5, $9 }'
