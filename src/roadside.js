// 길가: 코스를 따라 선 가로등과, 밤에 가로등과 전조등이 땅을 비추는 빛
import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glowing } from "./studio.js";

const COUNT = 14;
const SIDE = -6.8; // 길 가운데에서 떨어진 거리(m). 대부분 왼쪽으로 도는 길이라 바깥쪽인 오른쪽에 세운다
const REACH = 3.4; // 등이 길 쪽으로 나온 길이
const HIGH = 6.2;
export const LAMP = { count: COUNT, across: SIDE + REACH };

// 아스팔트의 굵고 가는 얼룩. 멀어지면 가는 쪽부터 사라져서 깜빡이지 않는다.
export const GRAIN = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float speck(vec2 p) {
    vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }
  float grain(vec2 p, float far) {
    return (speck(p * 0.5) - 0.5) * 0.5 + (speck(p * 38.0) - 0.5) * smoothstep(14.0, 4.0, far) * 0.8;
  }`;

export class Roadside {
  // stations: 가로등이 설 자리의 { x, z, heading }
  constructor(stations) {
    this.root = new Group();
    this.level = { value: 0 };
    this.dark = { value: 0 };
    this.color = { value: new Color(0xffffff) }; // 셰이더가 바꾸지 않고 그대로 쓰는 색
    this.lamp = new Color(0xffffff);
    this.posts = stations.map(({ x, z, heading }) => ({
      x: x + Math.cos(heading) * SIDE,
      z: z - Math.sin(heading) * SIDE,
      light: [x + Math.cos(heading) * LAMP.across, z - Math.sin(heading) * LAMP.across],
      heading,
    }));

    const poser = new Object3D();
    const line = (geometry, material, order) => {
      const mesh = new InstancedMesh(geometry, material, COUNT);
      this.posts.forEach(({ x, z, heading }, i) => {
        poser.position.set(x, 0, z);
        poser.rotation.y = heading;
        poser.updateMatrix();
        mesh.setMatrixAt(i, poser.matrix);
      });
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.root.add(mesh);
      return mesh;
    };

    const { level, dark, color } = this;
    line(mergeGeometries([
      new CylinderGeometry(0.045, 0.075, HIGH - 0.2, 10).translate(0, (HIGH - 0.2) / 2, 0),
      new CylinderGeometry(0.13, 0.15, 0.3, 10).translate(0, 0.15, 0),
      new CylinderGeometry(0.03, 0.04, REACH, 8).rotateZ(-Math.PI / 2 + 0.07).translate(REACH / 2, HIGH - 0.12, 0),
      new BoxGeometry(0.66, 0.07, 0.22).translate(REACH, HIGH, 0),
    ]), this.steel(), -1);

    this.lens = line(new BoxGeometry(0.54, 0.02, 0.16).translate(REACH, HIGH - 0.045, 0), new MeshBasicMaterial({ toneMapped: false }), 0);

    // 등 둘레에 번지는 빛
    line(new PlaneGeometry(1, 1), new ShaderMaterial({
      ...glowing,
      uniforms: { level, dark, color },
      vertexShader: `varying vec2 at;
        void main() {
          at = position.xy * 2.0;
          vec4 center = modelViewMatrix * instanceMatrix * vec4(${REACH.toFixed(2)}, ${(HIGH - 0.1).toFixed(2)}, 0.0, 1.0);
          gl_Position = projectionMatrix * (center + vec4(position.xy * 2.6, 0.0, 0.0));
        }`,
      fragmentShader: `uniform float level, dark; uniform vec3 color; varying vec2 at;
        void main() {
          float r = length(at);
          gl_FragColor = vec4(color * (exp(-r * r * 26.0) * 0.8 + exp(-r * 5.0) * 0.3) * smoothstep(1.0, 0.55, r) * level * dark, 0.0);
        }`,
    }), 2);

    // 가로등 아래 땅에 고인 빛
    line(new PlaneGeometry(17, 17).rotateX(-Math.PI / 2).translate(REACH, 0.002, 0), new ShaderMaterial({
      ...glowing,
      uniforms: { level, dark, color },
      vertexShader: `varying vec2 at; varying vec3 world;
        void main() { at = uv * 2.0 - 1.0; vec4 place = instanceMatrix * vec4(position, 1.0); world = place.xyz; gl_Position = projectionMatrix * modelViewMatrix * place; }`,
      fragmentShader: `uniform float level, dark; uniform vec3 color; varying vec2 at; varying vec3 world;
        ${GRAIN}
        void main() {
          float r = dot(at, at);
          float light = exp(-r * 4.5) * smoothstep(1.0, 0.5, r) * level * dark;
          gl_FragColor = vec4(color * light * 0.4 * (1.0 + grain(world.xz, distance(world, cameraPosition)) * 0.7), 0.0);
        }`,
    }), -1);

    // 전조등이 멀리 비추는 땅. 차와 함께 움직인다.
    this.beam = new Mesh(new PlaneGeometry(34, 46).rotateX(-Math.PI / 2).translate(0, 0.003, 24), new ShaderMaterial({
      ...glowing,
      uniforms: { level, dark },
      vertexShader: `varying vec2 at; varying vec3 world;
        void main() { at = position.xz; vec4 place = modelMatrix * vec4(position, 1.0); world = place.xyz; gl_Position = projectionMatrix * viewMatrix * place; }`,
      fragmentShader: `uniform float level, dark; varying vec2 at; varying vec3 world;
        ${GRAIN}
        void main() {
          float side = at.x / (1.5 + at.y * 0.3);
          float light = exp(-side * side * 1.4) * smoothstep(2.5, 11.0, at.y) * exp(-at.y / 19.0) * smoothstep(46.0, 30.0, at.y);
          light *= 1.0 + grain(world.xz, distance(world, cameraPosition)) * 0.8;
          gl_FragColor = vec4(vec3(0.80, 0.74, 0.64) * light * level * dark, 0.0);
        }`,
    }));
    this.beam.frustumCulled = false;
    this.beam.renderOrder = -1;
    this.root.add(this.beam);
  }

  // 멀수록 하늘에 묻히는 기둥
  steel() {
    const material = new MeshStandardMaterial({ color: 0x8b959b, roughness: 0.5, metalness: 0.3, transparent: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.level = this.level;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float level;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y *= level;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a *= mix(1.0, 0.3, smoothstep(18.0, 85.0, length(vViewPosition)));");
    };
    return material;
  }

  wear(color) {
    this.lamp.set(color);
    this.color.value.copy(this.lamp).convertLinearToSRGB();
  }

  step(level, dark, { x, z, heading }) {
    this.level.value = level;
    this.dark.value = dark;
    this.lens.visible = level > 0.98;
    this.lens.material.color.setScalar(0.55).lerp(this.lamp, dark);
    this.beam.position.set(x, 0, z);
    this.beam.rotation.y = heading;
  }

  // 가로등 바로 아래면 1, 멀어지면 0
  over(x, z) {
    let near = Infinity;
    for (const { light } of this.posts) near = Math.min(near, (light[0] - x) ** 2 + (light[1] - z) ** 2);
    return Math.exp(-near / 16);
  }

  // 차가 기둥에 닿았으면 밀어낼 방향과 깊이
  bump({ x, z, heading }, size) {
    const sin = Math.sin(heading), cos = Math.cos(heading);
    for (const post of this.posts) {
      const dx = post.x - x, dz = post.z - z;
      const side = dx * cos - dz * sin, front = dx * sin + dz * cos;
      const wide = size[0] / 2 + 0.08 - Math.abs(side), long = size[2] / 2 + 0.08 - Math.abs(front);
      if (wide <= 0 || long <= 0) continue;
      const [a, b] = wide < long ? [-Math.sign(side || 1), 0] : [0, -Math.sign(front || 1)];
      return { x: a * cos + b * sin, z: b * cos - a * sin, depth: Math.min(wide, long) };
    }
    return null;
  }
}
