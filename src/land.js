// 풍경이 있는 길의 바탕: 미리 만들어 둔 땅과 나무와 그림자를 읽어 그리고, 안개와 빛을 한곳에서 정한다. 길마다 다른 것은 이어받은 쪽에 있다.
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineSegments,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  Vector3,
} from "three";
import { Course } from "./course.js";
import { HASH, STILL_VERTEX } from "./glsl.js";
import { clamp, ease, mix, paced, smooth } from "./motion.js";
import { aside, routeOf } from "./route.js";
import { WHEELS } from "./weight.js";

const ACROSS = 9.6; // 그림자 그림이 덮는 너비의 절반(m)
export const vec = (...values) => `vec3(${values.map((v) => v.toFixed(4)).join(", ")})`;

// ---- 모든 풍경이 같이 쓰는 셰이더 조각

// 공기와 빛. 색은 빛의 세기로 계산하고 finish에서 화면 값으로 바꾼다. 출발할 때는 차 둘레부터 걷힌다.
// sun: 해가 있는 쪽, mist: 그쪽 하늘 끝의 색 vec3 mist(vec3 ray), veil: 안개에 묻힌 정도 float veil(vec3 world, float far),
// light: 빛의 세기 WARM, HEAD, ambient(), lamps: 전조등처럼 비추는 다른 등 float lamps(vec3 world),
// tone: 아주 밝은 빛을 눌러 담는 vec3 tone(vec3 light)
export const airOf = ({ sun, mist, veil, light, reach = 330, lamps = "float lamps(vec3 world) { return 0.0; }", tone = "vec3 tone(vec3 light) { return light; }" }) => `
  uniform float level, dark, time; uniform vec4 car; uniform vec3 ride; uniform sampler2D grain;
  const vec3 SUN = ${vec(...sun.toArray())};
  float facing(vec3 ray) { return dot(normalize(ray.xz), normalize(SUN.xz)); }
  ${mist}
  ${veil}
  float opened(vec3 world) {
    float edge = level * level * ${reach.toFixed(1)};
    return level >= 1.0 ? 1.0 : smoothstep(edge, edge * 0.45 - 1.0, length(world.xz));
  }
  ${lamps}
  // 전조등과 가로등이 닿는 정도
  float beam(vec3 world) {
    vec2 away = world.xz - car.xy;
    float front = dot(away, car.zw);
    float side = dot(away, vec2(car.w, -car.z)) / (1.7 + max(front, 0.0) * 0.36);
    float up = (world.y - ride.x - 0.62 - front * ride.y) / (0.5 + max(front, 0.0) * 0.11);
    return smoothstep(1.6, 5.0, front) * exp(-side * side * 1.5) * exp(-up * up * (up > 0.0 ? 1.0 : 0.25)) / (1.0 + front * front / 420.0) + lamps(world);
  }
  ${tone}
  ${HASH}
  // 하늘은 띠가 지지 않게 아주 조금 흩뜨린다
  vec4 heavenly(vec3 color) { return vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * smoothstep(0.3, 0.95, level) + vec4(vec3(hash(gl_FragCoord.xy) - 0.5) / 255.0, 0.0); }
  vec4 finish(vec3 light, vec3 world) {
    vec3 ray = world - cameraPosition;
    vec3 color = mix(tone(light), mist(ray), veil(world, length(ray)));
    return vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * opened(world);
  }
  ${light}`;

// 한 모양을 count번 그린다. each는 하나하나에 붙는 값 { 이름: Float32Array }
export function repeat(shape, count, each) {
  const geometry = new InstancedBufferGeometry();
  for (const name of ["position", "normal"]) if (shape.attributes[name]) geometry.setAttribute(name, shape.attributes[name]);
  geometry.setIndex(shape.index);
  for (const [name, values] of Object.entries(each)) geometry.setAttribute(name, new InstancedBufferAttribute(values, values.length / count));
  geometry.instanceCount = count;
  return geometry;
}

// 땅에 붙은 것들(그림자, 타이어 자국, 불빛)이 길에 파묻히지 않게 땅의 깊이만 조금 뒤로 민다.
const SINK = `
  vec4 sink(vec4 eye) {
    vec4 at = projectionMatrix * eye;
    vec4 back = projectionMatrix * vec4(eye.xyz * (1.0 + 0.32 / length(eye.xyz)), 1.0);
    at.z = back.z / back.w * at.w;
    return at;
  }`;

