// raw.glb의 면과 그림을 줄인다. 사용: node slim.mjs <node_modules 폴더> raw.glb slim.glb
// 위치만이 아니라 표면 방향·그림 좌표·그늘의 차이까지 함께 재며 줄여서 차체 반사가 흐트러지지 않는다.
import { createRequire } from "node:module";

const [modules, from, to] = process.argv.slice(2);
const load = createRequire(`${modules}/`);
const { NodeIO } = load("@gltf-transform/core");
const { ALL_EXTENSIONS, EXTTextureWebP } = load("@gltf-transform/extensions");
const { prune } = load("@gltf-transform/functions");
const { MeshoptSimplifier } = load("meshoptimizer");
const sharp = load("sharp");
await MeshoptSimplifier.ready;

// 허용 오차 1만큼과 맞먹는다고 볼 차이: 표면 방향, 그림 좌표, 그늘
const LOOSE = { NORMAL: 0.05, TEXCOORD_0: 0.0025, _AO: 0.12 };

function slim(primitive) {
  const position = primitive.getAttribute("POSITION");
  const place = position.getArray();
  const count = position.getCount();
  const error = (primitive.getMaterial().getExtras().error ?? 0.4) / 1000; // mm로 적혀 있다
  const faces = primitive.getIndices().getCount() / 3;
  if (!error) return [faces, faces];
  const relative = error / MeshoptSimplifier.getScale(place, 3);
  const names = Object.keys(LOOSE).filter((name) => primitive.getAttribute(name));
  const widths = names.map((name) => primitive.getAttribute(name).getElementSize());
  const stride = widths.reduce((sum, width) => sum + width, 0);
  const values = new Float32Array(count * stride);
  const weights = [];
  let at = 0;
  names.forEach((name, k) => {
    const array = primitive.getAttribute(name).getArray();
    for (let i = 0; i < count; i += 1) for (let j = 0; j < widths[k]; j += 1) values[i * stride + at + j] = array[i * widths[k] + j];
    for (let j = 0; j < widths[k]; j += 1) weights.push(relative / LOOSE[name]);
    at += widths[k];
  });
  const index = new Uint32Array(primitive.getIndices().getArray());
  const [less] = MeshoptSimplifier.simplifyWithAttributes(index, place, 3, values, stride, weights, null, 0, error, ["ErrorAbsolute", "Prune"]);
  const [remap, unique] = MeshoptSimplifier.compactMesh(less);
  for (const name of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(name);
    const width = accessor.getElementSize();
    const array = accessor.getArray();
    const kept = new Float32Array(unique * width);
    remap.forEach((target, i) => {
      if (target !== 0xffffffff) for (let j = 0; j < width; j += 1) kept[target * width + j] = array[i * width + j];
    });
    accessor.setArray(kept);
  }
  primitive.getIndices().setArray(less);
  mend(primitive);
  return [index.length / 3, less.length / 3];
}

// 면을 줄이면 모서리에서 꺾인 표면 방향이 옆의 넓은 면까지 번져 얼룩처럼 비친다.
// 넓은 면에서 한 꼭짓점만 크게 어긋나 있으면, 그 면이 쓸 꼭짓점을 따로 만들어 나머지 꼭짓점의 방향에 맞춘다.
const WIDE = 0.5e-4; // 이보다 넓은 면만 고친다(m²)
const [BENT, FLAT] = [0.88, 0.96]; // 면의 방향과 어긋났다고 볼 코사인, 맞다고 볼 코사인

