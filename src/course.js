// 시승 코스: 스튜디오 바닥에 그린 길, 고깔, 타이어 자국. 차가 전시된 자리가 곧 출발선이다.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { clamp, ease, smooth } from "./motion.js";
import { GRAIN, LAMP, Roadside } from "./roadside.js";

const DEG = Math.PI / 180;
export const HALF = 3.6; // 길 너비의 절반(m)
const GATES = 8;
const CURB = 0.6; // 굽은 길 안쪽에 까는 연석의 너비(m)
const CONE = { high: 0.52, wide: 0.17 };

// [길이(m), 그동안 도는 각도]. 왼쪽으로 돌면 +. 한 바퀴를 돌면 정확히 출발선으로 돌아온다.
const PATH = [[22, 0], [28.798, 110], [17.122, 0], [12.217, 70], [4, 0], [13.963, -50], [8, 0], [25.133, 120], [12, 0], [17.802, -60], [6, 0], [41.539, 170], [41.641, 0]];

// 1m보다 촘촘한 간격으로 걸어가며 가운데 선을 만든다.
function trace() {
  const line = [];
  let x = 0, z = 0, heading = 0, along = 0;
  for (const [length, degrees] of PATH) {
    const count = Math.max(1, Math.round(length / 0.7));
    const step = length / count;
    const bend = (degrees * DEG) / count;
    for (let i = 0; i < count; i += 1) {
      line.push({ x, z, heading, along, bend: bend / step });
      x += Math.sin(heading + bend / 2) * step;
      z += Math.cos(heading + bend / 2) * step;
      heading += bend;
      along += step;
    }
  }
  return { line, length: along };
}

const { line: LINE, length: LENGTH } = trace();
export { LINE };

// 전조등이 바닥의 한 점을 얼마나 비추는지. car는 (x, z, sin 방향, cos 방향)
const BEAM = `
  float beam(vec2 at, vec4 car) {
    vec2 away = at - car.xy;
    float front = dot(away, car.zw);
    float side = dot(away, vec2(car.w, -car.z)) / (1.4 + max(front, 0.0) * 0.36);
    return smoothstep(0.5, 4.0, front) * exp(-side * side * 1.6) * exp(-front / 17.0);
  }`;

