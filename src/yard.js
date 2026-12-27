// 평평한 시승장: 차가 서 있던 바닥에 그린 길과 연석. 차가 전시된 자리가 곧 출발선이다.
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from "three";
import { BEAM, Course, PAINT } from "./course.js";
import { GRAIN, LAMP, Roadside } from "./roadside.js";
import { routeOf } from "./route.js";

const HALF = routeOf("yard").half;
const CURB = 0.6; // 굽은 길 안쪽에 까는 연석의 너비(m)

const ROAD_VERTEX = `
  attribute vec3 road; varying vec3 at; varying vec3 world;
  void main() { at = road; world = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// 길바닥, 가장자리 선, 연석, 출발선, 다음 게이트를 한 번에 그린다. 밤에는 전조등과 가로등이 닿는 곳만 또렷하다.
const ROAD_FRAGMENT = `
  uniform float level, dark; uniform vec4 car; varying vec3 world;
  ${BEAM}
  ${GRAIN}
  ${PAINT}
  void main() {
    float far = distance(world, cameraPosition);
    float edge = stripe(abs(at.x) - ${HALF.toFixed(2)}, 0.06);
    float inside = 1.0 - smoothstep(${(HALF - 0.02).toFixed(2)}, ${(HALF + 0.02).toFixed(2)}, abs(at.x));
    float middle = stripe(at.x, 0.045) * step(fract(at.y / 5.0), 0.36) * 0.55;

    float over = at.x * sign(at.z) - ${(HALF + 0.08).toFixed(2)};
    float curb = smoothstep(0.012, 0.045, abs(at.z)) * smoothstep(0.0, 0.03, over) * smoothstep(${CURB.toFixed(2)}, ${(CURB - 0.03).toFixed(2)}, over);
    float blur = clamp(fwidth(at.y) * 1.4, 0.02, 0.5);
    vec3 block = mix(vec3(0.95), vec3(0.89, 0.28, 0.04), smoothstep(0.25 - blur * 0.5, 0.25 + blur * 0.5, abs(fract(at.y / 1.4) - 0.5)));

    float slot = mod(at.y, lap / ${LAMP.count.toFixed(1)}) - lap / ${(LAMP.count * 2).toFixed(1)};
    float off = at.x - ${LAMP.across.toFixed(2)};
    float lamp = exp(-(slot * slot + off * off) / 15.0);
    float light = mix(0.92, min(1.0, 0.3 + beam(world.xz, car) * 1.5 + lamp * 0.8), dark);

    // 차들이 지나간 자리는 조금 더 짙다. 굽은 길에서는 안쪽으로 붙는다.
    float rut = (abs(at.x - at.z * 14.0) - 0.78) / 0.42;
    float worn = exp(-rut * rut);
    float tar = inside * (mix(0.17, 0.3, dark) + worn * 0.05 + grain(world.xz, far) * 0.11);

    float paint = max(max(edge, middle), max(board(far), gate()) * inside);
    vec3 tint = mix(vec3(1.0), block, curb);
    float cover = max(paint, curb) * light;
    float alpha = mix(tar, 1.0, cover);
    gl_FragColor = vec4(tint * cover / max(alpha, 0.001), alpha * level * (1.0 - smoothstep(38.0, 92.0, far)));
  }`;

export class Yard extends Course {
  constructor() {
    super(routeOf("yard"));
    const { route } = this;
    this.makeRoad();
    this.makeCones({ bends: true });
    this.makeMarks();
    this.side = new Roadside(Array.from({ length: LAMP.count }, (_, i) => route.at((route.length * (i + 0.5)) / LAMP.count)));
    this.root.add(this.side.root);
  }

  async load() {}

  wear({ place }) {
    this.side.wear(place.lamp);
  }

  // 가로등 아래를 지나는 정도(0~1)
  glow({ x, z }) {
    return this.side.over(x, z);
  }

  bump(body, size) {
    return this.side.bump(body, size);
  }

  step(dt, state) {
    const alive = super.step(dt, state);
    this.side.step(this.look.level.value, state.dark, state);
    return alive;
  }

  makeRoad() {
    const reach = HALF + CURB + 0.15;
    const { line, length } = this.route;
    const points = [...line, { ...line[0], along: length }];
    const position = new Float32Array(points.length * 6);
    const road = new Float32Array(points.length * 6);
    // 굽은 정도를 앞뒤로 고르게 펴서 연석이 서서히 시작하고 끝난다
    const bend = (i) => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, k) => sum + line[(i + k + line.length) % line.length].bend, 0) / 7;
    const index = [];
    points.forEach(({ x, z, heading, along }, i) => {
      for (const side of [1, -1]) {
        const at = i * 2 + (side > 0 ? 0 : 1);
        position.set([x + Math.cos(heading) * reach * side, 0.001, z - Math.sin(heading) * reach * side], at * 3);
        road.set([reach * side, along, bend(i)], at * 3);
      }
      if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("road", new BufferAttribute(road, 3));
    geometry.setIndex(index);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: 2,
      uniforms: this.look,
      vertexShader: ROAD_VERTEX,
      fragmentShader: ROAD_FRAGMENT,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    this.root.add(mesh);
  }
}
