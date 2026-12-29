// 화면에 그리는 일: 차 불러오기, 조명 바꾸기, 해상도 맞추기, 매 프레임 그리기.
import { ImageBitmapLoader, LinearMipmapLinearFilter, NeutralToneMapping, PerspectiveCamera, Raycaster, Scene, Texture, Vector2, WebGLRenderer } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Car } from "./car.js";
import { parked } from "./gauges.js";
import { RearView } from "./mirror.js";
import { mix, moving, nextFrame, paced, smooth, spring } from "./motion.js";
import { Rig } from "./rig.js";
import { Site } from "./site.js";
import { Studio } from "./studio.js";

const MIN_RATIO = 1.5;
const MAX_RATIO = 3;

export class Stage {
  constructor(canvas, calm) {
    this.calm = calm;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV; // 셰이더마다 결과를 기다리느라 멈추지 않게 한다
    this.renderer.toneMappingExposure = 1.02;
    this.studio = new Studio(this.renderer);
    this.rear = new RearView(this.renderer);
    this.scene = new Scene();
    this.site = new Site(this, calm);
    this.camera = new PerspectiveCamera(28, 1, 0.05, 240);
    this.rig = new Rig(this.camera);
    this.filming = false; // 영상을 만드는 동안에는 film.js가 그린다
    this.lens = null; // 사진 화면에서는 photo.js가 대신 그린다
    this.pilot = this.rig; // 카메라를 맡은 쪽. 시승할 때는 Drive가 넘겨받는다.
    this.images = new ImageBitmapLoader().setOptions({ premultiplyAlpha: "none", colorSpaceConversion: "none" });
    this.gltf = new GLTFLoader();
    MeshoptDecoder.useWorkers?.(2);
    this.gltf.setMeshoptDecoder(MeshoptDecoder);
    this.cars = new Map();
    this.car = null;
    this.dark = false;
    this.inside = false;
    this.now = { dark: 0 };
    this.vel = { dark: 0 };
    this.raycaster = new Raycaster();
    this.point = new Vector2();
    this.motionRatio = 0;
    this.ratio = 0;
    this.running = false;
    this.last = 0;
    this.slow = 0;
    this.steady = 0;
    this.raised = false;
    this.slack = false; // 저 혼자 움직이는 풍경만 남았는지
    this.patience = 240; // 해상도를 다시 올려 보기까지 지켜볼 장면 수
    this.tick = this.tick.bind(this);
    // 휴대폰에서 다른 앱에 다녀오면 GPU에 올린 것이 사라질 수 있다. 모델과 이미지는 저절로 다시 올라가지만 조명은 다시 구워야 한다.
    canvas.addEventListener("webglcontextrestored", () => {
      this.studio.renew();
      this.light();
      this.lens?.renew();
      this.wake();
    });
  }

  // ---- 차 불러오기

  load(spec, onProgress) {
    if (!this.cars.has(spec.id)) {
      const car = this.build(spec, onProgress);
      car.catch(() => this.cars.delete(spec.id));
      this.cars.set(spec.id, car);
    }
    return this.cars.get(spec.id);
  }

  async build(spec, onProgress) {
    if (!this.scene.environment) this.shine(spec); // 조명이 있어야 셰이더가 제대로 만들어진다
    const base = `${import.meta.env.BASE_URL}cars/${spec.id}/`;
    const [gltf, floor] = await Promise.all([
      this.gltf.loadAsync(`${base}car.glb`, (event) => onProgress?.(Math.min(1, event.loaded / spec.bytes))),
      this.image(`${base}floor.webp`),
    ]);
    await nextFrame();
    const car = new Car(spec, gltf.scene, floor, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));

