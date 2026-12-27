// 길마다 다른 빛과 차의 불빛. 이미지 파일을 받지 않고 모두 코드로 만든다.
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
  ...[[12, -8, 0xff3a2c], [12, -2, 0xd8e8ff], [12, 5, 0x7f9ce6], [-12, -6, 0xffb43a], [-12, 1, 0xff4a90], [-12, 7, 0xd8e8ff]].map(([x, z, color]) => [5, [0.1, 1.1, 3], [x, 3.6, z], color]),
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
  ...[-12, 12].map((at) => [2.4, [0.1, 0.9, 17], [at, 1.9, 0]]),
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
    this.kind = null;
    this.next = null;
    this.night = bake(renderer, NIGHT);
  }

  // 다음 차의 낮 조명을 미리 굽는다. 차가 바뀌는 순간에 굽는 일까지 몰리지 않게 한다.
  brew(kind) {
    if (kind === this.next?.kind) return;
    this.next?.day.dispose();
    this.next = kind === this.kind ? null : { kind, day: bake(this.renderer, DAY[kind]) };
  }

  // 한 장이 커서(약 25MB) 쓰던 조명은 버린다.
  use(kind) {
    this.brew(kind);
    if (!this.next) return;
    this.day?.dispose();
    Object.assign(this, this.next, { next: null });
  }

  // GPU에 올려 둔 것이 사라졌을 때도 다시 부른다.
  renew() {
    this.next = null;
    if (this.kind) this.day = bake(this.renderer, DAY[this.kind]);
    this.night = bake(this.renderer, NIGHT);
  }
}

// ---- 불빛: 뒤 배경(CSS)에 빛을 더하기만 하고 가리지 않는 재질
const glowing = {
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
