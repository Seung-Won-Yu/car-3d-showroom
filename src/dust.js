// 황무지: 해가 기울 무렵 붉은 흙 위로 곧게 난 낡은 포장길. 팰컨이 달린다.
import { BoxGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector3 } from "three";
import { PAINT } from "./course.js";
import { ACROSS, airOf, CAST, Land, thingOf } from "./land.js";
import { smooth } from "./motion.js";
import { Plume } from "./plume.js";
import { routeOf } from "./route.js";

const SUN = new Vector3(0.88, Math.tan((21 * Math.PI) / 180), 0.47).normalize(); // 그림자를 구운 해의 방향(tools/places/dust.py)과 같다
const BANK = 9.9; // 길가의 흙둑

// 화면에 보이는 값으로 적은 색
const PLACE = { light: "dust", top: "#8fb0c0", haze: "#ecd0ab", floor: "#a86a45", night: "#17131a", lamp: 0xffffff };

const { half } = routeOf("dust");

const AIR = airOf({
  sun: SUN,
  reach: 1000,
  mist: `vec3 mist(vec3 ray) {
    float s = facing(ray);
    vec3 day = mix(vec3(0.52, 0.49, 0.46), vec3(1.02, 0.63, 0.33), smoothstep(-0.6, 1.0, s));
    return mix(day, vec3(0.0105, 0.0085, 0.0115), dark);
  }
  // 붉은 흙. 가까이에서는 자갈과 바람이 낸 물결이 보인다
  vec3 earth(vec2 at, float far) {
    vec4 wide = texture2D(grain, at * 0.0063), mid = texture2D(grain, at * 0.047);
    vec3 color = mix(vec3(0.37, 0.142, 0.066), vec3(0.50, 0.235, 0.118), smoothstep(0.35, 0.7, wide.b * 0.6 + mid.g * 0.4));
    color = mix(color, vec3(0.44, 0.31, 0.155), smoothstep(0.52, 0.74, wide.g * 0.55 + mid.b * 0.45) * 0.6);
    return color * (0.8 + mid.r * 0.4);
  }
  // 다져진 갓길. 길과 땅이 만나는 곳에서 색이 이어지도록 둘이 같이 쓴다
  vec3 verge(vec2 at) {
    vec4 near = texture2D(grain, at * 0.21), grit = texture2D(grain, at * 0.83);
    return mix(earth(at, 0.0), vec3(0.50, 0.245, 0.13), 0.65) * (0.66 + near.g * 0.34 + grit.r * 0.34);
  }`,
  veil: `float veil(vec3 world, float far) {
    float low = exp(-max(0.0, world.y + 2.0) * 0.045);
    return 1.0 - exp(-pow(far / 640.0, 1.35) * (0.55 + 0.75 * low));
  }`,
  light: `const vec3 WARM = vec3(3.5, 2.35, 1.38);
  vec3 ambient(vec3 n) { return mix(vec3(0.40, 0.24, 0.16), vec3(0.42, 0.52, 0.66), n.y * 0.5 + 0.5) * mix(1.0, 0.014, dark); }
  vec3 sunny() { return WARM * (1.0 - dark); }
  const vec3 HEAD = vec3(2.6, 2.2, 1.6);`,
});

// ---- 땅
const LAND = `
  varying vec3 world, turned, land;
  ${AIR} ${CAST}
  void main() {
    vec3 n = normalize(turned);
    float far = distance(world, cameraPosition);
    float close = smoothstep(46.0, 6.0, far);
    vec4 fine = texture2D(grain, world.xz * 0.27), grit = texture2D(grain, world.xz * 1.1);
    vec3 color = earth(world.xz, far);
    // 바람이 낸 잔물결
    float wave = texture2D(grain, vec2(dot(world.xz, vec2(0.86, 0.5)) * 0.7, dot(world.xz, vec2(-0.5, 0.86)) * 0.16)).g;
    n = normalize(n + vec3(0.86, 0.0, 0.5) * (wave - 0.5) * 0.5 * close * (1.0 - land.z * 0.8) + vec3(fine.r - 0.5, 0.0, fine.g - 0.5) * 0.35 * close);
    color *= mix(1.0, 0.62 + fine.g * 0.35 + grit.r * 0.42, 0.35 + close * 0.65);
    // 잔돌
    float stone = smoothstep(0.80, 0.86, grit.r + (fine.b - 0.5) * 0.3) * close;
    color = mix(color, vec3(0.20, 0.10, 0.065) * (0.6 + fine.r), stone * 0.75);
    // 갓길은 다져져서 밝고 고르다
    color = mix(color, verge(world.xz), land.z);
    float sun = land.x * unshaded(world);
    float lamp = beam(world) * dark;
    vec3 light = ambient(n) * land.y * (0.75 + 0.25 * sun) + sunny() * max(0.0, dot(n, SUN)) * sun + HEAD * lamp * 0.9;
    gl_FragColor = finish(color * light, world);
  }`;

