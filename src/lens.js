// 진짜 렌즈처럼 흐리는 사진기. 렌즈 위의 여러 자리에서 조금씩 다르게 그린 장면을 겹치면, 초점이 맞은 곳만 또렷하게 남는다.
// 달리는 순간을 찍을 때는 셔터가 열린 동안의 시간도 함께 흔들어 바퀴와 길이 흐른다.
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, OneFactor, OrthographicCamera, PerspectiveCamera, SRGBColorSpace, Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget } from "three";

const GROUP = 16; // 반정밀도 숫자에 너무 많이 더하면 어두운 곳이 뭉개져서 이만큼씩 나눠 더한다
const VERTEX = "varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";

// 화면 색을 빛의 세기로 되돌린다. 하얗게 날아간 등불이 흐려져도 밝은 동그라미로 남게 밝을수록 크게 편다. 색이 틀어지지 않게 가장 밝은 값으로 잰다
const LIGHT = `
  const float WHITE = 1.28;
  vec3 light(vec3 c) {
    c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
    return c / (WHITE - max(c.r, max(c.g, c.b)));
  }
  vec3 shown(vec3 x) {
    x *= WHITE / (1.0 + max(x.r, max(x.g, x.b)));
    return mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  uniform vec2 range;
  float far(sampler2D depth, vec2 at) { float d = texture2D(depth, at).r; return range.x * range.y / (range.y - d * (range.y - range.x)); }
`;

// 겹친 장 사이의 빈틈은 그 자리가 흐려지는 만큼만 흩뿌려 메운다. 달리는 중이면 길과 건물은 흐르는 쪽으로도 흩뿌린다. 차는 카메라와 함께 달리므로 뺀다
const ADD = `
  varying vec2 at; uniform sampler2D color, depth; uniform vec2 size, spread; uniform float weight, focus, seed, smear; ${LIGHT}
  uniform mat4 back, from, to, car; uniform vec3 body;
  vec4 place(vec2 p) { vec4 w = back * vec4(vec3(p, texture2D(depth, p).r) * 2.0 - 1.0, 1.0); return w / w.w; }
  bool rides(vec4 w) { vec3 c = (car * w).xyz; return abs(c.x) < body.x && abs(c.z) < body.z && c.y > 0.015 && c.y < body.y; }
  vec2 flow(vec4 w) {
    vec4 a = from * w, b = to * w;
    if (a.w < 0.2 || b.w < 0.2) return vec2(0.0);
    vec2 v = (b.xy / b.w - a.xy / a.w) * 0.5;
    return v / max(1.0, length(v));
  }
  void main() {
    float turn = hash(gl_FragCoord.xy + seed * 17.0) * 6.2832, out_ = sqrt(hash(gl_FragCoord.yx + seed * 31.0 + 7.0));
    vec2 off = vec2(cos(turn), sin(turn)) * out_ * spread * abs(1.0 / focus - 1.0 / far(depth, at));
    if (smear > 0.0) {
      vec4 here = place(at);
      vec2 on = rides(here) ? vec2(0.0) : flow(here) * smear * (fract(hash(gl_FragCoord.xy + 3.0) + seed * 0.618034) - 0.5);
      if (!rides(place(at + off + on))) off += on;
    }
    gl_FragColor = vec4(light(texture2D(color, at + off).rgb) * weight, 1.0);
  }`;
const COPY = "varying vec2 at; uniform sampler2D color; uniform float weight; void main() { gl_FragColor = vec4(texture2D(color, at).rgb * weight, 1.0); }";
const SHOW = `
  varying vec2 at; uniform sampler2D most, rest; uniform vec2 share; uniform float flip; ${LIGHT}
  void main() {
    vec2 p = vec2(at.x, mix(at.y, 1.0 - at.y, flip));
    vec3 c = shown(texture2D(most, p).rgb * share.x + texture2D(rest, p).rgb * share.y);
    gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
  }`;
const PROBE = `
  varying vec2 at; uniform sampler2D depth; uniform vec2 spot; ${LIGHT}
  void main() {
    float n = floor(clamp(far(depth, spot), 0.0, 255.9) * 65536.0);
    gl_FragColor = vec4(floor(n / 65536.0), mod(floor(n / 256.0), 256.0), mod(n, 256.0), 255.0) / 255.0;
  }`;

const pass = (fragmentShader, uniforms) => new ShaderMaterial({
  vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: NoBlending,
  blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])),
});

