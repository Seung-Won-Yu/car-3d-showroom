// 유령차: 내 최고 기록이 지나간 길을 반투명한 차가 다시 달린다.
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, ShaderMaterial, Vector3 } from "three";
import { mix, paced, smooth, wrap } from "./motion.js";

const EVERY = 0.1; // 자리를 적는 간격(초)
const GRID = 0.045; // 차체를 이만큼 크기의 칸으로 뭉쳐 가볍게 만든다(m)
const DIM = new Color(0x4c7186);
const LIT = new Color(0x9fd0e8);
const round = (value, digits) => Number(value.toFixed(digits));

// 달리는 동안 지나간 자리를 적는다. [x, z, 방향, x, z, 방향, …]
export class Trail {
  constructor() {
    this.path = [];
  }

  note(time, { x, z, heading }) {
    if (time < (this.path.length / 3) * EVERY) return;
    this.path.push(round(x, 2), round(z, 2), round(heading, 3));
  }
}

export const isTrail = (path) => Array.isArray(path) && path.length >= 30 && path.length % 3 === 0 && path.every(Number.isFinite);

// 시간에 맞는 자리. 다 달렸으면 null
export function along(path, time) {
  const at = time / EVERY;
  const i = Math.floor(at);
  if (i < 0 || (i + 1) * 3 >= path.length) return null;
  const [ax, az, ah, bx, bz, bh] = path.slice(i * 3, i * 3 + 6);
  const t = at - i;
  return { x: mix(ax, bx, t), z: mix(az, bz, t), heading: ah + wrap(bh - ah) * t };
}

// 칸에 맞추느라 생긴 계단을 이웃한 점의 가운데로 조금씩 옮겨 다린다.
function iron(place, index) {
  const count = place.length / 3;
  for (let round = 0; round < 3; round += 1) {
    const sum = new Float32Array(place.length);
    const near = new Uint16Array(count);
    for (let i = 0; i < index.length; i += 3) {
      for (let k = 0; k < 3; k += 1) {
        const [a, b] = [index[i + k], index[i + ((k + 1) % 3)]];
        for (let j = 0; j < 3; j += 1) {
          sum[a * 3 + j] += place[b * 3 + j];
          sum[b * 3 + j] += place[a * 3 + j];
        }
        near[a] += 1;
        near[b] += 1;
      }
    }
    for (let i = 0; i < count; i += 1) for (let j = 0; j < 3; j += 1) if (near[i]) place[i * 3 + j] = mix(place[i * 3 + j], sum[i * 3 + j] / near[i], 0.6);
  }
  return place;
}

// 겉면을 칸마다 점 하나로 뭉친다. 수십만 면이 몇천 면으로 줄어 휴대폰에서도 부담이 없다.
// 한 번에 다 하면 화면이 잠깐 멈추므로 몇 밀리초씩 끊어서 한다.
async function melt({ shell }) {
  const spots = new Map();
  const place = []; // 칸마다 들어온 점의 자리를 모두 더한 값
  const count = []; // 칸마다 들어온 점의 수
  const index = [];
  const at = new Vector3();
  const rest = paced();
  for (const { geometry, matrix } of shell) {
    const { position } = geometry.attributes;
    const ids = new Int32Array(position.count);
    for (let i = 0; i < position.count; i += 1) {
      if (i % 900 === 0) await rest();
      at.fromBufferAttribute(position, i).applyMatrix4(matrix);
      const key = ((Math.round(at.x / GRID) + 512) * 1024 + Math.round(at.y / GRID) + 512) * 1024 + Math.round(at.z / GRID) + 512;
      let id = spots.get(key);
      if (id === undefined) {
        id = count.length;
        spots.set(key, id);
        place.push(0, 0, 0);
        count.push(0);
      }
      place[id * 3] += at.x;
      place[id * 3 + 1] += at.y;
      place[id * 3 + 2] += at.z;
      count[id] += 1;
      ids[i] = id;
    }
    const seen = new Set();
    const list = geometry.index;
    for (let i = 0; i < list.count; i += 3) {
      if (i % 900 === 0) await rest();
      const [a, b, c] = [ids[list.getX(i)], ids[list.getX(i + 1)], ids[list.getX(i + 2)]];
      if (a === b || b === c || c === a) continue;
      const key = [a, b, c].sort((x, y) => x - y).join();
      if (seen.has(key)) continue;
      seen.add(key);
      index.push(a, b, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(iron(Float32Array.from(place, (sum, i) => sum / count[Math.floor(i / 3)]), index), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function haze(depthOnly) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: depthOnly,
    colorWrite: !depthOnly,
    toneMapped: false,
    side: 2,
    uniforms: { level: { value: 0 }, color: { value: DIM.clone() } },
    vertexShader: `varying vec3 facing; varying vec3 eye;
      void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); facing = normalMatrix * normal; eye = -at.xyz; gl_Position = projectionMatrix * at; }`,
    fragmentShader: `varying vec3 facing; varying vec3 eye; uniform float level; uniform vec3 color;
      void main() {
        float edge = 1.0 - abs(dot(normalize(facing), normalize(eye)));
        gl_FragColor = vec4(color, level * mix(0.26, 0.62, edge * edge));
      }`,
  });
}

export class Ghost {
  constructor() {
    this.root = new Group();
    this.root.visible = false;
    this.shapes = new Map();
    this.dressed = false;
    // 앞을 가린 면만 남기려고 깊이를 먼저 그린다. 그래야 겹친 면이 얼룩지지 않는다.
    this.layers = [haze(true), haze(false)].map((material, i) => {
      const mesh = new Mesh(new BufferGeometry(), material);
      mesh.renderOrder = 3 + i;
      this.root.add(mesh);
      return mesh;
    });
  }

  // 한가할 때 미리 만들어 두고, 다 되면 입힌다.
  shape(car) {
    const { id } = car.spec;
    if (!this.shapes.has(id)) this.shapes.set(id, melt(car));
    return this.shapes.get(id);
  }

  async wear(car) {
    this.wearer = car;
    this.dressed = false;
    const geometry = await this.shape(car);
    if (this.wearer !== car) return;
    for (const mesh of this.layers) mesh.geometry = geometry;
    this.dressed = true;
  }

  hide() {
    this.root.visible = false;
  }

  // 앞서 달릴 때만 보인다. 겹치거나 뒤에 있으면 내 차를 가려서 지도에만 남긴다.
  // lit: 어두운 배경에서는 밝게 그린다(0~1)
  follow(path, time, { x, z, heading }, lit, course) {
    const at = path && along(path, time);
    this.at = at;
    if (!at) return this.hide();
    const level = smooth((at.x - x) * Math.sin(heading) + (at.z - z) * Math.cos(heading), 1.5, 5);
    this.root.visible = this.dressed && level > 0.01;
    this.root.position.set(at.x, 0, at.z);
    course.settle(this.root, at.heading, course.route.find(at.x, at.z));
    const { uniforms } = this.layers[1].material;
    uniforms.level.value = level;
    uniforms.color.value.copy(DIM).lerp(LIT, lit);
  }
}