    // 화면에 나오기 전에 셰이더와 텍스처를 올려 두면 차가 나타나는 순간 끊기지 않는다.
    car.textures = new Set([floor]);
    for (const material of [...car.materials, ...car.gauges.screens.map(({ skin }) => skin)]) {
      for (const value of Object.values(material)) if (value?.isTexture) car.textures.add(value);
    }
    const rest = this.car ? nextFrame : paced(); // 첫 차를 기다리는 동안에는 끊길 움직임이 없어 장면마다 쉬지 않는다
    for (const texture of car.textures) {
      await rest();
      this.renderer.initTexture(texture);
    }
    await nextFrame();
    await this.prepare(car.root);
    return car;
  }

  // 남길 차만 두고 나머지는 메모리에서 내린다. 다시 고르면 새로 만든다.
  keep(specs) {
    for (const [id, loading] of this.cars) {
      if (specs.some((spec) => spec.id === id)) continue;
      this.cars.delete(id);
      loading.then((car) => this.release(car), () => {});
    }
  }

  // 내린 것은 다시 그리지 않는다.
  release({ root, textures }) {
    root.traverse((node) => node.geometry?.dispose());
    for (const texture of textures) {
      texture.dispose();
      texture.image.close?.();
      if (texture.isCanvasTexture) texture.image.width = 0; // 비우지 않으면 휴대폰에서 한참 남는다
    }
  }

  // 숨겨 둔 불빛까지 셰이더를 미리 만든다.
  async prepare(root) {
    const hidden = [];
    root.traverse((node) => node.visible || hidden.push(node));
    for (const node of hidden) node.visible = true;
    const ready = this.renderer.compileAsync(root, this.camera, this.scene);
    for (const node of hidden) node.visible = false;
    await ready;
    // 셰이더를 처음 쓸 때 하는 확인도 미리 나눠서 해 둔다.
    const rest = paced();
    for (const program of [...this.renderer.info.programs]) {
      await rest();
      if (program.program) program.getUniforms();
    }
  }

  // 그늘 이미지는 다른 스레드에서 풀어 온다.
  async image(url) {
    const texture = new Texture(await this.images.loadAsync(url));
    texture.flipY = false;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  // ---- 바꾸기

  show(car, { roll = false } = {}) {
    if (this.car) this.scene.remove(this.car.root);
    this.car = car;
    // 출발선에서 자기 차로에 세운다
    const { route, peek } = this.site.of(car.spec);
    car.berth = route.start.x;
    this.rig.berth = { ...this.rig.berth, x: car.berth, clear: peek };
    this.rig.move(null);
    car.arrive(roll ? 2.6 : 0);
    this.scene.add(car.root);
    this.rig.size = car.spec.size;
    this.site.show(car.spec);
    this.shine(car.spec);
    this.wake();
  }

  // 그 차가 서는 곳의 조명으로 바꾼다.
  shine(spec) {
    this.studio.use(this.site.of(spec).place.light);
    this.light();
  }

  // 얼마나 멀리까지 그릴지(m)
  reach(far) {
    this.camera.far = far;
    this.rear.camera.far = far;
    this.rear.camera.updateProjectionMatrix();
  }

  setCabin(inside) {
    this.inside = inside;
    this.car?.setCabin(inside);
    this.light();
  }

  setDark(dark) {
    this.dark = dark;
    this.wake();
  }

  // 불을 끄면 스튜디오 등이 먼저 꺼지고, 전조등이 켜진 뒤 가는 등이 올라온다. 중간에 되돌려도 그 자리에서 이어진다.
  light() {
    const { dark } = this.now;
    const { studio, inside } = this;
    const { place, daylight = 1, lit = 0 } = this.site.course ?? {};
    const night = dark > 0.5 && !place?.deep;
    const lamp = lit * dark; // 가로등 아래에 있는 만큼 밝아진다
    if (inside) {
      // 실내는 밤에도 낮 조명을 낮춰서 쓴다. 가는 등만 남기면 핸들과 좌석이 보이지 않는다.
      this.scene.environment = studio.day.texture;
      this.scene.environmentIntensity = (mix(1.9, place?.deep ? 1.5 : 0.85, smooth(dark, 0, 0.8)) + lamp * 0.8) * mix(daylight, 1, dark);
    } else {
      this.scene.environment = (night ? studio.night : studio.day).texture;
      this.scene.environmentIntensity = night ? (1.4 + lamp * 1.6) * mix(0.35, 1, smooth(dark, 0.5, 1)) : daylight * mix(1, 0.15, smooth(dark, 0, 0.5));
      // 도심은 밤에도 간판과 가로등이 차를 비춘다
      if (place?.deep) this.scene.environmentIntensity = mix(daylight, 0.5 + lit * 0.3, dark);
    }
    this.car?.setLights(smooth(dark, 0.4, 0.62), this.pilot.lamps);
    if (place) this.rear.tint(place, dark);
  }

  // 화면의 한 점에 있는 부분: "door", "wheel", "lamp" 또는 null
  pick(x, y) {
    if (!this.car) return null;
    const { width, height } = this.rig.frame;
    this.raycaster.setFromCamera(this.point.set((x / width) * 2 - 1, 1 - (y / height) * 2), this.camera);
    return this.car.pick(this.raycaster);
  }

  // ---- 그리기

  resize(frame) {
    const { width, height } = this.rig.frame;
    const full = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    this.rig.setFrame(frame);
    // 아래 판의 높이만 달라졌으면 그림판은 다시 만들지 않는다.
    if (width !== frame.width || height !== frame.height || full !== this.full) {
      this.full = full;
      this.motionRatio = this.motionRatio ? Math.min(this.motionRatio, full) : full;
      this.ratio = 0;
    }
    this.wake();
  }

  // 그림판의 크기가 달라졌으면 true. 그때는 그려 둔 것이 지워진다
  useRatio(ratio) {
    if (Math.abs(ratio - this.ratio) < 0.01) return false;
    this.ratio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.rig.frame.width, this.rig.frame.height, false);
    return true;
  }

  wake() {
    this.slack = false;
    if (this.running || this.filming) return;
    this.running = true;
    this.last = 0;
    requestAnimationFrame(this.tick);
  }

  // 느린 기기에서는 움직이는 동안만 해상도를 낮추고, 멈추면 원래 해상도로 다시 그린다.
  // 올렸다가 다시 느려지면 다음에는 두 배로 오래 지켜본다. 해상도를 바꾸는 순간도 끊겨 보이기 때문이다.
  adapt(interval) {
    if (interval > 21) {
      this.steady = 0;
      this.slow += 1;
      if (this.slow >= 8 && this.motionRatio > MIN_RATIO) {
        this.motionRatio = Math.max(Math.min(MIN_RATIO, this.full), this.motionRatio * 0.82);
        this.slow = 0;
        if (this.raised) this.patience = Math.min(this.patience * 2, 7680);
        this.raised = false;
      }
    } else {
      this.slow = Math.max(0, this.slow - 0.5);
      this.steady += 1;
      if (this.steady > this.patience && this.motionRatio < this.full) {
        this.motionRatio = Math.min(this.full, this.motionRatio * 1.12);
        this.steady = 0;
        this.raised = true;
      }
    }
  }

  tick(now) {
    if (!this.rig.view || !this.car || this.filming) {
      this.running = false;
      return;
    }
    const interval = this.last ? now - this.last : 16.7;
    // 파도만 움직이는 동안에는 초당 30장이면 넉넉하다
    if (this.slack && interval < 30) return requestAnimationFrame(this.tick);
    if (this.last && interval < 250 && !this.slack) this.adapt(interval);
    this.last = now;
    const dt = Math.max(1, Math.min(interval, 50)) / 1000;

    let alive = this.pilot.step(dt);
    if (this.pilot === this.rig) {
      alive = this.car.step(dt, this.calm.matches) || alive;
      alive = this.site.step(dt) || alive;
    }
    if (moving(this, "dark", Number(this.dark))) {
      spring(this, "dark", Number(this.dark), 5.5, dt);
      alive = true;
    }
    if (alive) this.light();
    if (this.lens) alive = this.lens.moving;
    alive = this.car.gauges.show(this.pilot.dash ?? parked(), { seated: this.inside, now }) || alive;

    const wiped = this.useRatio(alive ? this.motionRatio : this.full);
    // 사진을 겹쳐 그리는 동안에는 화면을 건드리지 않는다
    if (!this.lens?.draw(alive, interval) || wiped) {
      this.rear.draw(this.scene, this.car, this.camera, this.inside && this.site.open);
      if (this.site.open) this.site.course.reflect?.(this.camera);
      this.renderer.render(this.scene, this.camera);
    }
    this.onDraw?.();
    alive ||= Boolean(this.lens?.waiting);

    this.slack = !alive && this.pilot === this.rig && !this.lens && this.site.drifting;
    if (alive || this.slack) requestAnimationFrame(this.tick);
    else this.running = false;
  }
}