// 겹치지 않고 고르게 퍼지는 난수(R 수열). 앞에서 끊어도 고르다
const STEPS = [1, 2, 3, 4, 5].map((k) => 1.1673039782614187 ** -k);
const spread = (n) => STEPS.map((step) => (0.5 + n * step) % 1);

export class Lens {
  constructor(stage) {
    this.stage = stage;
    this.radius = 0; // 렌즈의 반지름(m). 클수록 많이 흐려진다
    this.focus = new Vector3(); // 초점을 맞춘 자리
    this.nudge = null; // 달리는 중이면 시간을 -0.5~0.5만큼 옮기는 함수
    this.camera = new PerspectiveCamera();
    this.camera.matrixAutoUpdate = false;
    this.size = new Vector2();
    this.count = 0;
    this.total = this.group = GROUP;
    this.right = new Vector3();
    this.up = new Vector3();
    this.ahead = new Vector3();
    const triangle = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.range = new Vector2();
    this.passes = {
      add: pass(ADD, { color: null, depth: null, size: this.size, spread: new Vector2(), weight: 1, focus: 1, seed: 0, range: this.range, smear: 0, back: new Matrix4(), from: new Matrix4(), to: new Matrix4(), car: new Matrix4(), body: new Vector3() }),
      copy: pass(COPY, { color: null, weight: 1 }),
      show: pass(SHOW, { most: null, rest: null, share: new Vector2(), flip: 0, range: this.range }),
      probe: pass(PROBE, { depth: null, spot: new Vector2(), range: this.range }),
    };
    this.sheet = new Mesh(triangle, this.passes.copy);
    this.sheet.frustumCulled = false;
    this.table = new Scene().add(this.sheet);
    this.flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  // 새 사진을 시작한다. crop은 화면에서 찍을 네모(CSS px), total은 겹칠 장수
  begin(width, height, crop, total) {
    if (this.size.x !== width || this.size.y !== height) {
      this.dispose();
      this.size.set(width, height);
      this.color = new WebGLRenderTarget(width, height, { colorSpace: SRGBColorSpace, internalFormat: "RGBA8", minFilter: LinearFilter, magFilter: LinearFilter, depthTexture: new DepthTexture(width, height, UnsignedIntType) });
      this.color.isXRRenderTarget = true; // 화면에 그릴 때와 같은 셰이더를 쓰게 한다
      const sum = { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false };
      this.rest = new WebGLRenderTarget(width, height, sum);
      this.most = new WebGLRenderTarget(width, height, sum);
    }
    this.crop = crop;
    this.group = Math.min(GROUP, total);
    this.total = Math.round(total / this.group) * this.group;
    this.count = 0;
  }

  dispose() {
    this.size.set(0, 0);
    this.color?.depthTexture.dispose();
    for (const target of [this.color, this.rest, this.most]) target?.dispose();
    this.color = this.rest = this.most = null;
  }

  get done() {
    return this.count >= this.total;
  }

  // 전체 화면을 덮는 셰이더 한 번
  run(name, target, { add = false, ...values }) {
    const { renderer } = this.stage;
    const material = this.passes[name];
    for (const [key, value] of Object.entries(values)) material.uniforms[key].value = value;
    material.blending = add ? CustomBlending : NoBlending;
    this.sheet.material = material;
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.render(this.table, this.flat);
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
  }

  // 렌즈 위의 한 자리에 카메라를 놓는다. 초점면은 움직이지 않게 화면을 비스듬히 당긴다.
  aim([a, b, , d, e]) {
    const { camera, crop, size, stage, right, up, ahead } = this;
    const from = stage.camera;
    const { width, height, offsetX, offsetY } = from.view;
    from.updateMatrixWorld();
    Object.assign(camera, { fov: from.fov, near: from.near, far: from.far });
    camera.layers.mask = from.layers.mask;
    camera.matrixWorld.copy(from.matrixWorld);
    camera.setViewOffset(width, height, crop.x + offsetX + ((d - 0.5) * crop.width) / size.x, crop.y + offsetY + ((e - 0.5) * crop.height) / size.y, crop.width, crop.height);
    camera.matrixWorld.extractBasis(right, up, ahead);
    const at = camera.position.setFromMatrixPosition(from.matrixWorld);
    const out = Math.sqrt(a) * this.radius, turn = b * Math.PI * 2;
    const [x, y] = [out * Math.cos(turn), out * Math.sin(turn)];
    at.addScaledVector(right, x).addScaledVector(up, y);
    camera.matrixWorld.setPosition(at);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const m = camera.projectionMatrix.elements;
    m[8] -= (m[0] * x) / this.far;
    m[9] -= (m[5] * y) / this.far;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.range.set(camera.near, camera.far);
    // 겹친 장 사이의 간격만큼
    const gap = (this.radius * 1.5) / Math.sqrt(this.total) / 2;
    this.passes.add.uniforms.spread.value.set(m[0] * gap, m[5] * gap);
  }

  // 초점을 맞춘 자리까지의 거리
  reach() {
    const from = this.stage.camera;
    from.updateMatrixWorld();
    from.getWorldDirection(this.ahead);
    this.far = Math.max(0.3, this.up.copy(this.focus).sub(from.position).dot(this.ahead));
  }

  // 셔터가 열리고 닫힐 때의 카메라. 그사이 길이 화면에서 얼마나 흐르는지 재는 데 쓴다
  sweep() {
    const { car, from, to, body, smear } = this.passes.add.uniforms;
    smear.value = this.nudge ? 20 / this.total : 0;
    if (!this.nudge) return;
    for (const [when, matrix] of [[-0.5, from], [0.5, to]]) {
      this.nudge(when);
      this.aim([0, 0, 0.5, 0.5, 0.5]);
      matrix.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    }
    const [wide, high, long] = this.stage.car.spec.size;
    body.value.set(wide / 2 + 0.12, high + 0.1, long / 2 + 0.12);
  }

  scene(sample) {
    const { stage, camera, color } = this;
    // 시간을 옮기면 카메라도 차와 함께 움직이므로 거리는 처음에 한 번만 잰다
    if (!this.count) {
      this.reach();
      this.sweep();
    }
    this.nudge?.(sample[2] - 0.5);
    this.aim(sample);
    stage.site.course.reflect?.(camera);
    stage.renderer.setRenderTarget(color);
    stage.renderer.render(stage.scene, camera);
    stage.renderer.setRenderTarget(null);
    if (this.nudge) {
      const { back, car } = this.passes.add.uniforms;
      back.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      car.value.copy(stage.car.root.matrixWorld).invert();
    }
  }

  // 몇 장 더 겹친다
  expose(times) {
    const auto = this.stage.scene.matrixWorldAutoUpdate;
    for (let i = 0; i < times && !this.done; i += 1) {
      this.scene(spread(this.count));
      const first = this.count % this.group === 0;
      this.run("add", this.rest, { add: !first, color: this.color.texture, depth: this.color.depthTexture, weight: 1 / this.group, focus: this.far, seed: this.count % 97 });
      this.count += 1;
      if (this.count % this.group === 0) this.run("copy", this.most, { add: this.count > this.group, color: this.rest.texture, weight: this.group / this.total });
    }
    this.nudge?.(0);
    this.stage.scene.matrixWorldAutoUpdate = auto;
  }

  // 지금까지 겹친 것을 보여 준다. target이 null이면 화면에
  develop(target = null, flip = 0) {
    const full = Math.floor(this.count / this.group) * this.group;
    const share = this.passes.show.uniforms.share.value.set(full ? this.total / this.count : 0, this.count % this.group ? this.group / this.count : 0);
    this.run("show", target, { most: this.most.texture, rest: this.rest.texture, share, flip });
  }

  // 찍은 것을 2D 캔버스로 옮긴다
  async print() {
    const { x: width, y: height } = this.size;
    const sheet = new WebGLRenderTarget(width, height, { depthBuffer: false });
    this.develop(sheet, 1);
    const pixels = new Uint8ClampedArray(width * height * 4);
    await this.stage.renderer.readRenderTargetPixelsAsync(sheet, 0, 0, width, height, new Uint8Array(pixels.buffer));
    sheet.dispose();
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
    return canvas;
  }

  // 화면의 한 점(0~1)에 보이는 것까지의 거리로 초점을 맞춘다
  focusAt(x, y) {
    const { stage, camera } = this;
    const { radius } = this;
    this.radius = 0;
    this.scene([0, 0, 0.5, 0.5, 0.5]);
    this.radius = radius;
    const dot = new WebGLRenderTarget(1, 1, { depthBuffer: false });
    const spot = this.passes.probe.uniforms.spot.value.set(x, 1 - y);
    this.run("probe", dot, { depth: this.color.depthTexture, spot });
    const [r, g, b] = stage.renderer.readRenderTargetPixels(dot, 0, 0, 1, 1, (this.byte ??= new Uint8Array(4))) ?? this.byte;
    dot.dispose();
    const far = r + g / 256 + b / 65536;
    this.focus.set(x * 2 - 1, 1 - y * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse);
    this.focus.multiplyScalar(-far / this.focus.z).applyMatrix4(camera.matrixWorld);
    return far;
  }
}
