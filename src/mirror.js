// 거울: 룸미러와 옆 거울에 하늘과 뒤쪽 길을 비춘다.
import { BufferAttribute, Color, DoubleSide, LinearFilter, Matrix3, PerspectiveCamera, ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget } from "three";

const SIZE = [1024, 256];
const TALL = 19; // 뒤를 보는 화각(도)
const WIDE = 1.8; // 실제 거울보다 이만큼 넓게 비춘다. 작은 거울에도 길과 가로등이 알아볼 수 있게 들어온다
const EYE = 1.2;
const NIGHT = { top: "#08090a", floor: "#14171a" };
const other = new Color();
const spot = new Vector3();
const turn = new Matrix3();

const slope = Math.tan((TALL * Math.PI) / 360);
const look = {
  scene: { value: null },
  live: { value: 0 },
  ride: { value: new Matrix3() },
  top: { value: new Color() },
  haze: { value: new Color() },
  ground: { value: new Color() },
};

// face는 비출 때 쓰는 각도, aim은 거울 가운데에 비칠 방향이고 차를 기준으로 적는다.
// plate는 모델의 거울면이 향한 쪽으로, 비스듬한 테두리를 가려내 어둡게 칠하는 데 쓴다. 문과 함께 돌도록 그 조각을 기준으로 적는다.
export const silver = () => new ShaderMaterial({
  name: "mirror",
  side: DoubleSide,
  toneMapped: false,
  uniforms: look,
  vertexShader: `
    attribute vec3 face, aim, plate; varying vec3 world, vFace, vAim, vPlate;
    void main() { vFace = face; vAim = aim; vPlate = mat3(modelMatrix) * plate; vec4 place = modelMatrix * vec4(position, 1.0); world = place.xyz; gl_Position = projectionMatrix * viewMatrix * place; }`,
  fragmentShader: `
    uniform sampler2D scene; uniform float live; uniform mat3 ride; uniform vec3 top, haze, ground; varying vec3 world, vFace, vAim, vPlate;
    void main() {
      vec3 ray = mix(vAim, reflect(ride * normalize(world - cameraPosition), normalize(vFace)), ${WIDE.toFixed(1)});
      float up = ray.y / length(ray.xz);
      vec3 color = mix(mix(haze, top, smoothstep(0.0, 0.16, up)), ground * 0.86, smoothstep(0.0, 0.05, -up));
      vec2 at = ray.xy / max(0.001, -ray.z) / vec2(${(slope * (SIZE[0] / SIZE[1])).toFixed(4)}, ${slope.toFixed(4)});
      vec4 road = texture2D(scene, at * 0.5 + 0.5) * live * step(ray.z, 0.0) * step(max(abs(at.x), abs(at.y)), 1.0);
      color = color * (1.0 - road.a) + road.rgb;
      float straight = abs(dot(normalize(cross(dFdx(world), dFdy(world))), normalize(vPlate)));
      gl_FragColor = vec4(mix(color * 0.3 + 0.05, color * 0.92 + 0.02, smoothstep(0.86, 0.94, straight)), 1.0);
    }`,
});

// 거울마다 가운데를 재서, 운전석(eye)에서 뒤가 똑바로 보이는 각도를 적어 둔다. 거울들의 가운데 자리를 돌려준다.
export function aimMirrors(nodes, eye) {
  const zones = new Map(); // -1 오른쪽, 0 룸미러, 1 왼쪽
  const from = new Vector3(...eye);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const zoneOf = ({ x }) => (Math.abs(x) < 0.3 ? 0 : Math.sign(x));

  // 넓은 면이 향한 쪽이 거울면이다. 운전석을 등진 면은 빼고 넓이만큼 더한다.
  for (const { geometry, matrixWorld } of nodes) {
    const { index, attributes } = geometry;
    for (let i = 0; i < index.count; i += 3) {
      [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(attributes.position, index.getX(i + k)).applyMatrix4(matrixWorld));
      const zone = zoneOf(a);
      if (!zones.has(zone)) zones.set(zone, { center: new Vector3(), plate: new Vector3(), area: 0 });
      const sum = zones.get(zone);
      const middle = a.clone().add(b).add(c).divideScalar(3);
      const normal = b.sub(a).cross(c.sub(a));
      if (normal.dot(from.clone().sub(middle)) <= 0) continue;
      sum.plate.add(normal);
      sum.center.addScaledVector(middle, normal.length());
      sum.area += normal.length();
    }
  }
  for (const [zone, sum] of zones) {
    sum.center.divideScalar(sum.area);
    sum.plate.normalize();
    sum.aim = new Vector3(zone * 0.16, -0.022, -1).normalize();
    sum.face = sum.aim.clone().sub(sum.center.clone().sub(from).normalize()).normalize();
  }

  for (const { geometry, matrixWorld } of nodes) {
    const { position } = geometry.attributes;
    const parts = ["face", "aim", "plate"];
    const still = turn.setFromMatrix4(matrixWorld).invert();
    for (const part of parts) geometry.setAttribute(part, new BufferAttribute(new Float32Array(position.count * 3), 3));
    for (let i = 0; i < position.count; i += 1) {
      const { face, aim, plate } = zones.get(zoneOf(a.fromBufferAttribute(position, i).applyMatrix4(matrixWorld)));
      const values = { face, aim, plate: b.copy(plate).applyMatrix3(still).normalize() };
      for (const part of parts) geometry.attributes[part].setXYZ(i, ...values[part]);
    }
  }
  return [...zones.values()].map(({ center }) => center);
}

export class RearView {
  constructor(renderer) {
    this.renderer = renderer;
    this.camera = new PerspectiveCamera(TALL, SIZE[0] / SIZE[1], 0.3, 160);
    this.target = new WebGLRenderTarget(...SIZE, { samples: 4, minFilter: LinearFilter, colorSpace: SRGBColorSpace, internalFormat: "RGBA8" });
    this.target.isXRRenderTarget = true; // 화면에 그릴 때와 같은 색, 같은 셰이더로 그리게 한다
    look.scene.value = this.target.texture;
  }

  // 거울에 비칠 하늘과 바닥 색
  tint({ top, haze, floor, night }, dark) {
    // 셰이더에서 색을 바꾸지 않고 그대로 쓰므로 화면에 보이는 값으로 넘긴다
    const blend = (part, day, late) => look[part].value.set(day).lerp(other.set(late), dark).convertLinearToSRGB();
    blend("top", top, NIGHT.top);
    blend("haze", haze, night);
    blend("ground", floor, NIGHT.floor);
  }

  // driving: 운전석에 앉아 달리는 중. 거울이 화면에 들어올 때만 차 뒤쪽을 따로 그린다
  draw(scene, car, view, driving) {
    car.chassis.updateWorldMatrix(true, false);
    view.updateMatrixWorld();
    look.ride.value.setFromMatrix4(car.chassis.matrixWorld).transpose();
    const live = driving && car.mirrors.some((center) => {
      const { x, y, z } = spot.copy(center).applyMatrix4(car.chassis.matrixWorld).project(view);
      return z < 1 && Math.abs(x) < 1.3 && Math.abs(y) < 1.3;
    });
    look.live.value = Number(live);
    if (!live) return;
    const { camera, renderer } = this;
    const { x, z } = car.root.position;
    const heading = car.root.rotation.y;
    const back = car.spec.size[2] * 0.4;
    camera.position.set(x - Math.sin(heading) * back, EYE, z - Math.cos(heading) * back);
    camera.rotation.y = heading;
    car.root.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    car.root.visible = true;
  }
}