function mend(primitive) {
  const index = primitive.getIndices().getArray();
  const place = primitive.getAttribute("POSITION").getArray();
  const normal = primitive.getAttribute("NORMAL").getArray();
  const count = place.length / 3;
  const extra = []; // [본뜬 꼭짓점, 새 방향]
  const made = new Map();
  for (let k = 0; k < index.length; k += 3) {
    const corners = [index[k], index[k + 1], index[k + 2]];
    const [a, b, c] = corners.map((i) => place.subarray(i * 3, i * 3 + 3));
    const [u, v] = [b.map((value, j) => value - a[j]), c.map((value, j) => value - a[j])];
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const long = Math.hypot(...face);
    if (long / 2 < WIDE) continue;
    const facing = corners.map((i) => (normal[i * 3] * face[0] + normal[i * 3 + 1] * face[1] + normal[i * 3 + 2] * face[2]) / long);
    const sign = Math.sign(facing[0] + facing[1] + facing[2]);
    const good = corners.filter((_, j) => facing[j] * sign > FLAT);
    if (!good.length) continue;
    corners.forEach((i, j) => {
      if (facing[j] * sign > BENT) return;
      const sum = [0, 1, 2].map((axis) => good.reduce((total, other) => total + normal[other * 3 + axis], 0));
      const size = Math.hypot(...sum);
      const way = sum.map((value) => value / size);
      const key = `${i} ${way.map((value) => Math.round(value * 16))}`; // 이웃한 면끼리는 같은 꼭짓점을 쓴다
      if (!made.has(key)) made.set(key, count + extra.push([i, way]) - 1);
      index[k + j] = made.get(key);
    });
  }
  if (!extra.length) return;
  for (const name of primitive.listSemantics()) {
    const accessor = primitive.getAttribute(name);
    const width = accessor.getElementSize();
    const array = accessor.getArray();
    const grown = new Float32Array(array.length + extra.length * width);
    grown.set(array);
    extra.forEach(([from, way], i) => grown.set(name === "NORMAL" ? way : array.subarray(from * width, (from + 1) * width), array.length + i * width));
    accessor.setArray(grown);
  }
  primitive.getIndices().setArray(index);
}

// patch.fill: 덮어 칠할 네모 [x, y, 너비, 높이, 색](0~1), patch.areas: 덮어 칠할 다각형 [색, x, y, x, y, …],
// patch.rings: 덮어 칠할 고리 [x, y, 반지름, 두께, 색],
// patch.wipe: 둘레 색으로 덮을 네모 [x, y, 너비, 높이],
// patch.steel: 푸르스름하게 칠해진 금속을 회색으로 되돌린다, patch.fine: 거칠기 그림을 덜 뭉갠다(크롬에 네모 얼룩이 비칠 때),
// patch.paint: 차체 색을 고르는 식의 기준색, near: 색이 달라도 되는 정도, even: 밝기가 달라도 되는 정도
async function around(image, [x, y, w, h]) {
  const { data, info } = await image.clone().removeAlpha().extract({ left: x, top: y, width: w, height: h }).raw().toBuffer({ resolveWithObject: true });
  const edge = [[], [], []];
  for (let i = 0; i < w * h; i += 1) {
    const [column, row] = [i % w, Math.floor(i / w)];
    if (column && row && column < w - 1 && row < h - 1) continue;
    for (let k = 0; k < 3; k += 1) edge[k].push(data[i * info.channels + Math.min(k, info.channels - 1)]);
  }
  const middle = edge.map((values) => values.sort((a, b) => a - b)[values.length >> 1]);
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgb(${middle})"/>`;
}

