// 바닷가 마을: 맑은 아침, 방파제를 따라가다 골목으로 언덕을 오르는 길. 혼다 e가 달린다.
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  Vector3,
} from "three";
import { PAINT } from "./course.js";
import { Glass, LAYER, reflectOf } from "./glass.js";
import { ACROSS, airOf, CAST, Land, thingOf, vec } from "./land.js";
import { clamp, ease, mix, smooth } from "./motion.js";
import { routeOf } from "./route.js";

const SUN = new Vector3(-0.66, Math.tan((37 * Math.PI) / 180) * 0.83, 0.5).normalize(); // 그림자를 구운 해의 방향(tools/places/coast.py)과 같다. 밤에는 달이 뜬다
const SEA = -2; // 물 높이
const WALL = 4.6; // 길 양옆의 담

// 화면에 보이는 값으로 적은 색
const PLACE = { light: "coast", top: "#74aed2", haze: "#dcebf1", floor: "#8d9a8c", night: "#0b1422", lamp: 0xffe3b8 };

const { half } = routeOf("coast");

// 가로등이 비추는 자리를 위에서 본 그림. r 밝기, g 등이 선 땅의 높이
const POOLS = { x: -100, z: -130, wide: 220, long: 280, columns: 128, rows: 160 };

const AIR = airOf({
  sun: SUN,
  reach: 900,
  mist: `vec3 mist(vec3 ray) {
    float s = facing(ray);
    vec3 day = mix(vec3(0.50, 0.66, 0.77), vec3(0.90, 0.90, 0.85), smoothstep(-0.7, 1.0, s));
    return mix(day, mix(vec3(0.0075, 0.0125, 0.024), vec3(0.018, 0.024, 0.038), smoothstep(-0.2, 1.0, s)), dark);
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // 구름 없는 하늘
  vec3 heaven(vec3 way) {
    vec3 high_ = mix(vec3(0.060, 0.215, 0.50), vec3(0.0018, 0.0036, 0.0095), dark);
    return mix(mist(way), high_, 1.0 - exp(-max(0.0, way.y) * 3.4));
  }
  // 시멘트를 바른 갓길. 길과 땅이 만나는 곳에서 색이 이어지도록 둘이 같이 쓴다
  vec3 verge(vec2 at) {
    vec4 near = texture2D(grain, at * 0.19), grit = texture2D(grain, at * 0.9), wide = texture2D(grain, at * 0.031);
    vec3 color = vec3(0.315, 0.305, 0.280) * (0.66 + near.g * 0.42 + grit.r * 0.26);
    return mix(color, vec3(0.135, 0.17, 0.075) * (0.6 + grit.r * 0.8), smoothstep(0.60, 0.74, near.b * 0.45 + wide.g * 0.35 + grit.r * 0.2) * 0.5);
  }`,
  veil: "float veil(vec3 world, float far) { return 1.0 - exp(-pow(far / 820.0, 1.35)); }",
  // 흰 벽이 햇빛에 날아가지 않게 밝은 쪽을 누른다
  tone: `vec3 tone(vec3 light) { vec3 over = max(light - 0.5, 0.0); return min(light, 0.5) + over / (1.0 + over * 1.75); }`,
  light: `const vec3 WARM = vec3(2.45, 2.14, 1.70);
  vec3 ambient(vec3 n) { return mix(mix(vec3(0.74, 0.69, 0.60), vec3(0.50, 0.64, 0.82), n.y * 0.5 + 0.5), mix(vec3(0.0060, 0.0080, 0.0115), vec3(0.0085, 0.0145, 0.0290), n.y * 0.5 + 0.5), dark); }
  vec3 sunny() { return mix(WARM, vec3(0.030, 0.046, 0.082), dark); }
  const vec3 HEAD = vec3(2.6, 2.15, 1.55);`,
  lamps: `uniform sampler2D lampsAt;
  float lamps(vec3 world) {
    vec2 q = texture2D(lampsAt, (world.xz - vec2(${POOLS.x.toFixed(1)}, ${POOLS.z.toFixed(1)})) / vec2(${POOLS.wide.toFixed(1)}, ${POOLS.long.toFixed(1)})).rg;
    float up = world.y - q.g * 30.0 + 5.0;
    return q.r * 0.42 * smoothstep(5.9, 3.4, up);
  }`,
});

