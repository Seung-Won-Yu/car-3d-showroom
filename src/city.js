// 비 갠 도심: 해가 막 진 거리. 젖은 길에 간판과 창 불빛이 번진다. N 비전 74가 달린다.
import { BoxGeometry, CanvasTexture, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, Vector3 } from "three";
import { PAINT } from "./course.js";
import { Glass, LAYER, reflectOf } from "./glass.js";
import { ACROSS, airOf, Land, thingOf, vec } from "./land.js";
import { ease, mix, smooth } from "./motion.js";
import { Plume } from "./plume.js";
import { routeOf } from "./route.js";

const PLACE = { light: "city", top: "#1f2c4a", haze: "#4a4a66", floor: "#1b1d22", deep: true, night: "#17151c", lamp: 0xffffff };
const { half } = routeOf("city");
const EDGE = half + 0.9; // 연석. tools/places/city.py와 같다
const FRONT = 11.4; // 건물 앞
const RAILWAY = 88; // 고가 철길이 지나는 z
const CROSSINGS = [58, 250, 446, 655]; // 횡단보도
const PACK = 2.6; // 불빛 그림에 적힌 가장 밝은 값

// 간판의 빛깔. 앞의 셋은 흰 바탕에 짙은 글자, 나머지는 색 바탕에 흰 글자
const TONES = [[1, 0.86, 0.82], [0.84, 0.92, 1], [0.86, 1, 0.88], [1, 0.1, 0.07], [0.1, 0.3, 1], [0.08, 0.72, 0.3], [1, 0.72, 0.08], [1, 0.16, 0.5], [0.1, 0.75, 1], [1, 0.48, 0.14]];
const TALL_WORDS = ["노래연습장", "포장마차", "약국", "치과", "당구장", "만화카페", "커피", "분식", "사우나", "헌책방", "안과", "피아노", "국밥", "호프", "미용실", "탁구장"];
const WIDE_WORDS = ["24시 편의점", "꽃집", "김밥과 분식", "약국", "커피", "빵집", "과일 가게", "철물점", "세탁소", "문구점", "자전거 수리", "안경", "통닭", "부동산", "칼국수", "사진관", "음반 가게", "우동", "이발소", "손만두"];

