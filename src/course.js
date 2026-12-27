// 코스: 게이트, 고깔, 타이어 자국과 그 규칙. 길과 풍경은 이어받은 쪽(land.js)이 그린다.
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

const CONE = { high: 0.52, wide: 0.17 };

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

  // 게이트 양쪽에 세운다.
  makeCones() {
    const { half } = this.route;
    this.cones = this.gates.flatMap(({ x, y, z, heading, slope }) => [half + 0.15, -half - 0.15].map((side) => ({
      home: new Vector3(x + Math.cos(heading) * side, y, z - Math.sin(heading) * side),
      slope: [Math.sin(heading) * slope, Math.cos(heading) * slope],
    })));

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
      Object.assign(shader.uniforms, { car: this.look.car, dark: this.look.dark });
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

  // which: 왼쪽 0, 오른쪽 1. heading은 미끄러지는 방향, height는 그 자리의 길 높이
  mark(which, x, z, heading, height, strength) {
    const { marks } = this;
    const edge = [x + Math.cos(heading) * 0.08, z - Math.sin(heading) * 0.08, x - Math.cos(heading) * 0.08, z + Math.sin(heading) * 0.08, strength, height + 0.0015];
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

  // ---- 고깔

  resetCones() {
    for (const cone of this.cones) Object.assign(cone, { at: cone.home.clone(), floor: cone.home.y, turn: new Quaternion(), hit: false, flying: false });
    this.poseCones();
  }

  poseCones() {
    const { poser } = this;
    const grown = this.race;
    this.shells.visible = this.spots.visible = grown > 0;
    this.cones.forEach((cone, i) => {
      poser.position.copy(cone.at);
      poser.quaternion.copy(cone.turn);
      poser.scale.setScalar(Math.max(0.001, grown));
      poser.updateMatrix();
      this.shells.setMatrixAt(i, poser.matrix);
      const height = clamp(1 - (cone.at.y - cone.floor) / 1.4, 0, 1);
      poser.position.y = cone.floor + 0.0025;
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

  // 달리기를 그만두고 길을 비운다.
  rest() {
    this.racing = false;
    this.race = 0;
    this.resetMarks();
    this.resetCones();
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
    for (const cone of this.cones) {
      if (!cone.flying) continue;
      alive = true;
      cone.vel.y -= 9.8 * dt;
      cone.at.addScaledVector(cone.vel, dt);
      cone.floor = cone.home.y + (cone.at.x - cone.home.x) * cone.slope[0] + (cone.at.z - cone.home.z) * cone.slope[1];
      cone.angle += cone.rate * dt;
      if (cone.at.y <= cone.floor + 0.1 && cone.vel.y < 0) {
        cone.at.y = cone.floor + 0.1;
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
