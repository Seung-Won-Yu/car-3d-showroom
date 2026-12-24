import {
  BackSide,
  BoxGeometry,
  Color,
  Group,
  ImageBitmapLoader,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Raycaster,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { moving, Rig, spring } from "./rig.js";

const MIN_RATIO = 1.5;
const MAX_RATIO = 3;
const CLEAR = /^(glass|lens)/;
const AXLE = new Vector3(1, 0, 0);
const HINGE = new Vector3(0, 1, 0);
const spin = new Quaternion();

// 조명은 파일을 받지 않고 직접 만든 스튜디오(긴 천장등, 옆 가림막)를 한 번 구워서 쓴다.
function buildStudio(renderer) {
  const studio = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const add = (level, size, position, side) => {
    const mesh = new Mesh(box, new MeshBasicMaterial({ color: new Color(level, level, level), ...(side && { side }) }));
    mesh.scale.set(...size);
    mesh.position.set(...position);
    studio.add(mesh);
  };
  add(0.4, [26, 12, 26], [0, 5, 0], BackSide);
  add(0.2, [26, 0.1, 26], [0, -0.9, 0]);
  add(7.4, [4.4, 0.1, 15], [0, 9.6, 0]);
  add(1.5, [0.1, 4.2, 17], [-12, 5.6, 0]);
  add(1.2, [0.1, 4.2, 17], [12, 5.6, 0]);
  add(1.5, [15, 3.4, 0.1], [0, 5.6, 12]);
  add(0.9, [15, 3.4, 0.1], [0, 5.6, -12]);
  for (const x of [-11.6, 11.6]) add(0.07, [0.2, 1.7, 23], [x, 1, 0]);
  for (const z of [-11.6, 11.6]) add(0.07, [23, 1.7, 0.2], [0, 1, z]);

  const pmrem = new PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(studio, 0.014, 0.1, 60, { size: 512 });
  pmrem.dispose();
  box.dispose();
  studio.traverse((node) => node.material?.dispose());
  return texture;
}

// 다음 장면을 그린 뒤에 이어서 한다. 차를 조립하는 동안에도 보고 있는 화면이 끊기지 않는다.
const nextFrame = () => new Promise((resolve) => {
  const timer = setTimeout(resolve, 100); // 숨은 탭에서는 그리기 신호가 오지 않는다
  requestAnimationFrame(() => setTimeout(() => (clearTimeout(timer), resolve())));
});

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.scene = new Scene();
    this.scene.environment = buildStudio(this.renderer);
    this.camera = new PerspectiveCamera(28, 1, 0.05, 60);
    this.rig = new Rig(this.camera);
    this.images = new ImageBitmapLoader().setOptions({ premultiplyAlpha: "none", colorSpaceConversion: "none" });
    this.gltf = new GLTFLoader();
    MeshoptDecoder.useWorkers?.(2);
    this.gltf.setMeshoptDecoder(MeshoptDecoder);
    this.cars = new Map();
    this.car = null;
    this.raycaster = new Raycaster();
    this.motionRatio = 0;
    this.ratio = 0;
    this.running = false;
    this.last = 0;
    this.slow = 0;
    this.smooth = 0;
    this.tick = this.tick.bind(this);
    // 휴대폰에서 다른 앱에 다녀오면 GPU에 올린 것이 사라질 수 있다. 모델과 이미지는 저절로 다시 올라가지만 조명은 다시 구워야 한다.
    canvas.addEventListener("webglcontextrestored", () => {
      this.scene.environment = buildStudio(this.renderer);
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
    const base = `${import.meta.env.BASE_URL}cars/${spec.id}/`;
    const [gltf, ao, floor] = await Promise.all([
      this.gltf.loadAsync(`${base}car.glb`, (event) => onProgress?.(Math.min(1, event.loaded / spec.bytes))),
      this.shade(`${base}ao.webp`),
      this.shade(`${base}floor.webp`),
    ]);
    ao.channel = 1;
    await nextFrame();

    const root = new Group();
    const wheels = [];
    const doors = [];
    const materials = new Map();
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((node) => {
      const rest = node.quaternion.clone();
      // 바퀴는 바닥에 닿아 있으니 축의 높이가 곧 반지름이다(앞뒤 크기가 다른 차도 있다).
      if (/^wheel_[fr][lr]$/.test(node.name)) wheels.push({ node, rest, radius: node.getWorldPosition(new Vector3()).y });
      if (/^door_[lr]$/.test(node.name)) doors.push({ node, rest, side: node.name === "door_l" ? -1 : 1 });
      if (!node.isMesh) return;
      const baked = Boolean(node.geometry.attributes.uv1);
      const source = node.material;
      const onDoor = node.parent?.name.startsWith("door") || node.parent?.parent?.name.startsWith("door");
      const key = `${source.uuid}:${baked}:${onDoor}`;
      if (!materials.has(key)) materials.set(key, this.finish(source, spec, baked ? ao : null, aniso));
      node.material = materials.get(key);
      node.material.userData.onDoor = onDoor;
      if (CLEAR.test(source.name)) node.renderOrder = 2;
    });

    const reach = spec.size[2] * 1.5; // 바닥 그림자를 구운 넓이
    const ground = new PlaneGeometry(reach, reach);
    const { uv } = ground.attributes;
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
    const shadow = new Mesh(
      ground,
      new MeshBasicMaterial({ color: 0x0b0d0f, alphaMap: floor, transparent: true, opacity: 0.86, depthWrite: false, toneMapped: false, dithering: true }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    root.add(gltf.scene, shadow);

    const car = { spec, root, wheels, doors, materials: [...materials.values()], open: false, now: { roll: 0, door: 0 }, vel: { roll: 0, door: 0 } };
    this.paint(car, spec.paints[0]);

    // 화면에 나오기 전에 셰이더와 텍스처를 올려 두면 차가 나타나는 순간 끊기지 않는다.
    const textures = new Set([floor]);
    for (const material of car.materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
    for (const texture of textures) {
      await nextFrame();
      this.renderer.initTexture(texture);
    }
    await nextFrame();
    await this.renderer.compileAsync(root, this.camera, this.scene);
    return car;
  }

  // 그늘 이미지는 다른 스레드에서 풀어 온다.
  async shade(url) {
    const texture = new Texture(await this.images.loadAsync(url));
    texture.flipY = false;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  finish(source, spec, ao, aniso) {
    const { name } = source;
    let material;
    if (name.startsWith("glass")) {
      material = new MeshStandardMaterial({ name, color: 0x0c1114, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.42, depthWrite: false });
    } else if (name === "lens") {
      material = new MeshStandardMaterial({ name, color: 0xe8edf0, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.24, depthWrite: false });
    } else if (name === "paint" || name === "paint2") {
      material = new MeshPhysicalMaterial({
        name,
        color: source.color,
        map: source.map,
        normalMap: source.normalMap,
        metalness: 0.35,
        roughness: 0.42,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
      });
    } else {
      material = new MeshStandardMaterial();
      for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap"]) material[key] = source[key] ?? null;
      material.name = name;
      material.color.copy(source.color);
      // 완전한 검정은 빛을 받아도 형태가 안 보여서 바닥값을 둔다.
      if (!material.map) material.color.addScalar(0.012);
      material.emissive.copy(source.emissive);
      material.emissiveIntensity = Math.min(source.emissiveIntensity, 2);
      material.roughness = source.roughness;
      material.metalness = source.metalness;
      material.transparent = source.transparent;
      material.opacity = source.opacity;
      material.alphaTest = source.alphaTest;
    }
    material.side = source.side;
    if (ao && !CLEAR.test(name)) {
      material.aoMap = ao;
      material.aoMapIntensity = 1;
    }
    for (const value of Object.values(material)) if (value?.isTexture) value.anisotropy = aniso;
    spec.tune?.(material);
    return material;
  }

  paint(car, paint) {
    car.paintId = paint.id;
    for (const material of car.materials) {
      if (material.name === "paint") {
        material.color.set(paint.color);
        material.metalness = paint.metal ?? 0.35;
        material.roughness = paint.rough ?? 0.42;
      }
      if (material.name === "paint2" && paint.second) material.color.set(paint.second);
      if (material.name === "seat" && paint.seat) material.color.set(paint.seat);
    }
    this.wake();
  }

  show(car, { roll = false } = {}) {
    if (this.car) this.scene.remove(this.car.root);
    this.car = car;
    car.now.roll = roll ? -1.5 : 0;
    car.vel.roll = 0;
    this.scene.add(car.root);
    this.rig.size = car.spec.size;
    this.wake();
  }

  setCabin(inside) {
    for (const material of this.car.materials) {
      if (material.name.startsWith("glass")) material.opacity = inside ? 0.08 : 0.42;
      if (material.aoMap) material.aoMapIntensity = inside ? 0.7 : 1;
    }
    this.scene.environmentIntensity = inside ? 1.9 : 1;
  }

  setDoors(open) {
    this.car.open = open;
    this.wake();
  }

  hitDoor(x, y) {
    if (!this.car) return false;
    const point = new Vector2((x / this.rig.frame.width) * 2 - 1, 1 - (y / this.rig.frame.height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    return this.raycaster.intersectObjects(this.car.doors.map(({ node }) => node)).length > 0;
  }

  // ---- 그리기

  resize(frame) {
    this.rig.setFrame(frame);
    this.full = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    this.motionRatio = this.motionRatio ? Math.min(this.motionRatio, this.full) : this.full;
    this.ratio = 0;
    this.wake();
  }

  useRatio(ratio) {
    if (Math.abs(ratio - this.ratio) < 0.01) return;
    this.ratio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.rig.frame.width, this.rig.frame.height, false);
  }

  wake() {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    requestAnimationFrame(this.tick);
  }

  // 느린 기기에서는 움직이는 동안만 해상도를 낮추고, 멈추면 원래 해상도로 다시 그린다.
  adapt(interval) {
    if (interval > 21) {
      this.smooth = 0;
      this.slow += 1;
      if (this.slow >= 8 && this.motionRatio > MIN_RATIO) {
        this.motionRatio = Math.max(Math.min(MIN_RATIO, this.full), this.motionRatio * 0.82);
        this.slow = 0;
      }
    } else {
      this.slow = Math.max(0, this.slow - 0.5);
      this.smooth += 1;
      if (this.smooth > 240 && this.motionRatio < this.full) {
        this.motionRatio = Math.min(this.full, this.motionRatio * 1.12);
        this.smooth = 0;
      }
    }
  }

  tick(now) {
    if (!this.rig.view || !this.car) {
      this.running = false;
      return;
    }
    const interval = this.last ? now - this.last : 16.7;
    if (this.last && interval < 250) this.adapt(interval);
    this.last = now;
    const dt = Math.min(interval, 50) / 1000;

    const turning = this.rig.step(dt);
    const alive = this.moveCar(dt) || turning;

    this.useRatio(alive ? this.motionRatio : this.full);
    this.renderer.render(this.scene, this.camera);

    if (alive) requestAnimationFrame(this.tick);
    else this.running = false;
  }

  // 굴러 들어오기와 문. 아직 움직이는 중이면 true.
  moveCar(dt) {
    const { car } = this;
    const doorGoal = car.open ? 1 : 0;
    const rolling = moving(car, "roll", 0);
    const swinging = moving(car, "door", doorGoal);

    if (rolling) {
      spring(car, "roll", 0, 3.4, dt);
      car.root.position.z = car.now.roll;
      for (const { node, rest, radius } of car.wheels) node.quaternion.copy(rest).multiply(spin.setFromAxisAngle(AXLE, car.now.roll / radius));
    }
    if (swinging) {
      spring(car, "door", doorGoal, 5, dt);
      for (const { node, rest, side } of car.doors) node.quaternion.copy(rest).multiply(spin.setFromAxisAngle(HINGE, side * car.now.door * car.spec.doorAngle));
      // 음영은 문을 닫은 채로 구웠으니 문이 열리는 만큼 문 안쪽 음영을 걷어 낸다.
      for (const material of car.materials) if (material.userData.onDoor) material.aoMapIntensity = 1 - 0.75 * car.now.door;
    }
    return rolling || swinging;
  }
}
