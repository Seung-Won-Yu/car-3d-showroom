// 길에 놓인 물건: 게이트의 고깔과 길가의 드럼통, 상자, 타이어, 부표. 모양과 놓는 자리를 정하고 그린다. 움직임은 tumble.js가 맡는다.
import { BoxGeometry, BufferAttribute, Color, InstancedMesh, LatheGeometry, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp } from "./motion.js";
import { aside } from "./route.js";

const TAU = Math.PI * 2;
const NEAR = 130; // 이보다 먼 물건은 작아서 그리지 않는다(m)

// ---- 모양. 모두 바닥이 y=0이고, 그릴 때 무게 중심(middle)만큼 내린다

// 칸마다 색이 다른 물레 모양. rows는 [반지름, 높이, 색]
const lathe = (rows, around = 18) => {
  const shape = new LatheGeometry(rows.map(([x, y]) => new Vector2(x, y)), around);
  const color = new Float32Array(shape.attributes.position.count * 3);
  for (let i = 0; i < color.length / 3; i += 1) rows[i % rows.length][2].toArray(color, i * 3);
  shape.setAttribute("color", new BufferAttribute(color, 3));
  return shape;
};
const tint = (shape, color) => {
  const flat = new Float32Array(shape.attributes.position.count * 3);
  for (let i = 0; i < flat.length; i += 3) color.toArray(flat, i);
  return shape.setAttribute("color", new BufferAttribute(flat, 3));
};
const block = ([w, h, d], [x, y, z], color) => tint(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), color);
const ring = (radius, y, count) => Array.from({ length: count }, (_, i) => new Vector3(Math.sin((i / count) * TAU) * radius, y, Math.cos((i / count) * TAU) * radius));
const corners = (w, h, d) => [-1, 1].flatMap((x) => [0, 1].flatMap((y) => [-1, 1].map((z) => new Vector3((x * w) / 2, y * h, (z * d) / 2))));
const round = (radius, high) => [(3 * radius ** 2 + high ** 2) / 12, radius ** 2 / 2, (3 * radius ** 2 + high ** 2) / 12];
const square = (w, h, d) => [(h * h + d * d) / 12, (w * w + d * d) / 12, (w * w + h * h) / 12];

const [ORANGE, WHITE, RUBBER, SHADE, PLAIN] = [0xe2470b, 0xf2f2ee, 0x1a1b1c, 0x9a9a9a, 0xffffff].map((hex) => new Color(hex));
const [TAPE, LABEL] = [[1.5, 1.55, 1.5], [2.6, 3.4, 5]].map((rgb) => new Color(...rgb)); // 상자 색에 곱해 더 밝게 보인다

