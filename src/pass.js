// 산길: 운해 위로 난 가을 아침 길. 911이 달린다.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, Vector3 } from "three";
import { PAINT } from "./course.js";
import { airOf, BAKED, CAST, CRACKS, Land } from "./land.js";
import { smooth } from "./motion.js";
import { Leaves, Plume } from "./plume.js";
import { aside, routeOf } from "./route.js";

const SUN = new Vector3(-0.77, Math.tan((26 * Math.PI) / 180), 0.64).normalize(); // 그림자를 구운 해의 방향(tools/places/pass.py)과 같다
const RAIL = 0.78; // 길 끝에서 가드레일까지(m)
const BANK = 1.05; // 산 쪽 비탈이 시작되는 자리. 출발선 옆은 갓길이 넓다

// 화면에 보이는 값으로 적은 색
const PLACE = { light: "pass", top: "#a9c1cc", haze: "#e6e4dc", floor: "#b9beba", night: "#141b24", lamp: 0xffffff };

const { half } = routeOf("pass");

// 멀수록, 낮을수록 안개에 묻힌다
const AIR = airOf({
  sun: SUN,
  mist: `vec3 mist(vec3 ray) {
    float s = facing(ray);
    vec3 day = mix(vec3(0.50, 0.605, 0.68), vec3(0.83, 0.71, 0.55), smoothstep(-0.7, 1.0, s));
    return mix(day, vec3(0.0075, 0.011, 0.017), dark);
  }`,
  veil: `float veil(vec3 world, float far) {
    float deep = -13.0 - world.y + (texture2D(grain, world.xz * 0.006 + time * 0.0006).b - 0.5) * 26.0;
    return max(1.0 - exp(-pow(far / 250.0, 1.4)), smoothstep(0.0, 17.0, deep));
  }`,
  light: `const vec3 WARM = vec3(3.1, 2.55, 1.86);
  vec3 ambient(vec3 n) { return mix(vec3(0.30, 0.29, 0.25), vec3(0.62, 0.74, 0.86), n.y * 0.5 + 0.5) * mix(1.0, 0.012, dark); }
  vec3 sunny() { return WARM * (1.0 - dark); }
  const vec3 HEAD = vec3(2.5, 2.25, 1.9);`,
});

// ---- 땅
const LAND = `
  varying vec3 world, turned, land;
  ${AIR} ${CAST}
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
const ROAD = `
  varying vec3 world; 
  ${AIR} ${CAST} ${CRACKS} ${PAINT} ${BAKED}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    vec4 fine = texture2D(grain, world.xz * 0.9), wide = texture2D(grain, world.xz * 0.05), mid = texture2D(grain, vec2(at.x * 0.16, every(48.0)));
    float close = smoothstep(26.0, 3.0, far);
    // 바퀴가 지나간 자리는 닳아서 밝고 매끈하다. 굽은 길에서는 안쪽으로 붙는다
    float rut = (abs(abs(at.x - at.z * 9.0) - 1.78) - 0.74) / 0.34;
    float worn = exp(-rut * rut);
    vec3 tar = vec3(0.062, 0.064, 0.068) * (0.78 + wide.g * 0.42 + (mid.b - 0.5) * 0.5) * (1.0 + worn * 0.24);
    tar *= mix(1.0, 0.45 + fine.r * 1.1, close * 0.85);
    // 덧댄 자국과 갈라진 금
    float patch_ = smoothstep(0.63, 0.65, texture2D(grain, vec2(floor(every(7.0)) * 0.137, floor(at.x / 1.8 + 8.0) * 0.271)).r);
    tar *= 1.0 - patch_ * 0.24;
    float crack = cracks(world.xz * 0.037, 0.016);
    tar *= 1.0 - crack * 0.45 * close;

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

    float sun = baked(at.xy).r * unshaded(world);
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
  varying vec3 world, turned, kind; varying vec2 place; uniform float lap;
  ${AIR} ${BAKED}
  void main() {
    vec3 ray = normalize(world - cameraPosition);
    vec3 n = normalize(turned);
    if (dot(n, ray) > 0.0) n = -n;
    float sun = baked(place).r;
    float lamp = beam(world) * dark;
    float dirt = texture2D(grain, vec2(place.y / lap * round(lap / 17.0), world.y * 0.4)).g;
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

// ---- 하늘: 겹겹이 선 먼 산과 구름바다
const SKY = `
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
    gl_FragColor = heavenly(color);
  }`;

// 나무 그림(tools/places/trees.py)에 놓인 차례: 전나무, 소나무, 낙엽송, 단풍, 억새, 덤불
const SHEET = { tiles: [[0, 0, 384, 1024], [384, 0, 384, 1024], [768, 0, 384, 1024], [1152, 0, 512, 1024], [1664, 512, 384, 512], [1664, 0, 384, 512]], grass: 4 };

export class Pass extends Land {
  constructor(stage) {
    super(stage, { name: "pass", fence: 0.8, place: PLACE, shaders: { air: AIR, land: LAND, road: ROAD, sky: SKY }, sheet: SHEET });
    this.plume = new Plume(this.look, AIR, { road: "vec3(0.60, 0.60, 0.61)", side: "vec3(0.36, 0.26, 0.17)" });
    this.litter = new Leaves(this.look, AIR);
    this.root.add(this.plume.mesh, this.litter.mesh);
  }

  parts(got) {
    this.rails = got.plan.rails;
    this.bay = got.plan.bay;
    return [...super.parts(got), () => this.makeSteel()];
  }

  // 가드레일이 없는 산 쪽은 비탈이 막는다
  wall(on, side) {
    const { line, length } = this.route;
    const railed = this.rails[side > 0 ? "left" : "right"].some(([a, b]) => (on.index >= a && on.index < b) || (on.index + line.length >= a && on.index + line.length < b));
    if (railed) return half + RAIL - 0.08;
    const [from, to, room] = this.bay;
    return half + BANK + (side > 0 ? room * smooth(Math.min(on.along, length - on.along), to, from) : 0);
  }

  // 가드레일은 물결 모양 단면을 길을 따라 늘이고, 기둥과 반사판과 표지는 네모로 세운다.
  makeSteel() {
    const { line } = this.route;
    const count = line.length;
    const position = [], normal = [], paint = [], spot = [], index = [];
    const at = (i, across, up) => {
      const point = line[i % count];
      const [x, z] = aside(point, across);
      return [x, point.y + up, z];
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

  step(dt, state) {
    const alive = super.step(dt, state);
    if (state.calm) return alive;
    const { time } = this.look;
    const stir = this.stir(state);
    const smoke = this.plume.step(dt, time.value, state, this.body, { ...stir, always: 0 });
    const leaves = this.litter.step(dt, time.value, state, this.body, smooth(state.on.away, 1.4, half));
    return smoke || leaves || alive;
  }
}
