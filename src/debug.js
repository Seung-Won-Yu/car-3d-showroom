// 개발 서버에서만 쓰는 도구. 콘솔에서 showroomDebug로 부른다. 배포 파일에는 들어가지 않는다.
import { PerspectiveCamera, Vector2 } from "three";
import { cars } from "./cars.js";

const LONGEST = Math.max(...cars.map(({ size }) => size[2])) + 0.1;
const WIDTH = 252;
const HEIGHT = 90;

// 지금 차의 옆모습을 모든 차가 같은 축척이 되도록 찍어 side.webp로 내려받는다.
async function side({ stage }, { save = true } = {}) {
  const { renderer, scene, car } = stage;
  const camera = new PerspectiveCamera(6, WIDTH / HEIGHT, 1, 200);
  const far = LONGEST / 2 / Math.tan((3 * Math.PI) / 180) / (WIDTH / HEIGHT);
  const tall = (LONGEST * HEIGHT) / WIDTH;
  // 앞 범퍼를 왼쪽 끝에 맞춰 이름과 같은 선에서 시작하게 한다.
  const middle = car.spec.size[2] / 2 - LONGEST / 2 + 0.05;
  camera.position.set(far, tall / 2 - 0.04, middle);
  camera.lookAt(0, tall / 2 - 0.04, middle);
  const scale = 4;
  const size = renderer.getSize(new Vector2());
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH * scale, HEIGHT * scale, false);
  renderer.render(scene, camera);
  const big = await createImageBitmap(renderer.domElement);
  renderer.setPixelRatio(ratio);
  renderer.setSize(size.x, size.y, false);
  stage.wake();
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(big, 0, 0, WIDTH, HEIGHT);
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.86 });
  if (save) Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${car.spec.id}-side.webp` }).click();
  return blob;
}

// 네 대를 한 자리에 세워 링크 미리보기 그림(og.jpg, 1200×630)을 찍는다.
const STAND = { turbo: [-4.2, 0.6, 0.5], falcon: [-1.5, -0.9, 0.5], n74: [1.6, 0.6, 0.5], hondae: [4.2, -0.9, 0.5] };
async function poster({ stage }, { save = true, stand = STAND, eye = [0, 1.9, 20], look = [0.1, 0.72, 0], fov = 19.4 } = {}) {
  const { renderer, scene } = stage;
  const all = await Promise.all(cars.map((spec) => stage.load(spec)));
  const before = stage.car;
  const kept = all.map(({ root }) => [root.position.clone(), root.rotation.y]);
  for (const car of all) {
    const [x, z, turn] = stand[car.spec.id];
    car.arrive(0);
    car.step(0.016, true);
    car.setLights(0);
    car.root.position.set(x, 0, z);
    car.root.rotation.y = turn;
    scene.add(car.root);
  }
  const [width, height, scale] = [1200, 630, 2];
  const camera = new PerspectiveCamera(fov, width / height, 1, 80);
  camera.position.set(...eye);
  camera.lookAt(...look);
  const size = renderer.getSize(new Vector2());
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(width * scale, height * scale, false);
  renderer.render(scene, camera);
  const big = await createImageBitmap(renderer.domElement);
  renderer.setPixelRatio(ratio);
  renderer.setSize(size.x, size.y, false);
  all.forEach(({ root }, i) => {
    scene.remove(root);
    root.position.copy(kept[i][0]);
    root.rotation.y = kept[i][1];
  });
  scene.add(before.root);
  stage.wake();
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  const style = getComputedStyle(document.querySelector("#app"));
  const back = context.createLinearGradient(0, 0, 0, height);
  for (const [at, name] of [[0, "top"], [0.46, "haze"], [0.74, "floor"], [1, "floor"]]) back.addColorStop(at, style.getPropertyValue(`--back-${name}`).trim());
  context.fillStyle = back;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(big, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
  if (save) Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "og.jpg" }).click();
  return blob;
}

export function expose(parts) {
  window.showroomDebug = { ...parts, side: (options) => side(parts, options), poster: (options) => poster(parts, options) };
}
