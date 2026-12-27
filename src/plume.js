// 흙먼지: 뒷바퀴에서 피어올라 뒤로 흩어진다. 햇빛을 등지면 환하게 빛난다.
import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, StreamDrawUsage } from "three";
import { clamp, smooth } from "./motion.js";

const COUNT = 200;
const LIFE = 2.6; // 한 덩이가 사라지기까지(초)

const VERTEX = `
  attribute vec4 born, push; varying vec3 world; varying vec2 at; varying float age, thick; uniform float time;
  void main() {
    age = (time - born.w) / ${LIFE.toFixed(1)};
    float gone = 1.0 - exp(-age * 2.6);
    vec3 middle = born.xyz + push.xyz * gone + vec3(0.5, 0.35, -0.3) * age * age;
    float size = (0.35 + 2.3 * gone) * (0.7 + fract(born.w * 7.3) * 0.6);
    vec3 eye = cameraPosition - middle;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x));
    float turn = born.w * 40.0;
    at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    world = middle + side * position.x * size * 1.25 + vec3(0.0, position.y * size * 0.8 + size * 0.16, 0.0);
    thick = push.w * (age < 0.0 || age > 1.0 ? 0.0 : 1.0);
    gl_Position = thick > 0.0 ? projectionMatrix * viewMatrix * vec4(world, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
  }`;
const fragment = (air, color) => `
  varying vec3 world; varying vec2 at; varying float age, thick;
  ${air}
  void main() {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    float cloud = texture2D(grain, at * 0.16 + fract(thick * 91.0)).b * 0.7 + texture2D(grain, at * 0.4 - age * 0.05).g * 0.5;
    float body = smoothstep(0.5, 0.08, length(at)) * smoothstep(0.28, 0.85, cloud + 0.12);
    float alpha = thick * body * smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.4) * smoothstep(2.6, 8.0, far);
    float through = pow(max(0.0, dot(ray / far, SUN)), 3.0);
    vec3 light = ambient(vec3(0.0, -0.4, 0.9)) * 0.95 + sunny() * (0.34 + through * 0.9) + HEAD * beam(world) * dark;
    gl_FragColor = finish(${color} * light, world) * alpha;
  }`;

export class Plume {
  constructor(look, air, color) {
    const geometry = new InstancedBufferGeometry();
    const sheet = new PlaneGeometry(1, 1);
    geometry.setAttribute("position", sheet.attributes.position);
    geometry.setIndex(sheet.index);
    this.born = new InstancedBufferAttribute(new Float32Array(COUNT * 4).fill(-99), 4).setUsage(StreamDrawUsage);
    this.push = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(StreamDrawUsage);
    geometry.setAttribute("born", this.born);
    geometry.setAttribute("push", this.push);
    geometry.instanceCount = COUNT;
    this.mesh = new Mesh(geometry, new ShaderMaterial({ uniforms: look, vertexShader: VERTEX, fragmentShader: fragment(air, color), transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.next = 0;
    this.owed = 0;
    this.last = -99;
  }

  // body는 차의 자리와 속도, y는 땅 높이, loose는 흙 위에 있거나 미끄러지는 정도(0~1). 아직 떠 있는 먼지가 있으면 true
  step(dt, time, { x, z, heading, ahead, across }, y, size, loose) {
    const speed = Math.hypot(ahead, across);
    const rate = smooth(speed, 3, 20) * (10 + 50 * loose);
    this.owed = Math.min(6, this.owed + rate * dt);
    const sin = Math.sin(heading), cos = Math.cos(heading);
    while (this.owed >= 1) {
      this.owed -= 1;
      const side = (this.next % 2 ? 1 : -1) * size[0] * (0.36 + Math.random() * 0.12);
      const back = -size[2] * (0.32 + Math.random() * 0.12);
      const out = Math.sign(side) * (0.5 + Math.random() * 1.6);
      const drag = 0.22 + Math.random() * 0.16; // 차를 따라 끌려가는 정도
      this.born.setXYZW(this.next, x + sin * back + cos * side, y + 0.12, z + cos * back - sin * side, time - Math.random() * dt);
      this.push.setXYZW(this.next, sin * ahead * drag + cos * (across * 0.5 + out), 0.5 + Math.random() * 1.1, cos * ahead * drag - sin * (across * 0.5 + out), clamp(0.1 + 0.42 * loose, 0, 1) * (0.7 + Math.random() * 0.3));
      this.next = (this.next + 1) % COUNT;
      this.last = time;
      this.born.needsUpdate = this.push.needsUpdate = true;
    }
    return time - this.last < LIFE;
  }
}