// ---- 땅
const LAND = `
  varying vec3 world, turned, land;
  ${AIR} ${CAST}
  void main() {
    vec3 n = normalize(turned);
    float far = distance(world, cameraPosition);
    float close = smoothstep(46.0, 6.0, far);
    vec4 wide = texture2D(grain, world.xz * 0.011), mid = texture2D(grain, world.xz * 0.067), fine = texture2D(grain, world.xz * 0.31), grit = texture2D(grain, world.xz * 1.3);
    vec3 color = mix(vec3(0.082, 0.135, 0.040), vec3(0.200, 0.225, 0.072), smoothstep(0.3, 0.75, wide.g * 0.5 + mid.g * 0.5));
    color = mix(color, vec3(0.285, 0.225, 0.150), smoothstep(0.58, 0.74, mid.b * 0.6 + fine.g * 0.4) * 0.7);
    float steep = smoothstep(0.80, 0.62, n.y + (fine.g - 0.5) * 0.2);
    vec3 rock = vec3(0.235, 0.215, 0.185) * (0.5 + texture2D(grain, vec2(world.x + world.z, world.y * 3.0) * 0.06).g * 0.9);
    // 물가: 모래와 젖은 돌
    float shore = smoothstep(1.3, -0.3, world.y + (mid.g - 0.5) * 1.6);
    color = mix(color, vec3(0.60, 0.51, 0.375), shore);
    color = mix(color, rock, max(steep, shore * smoothstep(0.52, 0.64, mid.a)));
    color *= mix(1.0, 0.45, smoothstep(${(SEA + 0.75).toFixed(2)}, ${(SEA + 0.3).toFixed(2)}, world.y));
    color *= mix(1.0, 0.55 + fine.g * 0.5 + grit.r * 0.42, 0.35 + close * 0.65);
    color = mix(color, verge(world.xz), land.z);
    float sun = land.x * unshaded(world);
    vec3 light = ambient(n) * land.y * (0.75 + 0.25 * sun) + sunny() * max(0.0, dot(n, SUN)) * sun + HEAD * beam(world) * dark * 0.9;
    gl_FragColor = finish(color * light, world);
  }`;

// ---- 길: 방파제 옆은 바랜 아스팔트, 언덕은 미끄럼을 막는 동그라미가 찍힌 시멘트 포장
const ROAD = `
  varying vec3 world; uniform sampler2D shadow;
  ${AIR} ${CAST} ${PAINT}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.043), near = texture2D(grain, world.xz * 0.21), mid = texture2D(grain, vec2(at.x * 0.13, at.y * 0.017));
    float close = smoothstep(28.0, 3.0, far);
    float hill = smoothstep(0.75, 0.95, world.y + (mid.g - 0.5) * 0.1);
    float rut = (abs(abs(at.x - at.z * 7.0) - 0.82) - 0.02) / 0.42;
    float worn = exp(-rut * rut);

    vec3 tar = vec3(0.138, 0.140, 0.142) * (0.78 + wide.g * 0.4 + (mid.b - 0.5) * 0.4) * (1.0 - worn * 0.14);
    tar *= mix(1.0, 0.55 + fine.r * 0.9, close * 0.8);
    float patch_ = smoothstep(0.6, 0.62, texture2D(grain, vec2(floor(at.y / 7.0) * 0.171, floor(at.x / 1.6 + 8.0) * 0.231)).r);
    tar *= 1.0 - patch_ * 0.24;

    vec3 slab = vec3(0.375, 0.362, 0.330) * (0.70 + wide.g * 0.34 + (mid.b - 0.5) * 0.35 + (near.g - 0.5) * 0.26) * (1.0 - worn * 0.13);
    slab *= mix(1.0, 0.76 + fine.r * 0.46, close * 0.7);
    slab *= 1.0 - stripe(mod(at.y + 2.5, 5.0) - 2.5, 0.018) * 0.55; // 이음매
    vec2 cell = vec2(at.x + 0.17 * mod(floor(at.y / 0.30), 2.0), at.y);
    float ring = length(fract(cell / vec2(0.34, 0.30)) * vec2(0.34, 0.30) - vec2(0.17, 0.15));
    slab *= 1.0 - stripe(ring - 0.09, 0.013) * smoothstep(2.5, 2.3, abs(at.x)) * smoothstep(20.0, 7.0, far) * 0.32;
    tar = mix(tar, slab, hill);
    float crack = 1.0 - smoothstep(0.002, 0.008, abs(texture2D(grain, world.xz * 0.041).a - 0.5));
    crack = max(crack * smoothstep(0.44, 0.56, wide.b), (1.0 - smoothstep(0.004, 0.014, abs(near.a - 0.5))) * smoothstep(0.54, 0.64, wide.r));
    tar *= 1.0 - crack * 0.38 * close;

    float chipped = smoothstep(0.26, 0.5, fine.g * 0.5 + near.g * 0.55 + 0.08);
    float edge = stripe(abs(at.x) - ${(half - 0.28).toFixed(2)}, 0.06) * chipped * (1.0 - hill);
    float inside = 1.0 - smoothstep(${(half - 0.1).toFixed(2)}, ${half.toFixed(2)}, abs(at.x));
    float mark = max(edge, max(board(far), gate()) * inside);
    vec3 color = mix(tar, vec3(0.70, 0.69, 0.65), mark * 0.9);
    // 갓길에서 번진 흙과 풀
    float drift = abs(at.x) - ${half.toFixed(2)} + (near.b - 0.5) * 0.7 + (fine.g - 0.5) * 0.3;
    color = mix(color, verge(world.xz), smoothstep(-0.12, 0.10, drift));
    color *= 1.0 - stripe(abs(at.x) - ${(half + 0.34).toFixed(2)}, 0.03) * 0.34 * smoothstep(40.0, 12.0, far) * (1.0 - hill); // 갓길을 덧댄 자리

    float sun = texture2D(shadow, vec2(at.y / lap, 0.5 - at.x / ${(ACROSS * 2).toFixed(1)})).r * unshaded(world);
    vec3 n = normalize(vec3((fine.r - 0.5) * 0.3 * close, 1.0, (fine.g - 0.5) * 0.3 * close));
    color *= ambient(n) * (0.8 + 0.2 * sun) + sunny() * sun * max(0.0, dot(n, SUN)) + HEAD * beam(world) * dark;
    vec3 look = ray / far;
    color += mist(ray) * pow(1.0 - min(1.0, abs(look.y)), 7.0) * 0.10;
    gl_FragColor = finish(color, world);
  }`;

