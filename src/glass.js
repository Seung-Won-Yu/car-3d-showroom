// 젖은 노면과 바다: 거꾸로 비친 풍경을 작은 그림으로 먼저 그려 두고, 면이 세로로 번지게 읽는다.
import { LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane, SRGBColorSpace, Vector2, Vector4, WebGLRenderTarget } from "three";

const SHARE = 0.3; // 화면에 견준 그림의 크기
const LAYER = 1; // 면에 비칠 것들이 든 층

// 만든 것이 면에도 비치게 한다
export const seen = (make) => () => {
  const mesh = make();
  mesh.layers.enable(LAYER);
  return mesh;
};

// 높이 level인 면의 world에 비친 빛. rough가 클수록 위아래로 길게 번진다
export const reflectOf = (level = 0) => `
  uniform sampler2D pool; uniform mat4 glass;
  vec3 mirrored(vec3 world, vec2 bump, float rough) {
    vec4 q = glass * vec4(world.x, ${level.toFixed(2)}, world.z, 1.0);
    if (q.w <= 0.0) return vec3(0.0);
    vec2 at = q.xy / q.w + bump;
    if (max(abs(at.x - 0.5), abs(at.y - 0.5)) > 0.62) return vec3(0.0);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int k = -3; k <= 3; k++) {
      float f = float(k) / 3.0, weight = exp(-f * f * 1.8);
      vec3 seen = textureLod(pool, at + vec2(0.0, f * rough * 0.13), rough * 3.2).rgb;
      sum += seen * seen * weight;
      total += weight;
    }
    return sum / total;
  }`;

const mirror = new Matrix4().makeScale(-1, 1, 1);
const half = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Glass {
  constructor(look, level = 0) {
    this.level = level;
    this.flip = new Matrix4().makeScale(1, -1, 1).setPosition(0, level * 2, 0);
    this.plane = new Plane();
    this.cut = new Vector4();
    this.far = new Vector4();
    this.camera = new PerspectiveCamera();
    this.camera.layers.set(LAYER);
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.target = new WebGLRenderTarget(8, 8, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, colorSpace: SRGBColorSpace, internalFormat: "RGBA8" });
    this.target.isXRRenderTarget = true; // 화면에 그릴 때와 같은 셰이더를 쓰게 한다
    this.size = new Vector2();
    look.pool = { value: this.target.texture };
    look.glass = { value: new Matrix4() };
    this.look = look;
  }

  // 면 아래에 잠긴 것이 비치지 않게 가까운 쪽 경계를 면에 맞춘다(Lengyel의 비스듬한 절두체)
  clip() {
    const { camera, plane, cut, far, level } = this;
    const m = camera.projectionMatrix.elements;
    plane.setComponents(0, 1, 0, 0.02 - level).applyMatrix4(camera.matrixWorldInverse);
    cut.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    far.set((Math.sign(cut.x) + m[8]) / m[0], (Math.sign(cut.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    cut.multiplyScalar(2 / cut.dot(far));
    [m[2], m[6], m[10], m[14]] = [cut.x, cut.y, cut.z + 1, cut.w];
  }

  // 면 아래에서 올려다본 것과 같다. 위아래가 뒤집힌 만큼 화면의 좌우도 뒤집어 면의 앞뒤를 지킨다
  draw(renderer, scene, view) {
    const { camera, target, size, look, flip } = this;
    renderer.getDrawingBufferSize(size).multiplyScalar(SHARE).ceil();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    view.updateMatrixWorld();
    camera.far = view.far;
    camera.matrixWorld.multiplyMatrices(flip, view.matrixWorld).multiply(mirror);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.copy(view.projectionMatrix);
    // 좌우를 뒤집었으니 비대칭으로 잡은 화면 중심도 함께 뒤집는다
    camera.projectionMatrix.elements[8] *= -1;
    look.glass.value.copy(half).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    this.clip();
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
  }
}