async function shrink(texture) {
  const { size, role, patch } = texture.getExtras();
  const image = sharp(texture.getImage());
  const { width, height } = await image.metadata();
  const boxes = (patch.fill ?? []).map(([x, y, w, h, color]) => `<rect x="${x * width}" y="${y * height}" width="${w * width}" height="${h * height}" fill="${color}"/>`);
  for (const [x, y, w, h] of patch.wipe ?? []) boxes.push(await around(image, [x * width, y * height, w * width, h * height].map(Math.round)));
  for (const [color, ...spots] of patch.areas ?? []) boxes.push(`<polygon points="${spots.map((v, i) => v * (i % 2 ? height : width)).join(" ")}" fill="${color}"/>`);
  for (const [x, y, r, w, color] of patch.rings ?? []) boxes.push(`<circle cx="${x * width}" cy="${y * height}" r="${r * width}" stroke="${color}" stroke-width="${w * width}" fill="none"/>`);
  let work = sharp(boxes.length ? await image.composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${boxes.join("")}</svg>`) }]).png().toBuffer() : texture.getImage());
  if (width > size) work = work.resize(size, Math.round((height / width) * size), { kernel: "lanczos3" });
  if (patch.steel && role === "color") {
    const { data, info } = await work.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 3) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const top = Math.max(r, g, b);
      const tint = (top - Math.min(r, g, b)) / Math.max(top, 1);
      // 파란 쪽으로 옅게 치우친 밝은 자리만 고른다. 짙은 파란 부품과 다른 색은 그대로 둔다.
      const steel = b >= r ? Math.min(1, Math.max(0, (top - 90) / 40)) * Math.min(1, Math.max(0, (0.34 - tint) / 0.1)) : 0;
      const gray = r * 0.3 + g * 0.5 + b * 0.2;
      for (let k = 0; k < 3; k += 1) data[i + k] = Math.round(data[i + k] * (1 - steel) + gray * steel);
    }
    work = sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } });
  }
  if (patch.paint && role === "color") {
    // 칠한 자리는 색을 빼고 밝기만 남긴다. 얼마나 칠해졌는지는 투명도에 적어 두고 쇼룸에서 고른 색을 곱한다.
    const { data, info } = await work.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [r, g, b] = patch.paint;
    const base = Math.max(r, g, b);
    const out = Buffer.alloc((data.length / 3) * 4);
    for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
      const light = Math.max(data[i], data[i + 1], data[i + 2]) / base;
      const off = Math.hypot(data[i] - r * light, data[i + 1] - g * light, data[i + 2] - b * light) / (255 * Math.max(light, 0.2));
      const even = patch.even ? Math.max(0, (patch.even - Math.abs(light - 1)) / (patch.even * 0.5)) : 1;
      const painted = Math.min(1, even, Math.max(0, (patch.near - off) / (patch.near * 0.5)));
      const tone = Math.min(255, light * 255);
      for (let k = 0; k < 3; k += 1) out[o + k] = Math.round(data[i + k] * (1 - painted) + tone * painted);
      out[o + 3] = Math.round(64 + 191 * painted); // 완전히 투명하면 압축할 때 색이 지워진다
    }
    work = sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } });
  }
  const quality = { color: 80, normal: 90, rough: patch.fine ? 92 : 74, glow: 82 }[role];
  texture.setImage(await work.webp({ quality, alphaQuality: 90, effort: 6, smartSubsample: true }).toBuffer()).setMimeType("image/webp").setExtras({});
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(from);
doc.createExtension(EXTTextureWebP).setRequired(true);
let [before, after] = [0, 0];
const rows = [];
for (const mesh of doc.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const [a, b] = slim(primitive);
    before += a;
    after += b;
    rows.push([b, a, mesh.getName(), primitive.getMaterial().getName()]);
    if (!b) primitive.dispose();
  }
}
await Promise.all(doc.getRoot().listTextures().map(shrink));
for (const material of doc.getRoot().listMaterials()) material.setExtras({});
await doc.transform(prune({ keepAttributes: true }));
await io.write(to, doc);
if (process.env.ROWS) for (const [b, a, mesh, material] of rows.sort((x, y) => y[0] - x[0]).slice(0, 24)) console.log(String(b).padStart(7), String(a).padStart(8), mesh, material);
const bytes = doc.getRoot().listTextures().reduce((sum, texture) => sum + texture.getImage().byteLength, 0);
console.log(`면 ${before} -> ${after}, 그림 ${doc.getRoot().listTextures().length}장 ${(bytes / 1e6).toFixed(2)} MB`);
