// 차가 지나간 자리에 이는 것들. 타이어 연기, 흙먼지, 물보라는 햇빛을 등지면 환하게 빛나고, 낙엽은 떠올랐다가 뒹굴며 내려앉는다.
import { DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, StreamDrawUsage } from "three";
import { repeat } from "./land.js";
import { clamp, smooth } from "./motion.js";

// 정해 둔 개수를 돌려 쓰는 조각들. 자리와 때(born), 밀려나는 거리와 덧붙는 값(push)만 적어 두면 나머지는 셰이더가 움직인다.
class Wake {
  constructor(count, life, material) {
    Object.assign(this, { count, life, next: 0, owed: 0, last: -99 });
    const geometry = repeat(new PlaneGeometry(1, 1), count, { born: new Float32Array(count * 4).fill(-99), push: new Float32Array(count * 4) });
    this.born = geometry.attributes.born.setUsage(StreamDrawUsage);
    this.push = geometry.attributes.push.setUsage(StreamDrawUsage);
    this.mesh = new Mesh(geometry, new ShaderMaterial({ toneMapped: false, ...material }));
    this.mesh.frustumCulled = false;
  }

  // 1초에 rate개씩 새로 낸다. shape(번호)가 돌려주는 자리는 차에서 본 것(왼쪽, 위, 앞)이다. 아직 남은 조각이 있으면 true
  shed(dt, time, rate, { x, z, heading, on }, shape) {
    this.owed = Math.min(6, this.owed + rate * dt);
    const sin = Math.sin(heading), cos = Math.cos(heading);
    while (this.owed >= 1) {
      this.owed -= 1;
      const { at, to, extra } = shape(this.next);
      this.born.setXYZW(this.next, x + sin * at[2] + cos * at[0], on.y + at[1], z + cos * at[2] - sin * at[0], time - Math.random() * dt);
      this.push.setXYZW(this.next, sin * to[2] + cos * to[0], to[1], cos * to[2] - sin * to[0], extra);
      this.next = (this.next + 1) % this.count;
      this.last = time;
      this.born.needsUpdate = this.push.needsUpdate = true;
    }
    return time - this.last < this.life;
  }
}

const PUFF = 2.6; // 한 덩이가 사라지기까지(초)
const PUFF_VERTEX = `
  attribute vec4 born, push; varying vec3 world; varying vec2 at; varying float age, thick, soil; uniform float time;
  void main() {
    age = (time - born.w) / ${PUFF.toFixed(1)};
    float gone = 1.0 - exp(-age * 2.6);
    vec3 middle = born.xyz + push.xyz * gone + vec3(0.5, 0.35, -0.3) * age * age;
    float size = (0.45 + 2.3 * gone) * (0.7 + fract(born.w * 7.3) * 0.6);
    vec3 eye = cameraPosition - middle;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x));
    float turn = born.w * 40.0;
    at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    world = middle + side * position.x * size * 1.25 + vec3(0.0, position.y * size * 0.8 + size * 0.16, 0.0);
    soil = step(0.0, push.w);
    thick = abs(push.w) * (age < 0.0 || age > 1.0 ? 0.0 : 1.0);
    gl_Position = thick > 0.0 ? projectionMatrix * viewMatrix * vec4(world, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
  }`;
const puff = (air, { road, side = road }) => `
  varying vec3 world; varying vec2 at; varying float age, thick, soil;
  ${air}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    float cloud = texture2D(grain, at * 0.16 + fract(thick * 91.0)).b * 0.7 + texture2D(grain, at * 0.4 - age * 0.05).g * 0.5;
    float body = smoothstep(0.5, 0.08, length(at)) * smoothstep(0.28, 0.85, cloud + 0.12);
    float alpha = thick * body * smoothstep(0.0, 0.016, age) * pow(1.0 - age, 1.4) * smoothstep(0.9, 5.0, far);
    float through = pow(max(0.0, dot(ray / far, SUN)), 3.0);
    vec3 light = ambient(vec3(0.0, -0.4, 0.9)) * 0.95 + sunny() * (0.34 + through * 0.9) + HEAD * beam(world) * dark;
    gl_FragColor = finish(mix(${road}, ${side}, soil) * light, world) * alpha;
  }`;

// 뒷바퀴에서 피어오르는 덩이. colors는 길 위(road)와 길섶(side)에서 이는 것의 색. 하나만 적으면 어디서나 같다
export class Plume extends Wake {
  constructor(look, air, colors) {
    super(240, PUFF, { uniforms: look, vertexShader: PUFF_VERTEX, fragmentShader: puff(air, colors), transparent: true, premultipliedAlpha: true, depthWrite: false });
    this.mesh.renderOrder = 4;
  }