// ---- 길: 햇볕에 바랜 포장 위로 붉은 흙이 밀려와 있다
const ROAD = `
  varying vec3 world; uniform sampler2D shadow;
  ${AIR} ${CAST} ${PAINT}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.043), mid = texture2D(grain, vec2(at.x * 0.13, at.y * 0.017)), near = texture2D(grain, world.xz * 0.21);
    float close = smoothstep(26.0, 3.0, far);
    float rut = (abs(abs(at.x - at.z * 9.0) - 1.85) - 0.76) / 0.36;
    float worn = exp(-rut * rut);
    vec3 tar = vec3(0.128, 0.113, 0.101) * (0.8 + wide.g * 0.36 + (mid.b - 0.5) * 0.44) * (1.0 - worn * 0.2);
    tar *= mix(1.0, 0.5 + fine.r * 1.0, close * 0.8);
    float patch_ = smoothstep(0.6, 0.62, texture2D(grain, vec2(floor(at.y / 9.0) * 0.171, floor(at.x / 1.9 + 8.0) * 0.231)).r);
    tar *= 1.0 - patch_ * 0.26;
    float crack = 1.0 - smoothstep(0.005, 0.024, abs(texture2D(grain, world.xz * 0.041).a - 0.5));
    crack = max(crack, (1.0 - smoothstep(0.004, 0.02, abs(near.a - 0.5))) * smoothstep(0.5, 0.62, wide.r));
    tar *= 1.0 - crack * 0.5 * close;

    float chipped = smoothstep(0.24, 0.5, fine.g * 0.5 + near.g * 0.55 + 0.08);
    float edge = stripe(abs(at.x) - ${(half - 0.42).toFixed(2)}, 0.07) * chipped;
    float middle = stripe(at.x, 0.065) * step(fract(at.y / 12.0), 0.42) * chipped;
    float inside = 1.0 - smoothstep(${(half - 0.1).toFixed(2)}, ${half.toFixed(2)}, abs(at.x));
    float mark = max(max(edge, middle), max(board(far), gate()) * inside);
    vec3 color = mix(tar, vec3(0.66, 0.62, 0.54), mark * 0.9);

    // 흙은 가장자리에서 혀처럼 밀려 들어오고, 바퀴가 지나는 자리에서는 쓸려 나간다
    float drift = abs(at.x) - ${(half - 0.1).toFixed(2)} + (mid.g - 0.5) * 3.4 + (near.b - 0.5) * 2.6 + (fine.g - 0.5) * 0.5 - worn * 0.5;
    float dust = smoothstep(-0.45, 0.35, drift);
    float film = (0.16 + 0.34 * smoothstep(0.4, 0.75, wide.b)) * (1.0 - worn * 0.6);
    color = mix(color, verge(world.xz), max(film, dust));

    float sun = texture2D(shadow, vec2(at.y / lap, 0.5 - at.x / ${(ACROSS * 2).toFixed(1)})).r * unshaded(world);
    float lamp = beam(world) * dark;
    vec3 n = normalize(vec3((fine.r - 0.5) * 0.3 * close, 1.0, (fine.g - 0.5) * 0.3 * close));
    color *= ambient(n) * (0.8 + 0.2 * sun) + sunny() * sun * max(0.0, dot(n, SUN)) + HEAD * lamp;
    vec3 look = ray / far;
    float graze = pow(1.0 - min(1.0, abs(look.y)), 7.0) * (1.0 - max(dust, film));
    color += mist(ray) * graze * 0.1 + sunny() * pow(max(0.0, dot(reflect(look, vec3(0.0, 1.0, 0.0)), SUN)), 18.0) * sun * (1.0 - dust) * 0.05;
    gl_FragColor = finish(color, world);
  }`;

