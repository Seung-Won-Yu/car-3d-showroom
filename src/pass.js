// 산길: 운해 위로 난 가을 아침 길. 땅과 나무 자리와 그림자는 tools/places로 미리 만들어 둔 것을 읽는다.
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
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  Vector3,
} from "three";
import { Course, PAINT } from "./course.js";
import { clamp, mix, paced, smooth, wrap } from "./motion.js";
import { routeOf } from "./route.js";

const SUN = new Vector3(-0.77, Math.tan((26 * Math.PI) / 180), 0.64).normalize(); // 그림자를 구운 해의 방향(tools/places/pass.py)과 같다
const ACROSS = 9.6; // 그림자 그림이 덮는 너비의 절반(m)
const RAIL = 0.78; // 길 끝에서 가드레일까지(m)
const BANK = 1.05; // 산 쪽 비탈이 시작되는 자리
const REVEAL = 1.7; // 안개가 걷히는 시간(초)

// 화면에 보이는 값으로 적은 색
const PLACE = { light: "pass", top: "#a9c1cc", haze: "#e6e4dc", floor: "#b9beba", night: "#141b24", lamp: 0xffffff };

const vec = (...values) => `vec3(${values.map((v) => v.toFixed(4)).join(", ")})`;

// ---- 모든 풍경이 같이 쓰는 셰이더 조각

// 멀수록, 낮을수록 안개에 묻힌다. 출발할 때는 차 둘레부터 걷힌다. 색은 빛의 세기로 계산하고 finish에서 화면 값으로 바꾼다.
const AIR = `
  uniform float level, dark, time; uniform vec4 car; uniform vec3 ride; uniform sampler2D grain;
  const vec3 SUN = ${vec(...SUN.toArray())};
  float facing(vec3 ray) { return dot(normalize(ray.xz), normalize(SUN.xz)); }
  vec3 mist(vec3 ray) {
    float s = facing(ray);
    vec3 day = mix(vec3(0.50, 0.605, 0.68), vec3(0.83, 0.71, 0.55), smoothstep(-0.7, 1.0, s));
    return mix(day, vec3(0.0075, 0.011, 0.017), dark);
  }
  float opened(vec3 world) {
    float edge = level * level * 330.0;
    return level >= 1.0 ? 1.0 : smoothstep(edge, edge * 0.45 - 1.0, length(world.xz));
  }
  // 전조등이 닿는 정도
  float beam(vec3 world) {
    vec2 away = world.xz - car.xy;
    float front = dot(away, car.zw);
    float side = dot(away, vec2(car.w, -car.z)) / (1.7 + max(front, 0.0) * 0.36);
    float up = (world.y - ride.x - 0.62 - front * ride.y) / (0.5 + max(front, 0.0) * 0.11);
    return smoothstep(1.6, 5.0, front) * exp(-side * side * 1.5) * exp(-up * up * (up > 0.0 ? 1.0 : 0.25)) / (1.0 + front * front / 420.0);
  }
  vec4 finish(vec3 light, vec3 world) {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    float deep = -13.0 - world.y + (texture2D(grain, world.xz * 0.006 + time * 0.0006).b - 0.5) * 26.0;
    float thick = max(1.0 - exp(-pow(far / 250.0, 1.4)), smoothstep(0.0, 17.0, deep));
    vec3 color = mix(light, mist(ray), thick);
    return vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * opened(world);
  }`;

// 땅에 붙은 것들(그림자, 타이어 자국, 불빛)이 길에 파묻히지 않게 땅의 깊이만 조금 뒤로 민다.
const SINK = `
  vec4 sink(vec4 eye) {
    vec4 at = projectionMatrix * eye;
    vec4 back = projectionMatrix * vec4(eye.xyz * (1.0 + 0.32 / length(eye.xyz)), 1.0);
    at.z = back.z / back.w * at.w;
    return at;
  }`;