// size: 어림한 반지름, wide: 다른 물건과 닿는 반지름, bounce: 바닥에서 튀는 정도, heft: 차 무게에 견준 무게, tones: 번갈아 칠하는 색, loud: 부딪히는 소리의 높이
const KINDS = {
  cone: {
    middle: 0.13, size: 0.15, wide: 0.14, bounce: 0.25, heft: 0.004, inertia: [0.02, 0.014, 0.02], shadow: 0.62, loud: 196, tones: [0xffffff],
    points: [...ring(0.17, 0, 8), ...ring(0.085, 0.19, 5), new Vector3(0, 0.52, 0)],
    make: () => lathe([[0.17, 0, ORANGE], [0.17, 0.035, ORANGE], [0.115, 0.04, ORANGE], [0.085, 0.19, ORANGE], [0.085, 0.19, WHITE], [0.058, 0.34, WHITE], [0.058, 0.34, ORANGE], [0.024, 0.52, ORANGE], [0, 0.52, ORANGE]]),
  },
  // 공사하는 길에 세우는 통
  barrel: {
    middle: 0.42, size: 0.29, wide: 0.27, bounce: 0.22, heft: 0.01, inertia: round(0.26, 0.95), shadow: 0.95, loud: 130, tones: [0xffffff],
    points: [...ring(0.27, 0, 9), ...ring(0.2, 0.96, 7)],
    make: () => lathe([[0.31, 0, RUBBER], [0.31, 0.07, RUBBER], [0.27, 0.08, RUBBER], [0.268, 0.08, ORANGE], [0.255, 0.27, ORANGE], [0.255, 0.27, WHITE], [0.243, 0.42, WHITE], [0.243, 0.42, ORANGE], [0.23, 0.57, ORANGE], [0.23, 0.57, WHITE], [0.218, 0.72, WHITE], [0.218, 0.72, ORANGE], [0.205, 0.9, ORANGE], [0.15, 0.96, ORANGE], [0, 0.96, ORANGE]], 20),
  },
  drum: {
    middle: 0.44, size: 0.31, wide: 0.29, bounce: 0.16, heft: 0.022, inertia: round(0.29, 0.88), shadow: 0.95, loud: 92, tones: [0x7d3a1c, 0x2f5a63, 0x8a5a1e, 0x6b2f1c],
    points: [...ring(0.29, 0, 9), ...ring(0.29, 0.88, 9)],
    make: () => lathe([[0.27, 0.02, SHADE], [0.29, 0, PLAIN], [0.295, 0.03, PLAIN], [0.283, 0.05, PLAIN], [0.283, 0.27, PLAIN], [0.297, 0.29, PLAIN], [0.297, 0.31, PLAIN], [0.283, 0.33, PLAIN], [0.283, 0.56, PLAIN], [0.297, 0.58, PLAIN], [0.297, 0.6, PLAIN], [0.283, 0.62, PLAIN], [0.283, 0.84, PLAIN], [0.295, 0.86, PLAIN], [0.29, 0.88, PLAIN], [0.272, 0.88, PLAIN], [0.27, 0.86, SHADE], [0, 0.86, SHADE]], 22),
  },
  tyre: {
    middle: 0.11, size: 0.2, wide: 0.35, bounce: 0.36, heft: 0.008, inertia: round(0.36, 0.22), shadow: 1.05, loud: 110, tones: [0xffffff],
    points: [...ring(0.31, 0, 8), ...ring(0.36, 0.11, 8), ...ring(0.31, 0.22, 8)],
    make: () => lathe([[0.2, 0.05, RUBBER], [0.22, 0.01, RUBBER], [0.31, 0, RUBBER], [0.355, 0.05, RUBBER], [0.36, 0.11, RUBBER], [0.355, 0.17, RUBBER], [0.31, 0.22, RUBBER], [0.22, 0.21, RUBBER], [0.2, 0.17, RUBBER], [0.2, 0.05, RUBBER]], 24),
  },
  carton: {
    middle: 0.2, size: 0.21, wide: 0.25, bounce: 0.06, heft: 0.003, inertia: square(0.54, 0.4, 0.42), shadow: 0.85, loud: 150, tones: [0x8f7657, 0x84704f, 0x9a8263],
    points: corners(0.54, 0.4, 0.42),
    make: () => mergeGeometries([block([0.54, 0.4, 0.42], [0, 0, 0], PLAIN), block([0.545, 0.405, 0.06], [0, 0, 0], TAPE), block([0.13, 0.09, 0.424], [0.14, 0.24, 0], LABEL)]),
  },
  // 생선이나 병을 담는 플라스틱 상자
  crate: {
    middle: 0.13, size: 0.17, wide: 0.27, bounce: 0.2, heft: 0.003, inertia: square(0.6, 0.3, 0.42), shadow: 0.9, loud: 240, tones: [0x1c4f9c, 0xb8281c, 0xd99a12, 0x1c4f9c, 0x1f7a5a],
    points: corners(0.6, 0.31, 0.42),
    make: () => mergeGeometries([
      block([0.56, 0.02, 0.38], [0, 0, 0], SHADE),
      ...[-1, 1].flatMap((s) => [block([0.56, 0.26, 0.018], [0, 0, 0.181 * s], PLAIN), block([0.018, 0.26, 0.38], [0.271 * s, 0, 0], PLAIN), block([0.6, 0.045, 0.03], [0, 0.26, 0.195 * s], PLAIN), block([0.03, 0.045, 0.42], [0.285 * s, 0.26, 0], PLAIN), block([0.58, 0.02, 0.012], [0, 0.12, 0.196 * s], PLAIN)]),
    ]),
  },
  buoy: {
    middle: 0.23, size: 0.23, wide: 0.23, bounce: 0.4, heft: 0.003, inertia: [0.024, 0.024, 0.024], shadow: 0.75, loud: 170, tones: [0xffffff], round: 0.23,
    points: [],
    make: () => {
      const ball = new SphereGeometry(0.23, 20, 14).translate(0, 0.23, 0);
      const { position } = tint(ball, ORANGE).attributes;
      for (let i = 0; i < position.count; i += 1) if (Math.abs(position.getY(i) - 0.23) < 0.04) WHITE.toArray(ball.attributes.color.array, i * 3);
      return ball;
    },
  },
};