// ---- 물건
const THING = thingOf(AIR, `
  void dress(float kind, vec2 skin, float far, inout vec3 color, inout vec3 n, inout vec3 glow, inout float shine) {
    vec4 fine = texture2D(grain, skin * 0.41), wide = texture2D(grain, skin * 0.057);
    float close = smoothstep(60.0, 8.0, far), wall = smoothstep(0.7, 0.4, abs(n.y));
    float streak = smoothstep(0.52, 0.78, texture2D(grain, vec2(skin.x * 0.27, skin.y * 0.031)).g) * wall;
    float floating = step(10.5, kind);
    kind -= floating * 10.0;
    if (kind < 0.5) {
      // 바닷바람에 바랜 회벽
      color *= 0.80 + fine.g * 0.18 + wide.b * 0.16;
      color = mix(color, color * vec3(0.62, 0.58, 0.52), streak * 0.34);
    } else if (abs(kind - 1.0) < 0.5 && floating < 0.5) {
      // 돌담: 줄마다 너비가 다른 돌
      vec2 q = skin + (wide.rg - 0.5) * 0.16;
      float row = floor(q.y / 0.27), along = q.x / (0.34 + 0.22 * hash(vec2(row, 7.0))) + hash(vec2(row, 3.0)) * 9.0;
      vec2 in_ = vec2(fract(along), fract(q.y / 0.27));
      float stone = hash(vec2(floor(along), row)), soft = clamp(fwidth(q.y) * 4.0, 0.02, 0.5);
      float joint = smoothstep(0.03 + soft, 0.03, min(min(in_.x, 1.0 - in_.x) * 1.3, min(in_.y, 1.0 - in_.y))) * smoothstep(40.0, 14.0, far);
      color *= (0.62 + stone * 0.72) * (0.66 + fine.g * 0.7);
      color = mix(color, vec3(0.10, 0.135, 0.055), smoothstep(0.58, 0.72, wide.g * 0.5 + fine.b * 0.5) * 0.55);
      color *= 1.0 - joint * 0.72;
    } else if (abs(kind - 2.0) < 0.5 && floating < 0.5) {
      // 기와: 처마를 따라가는 골과 물매를 따라 겹친 줄
      vec2 fall = normalize(turned.xz + 1e-4);
      float along = dot(world.xz, vec2(fall.y, -fall.x)), down = world.y / max(0.2, sqrt(1.0 - turned.y * turned.y));
      float seen = smoothstep(46.0, 12.0, far), wave = sin(along * 24.0);
      color *= 0.72 + fine.g * 0.3 + wide.g * 0.3;
      color *= 1.0 + (wave * 0.20 - 0.10 * smoothstep(0.86, 1.0, fract(down * 3.0))) * seen;
      n = normalize(n + vec3(fall.y, 0.0, -fall.x) * cos(along * 24.0) * 0.42 * seen);
      shine = 0.10;
    } else if (abs(kind - 4.0) < 0.5 || (kind < 2.5 && kind > 1.5)) {
      // 창: 낮에는 하늘이 비치고, 켜 둔 창은 밤에 따뜻하다
      float on = step(0.3, color.r);
      float fold = mix(1.0, 0.74 + 0.26 * sin(skin.x * 34.0 + sin(skin.x * 5.0) * 2.0), smoothstep(34.0, 10.0, far)); // 커튼 주름
      glow = color * on * dark * (0.72 + 0.28 * fine.b) * fold;
      color = mix(vec3(0.022, 0.030, 0.036), color * 0.13, on) * (0.6 + 0.8 * fine.b);
      shine = 0.30;
    } else if (abs(kind - 5.0) < 0.5) {
      // 콘크리트: 흘러내린 물 자국, 물에 잠기는 곳은 이끼가 껴서 검다
      color *= 0.60 + fine.g * 0.46 + wide.g * 0.34;
      color *= 1.0 - streak * 0.42;
      float tide = world.y - ${SEA.toFixed(1)} + (wide.r - 0.5) * 0.5;
      color = mix(color, vec3(0.045, 0.062, 0.035) * (0.5 + fine.g), smoothstep(0.95, 0.45, tide));
    } else if (abs(kind - 7.0) < 0.5) {
      glow = color * (0.35 + dark * 3.0);
      color *= 0.2;
    } else if (abs(kind - 8.0) < 0.5) {
      color *= 0.62 + wide.g * 0.5 + fine.g * 0.24;
      color = mix(color, vec3(0.30, 0.31, 0.28), smoothstep(0.6, 0.72, wide.b * 0.6 + fine.b * 0.4) * 0.6);
    } else if (kind > 8.5) {
      // 방파제 벽에 그린 파도
      float up = skin.y + 0.02, x = skin.x;
      vec3 sky_ = vec3(0.80, 0.83, 0.82), picture = sky_;
      float soft = fwidth(up) + 0.006;
      float one = 0.40 + 0.09 * sin(x * 0.9) + 0.05 * sin(x * 2.3 + 1.0), two = 0.26 + 0.07 * sin(x * 1.3 + 2.0) + 0.04 * sin(x * 3.1), three = 0.12 + 0.05 * sin(x * 1.7 + 4.0);
      picture = mix(picture, vec3(0.30, 0.60, 0.70), smoothstep(one + soft, one - soft, up));
      picture = mix(picture, vec3(0.86, 0.88, 0.86), smoothstep(two + 0.045 + soft, two + 0.045 - soft, up));
      picture = mix(picture, vec3(0.055, 0.30, 0.52), smoothstep(two + soft, two - soft, up));
      picture = mix(picture, vec3(0.020, 0.115, 0.29), smoothstep(three + soft, three - soft, up));
      float inner = wall * step(-0.45, up) * step(up, 0.70) * step(0.0, dot(n, vec3(1.0, 0.0, 0.0)));
      color = mix(color, picture, inner);
      color *= 0.80 + fine.g * 0.2 + wide.g * 0.16;
      color *= 1.0 - smoothstep(0.66, 0.84, fine.b * 0.6 + wide.r * 0.4) * 0.22 - streak * 0.18;
      float tide = world.y - ${SEA.toFixed(1)} + (wide.r - 0.5) * 0.5;
      color = mix(color, vec3(0.045, 0.062, 0.035) * (0.5 + fine.g), smoothstep(0.95, 0.45, tide));
    } else if (floating > 0.5 && kind > 2.5) {
      glow = color * (0.10 + dark * 4.0); // 집어등
      shine = 0.3;
    } else {
      // 칠한 쇠와 배
      color *= 0.86 + fine.g * 0.18;
      color = mix(color, vec3(0.20, 0.085, 0.035), smoothstep(0.70, 0.82, fine.b * 0.5 + wide.g * 0.5) * 0.6 * close);
      shine = 0.16;
    }
  }`);

