// 젖은 노면: 땅에 거꾸로 비친 풍경을 작은 그림으로 먼저 그려 두고, 노면이 세로로 번지게 읽는다.
import { LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, SRGBColorSpace, Vector2, WebGLRenderTarget } from "three";

const SHARE = 0.3; // 화면에 견준 그림의 크기
export const LAYER = 1; // 노면에 비칠 것들이 든 층

// world에 비친 빛. rough가 클수록 위아래로 길게 번진다
export const REFLECT = `
  uniform sampler2D pool; uniform mat4 glass;
  vec3 mirrored(vec3 world, vec2 bump, float rough) {
    vec4 q = glass * vec4(world.x, 0.0, world.z, 1.0);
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

const flip = new Matrix4().makeScale(1, -1, 1);
const half = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Glass {
  constructor(look) {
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

  // 땅(높이 0) 아래에서 올려다본 것과 같다. 위아래가 뒤집힌 만큼 화면의 좌우도 뒤집어 면의 앞뒤를 지킨다
  draw(renderer, scene, view) {
    const { camera, target, size, look } = this;
    renderer.getDrawingBufferSize(size).multiplyScalar(SHARE).ceil();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    view.updateMatrixWorld();
    camera.far = view.far;
    camera.matrixWorld.multiplyMatrices(flip, view.matrixWorld).multiply(new Matrix4().makeScale(-1, 1, 1));
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.copy(view.projectionMatrix);
    // 좌우를 뒤집었으니 비대칭으로 잡은 화면 중심도 함께 뒤집는다
    camera.projectionMatrix.elements[8] *= -1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    look.glass.value.copy(half).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
  }
}