// ---- 물건: 바위의 층, 골이 진 함석
const THING = thingOf(AIR, `
  void dress(float kind, vec2 skin, float far, inout vec3 color, inout vec3 n, inout vec3 glow, inout float shine) {
    vec4 fine = texture2D(grain, skin * 0.31), wide = texture2D(grain, skin * 0.043);
    float close = smoothstep(90.0, 8.0, far);
    if (abs(kind - 1.0) < 0.5) {
      // 바위: 높이마다 색이 다른 층과 세로로 흘러내린 얼룩
      float up = world.y + (wide.b - 0.5) * 4.0;
      float bed = texture2D(grain, vec2(up * 0.043, 0.31)).g, thin = texture2D(grain, vec2(up * 0.21, 0.77)).r;
      float wall = smoothstep(0.75, 0.35, abs(n.y));
      color *= 0.72 + bed * 0.62 + (thin - 0.5) * 0.24 * wall;
      color = mix(color, vec3(0.56, 0.33, 0.20), smoothstep(0.62, 0.72, bed) * wall * 0.65);
      float streak = texture2D(grain, vec2(skin.x * 0.19, skin.y * 0.018)).g;
      color *= 1.0 - smoothstep(0.55, 0.75, streak) * wall * 0.42;
      float cleft = 1.0 - smoothstep(0.01, 0.05, abs(texture2D(grain, vec2(skin.x * 0.085, skin.y * 0.021)).a - 0.5));
      color *= 1.0 - cleft * 0.5 * wall;
      color *= mix(1.0, 0.62 + fine.g * 0.45 + fine.r * 0.3, 0.3 + close * 0.7);
      n = normalize(n + vec3(wide.g - 0.5, (thin - 0.5) * 1.4 * wall, fine.g - 0.5) * 0.7);
      color = mix(color, earth(world.xz, far), smoothstep(0.72, 0.95, turned.y) * 0.7); // 위에 얹힌 흙
    } else if (abs(kind - 2.0) < 0.5) {
      float rib = sin(skin.x * 82.0);
      float seen = smoothstep(30.0, 6.0, far);
      color *= (0.75 + fine.g * 0.5) * (1.0 + rib * 0.14 * seen);
      color = mix(color, vec3(0.22, 0.085, 0.035) * (0.6 + fine.r * 0.8), smoothstep(0.45, 0.7, wide.g * 0.5 + fine.b * 0.5) * 0.75);
    } else if (abs(kind - 3.0) < 0.5) {
      shine = 0.35;
    } else {
      color *= 0.62 + fine.g * 0.5 + texture2D(grain, vec2(skin.x * 2.2, skin.y * 0.09)).r * 0.28;
    }
  }`);

