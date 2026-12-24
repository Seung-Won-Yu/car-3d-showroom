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

export function expose(parts) {
  window.showroomDebug = { ...parts, side: (options) => side(parts, options) };
}