const ROAD_VERTEX = `
  attribute vec3 road; varying vec3 at; varying vec3 world;
  void main() { at = road; world = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// 길바닥, 가장자리 선, 연석, 출발선, 다음 게이트를 한 번에 그린다. 밤에는 전조등과 가로등이 닿는 곳만 또렷하다.
// at은 (길 가운데에서 왼쪽으로 떨어진 거리, 출발선에서 온 거리, 굽은 정도)
const ROAD_FRAGMENT = `
  uniform float level, dark, goal, beat, lap; uniform vec4 car; varying vec3 at; varying vec3 world;
  ${BEAM}
  ${GRAIN}
  float stripe(float d, float w) {
    float soft = max(fwidth(d), 1e-4);
    return (1.0 - smoothstep(w - soft, w + soft, abs(d))) * min(1.0, 2.0 * w / soft);
  }
  float ahead(float to) { return mod(at.y - to + lap * 0.5, lap) - lap * 0.5; }
  void main() {
    float far = distance(world, cameraPosition);
    float edge = stripe(abs(at.x) - ${HALF.toFixed(2)}, 0.06);
    float inside = 1.0 - smoothstep(${(HALF - 0.02).toFixed(2)}, ${(HALF + 0.02).toFixed(2)}, abs(at.x));
    float middle = stripe(at.x, 0.045) * step(fract(at.y / 5.0), 0.36) * 0.55;
    float start = ahead(0.0);
    vec2 check = floor(vec2(at.x, start) / 0.45);
    float board = step(abs(start), 0.9) * mod(check.x + check.y, 2.0) * smoothstep(60.0, 20.0, far);
    float next = stripe(ahead(goal), 0.16 + beat * 0.5) * inside;

    float over = at.x * sign(at.z) - ${(HALF + 0.08).toFixed(2)};
    float curb = smoothstep(0.012, 0.045, abs(at.z)) * smoothstep(0.0, 0.03, over) * smoothstep(${CURB.toFixed(2)}, ${(CURB - 0.03).toFixed(2)}, over);
    float blur = clamp(fwidth(at.y) * 1.4, 0.02, 0.5);
    vec3 block = mix(vec3(0.95), vec3(0.89, 0.28, 0.04), smoothstep(0.25 - blur * 0.5, 0.25 + blur * 0.5, abs(fract(at.y / 1.4) - 0.5)));

    float slot = mod(at.y, lap / ${LAMP.count.toFixed(1)}) - lap / ${(LAMP.count * 2).toFixed(1)};
    float off = at.x - ${LAMP.across.toFixed(2)};
    float lamp = exp(-(slot * slot + off * off) / 15.0);
    float light = mix(0.92, min(1.0, 0.3 + beam(world.xz, car) * 1.5 + lamp * 0.8), dark);

    // 차들이 지나간 자리는 조금 더 짙다. 굽은 길에서는 안쪽으로 붙는다.
    float rut = (abs(at.x - at.z * 14.0) - 0.78) / 0.42;
    float worn = exp(-rut * rut);
    float tar = inside * (mix(0.17, 0.3, dark) + worn * 0.05 + grain(world.xz, far) * 0.11);

    float paint = max(max(edge, middle), max(board, next) * inside);
    vec3 tint = mix(vec3(1.0), block, curb);
    float cover = max(paint, curb) * light;
    float alpha = mix(tar, 1.0, cover);
    gl_FragColor = vec4(tint * cover / max(alpha, 0.001), alpha * level * (1.0 - smoothstep(38.0, 92.0, far)));
  }`;

export class Course {
  constructor() {
    this.root = new Group();
    this.line = LINE;
    this.length = LENGTH;
    this.level = 0;
    this.beat = 0;
    this.road = this.makeRoad();
    this.gates = Array.from({ length: GATES }, (_, i) => this.at((LENGTH * i) / GATES));
    this.makeCones();
    this.makeMarks();
    this.side = new Roadside(Array.from({ length: LAMP.count }, (_, i) => this.at((LENGTH * (i + 0.5)) / LAMP.count)));
    this.root.add(this.side.root);
  }

  // 가장 가까운 길 위의 점과 거기까지의 거리
  nearest(x, z) {
    let best = null;
    let near = Infinity;
    for (const point of this.line) {
      const away = (point.x - x) ** 2 + (point.z - z) ** 2;
      if (away < near) [best, near] = [point, away];
    }
    return { point: best, away: Math.sqrt(near) };
  }

  // 게이트에서 길을 따라 얼마나 더 갔는지. 아직 못 갔으면 -
  beyond(gate, along) {
    const gap = along - this.gates[gate].along;
    return gap - this.length * Math.round(gap / this.length);
  }

  at(along) {
    const index = Math.round((along / this.length) * this.line.length) % this.line.length;
    return this.line[index];
  }

  makeRoad() {
    const reach = HALF + CURB + 0.15;
    const points = [...this.line, { ...this.line[0], along: this.length }];
    const position = new Float32Array(points.length * 6);
    const road = new Float32Array(points.length * 6);
    // 굽은 정도를 앞뒤로 고르게 펴서 연석이 서서히 시작하고 끝난다
    const bend = (i) => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, k) => sum + this.line[(i + k + this.line.length) % this.line.length].bend, 0) / 7;
    const index = [];
    points.forEach(({ x, z, heading, along }, i) => {
      for (const side of [1, -1]) {
        const at = i * 2 + (side > 0 ? 0 : 1);
        position.set([x + Math.cos(heading) * reach * side, 0.001, z - Math.sin(heading) * reach * side], at * 3);
        road.set([reach * side, along, bend(i)], at * 3);
      }
      if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("road", new BufferAttribute(road, 3));
    geometry.setIndex(index);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: 2,
      uniforms: { level: { value: 0 }, dark: { value: 0 }, goal: { value: 0 }, beat: { value: 0 }, lap: { value: this.length }, car: { value: new Vector4(0, 0, 0, 1) } },
      vertexShader: ROAD_VERTEX,
      fragmentShader: ROAD_FRAGMENT,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    this.root.add(mesh);
    return material.uniforms;
  }

  // 게이트 양쪽과 굽은 길 안쪽에 세운다.
  makeCones() {
    this.cones = [];
    const stand = ({ x, z, heading }, side) => {
      const cone = { home: new Vector3(x + Math.cos(heading) * side, 0, z - Math.sin(heading) * side) };
      if (this.cones.every(({ home }) => home.distanceTo(cone.home) > 1.6)) this.cones.push(cone);
    };
    for (const gate of this.gates) for (const side of [1, -1]) stand(gate, side * (HALF + 0.15));
    let since = 0;
    for (const point of this.line) {
      const tight = Math.abs(point.bend) > 0.02;
      since = tight ? since + 1 : 0;
      if (tight && since % 5 === 3) stand(point, Math.sign(point.bend) * (HALF + 0.15));
    }

    const { high, wide } = CONE;
    const rows = [[wide, 0], [wide, 0.035], [0.115, 0.04], [0.085, 0.19], [0.085, 0.19], [0.058, 0.34], [0.058, 0.34], [0.024, high], [0, high]];
    const shell = new LatheGeometry(rows.map(([r, y]) => new Vector2(r, y)), 18);
    const orange = new Color(0xe2470b);
    const white = new Color(0xf2f2ee);
    const { position } = shell.attributes;
    const color = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) (([4, 5].includes(i % rows.length)) ? white : orange).toArray(color, i * 3);
    shell.setAttribute("color", new BufferAttribute(color, 3));
    const plastic = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    plastic.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { car: this.road.car, dark: this.road.dark });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nuniform vec4 car; varying float vBeam; ${BEAM}`)
        .replace("#include <project_vertex>", "#include <project_vertex>\nvBeam = beam((instanceMatrix * vec4(transformed, 1.0)).xz, car);");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float dark; varying float vBeam;")
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * vBeam * dark * 1.6;");
    };
    this.shells = new InstancedMesh(shell, plastic, this.cones.length);

    const patch = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.spots = new InstancedMesh(patch, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: "varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 at; void main() { gl_FragColor = vec4(0.04, 0.05, 0.06, 0.55 * smoothstep(1.0, 0.1, length(at))); }",
    }), this.cones.length);
    this.spots.renderOrder = -1;
    this.poser = new Object3D();
    for (const mesh of [this.shells, this.spots]) {
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.resetCones();
  }

  // 미끄러진 자리에 남는 타이어 자국. 오래된 것부터 지워진다.
  makeMarks() {
    const count = 320;
    const geometry = new BufferGeometry();
    this.marks = { count, next: 0, last: [null, null], position: new BufferAttribute(new Float32Array(count * 12), 3), color: new BufferAttribute(new Float32Array(count * 16).fill(1), 4) };
    this.marks.position.setUsage(DynamicDrawUsage);
    this.marks.color.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", this.marks.position);
    geometry.setAttribute("color", this.marks.color);
    geometry.setIndex(Array.from({ length: count }, (_, i) => [0, 1, 2, 2, 1, 3].map((v) => i * 4 + v)).flat());
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: 0x0b0d0f, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: 2 }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    this.root.add(mesh);
  }

  // which: 왼쪽 0, 오른쪽 1. heading은 미끄러지는 방향
  mark(which, x, z, heading, strength) {
    const { marks } = this;
    const edge = [x + Math.cos(heading) * 0.08, z - Math.sin(heading) * 0.08, x - Math.cos(heading) * 0.08, z + Math.sin(heading) * 0.08, strength];
    const before = marks.last[which];
    if (before && Math.hypot(before[0] - edge[0], before[1] - edge[1]) < 0.22) return;
    marks.last[which] = edge;
    if (!before) return;
    const at = marks.next * 4;
    [before, edge].forEach((e, k) => {
      marks.position.setXYZ(at + k * 2, e[0], 0.0015, e[1]);
      marks.position.setXYZ(at + k * 2 + 1, e[2], 0.0015, e[3]);
      marks.color.setW(at + k * 2, e[4]);
      marks.color.setW(at + k * 2 + 1, e[4]);
    });
    marks.next = (marks.next + 1) % marks.count;
    marks.position.needsUpdate = marks.color.needsUpdate = true;
  }

  lift(which) {
    this.marks.last[which] = null;
  }

  resetMarks() {
    this.marks.position.array.fill(0);
    this.marks.position.needsUpdate = true;
    this.marks.last = [null, null];
  }

  // ---- 고깔

  resetCones() {
    for (const cone of this.cones) Object.assign(cone, { at: cone.home.clone(), turn: new Quaternion(), hit: false, flying: false });
    this.poseCones();
  }

  poseCones() {
    const { poser } = this;
    const grown = this.level;
    this.cones.forEach((cone, i) => {
      poser.position.copy(cone.at);
      poser.quaternion.copy(cone.turn);
      poser.scale.setScalar(Math.max(0.001, grown));
      poser.updateMatrix();
      this.shells.setMatrixAt(i, poser.matrix);
      const height = clamp(1 - cone.at.y / 1.4, 0, 1);
      poser.position.y = 0.0025;
      poser.quaternion.identity();
      poser.scale.setScalar(Math.max(0.001, grown * height * 0.62));
      poser.updateMatrix();
      this.spots.setMatrixAt(i, poser.matrix);
    });
    this.shells.instanceMatrix.needsUpdate = this.spots.instanceMatrix.needsUpdate = true;
  }

  // 차에 닿은 고깔을 날려 보내고 몇 개를 쳤는지 돌려준다.
  strike({ x, z, heading, vx, vz, size }) {
    const speed = Math.hypot(vx, vz);
    if (speed < 0.4) return 0;
    const sin = Math.sin(heading), cos = Math.cos(heading);
    let count = 0;
    for (const cone of this.cones) {
      if (cone.hit) continue;
      const dx = cone.at.x - x, dz = cone.at.z - z;
      const side = dx * cos - dz * sin;
      const front = dx * sin + dz * cos;
      if (Math.abs(side) > size[0] / 2 + CONE.wide || Math.abs(front) > size[2] / 2 + CONE.wide) continue;
      const out = Math.sign(side || 1) * (0.6 + speed * 0.12);
      cone.hit = cone.flying = true;
      cone.vel = new Vector3(vx * 1.12 + cos * out, 1.2 + Math.min(speed, 18) * 0.13, vz * 1.12 - sin * out);
      cone.axis = new Vector3(vz, 0, -vx).normalize();
      cone.rate = 3 + speed * 0.55;
      cone.angle = 0;
      count += 1;
    }
    return count;
  }

  // ---- 매 프레임. 아직 움직이는 것이 있으면 true
  step(dt, { x, z, heading, dark }) {
    let alive = false;
    if (this.level < 1) {
      this.level = Math.min(1, this.level + dt / 0.7);
      alive = true;
    }
    for (const cone of this.cones) {
      if (!cone.flying) continue;
      alive = true;
      cone.vel.y -= 9.8 * dt;
      cone.at.addScaledVector(cone.vel, dt);
      cone.angle += cone.rate * dt;
      if (cone.at.y <= 0.1 && cone.vel.y < 0) {
        cone.at.y = 0.1;
        cone.vel.y *= -0.34;
        const grip = ease(7, dt * 4);
        cone.vel.x -= cone.vel.x * grip;
        cone.vel.z -= cone.vel.z * grip;
        // 옆으로 누운 자세 가운데 가장 가까운 쪽으로 멈춘다
        const rest = Math.round((cone.angle - 1.35) / Math.PI) * Math.PI + 1.35;
        cone.rate *= 0.6;
        cone.angle += (rest - cone.angle) * ease(16, dt);
        if (cone.vel.lengthSq() < 0.06 && Math.abs(rest - cone.angle) < 0.02) cone.flying = false;
      }
      cone.turn.setFromAxisAngle(cone.axis, cone.angle);
    }
    if (alive) this.poseCones();

    this.beat *= Math.exp(-7 * dt);
    if (this.beat > 0.004) alive = true;
    else this.beat = 0;
    this.road.level.value = smooth(this.level, 0, 1);
    this.road.beat.value = this.beat;
    this.road.dark.value = dark;
    this.road.car.value.set(x, z, Math.sin(heading), Math.cos(heading));
    this.side.step(this.road.level.value, dark, { x, z, heading });
    return alive;
  }

  aimAt(gate) {
    this.road.goal.value = this.gates[gate].along;
  }

  // 게이트 사이로 지났는지
  crossing(gate, from, to) {
    const { x, z, heading } = this.gates[gate];
    const sin = Math.sin(heading), cos = Math.cos(heading);
    const before = (from.x - x) * sin + (from.z - z) * cos;
    const after = (to.x - x) * sin + (to.z - z) * cos;
    return before < 0 && after >= 0 && Math.abs((to.x - x) * cos - (to.z - z) * sin) <= HALF + 0.9;
  }
}