// ---- 하늘: 지평선에 늘어선 탁자 모양 산과 옅은 새털구름, 밤에는 은하수
const SKY = `
  varying vec3 ray;
  ${AIR}
  float speck(vec2 cell) { return fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 way = normalize(ray);
    float up = way.y / length(way.xz);
    float turn = atan(way.x, way.z) * 0.15915494;
    float s = facing(way);
    vec3 haze = mist(way);
    vec3 zenith = mix(vec3(0.085, 0.215, 0.38), vec3(0.0016, 0.0023, 0.0052), dark);
    vec3 color = mix(haze, mix(vec3(0.42, 0.50, 0.55), zenith, smoothstep(0.0, 0.75, up)) * mix(1.0, 0.02, dark) + zenith * dark, 1.0 - exp(-max(0.0, up) * 6.0));
    float sun = max(0.0, dot(way, SUN));
    color += vec3(1.0, 0.66, 0.34) * (pow(sun, 7.0) * 0.3 + pow(sun, 60.0) * 0.55 + smoothstep(0.99935, 0.9997, sun) * 8.0) * (1.0 - dark);
    // 새털구름
    vec2 high = way.xz / max(0.05, way.y + 0.07);
    float comb = texture2D(grain, high * vec2(0.022, 0.085) + vec2(time * 0.0002, 0.0)).b * 0.6 + texture2D(grain, high * vec2(0.06, 0.31)).g * 0.4;
    float veil_ = smoothstep(0.5, 0.82, comb) * smoothstep(0.03, 0.22, up);
    color = mix(color, haze * 1.15 + vec3(0.10, 0.08, 0.07) * (1.0 - dark), veil_ * mix(0.55, 0.25, dark));
    // 별과 은하수
    if (dark > 0.01) {
      vec2 cell = vec2(turn * 760.0, up * 120.0);
      float star = speck(floor(cell));
      vec2 dotted = fract(cell) - 0.5;
      float band = exp(-pow((up - 0.55 - sin(turn * 6.2832 + 0.6) * 0.42) * 3.4, 2.0));
      float cloudy = textureLod(grain, vec2(turn * 5.0, up * 0.8), 0.0).b * 0.6 + textureLod(grain, vec2(turn * 17.0, up * 2.7), 0.0).g * 0.4;
      color += vec3(0.034, 0.031, 0.040) * band * smoothstep(0.25, 0.8, cloudy) * dark;
      color += vec3(0.95, 0.92, 0.88) * smoothstep(0.952 - band * 0.05, 1.0, star) * smoothstep(0.2, 0.03, length(dotted)) * smoothstep(0.02, 0.2, up) * dark * (1.0 - veil_ * 0.7);
    }
    // 멀리 선 탁자 모양 산: 뒤쪽일수록 흐리다
    float lift = (cameraPosition.y + 4.0) * 0.00025, soft = fwidth(up);
    for (int k = 0; k < 4; k++) {
      float f = float(k);
      float along = turn * (3.0 + f * 1.0) + f * 0.27;
      float big = textureLod(grain, vec2(along, 0.21 + f * 0.19), 0.0).g, small = textureLod(grain, vec2(along * 5.0, 0.55 + f * 0.13), 0.0).r;
      float table = smoothstep(0.56, 0.66, big) * 0.6 + smoothstep(0.70, 0.76, big) * 0.4;
      float crest = 0.006 + table * (0.088 - f * 0.018) + smoothstep(0.35, 0.6, big) * 0.012 + small * 0.004 - f * 0.003 - lift;
      float body = smoothstep(crest + soft, crest - soft, up);
      float layer = texture2D(grain, vec2(up * 7.0, f * 0.37)).g;
      vec3 rock = mix(vec3(0.30, 0.17, 0.14), vec3(0.62, 0.34, 0.19), smoothstep(0.7, -0.7, s)) * (0.8 + layer * 0.4) * (1.0 - dark) + vec3(0.0032, 0.0026, 0.0036) * dark;
      color = mix(color, mix(rock, haze, 0.80 - f * 0.13 + smoothstep(0.035, 0.0, up) * 0.13), body);
    }
    // 만든 땅 너머로 이어지는 벌판
    if (up < 0.002) {
      float drop = cameraPosition.y + 3.0, reach = drop / max(0.0005, -way.y);
      vec3 spot = vec3(cameraPosition.x + way.x * reach, -3.0, cameraPosition.z + way.z * reach);
      vec3 plain = earth(spot.xz, reach) * (ambient(vec3(0.0, 1.0, 0.0)) + sunny() * SUN.y);
      color = mix(color, mix(plain, haze, veil(spot, reach)), smoothstep(0.002, -0.001, up));
    }
    gl_FragColor = vec4(pow(max(color, 0.0), vec3(0.4545)), 1.0) * smoothstep(0.3, 0.95, level);
    gl_FragColor.rgb += (speck(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

// 나무 그림(tools/places/trees.py)에 놓인 차례: 유칼립투스, 말라 죽은 나무, 아카시아, 덤불, 가시 풀, 마른 풀
const SHEET = { tiles: [[0, 0, 640, 1024], [640, 0, 448, 1024], [1088, 0, 448, 512], [1088, 512, 448, 512], [1536, 512, 512, 512], [1536, 0, 512, 512]], grass: 3 };

// ---- 길섶에 박아 둔 흰 말뚝. 차가 지나가면 눕는다
const POST = { gap: 27, side: half + 1.25 };
const POST_VERTEX = `
  attribute vec4 root; varying vec3 world, turned; varying float high;
  uniform vec4 car; uniform vec3 ride;
  void main() {
    float c = cos(root.w), s = sin(root.w);
    vec3 at = vec3(position.x * c + position.z * s, position.y, position.z * c - position.x * s);
    turned = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
    vec2 away = root.xz - car.xy;
    float side = dot(away, vec2(car.w, -car.z)), front = dot(away, car.zw);
    float bend = smoothstep(1.75, 1.0, abs(side)) * smoothstep(3.4, 2.4, abs(front)) * 1.45;
    vec2 to = normalize(car.zw * 1.2 + vec2(car.w, -car.z) * sign(side) * 0.7);
    high = position.y;
    world = root.xyz + vec3(at.x + to.x * sin(bend) * at.y, at.y * cos(bend), at.z + to.y * sin(bend) * at.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const POST_FRAGMENT = `
  varying vec3 world, turned; varying float high;
  ${AIR}
  void main() {
    vec3 n = normalize(turned), ray = normalize(world - cameraPosition);
    float lamp = beam(world) * dark;
    float red = step(0.78, high) * step(high, 0.92) * step(0.5, abs(dot(turned, ray)));
    vec3 color = mix(vec3(0.62, 0.58, 0.52) * (0.75 + texture2D(grain, vec2(world.x + world.z, high) * 0.7).g * 0.35), vec3(0.42, 0.02, 0.015), red);
    color = mix(color, vec3(0.45, 0.22, 0.12), smoothstep(0.32, 0.0, high) * 0.8);
    vec3 light = ambient(n) * 0.9 + sunny() * max(0.0, dot(n, SUN)) + HEAD * lamp * 0.8;
    gl_FragColor = finish(color * light + vec3(3.4, 0.16, 0.08) * red * min(1.0, lamp * 9.0), world);
  }`;

export class Dust extends Land {
  constructor(stage) {
    super(stage, { name: "dust", low: 0.08, place: PLACE, shaders: { air: AIR, land: LAND, road: ROAD, sky: SKY, thing: THING }, sheet: SHEET });
    this.plume = new Plume(this.look, AIR, "vec3(0.60, 0.33, 0.19)");
    this.root.add(this.plume.mesh);
  }

  parts(got) {
    return [...super.parts(got), () => this.makePosts()];
  }

  makePosts() {
    const { route } = this;
    const count = Math.round(route.length / POST.gap);
    const roots = [];
    for (let i = 0; i < count; i += 1) {
      const { x, y, z, heading } = route.at(((i + 0.5) * route.length) / count);
      for (const side of [1, -1]) roots.push(x + Math.cos(heading) * POST.side * side, y - 0.06, z - Math.sin(heading) * POST.side * side, heading);
    }
    const box = new BoxGeometry(0.1, 1.02, 0.025).translate(0, 0.51, 0);
    const geometry = new InstancedBufferGeometry();
    for (const name of ["position", "normal"]) geometry.setAttribute(name, box.attributes[name]);
    geometry.setIndex(box.index);
    geometry.setAttribute("root", new InstancedBufferAttribute(new Float32Array(roots), 4));
    geometry.instanceCount = roots.length / 4;
    return new Mesh(geometry, this.shader(POST_VERTEX, POST_FRAGMENT, { side: DoubleSide }));
  }

  wear(spec) {
    super.wear(spec);
    this.body = spec.size;
  }

  // 길섶의 흙둑에서 막힌다
  wall() {
    return BANK - 0.3;
  }

  step(dt, state) {
    const alive = super.step(dt, state);
    if (state.calm) return alive;
    const { on } = state;
    const loose = Math.max(smooth(on.away, half - 1.2, half + 0.4), smooth(Math.abs(state.across), 1.2, 5) * 0.8);
    return this.plume.step(dt, this.look.time.value, state, on.y, this.body, loose) || alive;
  }
}