// ---- 공기. 해가 진 쪽(west)만 붉고, 거리의 불빛이 낮은 구름을 물들인다
const airWith = (lamp) => airOf({
  sun: new Vector3(0.18, 0.96, 0.12).normalize(), // 머리 위 가로등
  reach: 700,
  mist: `const vec3 LAMP = vec3(1.0, 0.70, 0.40);
  vec3 mist(vec3 ray) {
    float west = dot(normalize(ray.xz + 1e-5), vec2(-0.42, 0.907));
    vec3 day = mix(vec3(0.055, 0.090, 0.215), vec3(0.50, 0.200, 0.150), smoothstep(0.25, 1.0, west));
    return mix(day, vec3(0.0175, 0.0145, 0.0205), dark);
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
  veil: "float veil(vec3 world, float far) { return 1.0 - exp(-pow(far / 380.0, 1.25)); }",
  light: `vec3 ambient(vec3 n) { return mix(mix(vec3(0.042, 0.046, 0.085), vec3(0.036, 0.029, 0.028), dark), mix(vec3(0.080, 0.135, 0.340), vec3(0.018, 0.020, 0.034), dark), n.y * 0.5 + 0.5); }
  vec3 sunny() { return ${lamp}; }
  const vec3 HEAD = vec3(1.7, 1.9, 2.2);`,
});
const AIR = airWith("LAMP * 1.9");

// ---- 길
const ROAD = `
  varying vec3 world; uniform sampler2D shadow;
  ${AIR} ${PAINT} ${reflectOf()}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.037), mid = texture2D(grain, vec2(at.x * 0.13, at.y * 0.021)), near = texture2D(grain, world.xz * 0.19);
    float close = smoothstep(24.0, 3.0, far);
    float rut = (abs(abs(at.x) - 2.5) - 0.76) / 0.34;
    float worn = exp(-rut * rut);
    vec3 tar = vec3(0.032, 0.034, 0.039) * (0.72 + wide.g * 0.5 + (mid.b - 0.5) * 0.4);
    tar *= mix(1.0, 0.42 + fine.r * 1.15, close * 0.85);
    float patch_ = smoothstep(0.62, 0.64, texture2D(grain, vec2(floor(at.y / 7.0) * 0.171, floor(at.x / 2.4 + 8.0) * 0.231)).r);
    tar *= 1.0 - patch_ * 0.3;
    // 맨홀 뚜껑
    vec2 lid = vec2(abs(at.x) - 1.35 - step(0.0, at.x) * 1.9, mod(at.y + step(0.0, at.x) * 23.0, 52.0) - 26.0);
    float cover = 1.0 - smoothstep(0.33, 0.35, length(lid));
    float rings = smoothstep(0.35, 0.75, abs(sin(lid.x * 46.0) * sin(lid.y * 46.0))) * close;
    tar = mix(tar, vec3(0.055) * (0.5 + rings), cover);

    float chipped = smoothstep(0.2, 0.42, fine.g * 0.5 + near.g * 0.55 + 0.1);
    float cross_ = 0.0, stop_ = 0.0, open_ = 1.0;
    float to[4]; ${CROSSINGS.map((at, i) => `to[${i}] = ahead(${at.toFixed(1)});`).join(" ")}
    for (int k = 0; k < 4; k++) {
      float soft = fwidth(at.y) + 0.01;
      float inside = smoothstep(2.0 + soft, 2.0 - soft, abs(to[k]));
      float bars = smoothstep(0.23 + fwidth(at.x), 0.23 - fwidth(at.x), abs(fract(at.x / 0.92 + 0.5) - 0.5) * 0.92);
      cross_ = max(cross_, inside * bars);
      stop_ = max(stop_, max(stripe(to[k] + 3.2, 0.17) * step(at.x, -0.25), stripe(to[k] - 3.2, 0.17) * step(0.25, at.x)));
      open_ *= smoothstep(3.0, 3.1, abs(to[k]));
    }
    float white = max(max(cross_, stop_), stripe(abs(at.x) - ${(half - 0.32).toFixed(2)}, 0.06) * open_) * chipped;
    float yellow = stripe(abs(at.x) - 0.14, 0.055) * open_ * chipped;
    float inside = 1.0 - smoothstep(${(half - 0.1).toFixed(2)}, ${half.toFixed(2)}, abs(at.x));
    float play = max(board(far), gate()) * inside;
    vec3 color = mix(tar, vec3(0.34), white * 0.85);
    color = mix(color, vec3(0.42, 0.25, 0.04), yellow * 0.85);
    color = mix(color, vec3(0.62), play * 0.9);
    // 길가의 배수로
    float gutter = smoothstep(${(half + 0.42).toFixed(2)}, ${(half + 0.46).toFixed(2)}, abs(at.x));
    float grate = smoothstep(0.35, 0.3, abs(mod(at.y, 21.0) - 10.5) / 1.4) * step(0.45, fract(at.y * 16.0));
    color = mix(color, vec3(0.088, 0.088, 0.09) * (0.6 + near.g * 0.6) * (1.0 - grate * 0.85) * (1.0 - stripe(fract(at.y) - 0.5, 0.008) * 0.6), gutter);

    // 물이 고인 자리는 거울처럼 매끈하고, 바퀴가 지나는 자리는 먼저 마른다
    float water = smoothstep(0.50, 0.66, wide.b * 0.5 + near.b * 0.32 + mid.g * 0.24 + smoothstep(${(half - 1.6).toFixed(1)}, ${(half + 0.4).toFixed(1)}, abs(at.x)) * 0.12 - worn * 0.03);
    vec3 spill = texture2D(shadow, vec2(at.y / lap, 0.5 - at.x / ${(ACROSS * 2).toFixed(1)})).rgb;
    spill *= spill * ${PACK.toFixed(1)};
    float lamp = beam(world) * dark;
    color *= (1.0 - water * 0.55) * (ambient(vec3(0.0, 1.0, 0.0)) + spill * 1.15 + HEAD * lamp * 1.2);
    vec2 bump = (vec2(fine.r, fine.g) - 0.5) * (1.0 - water * 0.92) * close * 0.018 + (vec2(near.g, near.r) - 0.5) * vec2(0.012, 0.03) * (1.0 - water * 0.8);
    float graze = pow(1.0 - min(1.0, abs(ray.y)), 4.0);
    float back = mix(0.10 + graze * 0.62, 0.10 + graze * 0.85, water) * (1.0 - white * 0.35) * (1.0 - gutter * 0.4);
    color += mirrored(world, bump, mix(0.72 - worn * 0.08, 0.07, water)) * back * 1.25;
    gl_FragColor = finish(color, world);
  }`;

// ---- 보도: 연석, 점자 블록, 벽돌 깔린 바닥
const WALK = `
  varying vec3 at, world; uniform sampler2D shadow; uniform float lap;
  ${AIR} ${reflectOf()}
  float joint(vec2 p, vec2 size, float wide, out vec2 cell) {
    p /= size;
    p.x += mod(floor(p.y), 2.0) * 0.5;
    cell = floor(p);
    vec2 d = (0.5 - abs(fract(p) - 0.5)) * size, soft = fwidth(p) * size + 1e-4;
    vec2 line_ = smoothstep(wide + soft, wide - soft * 0.5, d) * min(vec2(1.0), wide * 3.0 / soft);
    return max(line_.x, line_.y);
  }
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec3 n = normalize(cross(dFdx(world), dFdy(world)));
    if (dot(n, ray) > 0.0) n = -n;
    float side = abs(at.x) - ${EDGE.toFixed(1)};
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.05);
    vec2 cell;
    float gap = joint(vec2(at.y, side), vec2(0.4, 0.2), 0.004, cell);
    float tone = hash(cell + 7.0), blur = smoothstep(14.0, 40.0, far);
    vec3 color = mix(mix(vec3(0.125, 0.112, 0.105), vec3(0.088, 0.086, 0.09), step(0.55, tone)), vec3(0.108, 0.100, 0.098), blur);
    color = mix(color, vec3(0.15, 0.072, 0.052), step(0.86, tone) * (1.0 - blur));
    // 점자 블록
    float path = smoothstep(0.16, 0.15, abs(side - 2.6));
    vec2 tile = vec2(at.y, side - 2.45) / 0.3, dots = fract(tile * vec2(1.0, 4.0)) - 0.5;
    float ridge = smoothstep(0.3, 0.16, abs(dots.y)) * smoothstep(0.46, 0.42, abs(fract(tile.x) - 0.5));
    color = mix(color, vec3(0.34, 0.20, 0.025) * mix(0.75 + ridge * 0.4, 0.9, blur), path);
    // 연석
    vec2 stone;
    float kerb = step(side, 0.28);
    float cut = joint(vec2(at.y, side), vec2(1.0, 4.0), 0.006, stone);
    color = mix(color, vec3(0.17, 0.168, 0.165) * (0.8 + hash(stone) * 0.25), kerb);
    gap = mix(gap, cut, kerb);
    color *= (1.0 - gap * 0.55) * (0.66 + fine.g * 0.38 + wide.g * 0.3);
    vec3 spill = texture2D(shadow, vec2(at.y / lap, 0.5 - clamp(at.x, -9.3, 9.3) / ${(ACROSS * 2).toFixed(1)})).rgb;
    spill *= spill * ${PACK.toFixed(1)};
    float flat_ = smoothstep(0.4, 0.8, n.y);
    color *= ambient(n) + spill * mix(0.55, 1.0, flat_) + HEAD * beam(world) * dark;
    float wet = smoothstep(0.45, 0.66, wide.b * 0.7 + fine.b * 0.3) * flat_;
    float graze = pow(1.0 - min(1.0, abs(ray.y)), 4.0);
    color += mirrored(world, (fine.rg - 0.5) * 0.02, 0.85 - wet * 0.35) * (0.05 + graze * 0.4) * (0.35 + 0.65 * wet) * flat_ * (1.0 - gap * 0.5);
    gl_FragColor = finish(color, world);
  }`;

// 건물 사이로 보이는 뒤쪽 바닥
const PLAIN_VERTEX = "varying vec3 world; void main() { world = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }";
const PLAIN = `
  varying vec3 world;
  ${AIR}
  void main() {
    vec3 color = vec3(0.05) * (0.6 + texture2D(grain, world.xz * 0.13).g * 0.8);
    gl_FragColor = finish(color * (ambient(vec3(0.0, 1.0, 0.0)) + LAMP * 0.35 * smoothstep(0.35, 0.7, texture2D(grain, world.xz * 0.013).b)), world);
  }`;

// ---- 건물: 창 너머의 방까지 셰이더로 그린다
const TOWER_VERTEX = `
  attribute vec3 spot, girth, trait; varying vec3 world, turned, kind; varying vec4 wall;
  void main() {
    float c = cos(spot.z), s = sin(spot.z);
    vec3 at = position * girth;
    vec3 along = vec3(normal.z, 0.0, -normal.x);
    float wide = abs(normal.x) > 0.5 ? girth.z : girth.x;
    wall = vec4(dot(at, along) + wide * 0.5, at.y, wide, girth.y);
    at.y -= step(position.y, 0.01) * 0.3;
    world = vec3(spot.x + at.x * c + at.z * s, at.y, spot.y - at.x * s + at.z * c);
    turned = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
    kind = vec3(trait.xy, trait.z * (normal.z > 0.5 ? 1.0 : 0.3));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const TOWER = `
  varying vec3 world, turned, kind; varying vec4 wall;
  ${AIR}
  float stripe_(float at, float middle, float wide, float soft) { return smoothstep(wide + soft, wide - soft * 0.5, abs(at - middle)); }
  // 방의 벽에 닿는 곳. way는 [옆, 위, 안쪽]으로 나아가는 방향
  vec4 meet(vec2 p, vec3 way, vec3 size) {
    vec3 t = vec3((way.x > 0.0 ? size.x - p.x : p.x) / max(abs(way.x), 1e-3), (way.y > 0.0 ? size.y - p.y : p.y) / max(abs(way.y), 1e-3), size.z / max(way.z, 1e-3));
    float k = min(t.x, min(t.y, t.z));
    return vec4(vec3(p, 0.0) + way * k, k == t.x ? 0.0 : k == t.y ? 1.0 : 2.0);
  }
  float lit_(vec3 hit, vec3 size) { return 0.24 + 0.9 / (1.0 + pow(length((hit - vec3(size.x * 0.5, size.y, size.z * 0.45)) / size), 2.0) * 2.2); }
  // 위층의 방: 벽지, 천장의 등, 낮은 가구
  vec3 room(vec2 p, vec3 way, vec3 size, float seed) {
    vec4 hit = meet(p, way, size);
    vec3 color = mix(vec3(0.60, 0.51, 0.40), vec3(0.50, 0.54, 0.58), step(0.6, fract(seed * 7.3)));
    vec2 at = hit.w > 1.5 ? hit.xy : hit.zy;
    if (hit.w == 1.0) {
      vec2 lamp = abs(vec2(hit.x / size.x - 0.5, fract(hit.z / 1.8) - 0.5));
      return way.y > 0.0 ? vec3(0.66) * lit_(hit.xyz, size) + step(lamp.x, 0.3) * step(lamp.y, 0.1) * 2.2 : vec3(0.16, 0.10, 0.06);
    }
    float tall = 0.7 + 1.3 * step(0.55, hash(vec2(floor(at.x / 1.1), seed * 91.0)));
    color = mix(color, vec3(0.17, 0.11, 0.075), step(at.y, tall) * step(0.3, hash(vec2(floor(at.x / 1.1), seed * 37.0))));
    float frame = step(abs(at.x - 1.4), 0.38) * step(abs(at.y - 1.9), 0.27);
    color = mix(color, vec3(0.20, 0.22, 0.24), frame * step(0.5, fract(seed * 3.7)));
    return color * lit_(hit.xyz, size);
  }
  // 선반 한 칸 한 칸에 놓인 물건. 멀면 고르게 뭉갠다
  vec3 goods(vec2 at, float seed, float far) {
    float gap = 0.36, row = floor(at.y / gap), slim = 7.0 + 5.0 * hash(vec2(row, seed));
    float item = floor(at.x * slim), high = 0.45 + 0.42 * hash(vec2(item, row + seed * 50.0));
    vec3 dye = vec3(hash(vec2(item, row)), hash(vec2(item + 9.0, row)), hash(vec2(item + 31.0, row + seed)));
    vec3 color = mix(vec3(0.44, 0.33, 0.22), dye, 0.36) * (0.45 + 0.5 * dye.x);
    float there = step(fract(at.y / gap), high) * step(0.1, fract(at.x * slim));
    float board = step(0.92, fract(at.y / gap));
    color = mix(mix(vec3(0.075, 0.062, 0.055), color, there), vec3(0.42), board);
    return mix(color, vec3(0.25, 0.225, 0.20), smoothstep(9.0, 30.0, far));
  }
  // 1층 가게: 벽 쪽 선반, 가운데 놓인 낮은 진열대나 식탁, 손님
  vec3 shop_(vec2 p, vec3 way, vec3 size, float seed, float far) {
    float sort = fract(seed * 5.7);
    bool eat = sort > 0.55;
    vec4 hit = meet(p, way, size);
    vec3 paper = eat ? mix(vec3(0.50, 0.30, 0.16), vec3(0.34, 0.36, 0.33), step(0.8, sort)) : vec3(0.66, 0.66, 0.62);
    vec3 color = paper;
    vec2 at = hit.w > 1.5 ? hit.xy : hit.zy;
    if (hit.w == 1.0) {
      vec2 lamp = abs(vec2(fract(hit.x / 1.7) - 0.5, fract(hit.z / 1.6) - 0.5));
      color = way.y > 0.0 ? paper * 0.8 : eat ? vec3(0.17, 0.10, 0.06) : vec3(0.36, 0.35, 0.33);
      color = color * lit_(hit.xyz, size) + (way.y > 0.0 ? step(lamp.x, eat ? 0.06 : 0.4) * step(lamp.y, 0.07) * 2.6 : 0.0);
    } else {
      if (!eat && at.y < 2.1) color = goods(at + seed * 7.0, seed, far);
      if (eat && at.y < 1.0) color = vec3(0.13, 0.075, 0.045); // 허리 높이의 나무 판
      if (eat && hit.w > 1.5 && at.y > 1.3 && at.y < 2.1) color = mix(color, vec3(0.10, 0.09, 0.08) + 0.5 * step(0.62, hash(floor(at * vec2(9.0, 7.0)) + seed)) * step(0.3, fract(at.y * 3.5)), step(abs(at.x - size.x * 0.5), 1.3)); // 차림표
      color *= lit_(hit.xyz, size);
    }
    // 가운데 층
    float k = 2.3 / max(way.z, 1e-3);
    vec2 mid = p + way.xy * k;
    float inside = step(0.35, mid.x) * step(mid.x, size.x - 0.35) * step(0.0, mid.y);
    float top_ = eat ? 0.78 : 1.25;
    if (inside * step(mid.y, top_) > 0.5) color = eat ? vec3(0.20, 0.12, 0.07) * step(0.4, fract(mid.x / 1.3)) * (0.5 + mid.y * 0.6) + color * 0.5 * (1.0 - step(0.4, fract(mid.x / 1.3))) : goods(mid + seed * 3.0, seed + 0.31, far) * (0.5 + 0.4 * mid.y);
    // 매달린 등
    if (eat) {
      vec2 bulb = vec2(fract(mid.x / 1.3) - 0.7, mid.y - 2.05) * vec2(1.3, 1.0);
      color += vec3(1.9, 1.25, 0.6) * smoothstep(0.13, 0.08, length(bulb)) + vec3(0.35, 0.2, 0.08) * exp(-dot(bulb, bulb) * 9.0);
    }
    // 손님
    for (int i = 0; i < 2; i++) {
      float who = hash(vec2(seed * 131.0, float(i)));
      if (who < 0.45) continue;
      float reach = (1.0 + 1.9 * fract(who * 17.0)) / max(way.z, 1e-3), x = size.x * (0.12 + 0.76 * fract(who * 41.0)) + 0.05 * sin(time * 0.6 + who * 40.0), tall = 1.58 + 0.2 * fract(who * 7.0);
      vec2 q = p + way.xy * reach - vec2(x, 0.0);
      float torso = length(vec2(q.x, max(0.0, abs(q.y - tall * 0.42) - tall * 0.30))) - mix(0.15, 0.22, smoothstep(0.2, 1.2, q.y));
      float head = length((q - vec2(0.0, tall - 0.12)) * vec2(1.15, 1.0)) - 0.115;
      vec3 cloth = mix(vec3(0.06, 0.07, 0.10), vec3(0.32, 0.27, 0.22), fract(who * 29.0)) * (0.6 + 0.35 * q.y);
      color = mix(color, cloth, smoothstep(0.02, -0.02, torso));
      color = mix(color, mix(vec3(0.03, 0.025, 0.022), vec3(0.42, 0.27, 0.19), step(0.6, fract(who * 53.0)) * step(q.y, tall - 0.09)), smoothstep(0.015, -0.015, head));
    }
    return color;
  }
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec3 n = normalize(turned);
    float seed = kind.y / 251.0, style = kind.x, street = kind.z;
    vec4 fine = texture2D(grain, vec2(wall.x, wall.y) * 0.41 + seed), wide = texture2D(grain, vec2(wall.x, wall.y) * 0.041 + seed);
    // 벽: 타일, 콘크리트, 어두운 금속, 아파트의 흰 칠
    vec3 brick = mix(vec3(0.17, 0.075, 0.05), vec3(0.24, 0.20, 0.16), step(0.5, fract(seed * 5.0)));
    vec3 stone = style < 0.5 ? vec3(0.045, 0.052, 0.062) : style < 1.5 ? brick : style < 2.5 ? vec3(0.19, 0.185, 0.18) : style < 3.5 ? mix(vec3(0.10, 0.10, 0.11), vec3(0.26, 0.24, 0.21), fract(seed * 3.0)) : vec3(0.25, 0.25, 0.25);
    stone *= (0.72 + wide.g * 0.4 + fine.g * 0.2) * (0.85 + fract(seed * 13.0) * 0.3);
    vec3 color = stone, glow = vec3(0.0);
    float pane = 0.0;
    if (n.y < 0.5) {
      bool shop = wall.y < 3.9;
      vec2 bay = shop ? vec2(5.2, 3.9) : vec2(style < 0.5 ? 1.65 : style < 1.5 ? 2.7 : style < 2.5 ? 2.1 : style < 3.5 ? 1.35 : 3.4, 3.3);
      bay.x = wall.z / max(1.0, floor(wall.z / bay.x + 0.5));
      vec2 grid = vec2(wall.x, shop ? wall.y : wall.y - 3.9) / bay;
      vec2 cell = floor(grid), p = fract(grid), soft = fwidth(wall.xy) / bay * 0.75 + 1e-4;
      vec4 hole = shop ? vec4(0.045, 0.07, 0.955, 0.76) : style < 0.5 ? vec4(0.03, 0.05, 0.97, 0.86) : style < 1.5 ? vec4(0.2, 0.24, 0.8, 0.78) : style < 2.5 ? vec4(0.012, 0.3, 0.988, 0.8) : style < 3.5 ? vec4(0.2, 0.06, 0.8, 0.95) : vec4(0.1, 0.12, 0.9, 0.86);
      vec2 rise = smoothstep(hole.xy - soft, hole.xy + soft, p) * smoothstep(hole.zw + soft, hole.zw - soft, p);
      float blur = smoothstep(0.35, 1.0, max(soft.x, soft.y));
      vec2 area = hole.zw - hole.xy;
      pane = mix(rise.x * rise.y, area.x * area.y, blur);
      if (wall.w - wall.y < 1.2 && !shop) pane = 0.0; // 옥상 난간
      if (shop && street < 0.5) pane = 0.0; // 가게는 길가에만 있다

      // 사무실은 층마다 몇 칸씩, 집은 칸마다 불이 켜져 있다
      vec2 group = style < 0.5 ? vec2(floor(cell.x / 5.0), cell.y) : cell;
      float luck = hash(group + seed * 97.0 + n.xz * 13.0), own = hash(cell + seed * 57.0 + n.zx * 11.0);
      float odds = shop ? 0.88 : style < 0.5 ? 0.42 : style < 3.5 ? 0.38 : 0.5;
      float lit = mix(step(1.0 - odds, luck) * (style < 0.5 ? step(0.12, own) : 1.0), odds, blur);
      vec3 tint = style < 0.5 && !shop ? mix(vec3(0.78, 0.92, 1.0), vec3(1.0, 0.92, 0.76), step(0.6, luck)) : mix(vec3(1.0, 0.66, 0.34), vec3(0.92, 0.96, 1.0), step(0.68, own)) * (shop ? 1.05 : 1.0);
      vec3 way = vec3(dot(ray, vec3(n.z, 0.0, -n.x)), ray.y, max(0.02, -dot(ray, n)));
      vec3 inner = vec3(0.42);
      if (blur < 0.98 && pane > 0.0) {
        float which = fract(luck * 17.0 + own);
        inner = mix(shop ? shop_(p * bay - vec2(0.0, 0.2), way, vec3(bay.x, 3.1, 5.0), which, far) : room(p * bay, way, vec3(bay, 3.6), which), inner, blur);
        // 커튼과 블라인드
        float drawn = shop ? 0.0 : step(0.52, fract(own * 9.0)) * step(p.x, fract(own * 23.0) * 1.3) * (1.0 - blur);
        inner = mix(inner, vec3(0.40) * (0.86 + 0.14 * sin(p.x * bay.x * 26.0)), drawn);
      }
      vec3 sky_ = mist(reflect(ray, n)) * (0.03 + 0.5 * pow(1.0 - max(0.0, -dot(ray, n)), 5.0)) * smoothstep(-6.0, 45.0, wall.y) + mix(vec3(0.026, 0.040, 0.085), vec3(0.003), dark);
      float strength = shop ? 1.35 : 0.35 + 0.95 * fract(own * 5.0);
      glow = (inner * tint * lit * strength + sky_) * pane;
      // 창틀
      float bar = shop ? stripe_(p.x * bay.x, bay.x * 0.5, 0.035, soft.x * bay.x) : style > 0.5 && style < 1.5 || style > 3.5 ? stripe_(p.x, 0.5, 0.012, soft.x) : 0.0;
      glow *= 1.0 - bar * pane * 0.9 * (1.0 - blur);
      // 층 사이의 줄눈과 벽돌
      float close = smoothstep(34.0, 6.0, far);
      if (style > 0.5 && style < 1.5) {
        vec2 lay = wall.xy / vec2(0.24, 0.08);
        lay.x += mod(floor(lay.y), 2.0) * 0.5;
        vec2 seam = step(vec2(0.05, 0.12), fract(lay));
        color *= mix(1.0, (0.55 + 0.45 * seam.x * seam.y) * (0.8 + hash(floor(lay)) * 0.4), close);
      } else {
        color *= 1.0 - smoothstep(soft.y, 0.0, abs(p.y - 0.02)) * 0.45 * (1.0 - blur);
      }
      if (shop && street > 0.5) color = mix(color * 0.5, vec3(0.03), step(2.96, wall.y)); // 간판이 걸리는 띠
      // 아래에서 올라오는 거리의 빛
      float reachUp = exp(-max(0.0, wall.y - 3.0) * 0.12);
      color *= ambient(n) + LAMP * reachUp * street * (0.32 + wide.b * 0.4) + LAMP * 0.05 * exp(-wall.y * 0.05) + HEAD * beam(world) * dark * 0.6;
    } else {
      color *= ambient(n) * 0.5;
    }
    gl_FragColor = finish(color * (1.0 - pane) + glow, world);
  }`;

// ---- 간판. 둘레로 빛이 번진다
const SIGN_VERTEX = `
  attribute vec4 spot; attribute vec4 board; varying vec3 world, turned; varying vec2 at, span; varying vec2 word;
  void main() {
    span = board.xy;
    at = position.xy * (span + 2.4);
    word = board.zw;
    turned = vec3(sin(spot.w), 0.0, cos(spot.w));
    world = spot.xyz + vec3(cos(spot.w), 0.0, -sin(spot.w)) * at.x + vec3(0.0, at.y, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const SIGN = `
  varying vec3 world, turned; varying vec2 at, span, word; uniform sampler2D words;
  ${AIR}
  const vec3 TONES[${TONES.length}] = vec3[](${TONES.map((tone) => vec(...tone)).join(", ")});
  void main() {
    float seen = dot(world - cameraPosition, turned);
    bool tall = word.x < 15.5;
    if (!tall && seen > 0.0) discard;
    vec3 tone = TONES[int(word.y + 0.5)];
    float pale = step(word.y, 2.5), odd = hash(word * 3.7 + floor(span * 50.0));
    vec2 d = abs(at) - span * 0.5;
    float edge = max(d.x, d.y), soft = fwidth(edge) + 1e-4;
    float body = smoothstep(soft, -soft, edge);
    vec2 p = at / span + 0.5;
    if (seen > 0.0) p.x = 1.0 - p.x; // 뒷면에서도 글자가 바로 보인다
    p = clamp(p, 0.004, 0.996);
    vec2 cell = tall ? vec2((word.x + p.x) / 16.0, 0.5 + p.y * 0.5) : vec2((mod(word.x - 16.0, 4.0) + p.x) / 4.0, (4.0 - floor((word.x - 16.0) / 4.0) + p.y) / 10.0);
    float ink = texture2D(words, cell).r;
    // 셋 가운데 하나는 어두운 판에 글자만 빛난다
    float neon = step(0.66, odd);
    vec3 ground = mix(tone * mix(0.62, 0.85, pale), vec3(0.012), neon);
    vec3 letter = mix(mix(vec3(1.5), mix(vec3(0.10, 0.02, 0.03), vec3(0.01, 0.04, 0.16), step(0.5, fract(odd * 7.0))), pale), tone * 1.9 + 0.12, neon);
    float frame = smoothstep(-0.10 - soft, -0.10 + soft, edge) * smoothstep(-0.05 + soft, -0.05 - soft, edge);
    vec3 color = mix(ground, letter, max(ink, frame * neon * 0.8));
    color *= 0.86 + 0.14 * smoothstep(0.0, 0.3, min(p.y, 1.0 - p.y));
    float around = exp(-max(edge, 0.0) * 2.6) * smoothstep(1.2, 0.3, edge) * (1.0 - neon * 0.45);
    vec4 face = finish(color, world);
    vec3 spread = pow(tone, vec3(0.6)) * around * 0.20 * (1.0 - veil(world, distance(world, cameraPosition))) * opened(world);
    gl_FragColor = face * body + vec4(spread * (1.0 - body), 0.0);
  }`;

// 불빛 둘레의 번짐. 신호등은 켜진 색만 보인다
const SIGNAL = `
  float signal(float which) {
    float turn = fract(time / 26.0);
    float now = turn < 0.58 ? 2.0 : turn < 0.66 ? 1.0 : 0.0;
    return 1.0 - step(0.5, abs(now - which));
  }`;
const HALO_VERTEX = `
  attribute vec3 spot; attribute vec2 trait; varying vec3 world; varying vec2 at; varying float kind; uniform float time;
  void main() {
    vec3 eye = cameraPosition - spot;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x)), up = normalize(cross(normalize(eye), side));
    at = position.xy * 2.0;
    kind = trait.y;
    world = spot + normalize(eye) * 0.7 + (side * position.x + up * position.y) * trait.x * (1.0 + 0.012 * length(eye));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const HALO = `
  varying vec3 world; varying vec2 at; varying float kind;
  ${AIR} ${SIGNAL}
  void main() {
    float r = length(at);
    float glow = exp(-r * r * 5.5) * 0.30 + exp(-r * r * 60.0) * 0.55;
    vec3 tone = kind < 0.5 ? vec3(1.0, 0.76, 0.48) : kind < 1.5 ? vec3(1.0, 0.08, 0.05) * smoothstep(-0.2, 0.6, sin(time * 1.6 + world.x * 0.3)) : kind < 2.5 ? vec3(1.0, 0.10, 0.06) * signal(0.0) : kind < 3.5 ? vec3(1.0, 0.55, 0.08) * signal(1.0) : vec3(0.10, 1.0, 0.55) * signal(2.0);
    gl_FragColor = vec4(tone * glow * smoothstep(1.0, 0.7, r) * (1.0 - veil(world, distance(world, cameraPosition)) * 0.6) * opened(world), 0.0);
  }`;

