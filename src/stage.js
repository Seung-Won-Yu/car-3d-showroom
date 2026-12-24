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
  Raycaster,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Rig } from "./rig.js";

const MIN_RATIO = 1.5;
const MAX_RATIO = 3;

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
  }

  // ---- 차 불러오기

  load(spec, onProgress) {
    const cached = this.cars.get(spec.id);
    if (cached) {
      if (onProgress) cached.listeners.add(onProgress);
      return cached.promise;
    }
    const entry = { listeners: new Set(onProgress ? [onProgress] : []) };
    entry.promise = this.build(spec, (ratio) => entry.listeners.forEach((listener) => listener(ratio)));
    entry.promise.catch(() => this.cars.delete(spec.id));
    this.cars.set(spec.id, entry);
    return entry.promise;
  }

  async build(spec, report) {
    const base = `${import.meta.env.BASE_URL}cars/${spec.id}/`;
    const [gltf, ao, floor] = await Promise.all([
      this.gltf.loadAsync(`${base}car.glb`, (event) => report(Math.min(1, event.loaded / spec.bytes))),
      this.shade(`${base}ao.webp`),
      this.shade(`${base}floor.webp`),
    ]);
    ao.channel = 1;
    await nextFrame();

    const root = new Group();
    const parts = {};
    const materials = new Map();
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((node) => {
      if (/^(body|door_[lr]|wheel_[fr][lr])$/.test(node.name)) parts[node.name] = node;
      if (!node.isMesh) return;
      const baked = Boolean(node.geometry.attributes.uv1);
      const source = node.material;
      const onDoor = node.parent?.name.startsWith("door") || node.parent?.parent?.name.startsWith("door");
      const key = `${source.uuid}:${baked}:${onDoor}`;
      if (!materials.has(key)) materials.set(key, this.finish(source, spec, baked ? ao : null, aniso));
      node.material = materials.get(key);
      node.material.userData.onDoor = onDoor;
      if (/^(glass|lens)/.test(source.name)) node.renderOrder = 2;
    });

    for (const [name, node] of Object.entries(parts)) {
      node.userData.rest = node.quaternion.clone();
      // 바퀴는 바닥에 닿아 있으니 축의 높이가 곧 반지름이다(앞뒤 크기가 다른 차도 있다).
      if (name.startsWith("wheel")) node.userData.radius = node.getWorldPosition(new Vector3()).y;
    }

    const ground = new PlaneGeometry(spec.length * 1.5, spec.length * 1.5);
    const { uv } = ground.attributes;
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
    const shadow = new Mesh(
      ground,
      new MeshBasicMaterial({ color: 0x0b0d0f, alphaMap: floor, transparent: true, opacity: 0.86, depthWrite: false, toneMapped: false, dithering: true }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    root.add(gltf.scene, shadow);

    const car = { spec, root, parts, materials: [...materials.values()], roll: 0, rollVel: 0, door: 0, doorVel: 0, doorGoal: 0 };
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
    if (ao && !/^(glass|lens)/.test(name)) {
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
    car.roll = roll ? -1.5 : 0;
    car.rollVel = 0;
    this.scene.add(car.root);
    this.rig.box = car.spec.box;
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
    this.car.doorGoal = open ? 1 : 0;
    this.wake();
  }

  hitDoor(x, y) {
    const doors = [this.car?.parts.door_l, this.car?.parts.door_r].filter(Boolean);
    if (!doors.length) return false;
    const point = new Vector2((x / this.rig.frame.width) * 2 - 1, 1 - (y / this.rig.frame.height) * 2);
    this.raycaster.setFromCamera(point, this.camera);
    return this.raycaster.intersectObjects(doors, true).length > 0;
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

    const moving = this.rig.step(dt);
    const acting = this.animateCar(dt);
    const alive = moving || acting;

    this.useRatio(alive ? this.motionRatio : this.full);
    this.renderer.render(this.scene, this.camera);

    if (alive) requestAnimationFrame(this.tick);
    else this.running = false;
  }

  animateCar(dt) {
    const { car } = this;
    let alive = false;

    if (Math.abs(car.roll) > 5e-4 || Math.abs(car.rollVel) > 1e-3) {
      const decay = Math.exp(-3.4 * dt);
      const push = (car.rollVel + 3.4 * car.roll) * dt;
      car.rollVel = (car.rollVel - 3.4 * push) * decay;
      car.roll = (car.roll + push) * decay;
      car.root.position.z = car.roll;
      for (const [name, node] of Object.entries(car.parts)) {
        if (!name.startsWith("wheel")) continue;
        node.quaternion.copy(node.userData.rest);
        node.rotateX(car.roll / node.userData.radius);
      }
      alive = true;
    }

    if (Math.abs(car.door - car.doorGoal) > 1e-3 || Math.abs(car.doorVel) > 1e-3) {
      const offset = car.door - car.doorGoal;
      const decay = Math.exp(-5 * dt);
      const push = (car.doorVel + 5 * offset) * dt;
      car.doorVel = (car.doorVel - 5 * push) * decay;
      car.door = car.doorGoal + (offset + push) * decay;
      // 음영은 문을 닫은 채로 구웠으니 문이 열리는 만큼 문 안쪽 음영을 걷어 낸다.
      for (const material of car.materials) if (material.userData.onDoor) material.aoMapIntensity = 1 - 0.75 * car.door;
      for (const [name, sign] of [["door_l", -1], ["door_r", 1]]) {
        const node = car.parts[name];
        if (!node) continue;
        node.quaternion.copy(node.userData.rest);
        node.rotateY(sign * car.door * car.spec.doorAngle);
      }
      alive = true;
    }
    return alive;
  }
}