// ---- 놓는 자리 [출발선에서 온 거리, 길 끝에서 바깥으로 떨어진 거리(왼쪽이 +), 물건들]. 물건은 [종류, 길을 따라, 바깥으로, 층]
const line = (kind, count, gap) => Array.from({ length: count }, (_, i) => [kind, i * gap, 0, 0]);
const pile = (kind, wide = 0.62) => [[kind, 0, 0, 0], [kind, wide, 0, 0], [kind, wide * 0.5, 0, 1]];
const PLACES = {
  pass: [[140, -0.36, line("barrel", 3, 2.2)], [246, -0.36, line("barrel", 4, 2)], [432, -0.36, line("barrel", 3, 2.2)], [628, -0.36, line("barrel", 4, 2)]],
  dust: [
    [58, 2.2, [["drum", 0, 0, 0], ["drum", 0.7, 0.2, 0], ["drum", 0.3, 0.75, 0], ["tyre", 1.6, 0.1, 0], ["tyre", 1.6, 0.1, 1]]], [176, -1.9, [["tyre", 0, 0, 0], ["tyre", 0, 0, 1], ["tyre", 0, 0, 2], ["tyre", 0.9, 0.2, 0], ["drum", 2, 0.1, 0]]],
    [330, 1.7, [["drum", 0, 0, 0], ["drum", 1.1, 0.3, 0]]], [455, 2.4, [["drum", 0, 0, 0], ["drum", 0.66, 0, 0], ["tyre", 1.7, -0.2, 0], ["tyre", 1.7, -0.2, 1]]], [560, -1.8, [["tyre", 0, 0, 0], ["tyre", 0, 0, 1], ["drum", 1, 0.1, 0]]], [705, -2, [["drum", 0, 0, 0], ["drum", 0.7, 0.15, 0], ["drum", 1.4, 0, 0]]],
  ],
  city: [
    [48, -0.5, pile("carton", 0.5)], [150, 0.5, [["crate", 0, 0, 0], ["crate", 0, 0, 1], ["carton", 0.7, 0, 0]]], [262, -0.5, [...pile("carton", 0.5), ["carton", 1.5, 0, 0]]], [380, 0.5, pile("crate", 0.5)],
    [470, -0.5, [["carton", 0, 0, 0], ["carton", 0.62, 0, 0]]], [585, 0.5, pile("carton", 0.5)], [690, -0.5, [["crate", 0, 0, 0], ["crate", 0, 0, 1], ["crate", 0.7, 0, 0]]], [772, 0.5, pile("carton", 0.5)],
  ],
  coast: [
    [34, 1.0, [...pile("crate", 0.5), ["buoy", 1.5, 0, 0]]], [58, -1.0, [["crate", 0, 0, 0], ["crate", 0, 0, 1]]], [118, 1.0, [["buoy", 0, 0, 0], ["buoy", 0.55, 0.05, 0], ["crate", 1.2, 0, 0]]], [186, -1.0, pile("crate", 0.5)],
    [262, 1.0, [["buoy", 0, 0, 0], ["buoy", 0.5, 0, 0]]], [402, -1.0, [["crate", 0, 0, 0], ["crate", 0.68, 0, 0]]], [476, 1.0, [...pile("crate", 0.5), ["buoy", 1.5, 0, 0], ["buoy", 2, 0.05, 0]]], [548, -1.0, [["crate", 0, 0, 0], ["crate", 0, 0, 1], ["buoy", 0.7, 0, 0]]],
  ],
};

// 길의 기울기에 맞춰 세운 자세
const UP = new Vector3(0, 1, 0);
const stand = ({ slope, heading }, yaw) => new Quaternion().setFromUnitVectors(UP, new Vector3(-slope * Math.sin(heading), 1, -slope * Math.cos(heading)).normalize()).multiply(new Quaternion().setFromAxisAngle(UP, yaw));
const HIGH = { tyre: 0.222, carton: 0.402, crate: 0.306 }; // 쌓았을 때 한 층의 높이

