// 코스: 게이트, 고깔, 타이어 자국과 그 규칙. 길과 풍경은 이어받은 쪽(land.js)이 그린다.
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial, Vector4 } from "three";
import { smooth } from "./motion.js";
import { aside } from "./route.js";
import { Shelf, stockOf } from "./stock.js";
import { Tumble } from "./tumble.js";

// 전조등이 바닥의 한 점을 얼마나 비추는지. car는 (x, z, sin 방향, cos 방향)
const BEAM = `
  float beam(vec2 at, vec4 car) {
    vec2 away = at - car.xy;
    float front = dot(away, car.zw);
    float side = dot(away, vec2(car.w, -car.z)) / (1.4 + max(front, 0.0) * 0.36);
    return smoothstep(0.5, 4.0, front) * exp(-side * side * 1.6) * exp(-front / 17.0);
  }`;

// 길에 칠한 선. at은 (길 가운데에서 왼쪽으로 떨어진 거리, 출발선에서 온 거리, 굽은 정도)
export const PAINT = `
  uniform float goal, beat, lap, race; varying vec3 at;
  float stripe(float d, float w) {
    float soft = max(fwidth(d), 1e-4);
    return (1.0 - smoothstep(w - soft, w + soft, abs(d))) * min(1.0, 2.0 * w / soft);
  }
  // 길을 gap마다 나눈 자리. 한 바퀴 돌아 출발선에서 무늬가 이어지게 gap을 조금 늘이거나 줄인다
  float every(float gap) { return at.y / lap * round(lap / gap); }
  float ahead(float to) { return mod(at.y - to + lap * 0.5, lap) - lap * 0.5; }
  // 출발선의 바둑무늬와 다음 게이트
  float board(float far) {
    float start = ahead(0.0);
    vec2 check = floor(vec2(at.x, start) / 0.45);
    return step(abs(start), 0.9) * mod(check.x + check.y, 2.0) * smoothstep(60.0, 20.0, far) * race;
  }
  float gate() { return stripe(ahead(goal), 0.16 + beat * 0.5) * race; }`;

export class Course {
  constructor(route) {
    this.root = new Group();
    this.route = route;
    this.gates = route.gates;
    this.level = 0; // 풍경이 펼쳐진 정도
    this.opening = 1.7; // 다 펼쳐지는 데 걸리는 시간(초)
    this.race = 0; // 게이트와 고깔이 나타난 정도. 달릴 때만 보인다
    this.racing = false;
    this.low = 0; // 따라가는 카메라를 이만큼 낮춰(라디안) 지평선이 보이게 한다
    this.beat = 0;
    this.shown = { x: 0, z: 0 }; // 물건을 마지막으로 놓을 때 차가 있던 자리
    // 길과 풍경의 셰이더가 같이 쓰는 값
    this.look = { level: { value: 0 }, dark: { value: 0 }, goal: { value: 0 }, beat: { value: 0 }, lap: { value: route.length }, race: { value: 0 }, car: { value: new Vector4(0, 0, 0, 1) } };
  }

  // 게이트에서 길을 따라 얼마나 더 갔는지. 아직 못 갔으면 -
  beyond(gate, along) {
    const { length } = this.route;
    const gap = along - this.gates[gate].along;
    return gap - length * Math.round(gap / length);
  }

  // 길의 기울기에 맞춰 놓는다. on은 route.find()로 찾은 자리
  settle(node, heading, on) {
    const { slope } = on;
    node.position.y = on.y;
    node.rotation.order = "YXZ";
    node.rotation.set(-Math.atan(slope * Math.cos(on.heading - heading)), heading, Math.atan(slope * Math.sin(on.heading - heading)));
  }

  // 게이트 양쪽의 고깔과 길가의 물건을 놓는다.
  makeStock() {
    const { route } = this;
    this.loose = new Tumble(stockOf(route), { floorAt: ({ x, z }, on) => route.find(x, z, on?.index), wallAt: (on, side) => this.wall(on, side) });
    this.shelf = new Shelf(this.loose.bodies, this.look, BEAM);
    this.root.add(...this.shelf.meshes);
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

  // which: 왼쪽 0, 오른쪽 1. heading은 미끄러지는 방향, height는 그 자리의 길 높이
  mark(which, x, z, heading, height, strength) {
    const { marks } = this;
    const edge = [...aside({ x, z, heading }, 0.08), ...aside({ x, z, heading }, -0.08), strength, height + 0.0015];
    const before = marks.last[which];
    if (before && Math.hypot(before[0] - edge[0], before[1] - edge[1]) < 0.22) return;
    marks.last[which] = edge;
    if (!before) return;
    const at = marks.next * 4;
    [before, edge].forEach((e, k) => {
      marks.position.setXYZ(at + k * 2, e[0], e[5], e[1]);
      marks.position.setXYZ(at + k * 2 + 1, e[2], e[5], e[3]);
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

  // ---- 고깔과 길가의 물건

  // 모두 제자리에 다시 세운다.
  tidy() {
    this.loose.reset();
  }

  // 물건들을 dt초 움직인다. 차에 새로 닿은 고깔의 수(cones)와 가장 무거운 물건의 종류(kind), 차가 밀린 정도(recoil)를 돌려준다.
  strike(car, dt) {
    const { struck, recoil } = this.loose.step(dt, car);
    const heavy = struck.reduce((most, body) => (body.shape.heft > (most?.shape.heft ?? 0) ? body : most), null);
    return { cones: struck.filter(({ gate }) => gate).length, kind: heavy?.kind, recoil };
  }

  // 달리기를 그만두고 길을 비운다.
  rest() {
    this.racing = false;
    this.race = 0;
    this.resetMarks();
    this.tidy();
  }

  // ---- 매 프레임. 아직 움직이는 것이 있으면 true
  step(dt, { x, z, heading, dark, calm }) {
    let alive = false;
    if (this.level < 1) {
      this.level = Math.min(1, this.level + dt / this.opening);
      alive = true;
    }
    if (this.racing && this.race < 1) {
      this.race = calm ? 1 : Math.min(1, this.race + dt / 0.6);
      alive = true;
    }
    const { loose } = this;
    alive ||= loose.alive;
    // 멀리 있는 것은 그리지 않으므로 차가 옮겨 가도 다시 놓는다
    if (alive || loose.moved || Math.hypot(x - this.shown.x, z - this.shown.z) > 8) {
      this.shelf.show(this.race, x, z);
      this.shown = { x, z };
      loose.moved = false;
    }

    this.beat *= Math.exp(-7 * dt);
    if (this.beat > 0.004) alive = true;
    else this.beat = 0;
    this.look.level.value = smooth(this.level, 0, 1);
    this.look.race.value = smooth(this.race, 0, 1);
    this.look.beat.value = this.beat;
    this.look.dark.value = dark;
    this.look.car.value.set(x, z, Math.sin(heading), Math.cos(heading));
    return alive;
  }

  aimAt(gate) {
    this.look.goal.value = this.gates[gate].along;
  }

  // 게이트 사이로 지났는지
  crossing(gate, from, to) {
    const { x, z, heading } = this.gates[gate];
    const sin = Math.sin(heading), cos = Math.cos(heading);
    const before = (from.x - x) * sin + (from.z - z) * cos;
    const after = (to.x - x) * sin + (to.z - z) * cos;
    return before < 0 && after >= 0 && Math.abs((to.x - x) * cos - (to.z - z) * sin) <= this.route.half + 0.9;
  }
}
