// 스튜디오 조명과 불빛. 이미지 파일을 받지 않고 모두 코드로 만든다.
import {
  AddEquation,
  BackSide,
  BoxGeometry,
  Color,
  CustomBlending,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  Vector2,
  ZeroFactor,
} from "three";

// [밝기, 크기, 자리, 색]. 첫 줄은 방 전체라서 안쪽 면을 그린다. 차의 왼쪽이 +x, 앞이 +z다.
const DAY = {};
// 흰 스튜디오: 천장의 큰 등이 지붕 선을 따라 흐른다.
DAY.studio = [
  [0.4, [26, 12, 26], [0, 5, 0]],
  [0.2, [26, 0.1, 26], [0, -0.9, 0]],
  [7.4, [4.4, 0.1, 15], [0, 9.6, 0]],
  [1.5, [0.1, 4.2, 17], [-12, 5.6, 0]],
  [1.2, [0.1, 4.2, 17], [12, 5.6, 0]],
  [1.5, [15, 3.4, 0.1], [0, 5.6, 12]],
  [0.9, [15, 3.4, 0.1], [0, 5.6, -12]],
  ...[-11.6, 11.6].flatMap((at) => [[0.07, [0.2, 1.7, 23], [at, 1, 0]], [0.07, [23, 1.7, 0.2], [0, 1, at]]]),
];
// 늦은 오후의 들판: 낮은 해가 왼쪽 앞에서 비추고, 붉은 흙이 차 아래를 물들인다.
DAY.dusk = [
  [0.46, [26, 12, 26], [0, 5, 0], 0xc9d6dc],
  [0.34, [26, 0.1, 26], [0, -0.9, 0], 0xb6b1aa],
  [5.2, [5, 0.1, 16], [-1, 9.6, 0], 0xeef4f6],
  [6.4, [0.1, 2.5, 8], [12, 3.7, 5], 0xffb878],
  [2.2, [8, 1.7, 0.1], [6, 3.2, 12], 0xffc48c],
  [0.8, [0.1, 3.4, 17], [-12, 5.2, 0], 0xb9cbd6],
  [0.8, [15, 2.8, 0.1], [0, 5, -12], 0xc4d0d6],
  ...[-11.6, 11.6].flatMap((at) => [[0.42, [0.2, 1.7, 23], [at, 0.6, 0], 0xb4b1ab], [0.42, [23, 1.7, 0.2], [0, 0.6, at], 0xb4b1ab]]),
];
// 해가 진 뒤의 콘크리트: 가는 등 두 줄과, 앞쪽 지평선에 남은 노을 한 줄
DAY.concrete = [
  [0.36, [26, 12, 26], [0, 5, 0], 0xb9c4cc],
  [0.12, [26, 0.1, 26], [0, -0.9, 0]],
  ...[-2.3, 2.3].map((at) => [9.5, [0.9, 0.1, 17], [at, 9.4, 0], 0xeaf3ff]),
  [1.5, [0.1, 2.6, 17], [-12, 5.2, 0], 0xcfdde8],
  [1.5, [0.1, 2.6, 17], [12, 5.2, 0], 0xcfdde8],
  [2.6, [0.1, 0.42, 20], [11.9, 2.1, 0], 0xff9a5c],
  [2.6, [20, 0.42, 0.1], [0, 2.1, 11.9], 0xff9a5c],
  [0.8, [15, 2.4, 0.1], [0, 5, -12], 0xcfdde8],
  ...[-11.6, 11.6].flatMap((at) => [[0.05, [0.2, 1.7, 23], [at, 0.6, 0]], [0.05, [23, 1.7, 0.2], [0, 0.6, at]]]),
];
// 맑은 아침: 하늘 전체가 넓고 고르게 비춘다.
DAY.morning = [
  [0.5, [26, 12, 26], [0, 5, 0], 0xd6e6ee],
  [0.26, [26, 0.1, 26], [0, -0.9, 0], 0xd8dcdc],
  [4.6, [11, 0.1, 17], [0, 9.6, 0], 0xf4fbff],
  [1.7, [0.1, 3.6, 17], [12, 5.6, 0], 0xfff3df],
  [1, [0.1, 3.6, 17], [-12, 5.6, 0], 0xcfe8f6],
  [1.3, [15, 3, 0.1], [0, 5.6, 12], 0xfff6e8],
  [0.9, [15, 3, 0.1], [0, 5.6, -12], 0xcfe8f6],
  ...[-11.6, 11.6].flatMap((at) => [[0.12, [0.2, 1.7, 23], [at, 0.8, 0], 0xa3acac], [0.12, [23, 1.7, 0.2], [0, 0.8, at], 0xa3acac]]),
];
// 가을 아침의 산길: 옅은 하늘, 오른쪽 앞의 낮은 해, 둘레를 두른 숲. 해의 방향은 pass.js와 같다.
DAY.pass = [
  [0.62, [26, 12, 26], [0, 5, 0], 0xb4cbdc],
  [0.2, [26, 0.1, 26], [0, -0.9, 0], 0x8a8474],
  [2.3, [18, 0.1, 18], [0, 9.6, 0], 0xcfe2f0],
  [46, [1.5, 1.5, 1.5], [-7.7, 4.9, 6.4], 0xffd9a0],
  [2.1, [13, 3.4, 0.1], [-4, 4.6, 12], 0xffe9cd],
  [1.9, [0.1, 3.4, 13], [-12, 4.6, 4], 0xffe9cd],
  [1.0, [0.1, 2.6, 18], [12, 4.4, 0], 0xd3e2ea],
  [0.9, [15, 2.6, 0.1], [0, 4.4, -12], 0xd3e2ea],
  ...[-11.5, 11.5].flatMap((at) => [-9, -5.5, -1.5, 3, 7.5].flatMap((along, i) => [
    [0.1, [0.2, 1.8 + (i % 3) * 0.7, 2.6], [at, 0.4, along], i % 2 ? 0x8a5a2c : 0x3c4a30],
    [0.1, [2.6, 1.6 + ((i + 1) % 3) * 0.7, 0.2], [along, 0.4, at], i % 2 ? 0x3c4a30 : 0x8a5a2c],
  ])),
];
// 해가 기운 황무지: 왼쪽 앞의 낮고 붉은 해, 넓은 하늘, 아래에서 되비치는 붉은 흙. 해의 방향은 dust.js와 같다.
DAY.dust = [
  [0.52, [26, 12, 26], [0, 5, 0], 0xa9c2d2],
  [0.42, [26, 0.1, 26], [0, -0.9, 0], 0xa35a36],
  [1.7, [20, 0.1, 20], [0, 9.6, 0], 0xbcd3e2],
  [58, [1.4, 1.4, 1.4], [8.6, 4.6, 4.6], 0xffb468],
  [2.7, [0.1, 2.6, 15], [12, 3.4, 4], 0xffc58a],
  [1.9, [15, 2.4, 0.1], [4, 3.2, 12], 0xffcf9c],
  [0.9, [0.1, 2.2, 18], [-12, 3.2, 0], 0xe2d2c4],
  [0.8, [15, 2.2, 0.1], [0, 3.2, -12], 0xe2d2c4],
  ...[-11.6, 11.6].flatMap((at) => [[0.3, [0.2, 1.5, 23], [at, 0.2, 0], 0x9c5434], [0.3, [23, 1.5, 0.2], [0, 0.2, at], 0x9c5434]]),
];
// 비 갠 도심: 머리 위로 늘어선 가로등, 양옆의 간판과 가게 불빛, 서쪽에 남은 노을
DAY.city = [
  [0.5, [26, 12, 26], [0, 5, 0], 0x7d92c4],
  [0.22, [26, 0.1, 26], [0, -0.9, 0], 0x74727e],
  [1.9, [22, 0.1, 22], [0, 10, 0], 0x8ea6dc],
  ...[-9, -3, 3, 9].flatMap((at) => [[46, [0.6, 0.12, 1.7], [3.4, 8.4, at], 0xffc98a], [46, [0.6, 0.12, 1.7], [-3.4, 8.4, at + 2.5], 0xffc98a]]),
  [2.6, [0.1, 1.7, 21], [12, 1.7, 0], 0xffd9a8],
  [2.6, [0.1, 1.7, 21], [-12, 1.7, 0], 0xffd9a8],
  ...[[12, -8, 0xff3a2c], [12, -2, 0xd8e8ff], [12, 5, 0x3c78ff], [-12, -6, 0xffb43a], [-12, 1, 0xff4a90], [-12, 7, 0xd8e8ff]].map(([x, z, color]) => [6.5, [0.1, 1.1, 3], [x, 3.6, z], color]),
  [2.6, [20, 1.8, 0.1], [0, 2.2, 12], 0xf09a70],
  [1.4, [20, 2.6, 0.1], [0, 2.6, -12], 0x9db2e0],
];
// 맑은 아침의 바닷가: 오른쪽 앞의 해, 푸른 하늘, 오른쪽의 물빛과 왼쪽의 흰 집들. 해의 방향은 coast.js와 같다.
DAY.coast = [
  [0.78, [26, 12, 26], [0, 5, 0], 0xd0dcdf],
  [0.34, [26, 0.1, 26], [0, -0.9, 0], 0xa7a496],
  [2.3, [20, 0.1, 20], [0, 9.8, 0], 0xd2e4ee],
  [50, [1.5, 1.5, 1.5], [-6.6, 6.2, 5], 0xfff0d2],
  [2.3, [0.1, 2.6, 20], [-12, 4.4, 2], 0xe9f5fb],
  [1.9, [18, 2.4, 0.1], [0, 4.6, 12], 0xeef5f6],
  [1.5, [16, 2.4, 0.1], [0, 4.4, -12], 0xe6ecec],
  [0.5, [0.2, 1.1, 23], [-11.6, 0.4, 0], 0x3f8aa0],
  ...[-9, -5, -1, 3, 7].map((along, i) => [0.95, [0.2, 2.6 + (i % 2) * 0.9, 2.9], [11.6, 1.6, along], [0xf2efe6, 0xc9dde0, 0xf4e6cf, 0xe8c9b6, 0xf2f2ee][i]]),
];
// 밤에는 가는 등만 남겨 차의 선을 따라 빛이 흐르게 한다.
const NIGHT = [
  [0.012, [26, 12, 26], [0, 5, 0]],
  [0.01, [26, 0.1, 26], [0, -0.9, 0]],
  ...[-2.7, 2.7].map((at) => [11, [0.34, 0.1, 17], [at, 8.6, 0]]),
  ...[-12, 12].map((at) => [1.7, [0.1, 0.5, 15], [at, 2.7, 0]]),
  [1.3, [11, 0.4, 0.1], [0, 3.4, 12]],
  [0.9, [11, 0.4, 0.1], [0, 3.4, -12]],
];