// 길 위의 한 점에서 길을 따라 gap만큼 더 간 자리. 길의 점은 0.7m마다 있어서, 붙여 놓는 물건은 그 사이를 재야 겹치지 않는다
const further = (spot, gap) => ({ ...spot, x: spot.x + Math.sin(spot.heading) * gap, z: spot.z + Math.cos(spot.heading) * gap, y: spot.y + spot.slope * gap });

// 게이트의 고깔과 길가의 물건들: [{ kind, shape, at, turn, tone, gate }]
export function stockOf(route) {
  const lay = (kind, spot, across, yaw, level, tone, gate) => {
    const { middle, points, ...shape } = KINDS[kind];
    const [x, z] = aside(spot, across);
    const turn = stand(spot, spot.heading + yaw);
    const at = new Vector3(0, middle + level * (HIGH[kind] ?? 0), 0).applyQuaternion(stand(spot, 0)).add(new Vector3(x, spot.y, z));
    return { kind, at, turn, tone, gate, shape: { ...shape, points: points.map((point) => point.clone().setY(point.y - middle)) } };
  };
  const cones = route.gates.flatMap((gate) => [1, -1].map((side) => lay("cone", gate, side * (route.half + 0.15), 0, 0, 0, true)));
  const rest = PLACES[route.name].flatMap(([along, out, items], k) => items.map(([kind, on, off, level], i) => {
    const side = Math.sign(out);
    return lay(kind, further(route.at(along), on), side * (route.half + Math.abs(out) + off), ((k * 7 + i * 5) % 9) * 0.06 - 0.24, level, k + i);
  }));
  return [...cones, ...rest];
}

// 물건들을 종류마다 한 번에 그린다. 색은 길의 전조등 빛을 같이 받는다.
export class Shelf {
  constructor(bodies, look, beam) {
    this.bodies = bodies;
    this.poser = new Object3D();
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { car: look.car, dark: look.dark });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\nuniform vec4 car; varying float vBeam; ${beam}`)
        .replace("#include <project_vertex>", "#include <project_vertex>\nvBeam = beam((instanceMatrix * vec4(transformed, 1.0)).xz, car);");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float dark; varying float vBeam;")
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * vBeam * dark * 1.6;");
    };
    this.racks = [...new Set(bodies.map(({ kind }) => kind))].map((kind) => {
      const { make, middle, tones } = KINDS[kind];
      const members = bodies.filter((body) => body.kind === kind);
      const mesh = new InstancedMesh(make().translate(0, -middle, 0), material, members.length);
      members.forEach(({ tone }, i) => mesh.setColorAt(i, new Color(tones[tone % tones.length])));
      return { mesh, members };
    });
    this.spots = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: "varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 at; void main() { gl_FragColor = vec4(0.04, 0.05, 0.06, 0.55 * smoothstep(1.0, 0.1, length(at))); }",
    }), bodies.length);
    this.spots.renderOrder = -1;
    this.meshes = [...this.racks.map(({ mesh }) => mesh), this.spots];
    for (const mesh of this.meshes) mesh.frustumCulled = false;
  }

  // grown: 나타난 정도(0~1), (x, z): 차가 있는 자리
  show(grown, x, z) {
    const { poser } = this;
    for (const mesh of this.meshes) mesh.visible = grown > 0;
    if (!grown) return;
    const near = ({ at }) => Math.hypot(at.x - x, at.z - z) < NEAR;
    for (const { mesh, members } of this.racks) {
      members.forEach((body, i) => {
        poser.position.copy(body.at);
        poser.quaternion.copy(body.turn);
        poser.scale.setScalar(near(body) ? grown : 0);
        poser.updateMatrix();
        mesh.setMatrixAt(i, poser.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.bodies.forEach((body, i) => {
      const { at, on, turn, kind } = body;
      const { middle, shadow } = KINDS[kind];
      const floor = on.y + (at.x - on.x) * on.slope * Math.sin(on.heading) + (at.z - on.z) * on.slope * Math.cos(on.heading);
      const high = clamp(1 - Math.max(0, at.y - floor - middle) / 1.4, 0, 1);
      poser.position.set(at.x, floor + 0.0025, at.z);
      poser.quaternion.copy(body.awake || body.touched ? stand(on, 0) : turn);
      poser.scale.setScalar(near(body) && high > 0 ? grown * high * shadow : 0);
      poser.updateMatrix();
      this.spots.setMatrixAt(i, poser.matrix);
    });
    this.spots.instanceMatrix.needsUpdate = true;
  }
}

export const voiceOf = (kind) => KINDS[kind].loud;
