// 차 한 대: 받아 온 모델에 재질을 입히고, 문·바퀴·차체·불빛을 움직인다.
import {
  Box3,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Ray,
  RGFormat,
  ShaderChunk,
  Vector3,
  Matrix4,
} from "three";
import { Gauges } from "./gauges.js";
import { aimMirrors, silver } from "./mirror.js";
import { clamp, moving, spring, sway } from "./motion.js";
import { flare, floorLight } from "./studio.js";

const CLEAR = /^(glass|lens)/;
const PAINT = /^paint(_mask)?$/; // 고른 색으로 칠하는 재질. paint2는 그대로 둔다
const PAINTED = -1e4; // 색이 다 칠해진 상태
const SHELL = /^(paint|glass|gloss|tyre|rim|wheel|running_gear|light_)/; // 겉모습을 이루는 재질. 유령차를 만들 때 쓴다
const GEARING = 4.5; // 앞바퀴가 1도 꺾일 때 핸들이 도는 각도
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const turn = new Quaternion();
const ray = new Ray();
const inverse = new Matrix4();
const hit = new Vector3();

// 구워 둔 그늘을 꼭짓점에서 읽는다. three.js가 그늘 그림(aoMap)에 하는 계산을 그대로 쓴다.
const SHADE = ShaderChunk.aomap_fragment
  .replace("#ifdef USE_AOMAP", "#if 1")
  .replace("texture2D( aoMap, vAoMapUv ).r", "vShade")
  .replace("aoMapIntensity", "shadeLevel");

// 재질에 그늘과 색칠을 더한다.
// 색을 바꾸면 앞에서 뒤로 칠해지듯 넘어가고, 지나는 자리는 잠깐 밝게 빛난다.
// masked: 한 그림에 차체와 다른 부분이 섞인 차. 칠할 자리는 그림의 투명도(0.25~1)에 적혀 있다.
function dress(material, { shade, sweep, coat, masked }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shade && { shadeLevel: shade }, sweep, coat);
    let { vertexShader: vertex, fragmentShader: fragment } = shader;
    if (shade) {
      vertex = vertex.replace("#include <common>", "#include <common>\nattribute float _ao; varying float vShade;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvShade = _ao;");
      fragment = fragment.replace("#include <common>", "#include <common>\nvarying float vShade; uniform float shadeLevel;").replace("#include <aomap_fragment>", SHADE);
    }
    if (sweep) {
      vertex = vertex
        .replace("#include <common>", "#include <common>\nvarying float vAlong;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvAlong = (modelMatrix * vec4(transformed, 1.0)).z + transformed.y * 0.12;");
      fragment = fragment
        .replace("#include <common>", `#include <common>
          varying float vAlong; uniform vec3 paintFrom; uniform float paintAt;
          vec3 sprayed(vec3 color) {
            float fresh = smoothstep(paintAt - 0.12, paintAt + 0.12, vAlong);
            return mix(paintFrom, color, fresh) + fresh * (1.0 - fresh) * 0.9;
          }`);
      fragment = masked
        ? fragment
            .replace("#include <common>", "#include <common>\nuniform float coatMetal; uniform float coatRough;")
            .replace("#include <map_fragment>", `vec4 sheet = texture2D(map, vMapUv);
              float painted = clamp((sheet.a - 0.25) / 0.75, 0.0, 1.0);
              diffuseColor.rgb = mix(sheet.rgb, sheet.rgb * sprayed(diffuse), painted);`)
            .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, coatRough, painted); metalnessFactor = mix(metalnessFactor, coatMetal, painted);")
            .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoat *= painted;")
        : fragment.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = sprayed(diffuseColor.rgb);");
    }
    shader.vertexShader = vertex;
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `${Boolean(shade)}:${Boolean(sweep)}:${Boolean(masked)}`;
}