function bake(renderer, lamps) {
  const room = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  lamps.forEach(([level, size, at, color = 0xffffff], i) => {
    const lamp = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(level), ...(i === 0 && { side: BackSide }) }));
    lamp.scale.set(...size);
    lamp.position.set(...at);
    room.add(lamp);
  });
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.014, 0.1, 60, { size: 512 });
  pmrem.dispose();
  box.dispose();
  room.traverse((node) => node.material?.dispose());
  return target;
}

export class Studio {
  constructor(renderer) {
    this.renderer = renderer;
    this.kind = "studio";
    this.renew();
  }

  // 다음 차의 낮 조명을 미리 굽는다. 차가 바뀌는 순간에 굽는 일까지 몰리지 않게 한다.
  brew(kind) {
    if (kind === this.next?.kind) return;
    this.next?.day.dispose();
    this.next = kind === this.kind ? null : { kind, day: bake(this.renderer, DAY[kind]) };
  }

  // 한 장이 커서(약 25MB) 쓰던 조명은 버린다. 곧 돌아올 조명이면 keep으로 남겨 둔다.
  use(kind, { keep = false } = {}) {
    this.brew(kind);
    if (!this.next) return;
    const old = { kind: this.kind, day: this.day };
    if (!keep) old.day.dispose();
    Object.assign(this, this.next, { next: keep ? old : null });
  }

