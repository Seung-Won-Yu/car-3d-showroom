// 눌러 보는 특징: 차에 찍은 작은 점. 끌어서 돌리는 손짓을 가로채지 않도록 점은 그리기만 하고, 누른 자리는 at()으로 찾는다.
import { Vector3 } from "three";
import { clamp } from "./motion.js";

const STORE = "showroom:hint";
const REACH = 24; // 점에서 이만큼 안쪽을 누르면 고른 것으로 본다(px)
const EDGE = 64; // 이름표가 화면 밖으로 나가지 않게 두는 여백(px)
const spot = new Vector3();
const facing = new Vector3();
const toEye = new Vector3();

export class Spots {
  constructor(host, stage, onPick) {
    Object.assign(this, { host, stage, onPick });
    this.marks = [];
    try {
      this.hint = !localStorage.getItem(STORE);
    } catch {
      this.hint = false;
    }
  }

  wear(car) {
    this.car = car;
    this.host.replaceChildren();
    this.marks = car.spec.spots.map((spec) => {
      const button = Object.assign(document.createElement("button"), { type: "button", className: "spot" });
      const label = Object.assign(document.createElement("span"), { textContent: spec.name });
      button.setAttribute("aria-label", spec.name);
      button.append(label);
      // 키보드와 화면 낭독기로 누를 때만 온다. 손과 마우스는 at()을 거친다.
      button.addEventListener("click", () => this.onPick(spec));
      this.host.append(button);
      const door = spec.act === "doors" && car.doors.find(({ side }) => side === Math.sign(spec.at[0]))?.node;
      const node = door || car.chassis;
      const place = new Vector3(...spec.at);
      if (door) place.sub(door.position);
      return { spec, button, label, node, place, face: new Vector3(...spec.face).normalize(), x: 0, y: 0, on: false };
    });
  }

  // 매 프레임 점을 차에 붙여 놓는다. 뒤로 돌아갔거나 글자에 가린 점은 숨긴다.
  place() {
    const { camera, rig } = this.stage;
    const { width, height, top, bottom } = rig.frame;
    let hinted = !this.hint;
    for (const mark of this.marks) {
      const { button, label, spec, node, place, face } = mark;
      spot.copy(place).applyMatrix4(node.matrixWorld);
      facing.copy(face).transformDirection(node.matrixWorld);
      const seen = facing.dot(toEye.subVectors(camera.position, spot).normalize()) > 0.16;
      spot.project(camera);
      mark.x = ((spot.x + 1) / 2) * width;
      mark.y = ((1 - spot.y) / 2) * height;
      mark.on = seen && mark.x > 12 && mark.x < width - 12 && mark.y > top && mark.y < height - bottom - 8;
      button.style.transform = `translate(${mark.x.toFixed(1)}px, ${mark.y.toFixed(1)}px)`;
      button.dataset.on = String(mark.on);
      label.style.setProperty("--shift", `${(clamp(mark.x, EDGE, width - EDGE) - mark.x).toFixed(0)}px`);
      // 처음 온 사람에게만 점 하나에 무엇을 할 수 있는지 적어 둔다.
      const teach = !hinted && mark.on;
      if (teach) hinted = true;
      button.dataset.hint = String(teach);
      const text = teach ? "눌러 보세요" : spec.name;
      if (label.textContent !== text) label.textContent = text;
    }
  }

  // 화면의 한 점에서 가장 가까운 특징
  at(x, y) {
    let best = null;
    let near = REACH;
    for (const mark of this.marks) {
      const away = Math.hypot(mark.x - x, mark.y - y);
      if (mark.on && away < near) [best, near] = [mark.spec, away];
    }
    return best;
  }

  hover(spec) {
    for (const { button, spec: own } of this.marks) button.dataset.over = String(own === spec);
  }

  // 지금 보고 있는 특징을 표시한다. 한 번 눌러 봤으면 안내는 더 보이지 않는다.
  mark(spec) {
    for (const { button, spec: own } of this.marks) button.setAttribute("aria-pressed", String(own === spec));
    if (!spec || !this.hint) return;
    this.hint = false;
    try {
      localStorage.setItem(STORE, "seen");
    } catch {
      // 다음에 와도 안내가 다시 나올 뿐이다
    }
  }
}
