// 개발 서버에서만 쓰는 도구. 콘솔에서 showroomDebug로 부른다. 배포 파일에는 들어가지 않는다.
import { MathUtils, PerspectiveCamera, Vector2 } from "three";
import { cars } from "./cars.js";

const LONGEST = Math.max(...cars.map(({ size }) => size[2])) + 0.1;
const WIDTH = 252;
const HEIGHT = 90;

// 화면 크기와 상관없이 정해진 크기로 찍는다. 크게 그린 뒤 줄여서 가장자리를 매끈하게 한다.
async function shoot(stage, camera, { width, height, scale, type, quality, name, save }) {
  const { renderer, scene } = stage;
  const size = renderer.getSize(new Vector2());
  const ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(width * scale, height * scale, false);
  camera.updateMatrixWorld();
  if (stage.site.course.root.visible) stage.site.course.reflect?.(camera);
  renderer.render(scene, camera);
  const big = await createImageBitmap(renderer.domElement);
  renderer.setPixelRatio(ratio);
  renderer.setSize(size.x, size.y, false);
  stage.wake();
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(big, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type, quality });
  if (save) Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }).click();
  return blob;
}

// 지금 차의 옆모습을 모든 차가 같은 축척이 되도록 길 없이 찍어 side.webp로 내려받는다.
async function side({ stage }, { save = true } = {}) {
  const { car, site } = stage;
  const camera = new PerspectiveCamera(6, WIDTH / HEIGHT, 1, 200);
  const far = LONGEST / 2 / Math.tan((3 * Math.PI) / 180) / (WIDTH / HEIGHT);
  const tall = (LONGEST * HEIGHT) / WIDTH;
  // 앞 범퍼를 왼쪽 끝에 맞춰 이름과 같은 선에서 시작하게 한다.
  const middle = car.spec.size[2] / 2 - LONGEST / 2 + 0.05;
  camera.position.set(far, tall / 2 - 0.04, middle);
  camera.lookAt(0, tall / 2 - 0.04, middle);
  site.course.root.visible = false;
  const shot = shoot(stage, camera, { width: WIDTH, height: HEIGHT, scale: 4, type: "image/webp", quality: 0.86, name: `${car.spec.id}-side.webp`, save });
  site.course.root.visible = true;
  return shot;
}

// 지금 차를 그 차의 길 위에서 찍어 링크 미리보기 그림(og.jpg)으로 내려받는다. 각도는 도, 거리는 m.
async function poster({ stage }, { save = true, az = 33, pol = 86, far = 9.6, look = [0, 0.9, -0.2], fov = 24 } = {}) {
  const [width, height] = [1200, 630];
  const camera = new PerspectiveCamera(fov, width / height, 0.1, 900);
  camera.position.setFromSphericalCoords(far, MathUtils.degToRad(pol), MathUtils.degToRad(az));
  camera.position.y += look[1];
  camera.lookAt(...look);
  return shoot(stage, camera, { width, height, scale: 2, type: "image/jpeg", quality: 0.88, name: "og.jpg", save });
}

export function expose(parts) {
  window.showroomDebug = { ...parts, side: (options) => side(parts, options), poster: (options) => poster(parts, options) };
}