  // slip은 미끄러지는 정도, soft는 길섶을 밟은 정도, always는 곧게 달려도 이는 정도(모두 0~1)
  step(dt, time, state, size, { slip, soft, always }) {
    const { ahead, across } = state;
    const loose = Math.max(slip, soft, always);
    const rate = loose > 0.02 ? smooth(Math.hypot(ahead, across), 3, 14) * (10 + 85 * loose) : 0;
    return this.shed(dt, time, rate, state, (next) => {
      const side = (next % 2 ? 1 : -1) * size[0] * (0.36 + Math.random() * 0.12);
      const drag = 0.22 + Math.random() * (0.16 + 0.34 * loose); // 차를 따라 끌려가는 정도
      const thick = clamp(0.08 + 0.72 * loose, 0, 1) * (0.7 + Math.random() * 0.3);
      return {
        at: [side, 0.12, -size[2] * (0.32 + Math.random() * 0.12)],
        to: [across * 0.5 + Math.sign(side) * (0.5 + Math.random() * 1.6), 0.25 + Math.random() * 0.75, ahead * drag],
        extra: soft > slip ? thick : -thick, // 부호로 길 위와 길섶을 가른다
      };
    });
  }
}

const FALL = 3.4; // 낙엽 하나가 내려앉아 사라지기까지(초)
const LEAF_VERTEX = `
  attribute vec4 born, push; varying vec3 world, turned; varying vec2 at; varying float kind; uniform float time;
  void main() {
    float t = time - born.w;
    kind = push.w;
    float high = push.y * t * exp(-t * 1.7) * 2.7; // 떠올랐다가 내려앉는다
    float up = smoothstep(0.02, 0.3, high);
    float gone = 1.0 - exp(-t * 1.5);
    float a = kind * 40.0 + 7.0 * gone * (kind - 0.5) + sin(t * 5.0 + kind * 20.0) * 0.4 * up;
    float b = (kind * 9.0 + t * (5.0 + kind * 5.0)) * up;
    vec3 along = vec3(cos(a), 0.0, sin(a));
    vec3 aside = vec3(-sin(a) * cos(b), sin(b), cos(a) * cos(b));
    turned = cross(aside, along);
    at = position.xy;
    float size = (0.10 + 0.07 * fract(kind * 13.0)) * smoothstep(${FALL.toFixed(1)}, ${(FALL - 0.7).toFixed(1)}, t);
    vec3 sway = vec3(sin(t * 3.1 + kind * 30.0), 0.0, cos(t * 2.7 + kind * 17.0)) * 0.16 * up;
    world = born.xyz + vec3(push.x, 0.0, push.z) * gone + sway + vec3(0.0, high + 0.02, 0.0) + (along * position.x * 1.35 + aside * position.y) * size;
    gl_Position = t < 0.0 || t > ${FALL.toFixed(1)} ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
const leaf = (air) => `
  varying vec3 world, turned; varying vec2 at; varying float kind;
  ${air}
  void main() {
    float rib = abs(at.y);
    if (rib > 0.46 * (1.0 - pow(abs(at.x + 0.06) * 1.95, 1.7))) discard;
    vec3 color = mix(vec3(0.42, 0.15, 0.03), vec3(0.60, 0.36, 0.06), fract(kind * 7.0)) * (0.8 + smoothstep(0.0, 0.05, rib) * 0.25);
    vec3 light = ambient(vec3(0.0, 0.7, 0.0)) + sunny() * (0.25 + 0.6 * abs(dot(normalize(turned), SUN))) + HEAD * beam(world) * dark;
    gl_FragColor = finish(color * light, world);
  }`;

// 길에 깔린 낙엽이 차가 일으킨 바람에 날린다
export class Leaves extends Wake {
  constructor(look, air) {
    super(150, FALL, { uniforms: look, vertexShader: LEAF_VERTEX, fragmentShader: leaf(air), side: DoubleSide });
  }

  // edge는 낙엽이 많이 쌓인 갓길에 가까운 정도(0~1)
  step(dt, time, state, size, edge) {
    const { ahead, across } = state;
    const speed = Math.hypot(ahead, across);
    return this.shed(dt, time, smooth(speed, 5, 20) * (26 + 18 * edge), state, () => {
      const side = (Math.random() - 0.5) * 2;
      return {
        at: [side * size[0] * 0.62, 0.02, -size[2] * (0.3 + Math.random() * 0.25)],
        to: [across * 0.4 + side * (0.8 + Math.random() * 1.8), (0.25 + Math.random() * 0.75) * smooth(speed, 3, 24), ahead * (0.12 + Math.random() * 0.5)],
        extra: Math.random(),
      };
    });
  }
}