// ---- 길가의 물건
const THING = thingOf(airWith("vec3(0.0)"), `
  ${SIGNAL}
  void dress(float kind, vec2 skin, float far, inout vec3 color, inout vec3 n, inout vec3 glow, inout float shine) {
    vec4 fine = texture2D(grain, skin * 0.37), wide = texture2D(grain, skin * 0.05);
    if (kind > 3.5 && kind < 4.5) {
      // 푸른 빛은 광고판이다. 그림 한 장이 붙은 것처럼 색을 나눈다
      float poster = step(color.r + 0.1, color.b) * step(abs(n.y), 0.5);
      vec3 print_ = mix(mix(vec3(0.05, 0.16, 0.34), vec3(0.95, 0.52, 0.30), smoothstep(0.5, 1.9, skin.y)), vec3(0.98, 0.93, 0.84), smoothstep(0.32, 0.30, length(skin - vec2(floor(skin.x / 2.0) * 2.0 + 1.0, 1.5))));
      glow = mix(color * 1.7, print_ * 0.85, poster);
      color = vec3(0.0);
    } else if (kind > 4.5) {
      glow = color * (0.03 + 2.4 * signal(kind - 5.0));
      color *= 0.05;
    } else {
      color *= 0.7 + fine.g * 0.35 + wide.g * 0.3;
      if (abs(kind - 1.0) < 0.5) color *= 1.0 - smoothstep(0.5, 0.75, texture2D(grain, vec2(skin.x * 0.23, skin.y * 0.02)).g) * 0.45;
      shine = abs(kind - 2.0) < 0.5 ? 0.3 : 0.0;
      glow = color * LAMP * lit.x * lit.x * ${PACK.toFixed(1)};
    }
  }`);