// 해가 차에 가려 생기는 그림자. 차를 네 높이의 둥근 네모로 보고 겹친다.
const CAST = `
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

const SKYLIGHT = `
  const vec3 WARM = vec3(3.1, 2.55, 1.86);
  vec3 ambient(vec3 n) { return mix(vec3(0.30, 0.29, 0.25), vec3(0.62, 0.74, 0.86), n.y * 0.5 + 0.5) * mix(1.0, 0.012, dark); }
  vec3 sunny() { return WARM * (1.0 - dark); }
  const vec3 HEAD = vec3(2.5, 2.25, 1.9);`;

// ---- 땅
const LAND_VERTEX = `
  attribute vec3 _land; varying vec3 world, turned, land;
  ${SINK}
  void main() { world = (modelMatrix * vec4(position, 1.0)).xyz; turned = normal; land = _land; gl_Position = sink(viewMatrix * vec4(world, 1.0)); }`;
const LAND_FRAGMENT = `
  varying vec3 world, turned, land;
  ${AIR} ${SKYLIGHT} ${CAST}
  void main() {
    vec3 n = normalize(turned);
    vec4 wide = texture2D(grain, world.xz * 0.021), fine = texture2D(grain, world.xz * 0.23), grit = texture2D(grain, world.xz * 0.9);
    float far = distance(world, cameraPosition);
    float close = smoothstep(60.0, 8.0, far);
    vec3 grass = mix(vec3(0.115, 0.092, 0.038), vec3(0.052, 0.062, 0.024), smoothstep(0.4, 0.62, wide.b));
    grass = mix(grass, vec3(0.17, 0.083, 0.028), smoothstep(0.5, 0.72, wide.g * 0.6 + fine.g * 0.4) * 0.8);
    grass *= 0.5 + fine.g * 0.45 + grit.r * 0.6;
    // 가파른 곳은 흙과 바위가 드러난다
    vec3 side = n * n * n * n;
    side /= side.x + side.y + side.z;
    vec4 crag = texture2D(grain, world.xy * 0.15) * side.z + texture2D(grain, world.zy * 0.15) * side.x + texture2D(grain, world.xz * 0.15) * side.y;
    vec4 chip = texture2D(grain, world.xy * 0.61) * side.z + texture2D(grain, world.zy * 0.61) * side.x + grit * side.y;
    // 바위는 비스듬히 쌓인 층을 따라 패고 갈라진다
    float ledge = world.y * 0.17 + dot(world.xz, vec2(0.021, -0.013)) + (wide.g - 0.5) * 0.16;
    vec4 bed = texture2D(grain, vec2((world.x - world.z) * 0.03, ledge));
    float cleft = smoothstep(0.26, 0.56, bed.g * 0.62 + chip.g * 0.38);
    vec3 rock = mix(vec3(0.082, 0.07, 0.056), vec3(0.235, 0.21, 0.175), bed.r * 0.3 + crag.g * 0.3 + chip.r * 0.4) * (0.42 + 0.58 * cleft);
    float bare = smoothstep(0.2, 0.36, 1.0 - n.y + (wide.r - 0.5) * 0.22 + (crag.g - 0.5) * 0.2);
    vec3 color = mix(grass, rock, bare);
    color = mix(color, vec3(0.145, 0.122, 0.092) * (0.5 + grit.r), smoothstep(0.7, 1.0, land.z + (fine.g - 0.5) * 0.7) * 0.9);
    float leaf = smoothstep(0.86, 0.9, texture2D(grain, world.xz * 0.31 + 0.3).r + 0.02 + wide.g * 0.1) * close * (1.0 - bare * 0.6);
    color = mix(color, mix(vec3(0.34, 0.13, 0.03), vec3(0.42, 0.26, 0.05), fine.b), leaf * 0.8);
    n = normalize(n + vec3(grit.r - 0.5, 0.0, grit.g - 0.5) * (0.35 + bare * 0.7) * close + vec3(chip.r - 0.5, chip.g - 0.5, crag.g - 0.5) * bare * 0.9);
    float sun = max(0.0, dot(n, SUN)) * land.x * unshaded(world);
    vec3 light = ambient(n) * land.y + sunny() * sun + HEAD * beam(world) * dark * max(0.25, 1.0 - n.y * 0.5);
    gl_FragColor = finish(color * light, world);
  }`;

// ---- 길
const ROAD_VERTEX = `
  attribute vec3 road; varying vec3 at, world;
  ${SINK}
  void main() { at = road; world = position; gl_Position = sink(viewMatrix * vec4(world, 1.0)); }`;
const ROAD_FRAGMENT = (half) => `
  varying vec3 world; uniform sampler2D shadow;
  ${AIR} ${SKYLIGHT} ${CAST} ${PAINT}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.05), mid = texture2D(grain, vec2(at.x * 0.16, at.y * 0.021));
    float close = smoothstep(26.0, 3.0, far);
    // 바퀴가 지나간 자리는 닳아서 밝고 매끈하다. 굽은 길에서는 안쪽으로 붙는다
    float rut = (abs(abs(at.x - at.z * 9.0) - 1.78) - 0.74) / 0.34;
    float worn = exp(-rut * rut);
    vec3 tar = vec3(0.062, 0.064, 0.068) * (0.78 + wide.g * 0.42 + (mid.b - 0.5) * 0.5) * (1.0 + worn * 0.24);
    tar *= mix(1.0, 0.45 + fine.r * 1.1, close * 0.85);
    // 덧댄 자국과 갈라진 금
    float patch_ = smoothstep(0.63, 0.65, texture2D(grain, vec2(floor(at.y / 7.0) * 0.137, floor(at.x / 1.8 + 8.0) * 0.271)).r);
    tar *= 1.0 - patch_ * 0.24;
    float crack = 1.0 - smoothstep(0.004, 0.02, abs(texture2D(grain, world.xz * 0.037).a - 0.5));
    tar *= 1.0 - crack * 0.42 * close * smoothstep(0.45, 0.6, wide.b);

    float chipped = smoothstep(0.2, 0.42, fine.g * 0.5 + wide.r * 0.5 + 0.12);
    float edge = stripe(abs(at.x) - ${(half - 0.28).toFixed(2)}, 0.075) * chipped;
    float middle = max(stripe(at.x - 0.13, 0.055), stripe(at.x + 0.13, 0.055)) * chipped;
    float inside = 1.0 - smoothstep(${(half - 0.02).toFixed(2)}, ${half.toFixed(2)}, abs(at.x));
    float mark = max(edge, max(board(far), gate()) * inside);
    vec3 color = mix(mix(tar, vec3(0.62, 0.36, 0.035), middle * 0.9), vec3(0.66, 0.66, 0.63), mark * 0.94);

    // 갓길에는 흙과 낙엽이 쌓인다
    float dust = smoothstep(${(half - 0.12).toFixed(2)}, ${(half + 0.5).toFixed(2)}, abs(at.x) + (wide.r - 0.5) * 0.9 + (fine.g - 0.5) * 0.4);
    color = mix(color, vec3(0.145, 0.122, 0.092) * (0.5 + fine.r), dust * 0.92);
    float leaf = smoothstep(0.86, 0.9, texture2D(grain, world.xz * 0.31 + 0.3).r + smoothstep(1.4, 4.2, abs(at.x) + (wide.b - 0.5) * 3.0) * 0.13 - worn * 0.05) * smoothstep(34.0, 9.0, far);
    color = mix(color, mix(vec3(0.34, 0.13, 0.03), vec3(0.42, 0.26, 0.05), fine.b), leaf * 0.8);

    float sun = texture2D(shadow, vec2(at.y / lap, 0.5 - at.x / ${(ACROSS * 2).toFixed(1)})).r * unshaded(world);
    float lamp = beam(world) * dark;
    vec3 light = ambient(vec3(0.0, 1.0, 0.0)) * (0.8 + 0.2 * sun) + sunny() * sun * SUN.y + HEAD * lamp;
    color *= light;
    // 비스듬히 볼수록 하늘이 비친다
    vec3 look = ray / far;
    float graze = pow(1.0 - min(1.0, abs(look.y)), 6.0) * (1.0 - dust);
    float glint = pow(max(0.0, dot(reflect(look, normalize(vec3(fine.r - 0.5, 9.0, fine.g - 0.5))), SUN)), 26.0);
    color += mist(ray) * graze * (0.1 + worn * 0.07) + sunny() * glint * sun * 0.07;
    gl_FragColor = finish(color, world);
  }`;

// ---- 가드레일, 기둥, 갈매기 표지. paint.x: 0 쇠, 1 반사판, 2 표지. paint.yz는 표지 안의 자리
const STEEL_VERTEX = `
  attribute vec3 paint, spot; varying vec3 world, turned, kind; varying vec2 place;
  void main() { world = position; turned = normal; kind = paint; place = spot.xy; gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0); }`;
const STEEL_FRAGMENT = `
  varying vec3 world, turned, kind; varying vec2 place; uniform sampler2D shadow; uniform float lap;
  ${AIR} ${SKYLIGHT}
  void main() {
    vec3 ray = normalize(world - cameraPosition);
    vec3 n = normalize(turned);
    if (dot(n, ray) > 0.0) n = -n;
    float sun = texture2D(shadow, vec2(place.y / lap, 0.5 - place.x / ${(ACROSS * 2).toFixed(1)})).r;
    float lamp = beam(world) * dark;
    float dirt = texture2D(grain, vec2(place.y * 0.06, world.y * 0.4)).g;
    vec3 bounce = reflect(ray, n);
    vec3 sky = mix(vec3(0.13, 0.12, 0.095), mix(mist(ray), vec3(0.45, 0.6, 0.74) * (1.0 - dark), 0.4), smoothstep(-0.25, 0.35, bounce.y));
    vec3 color = sky * (0.34 + dirt * 0.22) * mix(1.0, 0.25, dark) + vec3(0.34) * (sunny() * max(0.0, dot(n, SUN)) * sun * 0.5 + HEAD * lamp * 0.8);
    color += sunny() * pow(max(0.0, dot(bounce, SUN)), 40.0) * sun * 0.35;
    if (kind.x > 1.5) {
      if (distance(world, cameraPosition) < 4.5) discard; // 카메라 바로 앞을 가리지 않는다
      // 노란 바탕에 검은 갈매기
      float v = abs(kind.y - 0.5) * 0.9 + kind.z * 0.62;
      float bird = step(0.34, fract(v * 1.62 + 0.1)) ;
      vec3 board = mix(vec3(0.72, 0.42, 0.02), vec3(0.012), bird);
      color = dot(turned, ray) > 0.0 ? vec3(0.12) * ambient(n) : board * (ambient(n) + sunny() * max(0.0, dot(n, SUN)) * sun + HEAD * lamp * 3.4);
    } else if (kind.x > 0.5) {
      color = vec3(0.75, 0.3, 0.02) * (ambient(n) + sunny() * sun * 0.4) + vec3(3.2, 1.35, 0.12) * min(1.0, lamp * 9.0);
    }
    gl_FragColor = finish(color, world);
  }`;

// ---- 나무와 풀: 늘 카메라를 보는 그림 한 장
// 그림에서 차지하는 자리 [왼쪽, 아래, 너비, 높이](0~1)와 키에 견준 너비
const TILES = [[0, 0, 384, 1024], [384, 0, 384, 1024], [768, 0, 384, 1024], [1152, 0, 512, 1024], [1664, 512, 384, 512], [1664, 0, 384, 512]];
const GRASS = 4; // 이 번호부터는 풀이다
const PLANT_VERTEX = `
  attribute vec4 place; attribute vec3 trait; varying vec3 world, turned, side; varying vec2 leaf; varying vec4 look;
  uniform float time, still; uniform vec4 car; uniform vec3 ride; uniform vec4 tiles[${TILES.length}];
  void main() {
    vec4 tile = tiles[int(trait.x + 0.5)];
    float grass = step(${GRASS - 0.5}, trait.x);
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
const PLANT_FRAGMENT = `
  varying vec3 world, turned, side; varying vec2 leaf; varying vec4 look; uniform sampler2D leaves;
  ${AIR} ${SKYLIGHT}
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

// ---- 하늘: 겹겹이 선 먼 산과 구름바다
const SKY_VERTEX = "varying vec3 ray; void main() { ray = position; vec4 at = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = at.xyww; gl_Position.z *= 0.999999; }";
const SKY_FRAGMENT = `
  varying vec3 ray;
  ${AIR}
  void main() {
    vec3 way = normalize(ray);
    float up = way.y / length(way.xz);
    float turn = atan(way.x, way.z) * 0.15915494;
    float s = facing(way);
    vec3 haze = mist(way);
    vec3 zenith = mix(vec3(0.16, 0.30, 0.46), vec3(0.0022, 0.0036, 0.0075), dark);
    vec3 color = mix(haze, zenith, 1.0 - exp(-max(0.0, up) * 1.55));
    // 해와 그 둘레
    float sun = max(0.0, dot(way, SUN));
    color += vec3(1.0, 0.78, 0.5) * (pow(sun, 9.0) * 0.2 + pow(sun, 90.0) * 0.6 + smoothstep(0.9993, 0.9997, sun) * 6.0) * (1.0 - dark);
    // 높은 구름
    vec2 high = way.xz / max(0.06, way.y + 0.1);
    float veil = texture2D(grain, high * vec2(0.035, 0.11) + time * 0.00025).b * 0.65 + texture2D(grain, high * 0.16 + 0.4).g * 0.35;
    color = mix(color, haze * 1.12 + 0.05 * (1.0 - dark), smoothstep(0.5, 0.78, veil) * smoothstep(0.02, 0.3, up) * 0.62);
    // 별
    vec2 cell = vec2(turn * 620.0, up * 90.0);
    vec2 dotted = fract(cell) - 0.5;
    float star = fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453);
    color += vec3(0.75, 0.82, 0.95) * smoothstep(0.965, 1.0, star) * smoothstep(0.17, 0.03, length(dotted * vec2(1.0, 0.8))) * smoothstep(0.08, 0.4, up) * dark * (1.0 - smoothstep(0.45, 0.7, veil));
    // 먼 산: 뒤쪽일수록 높고 흐리다
    float lift = (cameraPosition.y + 6.0) * 0.00035;
    float soft = fwidth(up);
    for (int k = 0; k < 5; k++) {
      float f = float(k);
      float along = turn * (2.0 + f) + f * 0.37;
      float peak = textureLod(grain, vec2(along, 0.13 + f * 0.17), 0.0).b * 0.7 + textureLod(grain, vec2(along * 4.0, 0.61 + f * 0.11), 0.0).b * 0.22;
      float trees = textureLod(grain, vec2(along * 15.0, 0.37 + f * 0.07), 1.0).r * 0.016;
      float crest = (peak - 0.335) * (0.34 - f * 0.045) + 0.052 - f * 0.021 - lift * (1.0 + f * 1.6);
      float ridge = crest + trees * (0.35 + f * 0.2) - 0.008;
      float body = smoothstep(ridge + soft, ridge - soft, up);
      vec3 rock = mix(vec3(0.17, 0.27, 0.34), vec3(0.42, 0.40, 0.37), smoothstep(0.0, 1.0, s)) * (1.0 - dark) + vec3(0.0012, 0.0019, 0.0031) * dark;
      float fade = 0.8 - f * 0.135; // 앞산일수록 짙다
      float sunk = smoothstep(crest - 0.004, crest - 0.10 - f * 0.012, up); // 발치는 안개에 잠긴다
      color = mix(color, mix(mix(rock, haze, fade), haze, sunk), body);
    }
    // 구름바다
    if (up < 0.012) {
      float drop = cameraPosition.y + 24.0;
      vec2 sea = cameraPosition.xz + way.xz / max(0.004, -way.y) * drop;
      float reach = smoothstep(0.004, -0.09, up);
      float puff = texture2D(grain, sea * 0.0021 + time * 0.0004).b * 0.65 + texture2D(grain, sea * 0.0083 - time * 0.0005).b * 0.35;
      vec3 cloud = mix(haze * 0.7, haze * 1.2 + 0.03 * (1.0 - dark), smoothstep(0.3, 0.68, puff));
      color = mix(color, mix(haze, cloud, reach), smoothstep(0.012, -0.012, up));
    }
    gl_FragColor = vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * smoothstep(0.3, 0.95, level);
    gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  }`;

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
    const ease = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y += 1) {
      const v = (y / size) * cells, j = Math.floor(v), q = ease(v - j);
      const [low, high] = [(j % cells) * cells, ((j + 1) % cells) * cells];
      for (let x = 0; x < size; x += 1) {
        const u = (x / size) * cells, i = Math.floor(u), p = ease(u - i);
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

export class Pass extends Course {
  constructor(stage) {
    super(routeOf("pass"));
    this.stage = stage;
    this.place = PLACE;
    this.hilly = true;
    this.opening = REVEAL;
    // ride: 차가 있는 높이, 길의 기울기, 풀을 눕히는 바람
    Object.assign(this.look, { time: { value: 0 }, still: { value: 1 }, ride: { value: new Vector3() }, size: { value: new Vector3(2, 1.3, 4.5) }, grain: { value: null }, shadow: { value: null }, leaves: { value: null } });
    this.scenery = new Group();
    this.root.add(this.scenery);
    this.makeCones({ bends: false });
    this.makeMarks();
  }

  load() {
    this.loading ??= this.build().catch((error) => {
      this.loading = null; // 다음에 누르면 다시 받는다
      throw error;
    });
    return this.loading;
  }

  async build() {
    const { stage, look } = this;
    const base = `${import.meta.env.BASE_URL}places/pass/`;
    const json = fetch(`${base}pass.json`).then((answer) => {
      if (!answer.ok) throw new Error(`pass.json ${answer.status}`);
      return answer.json();
    });
    const [land, leaves, shadow, plan, grain] = await Promise.all([stage.gltf.loadAsync(`${base}land.glb`), stage.image(`${base}trees.webp`), stage.image(`${base}light.webp`), json, speckle()]);
    shadow.wrapS = RepeatWrapping;
    leaves.anisotropy = 4;
    Object.assign(look.grain, { value: grain });
    Object.assign(look.shadow, { value: shadow });
    Object.assign(look.leaves, { value: leaves });
    this.readShade(shadow.image);
    this.rails = plan.rails;

    this.scenery.clear();
    const rest = paced();
    for (const make of [() => this.makeLand(land.scene), () => this.makeRoad(), () => this.makeSteel(), () => this.makePlants(plan.plants), () => this.makeSky()]) {
      await rest();
      const mesh = make();
      mesh.frustumCulled = false;
      this.scenery.add(mesh);
    }
    for (const texture of [grain, shadow, leaves]) {
      await rest();
      stage.renderer.initTexture(texture);
    }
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

  makeLand(scene) {
    let land;
    scene.updateMatrixWorld(true);
    scene.traverse((node) => (node.isMesh ? (land = node) : null));
    const mesh = new Mesh(land.geometry, this.shader(LAND_VERTEX, LAND_FRAGMENT));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(land.matrixWorld); // 자리를 정수로 줄여 적은 만큼 다시 키운다
    mesh.renderOrder = 2;
    return mesh;
  }

  makeRoad() {
    const { line, length, half } = this.route;
    const sides = [half + 0.95, half - 1.2, -half + 1.2, -half - 0.95];
    const points = [...line, { ...line[0], along: length }];
    const position = new Float32Array(points.length * sides.length * 3);
    const road = new Float32Array(position.length);
    const index = [];
    points.forEach(({ x, y, z, heading, along, bend }, i) => {
      sides.forEach((side, k) => {
        const at = (i * sides.length + k) * 3;
        position.set([x + Math.cos(heading) * side, y, z - Math.sin(heading) * side], at);
        road.set([side, along, bend], at);
        if (!i || !k) return;
        const [a, b, c, d] = [at / 3 - sides.length - 1, at / 3 - sides.length, at / 3 - 1, at / 3];
        index.push(a, b, c, c, b, d);
      });
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("road", new BufferAttribute(road, 3));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, this.shader(ROAD_VERTEX, ROAD_FRAGMENT(half), { side: DoubleSide }));
    mesh.renderOrder = 1;
    return mesh;
  }

  // 가드레일은 물결 모양 단면을 길을 따라 늘이고, 기둥과 반사판과 표지는 네모로 세운다.
  makeSteel() {
    const { line, half } = this.route;
    const count = line.length;
    const position = [], normal = [], paint = [], spot = [], index = [];
    const at = (i, across, up) => {
      const { x, y, z, heading } = line[i % count];
      return [x + Math.cos(heading) * across, y + up, z - Math.sin(heading) * across];
    };
    const point = (place, n, kind, i, across) => {
      position.push(...place);
      normal.push(...n);
      paint.push(...kind);
      spot.push(across, line[i % count].along + (i >= count ? this.route.length : 0), 0);
      return position.length / 3 - 1;
    };
    // [길 쪽으로 나온 정도, 높이]. 꺾인 자리는 두 번 적어 결을 살린다
    const wave = [[0.0, 0.79], [0.055, 0.755], [0.06, 0.7], [0.0, 0.655], [0.0, 0.615], [0.06, 0.57], [0.055, 0.515], [0.0, 0.48]];
    const quad = (i, across, up, wide, high, deep, kind, facing) => {
      // 길을 마주 보거나(0) 다가오는 차를 마주 보는(1) 네모
      const { heading } = line[i % count];
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const side = Math.sign(across);
      const middle = at(i, across, up);
      const x = facing ? [cos, -sin] : [sin, cos];
      const n = facing ? [-sin, 0, -cos] : [-side * cos, 0, side * sin];
      const corners = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([u, v]) => point([middle[0] + (x[0] * u * wide) / 2 + n[0] * deep, middle[1] + v * high, middle[2] + (x[1] * u * wide) / 2 + n[2] * deep], n, [kind, v, u * 0.5 + 0.5], i, across));
      index.push(corners[0], corners[1], corners[2], corners[2], corners[1], corners[3]);
    };
    for (const [name, side] of [["left", 1], ["right", -1]]) {
      for (const [from, to] of this.rails[name]) {
        const steps = Math.ceil((to - from) / 2);
        for (let k = 0; k <= steps; k += 1) {
          const i = Math.min(from + k * 2, to);
          const { heading } = line[i % count];
          wave.forEach(([out, up], j) => {
            const [a, b] = [wave[Math.max(0, j - 1)], wave[Math.min(wave.length - 1, j + 1)]];
            const [dx, dy] = [a[1] - b[1], b[0] - a[0]];
            const long = Math.hypot(dx, dy);
            const across = (half + RAIL - out) * side;
            const id = point(at(i, across, up), [(-side * Math.cos(heading) * dx) / long, -dy / long, (side * Math.sin(heading) * dx) / long], [0, 0, 0], i, across);
            if (k && j) index.push(id - wave.length - 1, id - wave.length, id - 1, id - 1, id - wave.length, id);
          });
        }
        for (let k = 0; k < steps; k += 2) {
          const i = from + k * 2;
          for (const facing of [0, 1]) quad(i, (half + RAIL + 0.09) * side, -0.5, 0.11, 1.24, facing ? 0.055 : 0.0, 0, facing);
          if (k % 6 === 0) quad(i, (half + RAIL - 0.02) * side, 0.8, 0.09, 0.13, 0, 1, 1);
        }
      }
    }
    // 급하게 굽은 곳 바깥쪽에 세우는 표지. 갈매기는 도는 쪽을 가리킨다
    let since = 99;
    line.forEach(({ bend }, i) => {
      since += 1;
      if (Math.abs(bend) < 0.034 || since < 11) return;
      since = 0;
      const side = -Math.sign(bend);
      const start = position.length / 3;
      quad(i, (half + RAIL + 0.95) * side, 0.95, 0.62, 0.78, 0, 2, 1);
      if (side > 0) for (let k = start; k < start + 4; k += 1) paint[k * 3 + 2] = 1 - paint[k * 3 + 2];
      quad(i, (half + RAIL + 0.95) * side, -1.2, 0.06, 2.4, -0.03, 0, 1);
    });
    const geometry = new BufferGeometry();
    for (const [name, values] of Object.entries({ position, normal, paint, spot })) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 3));
    geometry.setIndex(index);
    return new Mesh(geometry, this.shader(STEEL_VERTEX, STEEL_FRAGMENT, { side: DoubleSide }));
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
    const geometry = new InstancedBufferGeometry();
    const sheet = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
    geometry.setAttribute("position", sheet.attributes.position);
    geometry.setIndex(sheet.index);
    geometry.setAttribute("place", new InstancedBufferAttribute(place, 4));
    geometry.setAttribute("trait", new InstancedBufferAttribute(trait, 3));
    geometry.instanceCount = count;
    const tiles = { value: TILES.flatMap(([x, y, w, h]) => [x / 2048, y / 1024, w / 2048, h / 1024]) };
    // 잎 가장자리를 매끈하게 하되 캔버스의 투명도는 건드리지 않는다
    const material = this.shader(PLANT_VERTEX, PLANT_FRAGMENT, {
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
    const mesh = new Mesh(box, this.shader(SKY_VERTEX, SKY_FRAGMENT, { side: DoubleSide, depthWrite: false }));
    mesh.renderOrder = 9; // 다른 것이 가리지 않은 곳만 칠한다
    return mesh;
  }

  // ---- 달리는 동안

  wear({ size }) {
    this.look.size.value.set(...size);
  }

  glow() {
    return 0;
  }

  // 가드레일과 산비탈은 넘어갈 수 없다. 닿았으면 밀어낼 방향과 깊이
  bump({ heading }, size, on) {
    const { half } = this.route;
    const turn = wrap(heading - on.heading);
    const reach = (size[0] / 2) * Math.abs(Math.cos(turn)) + (size[2] / 2) * Math.abs(Math.sin(turn));
    const side = Math.sign(on.across) || 1;
    const railed = this.rails[side > 0 ? "left" : "right"].some(([a, b]) => (on.index >= a && on.index < b) || (on.index + this.route.line.length >= a && on.index + this.route.line.length < b));
    const depth = Math.abs(on.across) + reach - half - (railed ? RAIL - 0.08 : BANK);
    if (depth <= 0) return null;
    return { x: -side * Math.cos(on.heading), z: side * Math.sin(on.heading), depth, along: on.heading };
  }

  step(dt, state) {
    const { look } = this;
    const alive = super.step(dt, state);
    look.time.value += dt;
    look.still.value = state.calm ? 0 : 1;
    look.ride.value.set(state.on.y, state.on.slope * Math.cos(state.on.heading - state.heading), smooth(Math.abs(state.ahead), 4, 30));
    return alive;
  }
}