// 길바닥에 미리 구운 빛. at은 길 위의 자리 [가운데에서 떨어진 거리, 온 거리]이고 lap(길의 길이)을 먼저 적어야 한다
export const BAKED = `
  uniform sampler2D shadow;
  vec3 baked(vec2 at) { return texture2D(shadow, vec2(at.y / lap, 0.5 - at.x / ${(ACROSS * 2).toFixed(1)})).rgb; }`;

// 길의 갈라진 금. 결을 잘게 흩뜨리고 군데군데 끊어서 동그랗게 이어지지 않는다
export const CRACKS = `
  float cracks(vec2 at, float wide) {
    vec2 torn = at + (texture2D(grain, at * 7.0).gb - 0.5) * 0.016;
    float line = 1.0 - smoothstep(wide * 0.2, wide, abs(texture2D(grain, torn).a - 0.5));
    return line * smoothstep(0.46, 0.60, texture2D(grain, at * 2.3 + 0.37).b);
  }`;

// 해가 차에 가려 생기는 그림자. 차를 네 높이의 둥근 네모로 보고 겹친다.
export const CAST = `
  uniform vec3 size;
  float slab(vec2 at, vec2 half_, float soft) {
    vec2 d = abs(at) - half_ + 0.34;
    return 1.0 - smoothstep(-soft, soft, length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.34);
  }
  float unshaded(vec3 world) {
    vec2 away = world.xz - car.xy;
    if (dot(away, away) > 60.0) return 1.0;
    vec2 at = vec2(dot(away, vec2(car.w, -car.z)), dot(away, car.zw));
    vec2 toward = vec2(dot(SUN.xz, vec2(car.w, -car.z)), dot(SUN.xz, car.zw)) / SUN.y;
    float low = max(slab(at + toward * 0.32, size.xz * vec2(0.48, 0.49), 0.07), slab(at + toward * 0.62, size.xz * vec2(0.47, 0.46), 0.1));
    float high = max(slab(at + toward * 0.95 + vec2(0.0, 0.25), size.xz * vec2(0.4, 0.29), 0.14), slab(at + toward * 1.18 + vec2(0.0, 0.3), size.xz * vec2(0.33, 0.17), 0.17));
    return 1.0 - max(low, high) * 0.94;
  }`;

// ---- 땅과 길의 꼭짓점
const LAND_VERTEX = `
  attribute vec3 _land; varying vec3 world, turned, land;
  ${SINK}
  void main() { world = (modelMatrix * vec4(position, 1.0)).xyz; turned = normal; land = _land; gl_Position = sink(viewMatrix * vec4(world, 1.0)); }`;
const ROAD_VERTEX = `
  attribute vec3 road; varying vec3 at, world;
  ${SINK}
  void main() { at = road; world = position; gl_Position = sink(viewMatrix * vec4(world, 1.0)); }`;