// ---- 바다
const SEA_VERTEX = `
  attribute float depth; varying vec3 world; varying float deep;
  void main() { world = position; deep = depth; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const WATER = `
  varying vec3 world; varying float deep; uniform float wet;
  ${AIR} ${reflectOf(SEA)}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec2 p = world.xz;
    vec4 swell = texture2D(grain, p * 0.0125 + vec2(time * 0.0035, time * 0.0022)), chop = texture2D(grain, p * 0.055 + vec2(-time * 0.009, time * 0.006)), rip = texture2D(grain, p * 0.23 + vec2(time * 0.021, -time * 0.015)), spark = texture2D(grain, p * 0.61 + vec2(-time * 0.035, -time * 0.028));
    float near = smoothstep(150.0, 12.0, far);
    float open_ = smoothstep(-50.0, -110.0, p.x); // 방파제 바깥은 물결이 높다
    vec2 bump = (swell.bg - 0.5) * 0.20 + (chop.gb - 0.5) * 0.34 + (rip.gr - 0.5) * 0.34 * near + (spark.rg - 0.5) * 0.16 * near;
    bump *= mix(0.42, 1.0, open_);
    vec3 n = normalize(vec3(bump.x, 1.0, bump.y));
    float face = max(0.0, -dot(ray, n));
    float mirror_ = 0.02 + 0.58 * pow(1.0 - face, 4.6);
    vec3 back = reflect(ray, n);
    back.y = abs(back.y);
    vec3 above = heaven(back);
    if (wet > 0.01 && far < 170.0) above = mix(above, mirrored(world, bump * vec2(0.10, 0.16), 0.34), wet * smoothstep(170.0, 70.0, far));
    vec3 light = ambient(vec3(0.0, 1.0, 0.0)) * 0.6 + sunny() * 0.32;
    vec3 body = mix(vec3(0.10, 0.40, 0.38), vec3(0.012, 0.165, 0.235), smoothstep(0.1, 3.4, deep));
    body = mix(body, vec3(0.008, 0.105, 0.215), smoothstep(40.0, 300.0, far) * 0.85);
    body = mix(vec3(0.42, 0.40, 0.30), body, smoothstep(-0.1, 0.8, deep));
    vec3 color = mix(body * light * (0.85 + chop.g * 0.3), above, mirror_);
    // 물결마다 부서지는 햇빛. 밤에는 달빛 길
    float glint = max(0.0, dot(normalize(vec3(back.x, back.y * 0.9, back.z)), SUN));
    color += sunny() * (pow(glint, 90.0) * 0.55 + pow(glint, 900.0) * 5.0) * mix(1.0, 2.4, dark);
    color += HEAD * lamps(vec3(world.x, world.y + 2.0, world.z)) * dark * 0.05;
    // 물가의 거품
    float reach = deep + (chop.g - 0.5) * 0.9 + sin(time * 0.75 + swell.b * 14.0) * 0.2;
    float foam = smoothstep(0.55, 0.05, reach) * smoothstep(0.32, 0.62, rip.g * 0.6 + spark.g * 0.4);
    foam = max(foam, open_ * smoothstep(0.71, 0.80, chop.g * 0.6 + swell.b * 0.4) * smoothstep(0.4, 0.7, rip.g) * near * 0.5);
    color = mix(color, vec3(0.86, 0.90, 0.90) * (ambient(vec3(0.0, 1.0, 0.0)) + sunny() * 0.6) * 0.62, foam * 0.85);
    gl_FragColor = finish(color, world);
  }`;

// ---- 하늘: 수평선 위의 뭉게구름과 섬, 밤에는 달과 별과 먼바다의 집어등
const SKY = `
  varying vec3 ray;
  ${AIR}
  void main() {
    vec3 way = normalize(ray);
    float up = way.y / length(way.xz), turn = atan(way.x, way.z) * 0.15915494;
    float soft = fwidth(up);
    vec3 haze = mist(way), color = heaven(way);
    float sun = max(0.0, dot(way, SUN));
    color += vec3(1.0, 0.92, 0.74) * (pow(sun, 9.0) * 0.16 + pow(sun, 90.0) * 0.5 + smoothstep(0.99955, 0.9998, sun) * 9.0) * (1.0 - dark);
    if (dark > 0.01) {
      vec2 cell = vec2(turn * 760.0, up * 120.0);
      float star = hash(floor(cell));
      color += vec3(0.80, 0.88, 1.0) * smoothstep(0.962, 1.0, star) * smoothstep(0.2, 0.03, length(fract(cell) - 0.5)) * smoothstep(0.03, 0.3, up) * dark;
      vec3 side = normalize(cross(SUN, vec3(0.0, 1.0, 0.0)));
      vec2 on = vec2(dot(way, side), dot(way, cross(side, SUN))) / 0.021;
      float disc = smoothstep(1.05, 0.95, length(on)) * step(0.0, dot(way, SUN));
      color += vec3(0.50, 0.58, 0.72) * pow(sun, 260.0) * 0.10 * dark;
      color = mix(color, vec3(0.95, 0.93, 0.84) * (0.62 + 0.5 * textureLod(grain, on * 0.09 + 0.3, 0.0).b), disc * dark);
    }
    // 구름: 아래가 납작하고 위가 부푼 덩이. 해 쪽 가장자리가 밝다
    for (int k = 0; k < 2; k++) {
      float f = float(k), base = 0.050 + f * 0.105, high_ = 0.13 + f * 0.13;
      vec2 at = vec2(turn * (4.0 - f) + time * (0.00012 + f * 0.0001) + f * 0.37, up * (1.15 - f * 0.25));
      float body = textureLod(grain, at, 0.0).b * 0.62 + textureLod(grain, at * vec2(4.0, 3.3), 0.0).g * 0.27 + textureLod(grain, at * vec2(15.0, 12.0), 0.0).g * 0.11;
      float lit_ = textureLod(grain, at + vec2(sign(dot(way.xz, vec2(SUN.z, -SUN.x))) * -0.006, 0.026), 0.0).b * 0.62 + textureLod(grain, (at + vec2(0.0, 0.012)) * vec2(4.0, 3.3), 0.0).g * 0.27 + 0.055;
      float rise = (up - base) / high_;
      float there = smoothstep(0.51, 0.60, body - rise * rise * 0.24) * smoothstep(-0.10, 0.12, rise + (body - 0.5) * 0.4);
      vec3 cloud = mix(vec3(0.60, 0.69, 0.78), vec3(1.14, 1.10, 1.02), clamp(0.40 + (body - lit_) * 5.5 + rise * 0.45, 0.0, 1.0));
      cloud = mix(cloud, vec3(0.0135, 0.0175, 0.0290) + vec3(0.030, 0.037, 0.055) * pow(sun, 8.0), dark);
      color = mix(color, mix(cloud, haze, 0.42 - f * 0.16), there * (0.92 - f * 0.25));
    }
    // 만든 땅 너머: 바다 쪽은 수평선과 섬, 뒤쪽은 겹친 산
    float sea = smoothstep(0.28, 0.05, way.x), lift = (cameraPosition.y - ${SEA.toFixed(1)}) * 0.0006;
    for (int k = 0; k < 3; k++) {
      float f = float(k), along = turn * (3.0 + f) + f * 0.31 + 0.13;
      float big = textureLod(grain, vec2(along, 0.17 + f * 0.23), 0.0).b, small = textureLod(grain, vec2(along * 5.0, 0.6 + f * 0.1), 0.0).g;
      float isle = max(0.0, big - 0.56) * (0.15 - f * 0.02) + step(0.56, big) * (small - 0.3) * 0.006 - lift;
      float ridge = 0.030 + big * 0.10 + small * 0.016 - f * 0.018 - lift;
      float crest = mix(ridge, isle, sea);
      vec3 hill = mix(vec3(0.10, 0.19, 0.20), vec3(0.0030, 0.0050, 0.0090), dark);
      color = mix(color, mix(hill, haze, 0.74 - f * 0.17), smoothstep(crest + soft, crest - soft, up) * step(0.0004, crest));
    }
    // 먼바다에서 불을 밝힌 배들
    if (dark > 0.01 && abs(up) < 0.03) {
      float slot = floor(turn * 70.0), there = step(0.66, hash(vec2(slot, 4.0))) * sea;
      vec2 q = vec2((fract(turn * 70.0) - 0.3 - hash(vec2(slot, 9.0)) * 0.4) * 0.09, up + lift - 0.0022);
      float r = length(q);
      color += vec3(0.78, 0.92, 1.0) * there * dark * (smoothstep(0.0016, 0.0006, r) * 1.6 + exp(-r * 260.0) * 0.16);
    }
    float below = smoothstep(-lift + soft, -lift - soft, up);
    vec3 offing = mix(mix(vec3(0.045, 0.19, 0.32), vec3(0.0035, 0.0065, 0.0125), dark), haze, 0.60);
    color = mix(color, offing, below);
    gl_FragColor = vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * smoothstep(0.3, 0.95, level);
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

// ---- 밤의 불빛: 가로등, 등대, 집어등
const HALO_VERTEX = `
  attribute vec3 spot; attribute vec2 trait; varying vec3 world; varying vec2 at; varying float kind;
  void main() {
    vec3 eye = cameraPosition - spot;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x)), up = normalize(cross(normalize(eye), side));
    at = position.xy * 2.0;
    kind = trait.y;
    world = spot + normalize(eye) * 0.7 + (side * position.x + up * position.y) * trait.x * (1.0 + 0.014 * length(eye));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const HALO = `
  varying vec3 world; varying vec2 at; varying float kind;
  ${AIR}
  void main() {
    float r = length(at);
    float glow = exp(-r * r * 6.0) * 0.26 + exp(-r * r * 70.0) * 0.6;
    float blink = smoothstep(0.1, 0.9, sin(time * 1.05 + kind * 1.7));
    vec3 tone = kind < 0.5 ? vec3(1.0, 0.76, 0.46) : kind < 1.5 ? vec3(1.0, 0.20, 0.12) * blink * 1.6 : kind < 2.5 ? vec3(0.35, 1.0, 0.62) * blink * 1.4 : vec3(0.72, 0.90, 1.0) * 0.9;
    gl_FragColor = vec4(tone * glow * dark * smoothstep(1.0, 0.7, r) * opened(world), 0.0);
  }`;

// 등대에서 뻗는 빛줄기. 늘 카메라 쪽으로 넓은 면을 보인다
const RAY_VERTEX = `
  varying vec3 world; varying vec2 at; uniform float time; uniform vec3 beacon;
  void main() {
    float turn = time * 0.42 + position.z;
    vec3 way = vec3(sin(turn), 0.012, cos(turn)), from = beacon + way * position.y * 130.0;
    vec3 side = normalize(cross(way, from - cameraPosition));
    at = vec2(position.x * 2.0, position.y);
    world = from + side * position.x * (0.7 + position.y * 15.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const RAY = `
  varying vec3 world; varying vec2 at;
  ${AIR}
  void main() { gl_FragColor = vec4(vec3(1.0, 0.90, 0.72) * exp(-at.x * at.x * 5.0) * pow(1.0 - at.y, 2.0) * 0.13 * dark * opened(world), 0.0); }`;

// ---- 갈매기. 항구 위를 돌며 날갯짓한다
const GULL_VERTEX = `
  attribute vec4 fly; varying vec3 world; varying float tip; uniform float time, dark;
  void main() {
    float turn = time * fly.w + fly.x * 6.2832, wide = 14.0 + fly.y * 34.0;
    vec3 middle = vec3(-32.0 + cos(turn) * wide * 0.8, 8.0 + fly.z * 13.0 + sin(time * 0.5 + fly.x * 9.0) * 1.2, 6.0 + sin(turn * 0.98 + fly.y) * wide * 1.6);
    vec3 way = normalize(vec3(-sin(turn) * 0.8, 0.0, cos(turn * 0.98 + fly.y) * 1.6)) * sign(fly.w), side = vec3(way.z, 0.0, -way.x);
    float beat = sin(time * 7.0 + fly.x * 40.0) * smoothstep(-0.2, 0.5, sin(time * 0.6 + fly.z * 12.0));
    tip = abs(position.x);
    world = middle + (side * position.x * (1.0 - 0.1 * abs(beat)) + way * position.z + vec3(0.0, 0.16 * tip - tip * tip * 0.12 + beat * tip * 0.34, 0.0)) * 0.72;
    gl_Position = dark > 0.6 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const GULL = `
  varying vec3 world; varying float tip;
  ${AIR}
  void main() {
    vec3 color = mix(vec3(0.72, 0.74, 0.75), vec3(0.06, 0.065, 0.07), smoothstep(0.86, 0.98, tip));
    gl_FragColor = finish(color * (ambient(vec3(0.0, 0.6, 0.8)) + sunny() * 0.32), world);
  }`;

// 나무 그림(tools/places/trees.py)에 놓인 차례: 소나무 둘, 마당의 나무, 수국, 풀, 갈대
const SHEET = { tiles: [[0, 0, 640, 1024], [640, 0, 640, 1024], [1280, 0, 384, 512], [1280, 512, 384, 512], [1664, 512, 384, 512], [1664, 0, 384, 512]], grass: 3 };

const ADDED = { transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide };

export class Coast extends Land {
  constructor(stage) {
    super(stage, { name: "coast", low: 0.06, place: PLACE, shaders: { air: AIR, land: LAND, road: ROAD, sky: SKY, thing: THING }, sheet: SHEET });
    Object.assign(this.look, { lampsAt: { value: null }, wet: { value: 1 }, beacon: { value: new Vector3() } });
    this.glass = new Glass(this.look, SEA);
    this.lit = 0;
  }

  parts(got) {
    const { plan } = got;
    this.look.lampsAt.value = this.pools(plan.lamps);
    const seen = (make) => () => {
      const mesh = make();
      mesh.layers.enable(LAYER);
      return mesh;
    };
    const [land, road, things, wires, plants, sky] = super.parts(got);
    return [seen(land), road, seen(things), wires, plants, seen(sky), () => this.makeSea(plan.depth), seen(() => this.makeHalos(plan.halos)), () => this.makeRay(plan.light), () => this.makeGulls()];
  }

  // 가로등이 비추는 자리를 한 장에 그려 둔다
  pools(rows) {
    const { x: left, z: back, wide, long, columns, rows: lines } = POOLS;
    const pixels = new Uint8Array(columns * lines * 4);
    this.bright = new Float32Array(columns * lines);
    for (let j = 0; j < lines; j += 1) {
      const z = back + ((j + 0.5) / lines) * long;
      for (let i = 0; i < columns; i += 1) {
        const x = left + ((i + 0.5) / columns) * wide;
        let [sum, high, total] = [0, 0, 0];
        for (const [a, b, y, strength] of rows) {
          const far = (x - a) ** 2 + (z - b) ** 2;
          const weight = 1 / (far + 1) ** 2;
          sum += strength / (1 + far / 11) ** 2;
          high += y * weight;
          total += weight;
        }
        const at = j * columns + i;
        this.bright[at] = Math.min(1, sum);
        pixels.set([Math.min(1, sum) * 255, clamp((high / total + 5) / 30, 0, 1) * 255, 0, 255], at * 4);
      }
    }
    const texture = new DataTexture(pixels, columns, lines);
    Object.assign(texture, { minFilter: LinearFilter, magFilter: LinearFilter, needsUpdate: true });
    return texture;
  }

  // 물가에서는 4m마다 깊이를 적은 그물, 그 바깥은 수평선까지 넓게 편다
  makeSea(depth) {
    const inner = (from, to) => Array.from({ length: (to - from) / 4 + 1 }, (_, i) => from + i * 4);
    const [middle, along] = [inner(-120, 12), inner(-164, 192)];
    const [xs, zs] = [[-2600, -900, -360, -190, ...middle], [-2600, -900, -400, -230, ...along, 260, 430, 900, 2600]];
    const position = [], deep = [], index = [];
    xs.forEach((x, i) => {
      zs.forEach((z, j) => {
        position.push(x, SEA, z);
        const [a, b] = [i - 4, j - 4];
        deep.push(a >= 0 && b >= 0 && b < along.length ? depth[a * along.length + b] / 10 : 6);
        if (!i || !j) return;
        const at = i * zs.length + j;
        index.push(at - zs.length - 1, at - zs.length, at, at - zs.length - 1, at, at - 1);
      });
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute("depth", new BufferAttribute(new Float32Array(deep), 1));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, this.shader(SEA_VERTEX, WATER, { side: DoubleSide }));
    mesh.renderOrder = 3;
    return mesh;
  }

  makeHalos(rows) {
    const geometry = new InstancedBufferGeometry();
    const sheet = new PlaneGeometry(1, 1);
    geometry.setAttribute("position", sheet.attributes.position);
    geometry.setIndex(sheet.index);
    geometry.setAttribute("spot", new InstancedBufferAttribute(Float32Array.from(rows.flatMap((row) => row.slice(0, 3))), 3));
    geometry.setAttribute("trait", new InstancedBufferAttribute(Float32Array.from(rows.flatMap((row) => row.slice(3))), 2));
    geometry.instanceCount = rows.length;
    const mesh = new Mesh(geometry, this.shader(HALO_VERTEX, HALO, ADDED));
    mesh.renderOrder = 11;
    return mesh;
  }

  // 서로 반대쪽을 비추는 두 줄기. z에 줄기마다의 각도를 적어 둔다
  makeRay(from) {
    this.look.beacon.value.fromArray(from);
    const position = [0, Math.PI].flatMap((turn) => [-0.5, 0, turn, 0.5, 0, turn, -0.5, 1, turn, 0.5, 1, turn]);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
    const mesh = new Mesh(geometry, this.shader(RAY_VERTEX, RAY, ADDED));
    mesh.renderOrder = 12;
    return mesh;
  }

  makeGulls() {
    const wing = [[0, 0.16], [0, -0.2], [0.42, 0.14], [0.45, -0.08], [1, -0.06], [0, 0.34], [0, -0.42]];
    const points = [...wing, ...wing.map(([x, z]) => [-x, z])].flatMap(([x, z]) => [x, 0, z]);
    const faces = [0, 1, 2, 2, 1, 3, 2, 3, 4];
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    geometry.setIndex([...faces, ...faces.map((i) => i + 7)]);
    const count = 15;
    const some = (i, k) => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
    const fly = Array.from({ length: count }, (_, i) => [Math.abs(some(i, 1)), Math.abs(some(i, 2)), Math.abs(some(i, 3)), (0.16 + Math.abs(some(i, 4)) * 0.12) * (i % 3 ? 1 : -1)]).flat();
    geometry.setAttribute("fly", new InstancedBufferAttribute(new Float32Array(fly), 4));
    geometry.instanceCount = count;
    return new Mesh(geometry, this.shader(GULL_VERTEX, GULL, { side: DoubleSide }));
  }

  wall() {
    return WALL - 0.15;
  }

  // 가로등 아래를 지나는 정도
  glow() {
    return this.lit;
  }

  // 언덕 위에서는 물이 멀어 비친 모습이 보이지 않으므로 그리지 않는다
  reflect(view) {
    const { wet } = this.look;
    wet.value = smooth(view.position.y, 9, 6.5);
    if (this.level > 0 && wet.value > 0) this.glass.draw(this.stage.renderer, this.root, view);
  }

  step(dt, state) {
    const alive = super.step(dt, state);
    if (this.bright) {
      const { x, z, wide, long, columns, rows } = POOLS;
      const [i, j] = [Math.floor(((state.x - x) / wide) * columns), Math.floor(((state.z - z) / long) * rows)];
      this.lit = mix(this.lit, this.bright[clamp(j, 0, rows - 1) * columns + clamp(i, 0, columns - 1)], ease(10, dt));
    }
    return alive || !state.calm;
  }
}