// 뒤에 달린 흰 등은 전조등과 재질이 같아서 따로 떼어 낸다. 후진할 때만 켠다.
function splitReverseLamps(model) {
  const heads = [];
  model.traverse((node) => node.isMesh && node.material.name === "light_head" && heads.push(node));
  for (const node of heads) {
    const { index, attributes } = node.geometry;
    const parts = { front: [], back: [] };
    for (let i = 0; i < index.count; i += 3) {
      const corner = new Vector3().fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(node.matrixWorld);
      parts[corner.z > 0 ? "front" : "back"].push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
    if (!parts.back.length) continue;
    const back = new Mesh(new BufferGeometry(), node.material.clone());
    Object.assign(back.geometry.attributes, attributes);
    back.geometry.setIndex(parts.back);
    back.material.name = "light_back";
    node.geometry.setIndex(parts.front);
    node.add(back);
  }
}

// 왼쪽(+x) 등이 차지하는 상자. 높이를 8cm씩 나눠 앞뒤로 보이는 넓이가 가장 큰 띠를 찾는다.
function lampBox(nodes, facing) {
  const bands = new Map();
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  for (const { geometry, matrixWorld } of nodes) {
    const { position } = geometry.attributes;
    const { index } = geometry;
    for (let i = 0; i < index.count; i += 3) {
      corners.forEach((corner, k) => corner.fromBufferAttribute(position, index.getX(i + k)).applyMatrix4(matrixWorld));
      const [a, b, c] = corners;
      if (Math.min(a.x, b.x, c.x) < 0.2 || a.z * facing < 0) continue;
      const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
      const key = Math.floor((a.y + b.y + c.y) / 3 / 0.08);
      const band = bands.get(key) ?? { area: 0, box: new Box3() };
      band.area += area;
      corners.forEach((corner) => band.box.expandByPoint(corner));
      bands.set(key, band);
    }
  }
  return [...bands.values()].sort((a, b) => b.area - a.area)[0]?.box;
}

export class Car {
  constructor(spec, model, floor, anisotropy) {
    this.spec = spec;
    this.root = new Group();
    this.chassis = new Group(); // 서스펜션 위에서 흔들리는 부분. 바퀴와 그림자는 바닥에 붙어 있다.
    this.root.add(this.chassis);
    this.wheels = [];
    this.doors = [];
    this.parts = []; // 눌러 볼 수 있는 부분: { kind, node, box, side }
    this.open = false;
    this.steer = 0;
    this.sweep = { paintFrom: { value: new Color() }, paintAt: { value: -9 } };
    this.coat = { coatMetal: { value: 0.35 }, coatRough: { value: 0.42 } };
    this.now = { roll: 0, door: 0, steer: 0, pitch: 0, lean: 0, heave: 0, paint: -9 };
    this.vel = { roll: 0, door: 0, steer: 0, pitch: 0, lean: 0, heave: 0, paint: 0 };

    const materials = new Map();
    const lamps = [];
    const mirrors = [];
    this.screens = [];
    this.needles = [];
    model.updateMatrixWorld(true);
    splitReverseLamps(model);
    model.traverse((node) => {
      if (!node.isMesh) return;
      const source = node.material;
      const onDoor = [node, node.parent, node.parent?.parent].some((owner) => owner?.name.startsWith("door"));
      const key = `${source.uuid}:${onDoor}`;
      if (!materials.has(key)) materials.set(key, this.finish(source, onDoor, anisotropy));
      node.material = materials.get(key);
      if (CLEAR.test(source.name)) node.renderOrder = 2;
      if (source.name === "mirror") mirrors.push(node);
      if (/^light_(head|tail)$/.test(source.name)) lamps.push(node);
      if (/^screen_(?!ui|dim)/.test(source.name)) this.screens.push(node);
    });
    this.materials = [...materials.values()];
    this.measureLamps(lamps);
    this.mirrors = aimMirrors(mirrors, spec.views.interior.target);
    this.sortParts(model);
    this.root.updateMatrixWorld(true);
    // 문이 닫혀 있고 바퀴가 바로 선 지금의 자리를 적어 둔다.
    this.shell = [];
    this.root.traverse((node) => node.isMesh && SHELL.test(node.material.name) && this.shell.push({ geometry: node.geometry, matrix: node.matrixWorld.clone() }));
    this.gauges = new Gauges(spec.id, { screens: this.screens, needles: this.needles }, this.chassis);
    this.materials.push(...this.gauges.materials);
    this.root.add(this.shadow(floor));
    this.paint(spec.paints[0], { instant: true });
    this.setLights(0);
  }

  // ---- 만들기

  finish(source, onDoor, anisotropy) {
    const { name } = source;
    if (name === "mirror") return silver();
    let material;
    if (name.startsWith("glass")) {
      material = new MeshStandardMaterial({ name, color: 0x0c1114, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
    } else if (name === "lens") {
      material = new MeshStandardMaterial({ name, color: 0xe8edf0, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.24, depthWrite: false });
    } else if (name.startsWith("paint")) {
      material = new MeshPhysicalMaterial({ name, color: source.color, metalness: 0.35, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.03 });
      for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap"]) material[key] = source[key] ?? null;
      if (name === "paint_mask") material.metalness = material.roughness = 1; // 칠하지 않은 자리는 그림에 적힌 값을 따른다
    } else {
      material = new MeshStandardMaterial();
      for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap"]) material[key] = source[key] ?? null;
      material.name = name;
      material.color.copy(source.color);
      // 완전한 검정은 빛을 받아도 형태가 안 보여서 바닥값을 둔다.
      if (!material.map) material.color.addScalar(0.012);
      material.emissive.copy(source.emissive);
      material.emissiveIntensity = Math.min(source.emissiveIntensity, 2);
      material.roughness = source.roughness;
      material.metalness = source.metalness;
      material.transparent = source.transparent;
      material.opacity = source.opacity;
      material.alphaTest = source.alphaTest;
      material.depthWrite = source.depthWrite;
      if (name === "gauge") material.emissive.setRGB(0.55, 0.5, 0.42);
      material.userData.glow = name === "gauge" ? 0 : material.emissiveIntensity;
      // 모델마다 불빛 색의 세기가 달라서, 켰을 때 같은 밝기가 되도록 맞춘다.
      material.userData.boost = 1 / Math.max(material.emissive.r, material.emissive.g, material.emissive.b, 0.01);
    }
    material.side = source.side;
    if (!CLEAR.test(name)) {
      material.userData.onDoor = onDoor;
      material.userData.shade = { value: 1 };
      const painted = PAINT.test(name);
      dress(material, { shade: material.userData.shade, sweep: painted && this.sweep, coat: painted && this.coat, masked: name === "paint_mask" });
    }
    for (const value of Object.values(material)) if (value?.isTexture) value.anisotropy = anisotropy;
    if (material.normalMap) material.normalMap.format = RGFormat; // 셋째 값은 앞의 둘로 셈할 수 있어서 메모리를 반만 쓴다
    return material;
  }

  shadow(floor) {
    const reach = this.spec.size[2] * 1.5; // 바닥 그림자를 구운 넓이
    const ground = new PlaneGeometry(reach, reach);
    const { uv } = ground.attributes;
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
    const mesh = new Mesh(ground, new MeshBasicMaterial({ color: 0x0b0d0f, alphaMap: floor, transparent: true, opacity: 0.86, depthWrite: false, toneMapped: false, dithering: true }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.002;
    return mesh;
  }

  // 등의 자리는 모델에서 잰다. 높이가 다른 등이 여럿이면 넓이가 가장 큰 높이를 고르고, 좌우로 이어진 등은 절반씩 나눠 본다.
  measureLamps(nodes) {
    this.lamps = {};
    for (const kind of ["head", "tail"]) {
      const head = kind === "head";
      const facing = head ? 1 : -1;
      const box = lampBox(nodes.filter(({ material }) => material.name === `light_${kind}`), facing) ?? new Box3(new Vector3(0.5, 0.55, 0), new Vector3(0.7, 0.7, 0)).translate(new Vector3(0, 0, facing * 0.48 * this.spec.size[2]));
      const at = box.getCenter(new Vector3()).setZ(head ? box.max.z : box.min.z);
      const color = head ? 0xfff1dc : 0xff1a0c;
      const pool = floorLight({ color, gap: at.x * 2, ...(head ? { reach: 15, spread: 0.2, power: 0.62 } : { reach: 3.4, spread: 0.5, power: 0.26 }) });
      pool.position.set(0, 0.006, at.z - facing * 0.25);
      if (!head) pool.rotation.y = Math.PI;
      this.root.add(pool);
      const wide = box.max.x - box.min.x;
      const flares = [1, -1].map((side) => {
        const light = flare({ color, size: [wide + (head ? 1.25 : 0.55), head ? 1.4 : 0.62], facing });
        light.position.set(at.x * side, at.y, at.z);
        this.chassis.add(light);
        return light;
      });
      this.lamps[kind] = [pool, ...flares];
      if (!head) continue;
      for (const side of [1, -1]) {
        const grown = box.clone().expandByScalar(0.06);
        if (side < 0) grown.set(new Vector3(-grown.max.x, grown.min.y, grown.min.z), new Vector3(-grown.min.x, grown.max.y, grown.max.z));
        this.parts.push({ kind: "lamp", node: this.chassis, box: grown, seen: (eye) => eye.z > at.z * 0.6 });
      }
    }
  }

  sortParts(model) {
    for (const node of [...model.children]) {
      const [kind, where] = node.name.split("_");
      if (kind === "wheel") {
        this.root.add(node);
        const front = where[0] === "f";
        // 꺾인 채로 만든 앞바퀴는 그 각도를 따로 떼어 둔다. 전시할 때는 그대로, 달릴 때는 핸들을 따른다.
        const aim = front ? 2 * Math.atan2(node.quaternion.y, node.quaternion.w) : 0;
        const rest = node.quaternion.clone().premultiply(turn.setFromAxisAngle(Y, -aim));
        if (front) this.aim = aim;
        const radius = node.position.y; // 바퀴는 바닥에 닿아 있으니 축의 높이가 곧 반지름이다
        this.wheels.push({ node, rest, radius, front });
        const side = Math.sign(node.position.x);
        this.parts.push({ kind: "wheel", node: this.root, box: new Box3().setFromCenterAndSize(node.position, new Vector3(0.34, radius * 2, radius * 2)), seen: (eye) => eye.x * side > 0.4 });
      } else {
        if (kind === "door") {
          const side = where === "l" ? 1 : -1;
          this.doors.push({ node, rest: node.quaternion.clone(), side });
          const box = new Box3().setFromObject(node).translate(node.position.clone().negate());
          this.parts.push({ kind: "door", node, box, seen: (eye) => eye.x * side > 0.4 });
        }
        if (kind === "steer") this.handle = { node, rest: node.quaternion.clone(), axis: new Vector3(...node.userData.axis) };
        if (kind === "needle") this.needles.push(node);
        this.chassis.add(node);
      }
    }
    this.steer = this.now.steer = this.aim;
    const front = this.wheels.find((wheel) => wheel.front).node.position;
    const rear = this.wheels.find((wheel) => !wheel.front).node.position;
    this.axles = { front: front.z, rear: rear.z, track: Math.abs(rear.x) };
  }

  // ---- 바꾸기

  paint(paint, { instant = false } = {}) {
    if (paint.id === this.paintId) return;
    this.paintId = paint.id;
    const edge = this.spec.size[2] / 2 + 0.4;
    const { metal = 0.35, rough = 0.42 } = paint;
    for (const material of this.materials) {
      if (!PAINT.test(material.name)) continue;
      this.sweep.paintFrom.value.copy(material.color);
      material.color.set(paint.color);
      if (material.name === "paint") Object.assign(material, { metalness: metal, roughness: rough });
    }
    this.coat.coatMetal.value = metal;
    this.coat.coatRough.value = rough;
    this.now.paint = instant ? -edge : edge;
    this.vel.paint = 0;
    this.sweep.paintAt.value = instant ? PAINTED : edge;
  }

  setCabin(inside) {
    this.inside = inside;
    for (const material of this.materials) {
      if (material.name.startsWith("glass")) material.opacity = inside ? 0.08 : 0.42;
    }
    this.shade();
  }

  // 음영은 문을 닫은 채로 구웠으니 문이 열리는 만큼 문 안쪽 음영을 걷어 낸다.
  shade() {
    for (const material of this.materials) {
      const { shade, onDoor } = material.userData;
      if (shade) shade.value = (this.inside ? 0.7 : 1) * (onDoor ? 1 - 0.75 * this.now.door : 1);
    }
  }

  // 비탈진 길에서는 바닥에 비친 전조등 빛을 코스가 대신 그린다. 평평한 판이라 길에 파묻히기 때문이다.
  setAloft(aloft) {
    this.aloft = aloft;
  }

  // level: 전조등과 계기판(0~1), brake: 브레이크등(0~1), reverse: 후진등(0 또는 1)
  setLights(level, { brake = 0, reverse = 0 } = {}) {
    const tail = Math.max(level * 0.6, brake);
    for (const material of this.materials) {
      const { glow, boost } = material.userData;
      if (material.name === "light_head") material.emissiveIntensity = glow + level * 2.6 * boost;
      if (material.name === "light_back") material.emissiveIntensity = glow + reverse * 1.4 * boost;
      if (material.name === "light_tail") material.emissiveIntensity = glow + tail * 1.2 * boost;
      if (material.name === "gauge") material.emissiveIntensity = level;
      if (material.name === "screen_ui") material.emissiveIntensity = glow + level * 0.8;
    }
    for (const [kind, value] of [["head", level], ["tail", tail]]) {
      this.lamps[kind].forEach((light, i) => {
        light.visible = value > 0.004 && !(this.aloft && kind === "head" && !i);
        // 밝은 바닥에서는 바닥에 비친 불빛(맨 앞)이 거의 보이지 않아야 한다.
        light.material.uniforms.level.value = value * (i ? 1 : 0.2 + 0.8 * level);
      });
    }
  }

  // 화면의 한 점에서 쏜 선이 닿는 부분. 삼각형 대신 상자로 재서 마우스를 움직일 때마다 불러도 가볍다.
  pick(raycaster) {
    let best = null;
    let near = Infinity;
    const eye = this.root.worldToLocal(raycaster.ray.origin.clone());
    for (const { kind, node, box, seen } of this.parts) {
      if (!seen(eye)) continue;
      ray.copy(raycaster.ray).applyMatrix4(inverse.copy(node.matrixWorld).invert());
      if (!ray.intersectBox(box, hit)) continue;
      const distance = hit.applyMatrix4(node.matrixWorld).distanceTo(raycaster.ray.origin);
      // 전조등은 작고 차 안쪽에 있어서 문이나 바퀴보다 먼저 고른다
      const order = kind === "lamp" ? distance - 1 : distance;
      if (order < near) [best, near] = [kind, order];
    }
    return best;
  }

  // ---- 움직이기

  // 칠하던 색을 바로 끝낸다.
  dry() {
    this.sweep.paintAt.value = PAINTED;
  }

  // 전시하던 자리에 반듯하게 세운다.
  park() {
    for (const key of ["roll", "steer", "pitch", "lean", "heave"]) this.now[key] = this.vel[key] = 0;
    this.now.steer = this.steer;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.chassis.position.y = 0;
    this.chassis.rotation.set(0, 0, 0);
    this.turnWheels(0);
  }

  arrive(distance) {
    this.park();
    if (!distance) return;
    // 이미 달려오던 차가 서는 것처럼 속도를 가진 채 시작한다.
    this.now.roll = -distance;
    this.vel.roll = distance * 3;
    this.now.pitch = 0.012;
    this.root.position.z = -distance;
  }

  // 전시장에서 스스로 하는 움직임. 아직 움직이는 중이면 true.
  step(dt, calm) {
    const end = -this.spec.size[2] / 2 - 0.4;
    let alive = false;
    let push = 0;

    if (moving(this, "roll", 0)) {
      const before = this.vel.roll;
      spring(this, "roll", 0, 3, dt);
      push = (this.vel.roll - before) / dt;
      this.root.position.z = this.now.roll;
      alive = true;
    }
    if (moving(this, "steer", this.steer)) {
      spring(this, "steer", this.steer, 6, dt);
      alive = true;
    }
    if (alive) this.turnWheels(this.now.roll);

    alive = this.stepDoors(dt, calm) || alive;
    if (this.sweep.paintAt.value !== PAINTED) {
      spring(this, "paint", end, calm ? 40 : 4.2, dt);
      this.sweep.paintAt.value = moving(this, "paint", end) ? this.now.paint : PAINTED;
      alive = true;
    }
    return this.lean(calm ? 0 : push, 0, 0, dt) || alive;
  }

  stepDoors(dt, calm) {
    const goal = this.open ? 1 : 0;
    if (!moving(this, "door", goal)) return false;
    const before = this.now.door;
    spring(this, "door", goal, 5, dt);
    this.turnDoors();
    // 문이 닫히는 순간 차체가 살짝 눌린다.
    if (!calm && goal === 0 && before > 0.02 && this.now.door <= 0.02) this.vel.pitch += 0.05;
    return true;
  }

  // 앞뒤(along), 좌우(across), 위아래(lift)로 받는 힘만큼 차체가 기울고 눌린다. 무른 차일수록 크게, 천천히, 오래 출렁인다.
  lean(along, across, lift, dt, softness = 1) {
    const pitch = clamp(-along * 0.0021 * softness, -0.042, 0.042);
    const roll = clamp(across * 0.0042 * softness, -0.062, 0.062);
    const heave = clamp(-lift * 0.011 * softness, -0.04, 0.04);
    if (!moving(this, "pitch", pitch) && !moving(this, "lean", roll) && !moving(this, "heave", heave)) return false;
    const [slow, still] = [softness ** -0.5, softness ** -0.3];
    sway(this, "pitch", pitch, 10 * slow, 0.34 * still, dt);
    sway(this, "lean", roll, 9 * slow, 0.42 * still, dt);
    sway(this, "heave", heave, 11 * slow, 0.34 * still, dt);
    this.chassis.rotation.set(this.now.pitch, 0, this.now.lean);
    this.chassis.position.y = this.now.heave - Math.abs(this.now.lean) * 0.25;
    return true;
  }

  // 기운 차체에 떨림을 얹는다.
  shudder(angle) {
    this.chassis.rotation.z = this.now.lean + angle;
  }

  // rolled: 굴러간 거리(m)
  turnWheels(rolled) {
    for (const { node, rest, radius, front } of this.wheels) {
      node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(X, rolled / radius));
      if (front) node.quaternion.premultiply(turn.setFromAxisAngle(Y, this.now.steer));
    }
    const { node, rest, axis } = this.handle;
    node.quaternion.copy(rest).premultiply(turn.setFromAxisAngle(axis, this.now.steer * GEARING));
  }

  turnDoors() {
    for (const { node, rest, side } of this.doors) node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(Y, -side * this.now.door * this.spec.doorAngle));
    this.shade();
  }
}