// ---- 고가를 지나는 전철. 여덟 량이 한 줄로 이어진다
const TRAIN = { length: 158, speed: 21, every: 46 };
const TRAIN_VERTEX = `
  varying vec3 world, turned; varying vec2 skin; uniform float time;
  void main() {
    world = position + vec3(mod(time + 16.0, ${TRAIN.every.toFixed(1)}) * ${TRAIN.speed.toFixed(1)} - 330.0, 0.0, 0.0);
    skin = position.xy; turned = normal;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const TRAIN_FRAGMENT = `
  varying vec3 world, turned; varying vec2 skin;
  ${AIR}
  void main() {
    float car_ = fract(skin.x / 19.75), up = skin.y - 8.6;
    float joint = step(0.985, car_) + step(car_, 0.012);
    vec2 p = vec2(fract(car_ * 9.0), up);
    float side = step(0.5, abs(turned.z));
    float window_ = side * smoothstep(0.1, 0.13, p.x) * smoothstep(0.9, 0.87, p.x) * smoothstep(1.45, 1.5, up) * smoothstep(2.65, 2.6, up) * (1.0 - joint);
    vec3 color = mix(vec3(0.30, 0.31, 0.32), vec3(0.05, 0.22, 0.20), step(abs(up - 1.12), 0.12)) * (1.0 - joint * 0.8);
    color *= ambient(normalize(turned)) + LAMP * 0.10;
    vec3 inside = vec3(0.95, 0.97, 0.92) * (0.75 + 0.35 * smoothstep(1.5, 2.6, up)) * (0.72 + 0.28 * step(0.2, texture2D(grain, vec2(skin.x * 0.31, 0.3)).r));
    color = mix(color, inside * 1.15, window_);
    color += step(0.5, turned.x) * vec3(1.6, 1.5, 1.2) * (smoothstep(0.22, 0.1, distance(vec2(abs(world.z - ${RAILWAY.toFixed(1)}), up), vec2(0.95, 1.0))));
    gl_FragColor = finish(color, world);
  }`;

// ---- 하늘: 낮은 구름이 거리의 불빛을 되비추고, 멀리 높은 건물들이 겹쳐 선다
const SKY = `
  varying vec3 ray;
  ${AIR}
  void main() {
    vec3 way = normalize(ray);
    float up = way.y / length(way.xz), turn = atan(way.x, way.z) * 0.15915494;
    vec3 haze = mist(way);
    float west = dot(normalize(way.xz), vec2(-0.42, 0.907));
    vec3 high_ = mix(mix(vec3(0.050, 0.105, 0.290), vec3(0.150, 0.150, 0.300), smoothstep(-0.2, 1.0, west)), vec3(0.0035, 0.0040, 0.0085), dark);
    vec3 color = mix(haze, high_, 1.0 - exp(-max(0.0, up) * 3.2));
    vec2 sheet = way.xz / max(0.06, way.y + 0.10);
    float cloud = textureLod(grain, sheet * 0.035 + vec2(time * 0.0004, 0.0), 0.0).b * 0.6 + textureLod(grain, sheet * 0.11, 0.0).g * 0.4;
    float body = smoothstep(0.42, 0.72, cloud) * smoothstep(0.02, 0.3, up);
    vec3 under = mix(mix(vec3(0.085, 0.110, 0.210), vec3(0.52, 0.200, 0.160), smoothstep(0.0, 1.0, west) * exp(-up * 1.6)), vec3(0.026, 0.021, 0.026) * (0.5 + exp(-up * 2.0)), dark);
    color = mix(color, under, body * 0.8);
    float soft = fwidth(up), line_ = fwidth(turn);
    if (up < 0.42) for (int k = 0; k < 3; k++) {
      float f = float(k), count = 150.0 - f * 34.0;
      float block = floor(turn * count + f * 0.37);
      float tall = hash(vec2(mod(block, count), f * 7.0 + 3.0)), group = hash(vec2(floor(mod(block, count) / 7.0), f + 11.0));
      float crest = 0.05 + (tall * tall * 0.16 + 0.05) * (0.35 + group) * (0.85 + f * 0.24);
      float solid = smoothstep(crest + soft, crest - soft, up);
      vec2 cell = vec2(fract(turn * count + f * 0.37) * 7.0, up * (260.0 - f * 50.0));
      float on = step(0.62, hash(floor(cell) + block * 3.1)) * smoothstep(0.12, 0.3, fract(cell.x)) * smoothstep(0.9, 0.7, fract(cell.x)) * step(0.35, fract(cell.y));
      vec3 wall_ = mix(vec3(0.022, 0.030, 0.062), vec3(0.0042, 0.0042, 0.0065), dark);
      vec3 lamp_ = mix(vec3(1.0, 0.74, 0.44), vec3(0.75, 0.88, 1.0), step(0.6, hash(vec2(block, 5.0)))) * on * 0.42;
      color = mix(color, mix(wall_ + lamp_ * step(up, crest - 0.004), haze, 0.62 - f * 0.17), solid);
    }
    gl_FragColor = vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * smoothstep(0.3, 0.95, level);
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

// 나무 그림(tools/places/trees.py)에 놓인 차례: 가로수 둘, 화단의 덤불 둘
const SHEET = { tiles: [[0, 0, 640, 1024], [640, 0, 640, 1024], [1280, 512, 768, 512], [1280, 0, 768, 512]], grass: 2 };

// 간판 글자: 위쪽 절반에 세로 글 열여섯, 아래쪽 절반에 가로 글 스물
function lettering() {
  const canvas = Object.assign(document.createElement("canvas"), { width: 2048, height: 1024 });
  const pen = canvas.getContext("2d");
  const font = (size) => `800 ${size}px Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  pen.fillRect(0, 0, 2048, 1024);
  Object.assign(pen, { fillStyle: "#fff", textAlign: "center", textBaseline: "middle" });
  TALL_WORDS.forEach((word, i) => {
    const step = Math.min(112, 452 / word.length);
    pen.font = font(Math.min(96, step * 0.92));
    [...word].forEach((letter, k) => pen.fillText(letter, i * 128 + 64, 256 + (k - (word.length - 1) / 2) * step + 4));
  });
  WIDE_WORDS.forEach((word, i) => {
    pen.font = font(66);
    pen.fillText(word, (i % 4) * 512 + 256, 512 + Math.floor(i / 4) * 102.4 + 54, 460);
  });
  const texture = new CanvasTexture(canvas);
  Object.assign(texture, { minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 8 });
  return texture;
}

// 숫자 목록을 한 벌마다 붙는 값으로 나눈다. parts는 [이름, 값마다 나눌 수]
function instanced(shape, rows, parts) {
  const geometry = new InstancedBufferGeometry();
  for (const name of ["position", "normal"]) if (shape.attributes[name]) geometry.setAttribute(name, shape.attributes[name]);
  geometry.setIndex(shape.index);
  const wide = parts.reduce((sum, [, units]) => sum + units.length, 0);
  const count = rows.length / wide;
  let from = 0;
  for (const [name, units] of parts) {
    const start = from;
    geometry.setAttribute(name, new InstancedBufferAttribute(Float32Array.from({ length: count * units.length }, (_, i) => rows[Math.floor(i / units.length) * wide + start + (i % units.length)] / units[i % units.length]), units.length));
    from += units.length;
  }
  geometry.instanceCount = count;
  return geometry;
}

const ADDED = { transparent: true, premultipliedAlpha: true, depthWrite: false };

export class City extends Land {
  constructor(stage) {
    super(stage, { name: "city", low: 0.1, place: PLACE, shaders: { air: AIR, road: ROAD, sky: SKY, thing: THING }, sheet: SHEET });
    this.look.words = { value: null };
    this.glass = new Glass(this.look);
    this.lit = 0;
    this.plume = new Plume(this.look, AIR, "vec3(0.42, 0.47, 0.55)");
    this.root.add(this.plume.mesh);
  }

  parts(got) {
    const { plan } = got;
    const seen = (make) => () => {
      const mesh = make();
      mesh.layers.enable(LAYER);
      return mesh;
    };
    const [road, things, plants, sky] = super.parts(got);
    return [
      () => this.makeTowers(plan),
      seen(() => this.makeTrain()),
      road,
      () => this.makeWalk(),
      () => this.makePlain(),
      seen(things),
      plants,
      seen(sky),
      seen(() => this.makeSigns(plan.signs)),
      seen(() => this.makeHalos(plan.halos)),
    ].map((make, i) => (i ? make : seen(make)));
  }

  makeTowers({ buildings, street }) {
    const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const rows = buildings.flatMap((v, i) => (i % 8 === 7 ? [v, Number(i < street * 8)] : [v]));
    const geometry = instanced(box, rows, [["spot", [20, 20, 1000]], ["girth", [20, 20, 20]], ["trait", [1, 1, 1]]]);
    return new Mesh(geometry, this.shader(TOWER_VERTEX, TOWER));
  }

  makeSigns(rows) {
    this.look.words.value = lettering();
    const mesh = new Mesh(instanced(new PlaneGeometry(1, 1), rows, [["spot", [50, 50, 50, 1000]], ["board", [50, 50, 1, 1]]]), this.shader(SIGN_VERTEX, SIGN, { ...ADDED, side: DoubleSide }));
    mesh.renderOrder = 10;
    return mesh;
  }

  makeHalos(rows) {
    const mesh = new Mesh(instanced(new PlaneGeometry(1, 1), rows, [["spot", [50, 50, 50]], ["trait", [10, 1]]]), this.shader(HALO_VERTEX, HALO, ADDED));
    mesh.renderOrder = 11;
    return mesh;
  }

  makeWalk() {
    const sides = [[EDGE, -0.02], [EDGE, 0.15], [EDGE + 0.28, 0.15], [FRONT + 0.4, 0.15]];
    const left = this.ribbon([...sides].reverse(), WALK, 2);
    left.add(this.ribbon(sides.map(([side, up]) => [-side, up]), WALK, 2));
    left.children[0].frustumCulled = false;
    return left;
  }

  makePlain() {
    const mesh = new Mesh(new PlaneGeometry(900, 1000).rotateX(-Math.PI / 2).translate(90, -0.25, 50), this.shader(PLAIN_VERTEX, PLAIN));
    mesh.renderOrder = 3;
    return mesh;
  }

  makeTrain() {
    return new Mesh(new BoxGeometry(TRAIN.length, 3.5, 2.9).translate(0, 8.6 + 1.85, RAILWAY), this.shader(TRAIN_VERTEX, TRAIN_FRAGMENT));
  }

  wear(spec) {
    super.wear(spec);
    this.body = spec.size;
  }

  wall() {
    return EDGE - 0.02;
  }

  // 가로등과 간판 아래를 지나는 정도
  glow() {
    return this.lit;
  }

  reflect(view) {
    if (this.level > 0) this.glass.draw(this.stage.renderer, this.root, view);
  }

  step(dt, state) {
    const alive = super.step(dt, state);
    this.lit = mix(this.lit, smooth(this.sunAt(state.on), 0.45, 0.85), ease(14, dt));
    if (state.calm) return alive;
    return this.plume.step(dt, this.look.time.value, state, state.on.y, this.body, smooth(Math.abs(state.ahead), 10, 30) * 0.22) || alive;
  }
}