// ---- 나무와 풀: 늘 카메라를 보는 그림 한 장
// tiles는 그림에서 차지하는 자리 [왼쪽, 아래, 너비, 높이](화소), grass는 풀이 시작되는 번호
const plantVertex = ({ tiles, grass }) => `
  attribute vec4 place; attribute vec3 trait; varying vec3 world, turned, side; varying vec2 leaf; varying vec4 look;
  uniform float time, still; uniform vec4 car; uniform vec3 ride; uniform vec4 tiles[${tiles.length}];
  void main() {
    vec4 tile = tiles[int(trait.x + 0.5)];
    float grass = step(${(grass - 0.5).toFixed(1)}, trait.x);
    vec3 eye = cameraPosition - place.xyz;
    side = normalize(vec3(eye.z, 0.0, -eye.x));
    float flip = trait.z > 0.5 ? -1.0 : 1.0;
    vec2 at = vec2(position.x * flip, position.y);
    world = place.xyz + side * at.x * place.w * tile.z * 2048.0 / (tile.w * 1024.0) + vec3(0.0, (at.y * 1.02 - 0.005) * place.w, 0.0);
    // 바람에 흔들리고, 차가 지나가면 눕는다
    float tip = at.y * at.y * still;
    float wind = sin(time * 1.7 + place.x * 0.31 + place.z * 0.23) + 0.6 * sin(time * 3.9 + place.x * 1.3);
    world.xz += vec2(0.8, -0.5) * wind * tip * mix(0.05, 0.07, grass);
    vec2 away = place.xz - car.xy;
    float gust = exp(-dot(away, away) / 14.0) * ride.z * grass;
    world.xz += (normalize(away) * 0.5 + car.zw * 0.8) * gust * tip;
    leaf = vec2(tile.x + (position.x + 0.5) * tile.z, 1.0 - (tile.y + position.y * tile.w));
    turned = vec3(at.x * 2.0, at.y, 0.0);
    look = vec4(trait.yz, grass, place.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const plantFragment = (air) => `
  varying vec3 world, turned, side; varying vec2 leaf; varying vec4 look; uniform sampler2D leaves;
  ${air}
  void main() {
    vec4 color = texture2D(leaves, leaf);
    // 멀어지면 그림이 뭉개져 잎이 성글어 보이므로 그만큼 채운다
    vec2 wide = fwidth(leaf) * vec2(2048.0, 1024.0);
    float shrink = max(0.0, log2(max(wide.x, wide.y)));
    float solid = (color.a * (1.0 + shrink * 0.32) - 0.42) / max(fwidth(color.a), 0.0001) + 0.5;
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    if (solid < 0.05) discard;
    ray /= far;
    vec3 albedo = color.rgb * color.rgb * (0.75 + look.y * 0.5) * mix(1.32, 0.82, look.z);
    vec3 n = normalize(side * turned.x * 0.95 - ray * 0.55 + vec3(0.0, 0.25 + turned.y * 0.3, 0.0));
    float wrapped = clamp(dot(n, SUN) * 0.6 + 0.4, 0.0, 1.0);
    // 해를 마주 보면 잎이 빛을 머금는다
    float through = pow(max(0.0, dot(ray, SUN)), 5.0) * mix(0.9, 1.1, look.z);
    float root = mix(smoothstep(-0.12, 0.5, turned.y), smoothstep(-0.25, 0.55, turned.y), look.z);
    vec3 light = ambient(n) * (0.4 + 0.6 * root) + sunny() * look.x * (wrapped * wrapped * 0.8 + through) * (0.45 + 0.55 * root) * 0.8 + HEAD * beam(world) * dark * 1.1;
    vec4 seen = finish(albedo * light, world);
    gl_FragColor = vec4(seen.rgb / max(seen.a, 0.01), clamp(solid, 0.0, 1.0) * smoothstep(1.2, 3.0, far) * seen.a);
  }`;

// ---- 길가에 세운 물건. paint는 색, lit은 [햇빛, 트인 정도, 재질 번호/15]
// 재질 번호 3은 pivot을 지나는 axle을 축으로 바람에 돌고(풍차 날개), 11부터는 물에 떠서 흔들린다(배)
const THING_VERTEX = `
  attribute vec3 _paint, _lit; varying vec3 world, turned, paint, lit; uniform vec3 pivot, axle; uniform float time;
  vec3 spun(vec3 v) { float a = time * 1.5; return v * cos(a) + cross(axle, v) * sin(a) + axle * dot(axle, v) * (1.0 - cos(a)); }
  void main() {
    world = (modelMatrix * vec4(position, 1.0)).xyz; turned = normal; paint = _paint; lit = _lit;
    if (abs(_lit.z * 15.0 - 3.0) < 0.5) { world = pivot + spun(world - pivot); turned = spun(turned); }
    if (_lit.z * 15.0 > 10.5) world.y += sin(time * 1.1 + world.x * 0.09 + world.z * 0.05) * 0.055 + sin(time * 0.7 + world.x * 0.3) * 0.025;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
// dress는 재질 번호마다 색과 결을 정하는 함수. skin은 면 위의 자리(m), glow는 스스로 내는 빛
export const thingOf = (air, dress) => `
  varying vec3 world, turned, paint, lit;
  ${air}
  ${dress}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec3 n = normalize(turned), glow = vec3(0.0), color = paint;
    vec3 a = abs(n);
    vec2 skin = a.y > 0.72 ? world.xz : vec2(a.x > a.z ? world.z : world.x, world.y);
    float kind = floor(lit.z * 15.0 + 0.5), shine = 0.0;
    dress(kind, skin, far, color, n, glow, shine);
    float lamp = beam(world) * dark;
    vec3 light = ambient(n) * lit.y + sunny() * max(0.0, dot(n, SUN)) * lit.x + HEAD * lamp * (0.35 + 0.65 * max(0.0, -dot(n, ray)));
    color = color * light + glow;
    if (shine > 0.0) {
      vec3 back = reflect(ray, n);
      float rim = shine * (0.25 + 0.75 * pow(1.0 - max(0.0, -dot(n, ray)), 4.0));
      color = mix(color, mist(back) * (0.55 + 0.45 * lit.y), rim) + sunny() * pow(max(0.0, dot(back, SUN)), 60.0) * lit.x * shine * 1.6;
    }
    gl_FragColor = finish(color, world);
  }`;

// ---- 전깃줄과 울타리 철사. 멀어지면 옅어진다
const wireOf = (air) => `
  varying vec3 world;
  ${air}
  void main() { gl_FragColor = finish(ambient(vec3(0.0, 1.0, 0.0)) * 0.05, world) * smoothstep(120.0, 8.0, distance(world, cameraPosition)) * 0.85; }`;

// ---- 하늘
const SKY_VERTEX = "varying vec3 ray; void main() { ray = position; vec4 at = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = at.xyww; gl_Position.z *= 0.999999; }";

// 이어 붙여도 티가 나지 않는 얼룩 그림. r 가는 알갱이, g 중간 얼룩, b 큰 구름, a 갈라진 결
async function speckle() {
  const size = 256;
  const random = (seed) => {
    let s = seed;
    return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  };
  const rest = paced();
  const layer = async (cells, seed) => {
    const next = random(seed);
    const grid = Float32Array.from({ length: cells * cells }, next);
    const out = new Float32Array(size * size);
    for (let y = 0; y < size; y += 1) {
      const v = (y / size) * cells, j = Math.floor(v), q = smooth(v - j, 0, 1);
      const [low, high] = [(j % cells) * cells, ((j + 1) % cells) * cells];
      for (let x = 0; x < size; x += 1) {
        const u = (x / size) * cells, i = Math.floor(u), p = smooth(u - i, 0, 1);
        const k = (i + 1) % cells;
        out[y * size + x] = mix(mix(grid[low + i], grid[low + k], p), mix(grid[high + i], grid[high + k], p), q);
      }
      if (y % 64 === 0) await rest();
    }
    return out;
  };
  const stack = async (cells, seed, count) => {
    const parts = [];
    for (let k = 0; k < count; k += 1) parts.push(await layer(cells * 2 ** k, seed + k * 97));
    const total = parts.reduce((sum, _, k) => sum + 0.5 ** k, 0);
    return parts[0].map((_, i) => parts.reduce((sum, part, k) => sum + part[i] * 0.5 ** k, 0) / total);
  };
  const [fine, middle, cloud, crack] = [await stack(64, 11, 2), await stack(16, 23, 3), await stack(4, 41, 5), await stack(8, 67, 4)];
  const pixels = new Uint8Array(size * size * 4);
  const loud = (v, gain) => clamp((v - 0.5) * gain + 0.5, 0, 1) * 255;
  for (let i = 0; i < size * size; i += 1) pixels.set([loud(fine[i], 1.25), loud(middle[i], 1.6), loud(cloud[i], 1.7), loud(crack[i], 1.7)], i * 4);
  const texture = new DataTexture(pixels, size, size);
  Object.assign(texture, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return texture;
}

let noise; // 네 길이 같이 쓴다

export class Land extends Course {
  // name: 길 이름이자 파일이 든 폴더, place: 화면 색과 차가 받는 빛, shaders: { air, land, road, sky, thing } 셰이더, sheet: { tiles, grass }
  // 땅(land.glb)과 물건(things.glb)은 shaders에 land와 thing이 있는 길에서만 받는다. low는 따라가는 카메라를 낮추는 각도,
  // fence는 길가를 따라 선 담이나 가드레일의 높이
  constructor(stage, { name, place, shaders, sheet, low = 0, fence = 0 }) {
    super(routeOf(name));
    Object.assign(this, { stage, name, place, shaders, sheet, low, fence });
    this.lit = 0; // 불빛 아래를 지나는 정도
    this.sun = 1; // 해가 드는 정도
    // ride: 차가 있는 높이, 길의 기울기, 풀을 눕히는 바람
    Object.assign(this.look, { time: { value: 0 }, still: { value: 1 }, ride: { value: new Vector3() }, size: { value: new Vector3(2, 1.3, 4.5) }, grain: { value: null }, shadow: { value: null }, leaves: { value: null }, pivot: { value: new Vector3() }, axle: { value: new Vector3(0, 0, 1) } });
    this.scenery = new Group();
    this.root.add(this.scenery);
    this.makeStock();
    this.makeMarks();
    noise ??= speckle(); // 차를 받는 동안 만들어 둔다
  }

  load() {
    this.loading ??= this.build().catch((error) => {
      this.loading = null; // 다음에 누르면 다시 받는다
      throw error;
    });
    return this.loading;
  }

  // 받아 온 것으로 그릴 것들을 만드는 함수의 목록. 이어받은 쪽에서 더한다.
  parts({ land, things, plan }) {
    return [
      ...(land ? [() => this.makeLand(land.scene)] : []),
      () => this.makeRoad(),
      ...(things ? [() => this.makeThings(things.scene, plan)] : []),
      ...(plan.wires ? [() => this.makeWires(plan.wires)] : []),
      () => this.makePlants(plan.plants),
      () => this.makeSky(),
    ];
  }

  async fetch() {
    const { stage, look, name, shaders } = this;
    const base = `${import.meta.env.BASE_URL}places/${name}/`;
    const json = fetch(`${base}plan.json`).then((answer) => {
      if (!answer.ok) throw new Error(`plan.json ${answer.status}`);
      return answer.json();
    });
    const model = (file) => stage.gltf.loadAsync(`${base}${file}.glb`);
    const [land, things, leaves, shadow, plan] = await Promise.all([shaders.land && model("land"), shaders.thing && model("things"), stage.image(`${base}trees.webp`), stage.image(`${base}light.webp`), json]);
    shadow.wrapS = RepeatWrapping;
    leaves.anisotropy = 4;
    look.shadow.value = shadow;
    look.leaves.value = leaves;
    this.readShade(shadow.image);
    return { land, things, plan, textures: [shadow, leaves] };
  }

  // 그리는 데 필요한 것을 모두 받는다. 못 받으면 다음에 다시 받는다
  bring() {
    this.brought ??= Promise.all([this.fetch(), (noise ??= speckle())]).catch((error) => {
      this.brought = null;
      throw error;
    });
    return this.brought;
  }

  async build() {
    const [got, grain] = await this.bring();
    this.brought = null;
    this.look.grain.value = grain;
    this.scenery.clear();
    const rest = paced();
    for (const make of this.parts(got)) {
      await rest();
      const mesh = make();
      mesh.frustumCulled = false;
      this.scenery.add(mesh);
    }
    for (const texture of [grain, ...got.textures]) {
      await rest();
      this.stage.renderer.initTexture(texture);
    }
    this.textures = Object.values(this.look).map(({ value }) => value).filter((value) => value?.isTexture && value !== grain);
  }

  // 차가 나무 그늘을 지나는지 알 수 있게 그림자 그림을 숫자로도 읽어 둔다.
  readShade(image) {
    const { width, height } = image;
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, width, height);
    this.shade = { width, height, level: Uint8Array.from({ length: width * height }, (_, i) => data[i * 4]) };
  }

  // 그 자리에 해가 드는 정도(0~1). 차 길이만큼 고르게 편다.
  sunAt({ along, across }) {
    if (!this.shade) return 1;
    const { width, height, level } = this.shade;
    const row = clamp(Math.round((0.5 - across / (ACROSS * 2)) * height), 0, height - 1) * width;
    let sum = 0;
    for (const by of [-1.8, -0.9, 0, 0.9, 1.8]) sum += level[row + (((Math.round(((along + by) / this.route.length) * width) % width) + width) % width)];
    return sum / 5 / 255;
  }

  // ---- 만들기

  shader(vertexShader, fragmentShader, more) {
    return new ShaderMaterial({ uniforms: this.look, vertexShader, fragmentShader, toneMapped: false, ...more });
  }

  baked(scene, vertexShader, fragmentShader, order) {
    let node;
    scene.updateMatrixWorld(true);
    scene.traverse((part) => (part.isMesh ? (node = part) : null));
    const mesh = new Mesh(node.geometry, this.shader(vertexShader, fragmentShader));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(node.matrixWorld); // 자리를 정수로 줄여 적은 만큼 다시 키운다
    mesh.renderOrder = order;
    return mesh;
  }

  makeLand(scene) {
    return this.baked(scene, LAND_VERTEX, this.shaders.land, 2);
  }

  makeThings(scene, { pivot }) {
    if (pivot) {
      this.look.pivot.value.fromArray(pivot);
      this.look.axle.value.fromArray(pivot, 3);
    }
    return this.baked(scene, THING_VERTEX, this.shaders.thing, 0);
  }

  // 두 점씩 [x, y, z](1/50m 단위)
  makeWires(rows) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(Float32Array.from(rows, (v) => v / 50), 3));
    return new LineSegments(geometry, this.shader(STILL_VERTEX, wireOf(this.shaders.air), { transparent: true, premultipliedAlpha: true, depthWrite: false }));
  }

  // 길을 따라 펴는 띠. sides는 왼쪽부터 [길 가운데에서 떨어진 거리, 길보다 높은 정도]
  ribbon(sides, fragmentShader, order) {
    const { line, length } = this.route;
    const points = [...line, { ...line[0], along: length }];
    const position = new Float32Array(points.length * sides.length * 3);
    const road = new Float32Array(position.length);
    const index = [];
    points.forEach((point, i) => {
      sides.forEach(([side, up], k) => {
        const at = (i * sides.length + k) * 3;
        const [x, z] = aside(point, side);
        position.set([x, point.y + up, z], at);
        road.set([side, point.along, point.bend], at);
        if (!i || !k) return;
        const [a, b, c, d] = [at / 3 - sides.length - 1, at / 3 - sides.length, at / 3 - 1, at / 3];
        index.push(a, b, c, c, b, d);
      });
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("road", new BufferAttribute(road, 3));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, this.shader(ROAD_VERTEX, fragmentShader, { side: DoubleSide }));
    mesh.renderOrder = order;
    return mesh;
  }

  makeRoad() {
    const { half } = this.route;
    return this.ribbon([half + 0.95, half - 1.2, -half + 1.2, -half - 0.95].map((side) => [side, 0]), this.shaders.road, 1);
  }

  makePlants(rows) {
    const count = rows.length / 6;
    const place = new Float32Array(count * 4);
    const trait = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const [kind, x, y, z, tall, sun] = rows.slice(i * 6, i * 6 + 6);
      place.set([x / 20, y / 20, z / 20, tall / 10], i * 4);
      trait.set([kind, sun / 50, (Math.abs(x * 7 + z * 13) % 100) / 100], i * 3);
    }
    const geometry = repeat(new PlaneGeometry(1, 1).translate(0, 0.5, 0), count, { place, trait });
    const tiles = { value: this.sheet.tiles.flatMap(([x, y, w, h]) => [x / 2048, y / 1024, w / 2048, h / 1024]) };
    // 잎 가장자리를 매끈하게 하되 캔버스의 투명도는 건드리지 않는다
    const material = this.shader(plantVertex(this.sheet), plantFragment(this.shaders.air), {
      uniforms: { ...this.look, tiles },
      side: DoubleSide,
      alphaToCoverage: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 0;
    return mesh;
  }

  makeSky() {
    const box = new BufferGeometry();
    const c = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z])));
    box.setAttribute("position", new BufferAttribute(new Float32Array(c.flat()), 3));
    box.setIndex([0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]);
    const mesh = new Mesh(box, this.shader(SKY_VERTEX, this.shaders.sky, { side: DoubleSide, depthWrite: false }));
    mesh.renderOrder = 9; // 다른 것이 가리지 않은 곳만 칠한다
    return mesh;
  }

  // ---- 달리는 동안

  wear({ size }) {
    this.body = size;
    this.look.size.value.set(...size);
  }

  // 차가 받는 낮의 빛. 나무 그늘에서는 줄어든다
  get daylight() {
    return mix(0.6, 1.08, this.sun);
  }

  // 길 가운데에서 그쪽 벽까지의 거리. 벽이 없으면 Infinity
  wall() {
    return Infinity;
  }

  // 출발선에 세워 둔 차를 담 너머에서 볼 때 바퀴까지 보이게 카메라를 든다.
  peek = (look) => {
    const { az, pol, dist, y } = look;
    if (!this.fence || !this.done || dist < 1) return look;
    const { lane } = this.route;
    const across = Math.sin(az); // 카메라가 있는 쪽
    const side = Math.sign(across) || 1;
    const room = this.wall({ index: 0, along: 0 }, side) - side * lane - 0.95; // 차 옆구리에서 담까지
    const need = ((dist * 0.95 - 0.9) * this.fence * Math.abs(across)) / room - y;
    return { ...look, pol: Math.min(pol, Math.PI / 2 - Math.asin(clamp(need / dist, 0, 0.5))) };
  };

  // 세워 둔 차를 찍을 때. 가까운 담은 넘어가도 된다.
  over = (look, widest) => this.clear(this.peek(look), widest, Math.sign(this.route.lane));

  // 카메라가 벽이나 비탈에 묻히지 않는 곳까지 당긴다. 당긴 만큼 화각을 넓혀 차의 크기는 그대로 둔다. open: 벽을 넘어가도 되는 쪽
  clear = (look, widest = 78, open = 0) => {
    const { az, pol, dist, x, y, z, fov } = look;
    const flat = dist * Math.sin(pol);
    let floor = 0;
    const fits = (t) => {
      const on = this.route.find(x + flat * t * Math.sin(az), z + flat * t * Math.cos(az));
      floor = on.y;
      const side = Math.sign(on.across) || 1;
      return side === open || Math.abs(on.across) < this.wall(on, side) - 0.3;
    };
    let t = 1;
    if (!fits(1)) {
      let [near, far] = [0.2, 1];
      for (let i = 0; i < 9; i += 1) fits((near + far) / 2) ? (near = (near + far) / 2) : (far = (near + far) / 2);
      t = near;
    }
    const wide = (Math.atan(Math.tan((fov * Math.PI) / 360) / t) * 360) / Math.PI;
    const low = (floor + 0.35 - y) / (dist * t); // 길바닥 아래로는 내려가지 않는다
    return { ...look, dist: dist * t, fov: Math.min(wide, widest), pol: Math.min(pol, Math.acos(clamp(low, -1, 0.9))) };
  };

  // 벽에 묻힌 차의 모서리들. x, z는 밀어낼 방향, depth는 묻힌 깊이, at은 차 가운데에서 잰 그 모서리의 자리
  bump({ x, z, heading }, size, on) {
    const near = Math.min(this.wall(on, 1), this.wall(on, -1)) - Math.abs(on.across);
    if (near > Math.hypot(size[0], size[2]) / 2) return [];
    const sin = Math.sin(heading), cos = Math.cos(heading);
    return WHEELS.flatMap(([side, end]) => {
      // 범퍼의 모서리는 둥글어서 조금 안쪽을 잰다
      const [wide, long] = [(size[0] / 2) * side * 0.97, (size[2] / 2) * end * 0.95];
      const at = [cos * wide + sin * long, cos * long - sin * wide];
      const spot = this.route.find(x + at[0], z + at[1], on.index);
      const wall = Math.sign(spot.across) || 1;
      const depth = Math.abs(spot.across) - this.wall(spot, wall);
      return depth > 0 ? [{ x: -wall * Math.cos(spot.heading), z: wall * Math.sin(spot.heading), depth, at, wall }] : [];
    });
  }

  step(dt, state) {
    const { look } = this;
    const alive = super.step(dt, state);
    this.sun = mix(this.sun, this.sunAt(state.on), ease(12, dt));
    look.time.value += dt;
    look.still.value = state.calm ? 0 : 1;
    look.ride.value.set(state.on.y, state.on.slope * Math.cos(state.on.heading - state.heading), smooth(Math.abs(state.ahead), 4, 30));
    return alive;
  }

  // 바퀴가 무엇을 얼마나 일으키는지: 미끄러지는 정도(slip)와 길섶을 밟은 정도(soft)
  stir({ on, across, slide }) {
    const { half } = this.route;
    return { slip: Math.max(smooth(Math.abs(across), 1.2, 5), slide) * 0.8, soft: smooth(on.away, half - 1.2, half + 0.4) };
  }
}
