#!/bin/bash
# 받은 실제 차 모델을 고쳐 public/cars/에 넣는다.  사용: tools/cars/adapt.sh falcon 원본.glb
# 원본은 저장소에 넣지 않는다. 받는 곳은 README의 모델 출처에 적혀 있다.
# 필요한 것: Blender 5.1 이상(다른 곳에 있으면 BLENDER=경로), Node.js
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
id=$1
source=$2
out="$here/../../public/cars/$id"
work=${WORK:-$(mktemp -d)}
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}

"$blender" -b --factory-startup --python-exit-code 1 --python "$here/$id.py" -- "$source" "$work" | { grep -vE "^(Blender|Fra:|$)|Saved|INFO" || true; }
test -s "$work/raw.glb"
tools=$(npx --yes -p @gltf-transform/cli@4.5.1 sh -c 'dirname "$(dirname "$(command -v gltf-transform)")"')
node "$here/slim.mjs" "$tools" "$work/raw.glb" "$work/slim.glb"
"$tools/.bin/gltf-transform" meshopt "$work/slim.glb" "$work/car.glb" --level high --quantize-position 14 --quantize-texcoord 13 --quantize-normal 10 --quantize-generic 8 > /dev/null
mkdir -p "$out"
cp "$work/car.glb" "$work/floor.webp" "$out/"
ls -l "$out" | awk 'NR > 1 { print $5, $9 }'
