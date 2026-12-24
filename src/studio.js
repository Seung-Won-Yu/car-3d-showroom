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

// [밝기, 크기, 자리]. 첫 줄은 방 전체라서 안쪽 면을 그린다.
const DAY = [
  [0.4, [26, 12, 26], [0, 5, 0]],
  [0.2, [26, 0.1, 26], [0, -0.9, 0]],
  [7.4, [4.4, 0.1, 15], [0, 9.6, 0]],
  [1.5, [0.1, 4.2, 17], [-12, 5.6, 0]],
  [1.2, [0.1, 4.2, 17], [12, 5.6, 0]],
  [1.5, [15, 3.4, 0.1], [0, 5.6, 12]],
  [0.9, [15, 3.4, 0.1], [0, 5.6, -12]],
  ...[-11.6, 11.6].flatMap((at) => [[0.07, [0.2, 1.7, 23], [at, 1, 0]], [0.07, [23, 1.7, 0.2], [0, 1, at]]]),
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
  lamps.forEach(([level, size, at], i) => {
    const lamp = new Mesh(box, new MeshBasicMaterial({ color: new Color(level, level, level), ...(i === 0 && { side: BackSide }) }));
    lamp.scale.set(...size);
    lamp.position.set(...at);
    room.add(lamp);
  });
  const pmrem = new PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(room, 0.014, 0.1, 60, { size: 512 });
  pmrem.dispose();
  box.dispose();
  room.traverse((node) => node.material?.dispose());
  return texture;
}

export class Studio {
  constructor(renderer) {
    this.renderer = renderer;
    this.renew();
  }

  // GPU에 올려 둔 것이 사라졌을 때도 다시 부른다.
  renew() {
    this.day = bake(this.renderer, DAY);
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