  // GPU에 올려 둔 것이 사라졌을 때도 다시 부른다.
  renew() {
    this.next = null;
    this.day = bake(this.renderer, DAY[this.kind]);
    this.night = bake(this.renderer, NIGHT);
  }
}

// ---- 불빛: 뒤 배경(CSS)에 빛을 더하기만 하고 가리지 않는 재질
export const glowing = {
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: ZeroFactor,
  blendDstAlpha: OneFactor,
};
const NOISE = "float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; }";

// 바닥에 비치는 불빛. 두 등에서 앞(+z)으로 퍼진다.
export function floorLight({ color, gap, reach, spread, power }) {
  const width = gap + reach * spread * 2.4;
  const geometry = new PlaneGeometry(width, reach).rotateX(-Math.PI / 2).translate(0, 0, reach / 2);
  const material = new ShaderMaterial({
    ...glowing,
    uniforms: { level: { value: 0 }, color: { value: new Color(color) }, shape: { value: new Vector2(gap / 2, spread) }, reach: { value: reach }, power: { value: power } },
    vertexShader: "varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float level, reach, power; uniform vec3 color; uniform vec2 shape; varying vec2 at;
      ${NOISE}
      float beam(float x) {
        float side = (at.x - x) / (0.16 + at.y * shape.y);
        float far = at.y / reach;
        return exp(-side * side * 1.7) * smoothstep(0.0, 0.09, far) * pow(1.0 - far, 1.7) / (0.35 + far * 2.2);
      }
      void main() {
        float light = (beam(-shape.x) + beam(shape.x)) * power * level;
        gl_FragColor = vec4(max(vec3(0.0), color * light + noise(gl_FragCoord.xy) / 160.0 * step(0.003, light)), 0.0);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 1;
  return mesh;
}

// 등 앞에 번지는 빛. 늘 카메라를 보고, 등을 마주 볼수록 밝다.
export function flare({ color, size, facing }) {
  const material = new ShaderMaterial({
    ...glowing,
    uniforms: { level: { value: 0 }, color: { value: new Color(color) }, size: { value: new Vector2(...size) }, facing: { value: facing } },
    vertexShader: `
      uniform vec2 size; uniform float facing; varying vec2 at; varying float seen;
      void main() {
        at = position.xy * 2.0;
        vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 ahead = normalize((modelViewMatrix * vec4(0.0, 0.0, facing, 0.0)).xyz);
        seen = max(0.0, dot(ahead, normalize(-center.xyz)));
        center.xyz += normalize(-center.xyz) * 0.12;
        gl_Position = projectionMatrix * (center + vec4(position.xy * size, 0.0, 0.0));
      }`,
    fragmentShader: `
      uniform float level; uniform vec3 color; varying vec2 at; varying float seen;
      ${NOISE}
      void main() {
        float far = length(at);
        float light = (exp(-far * far * 9.0) * 0.55 + exp(-far * 5.0) * 0.4) * smoothstep(1.0, 0.55, far) * pow(seen, 1.6) * level;
        gl_FragColor = vec4(max(vec3(0.0), color * light + noise(gl_FragCoord.xy) / 160.0 * step(0.003, light)), 0.0);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
