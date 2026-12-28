// 속도 옆의 기어와 그 아래 가는 줄. 엔진 차는 회전수가, 전기차는 눈금에서 오른쪽으로 쓰는 힘이, 왼쪽으로 충전이 찬다.
import { flag, put } from "./dom.js";

const REST = 0.3; // 전기차의 줄에서 힘도 충전도 없는 자리. styles.css의 눈금과 같다

export class Meter {
  constructor(root) {
    this.root = root;
    this.gear = root.querySelector(".gear");
    this.fill = root.querySelector(".line i");
  }

  // state는 drive.dash
  show({ electric, gear, turn, load, charge }) {
    const charging = electric && charge > 0.04;
    const from = !electric ? 0 : charging ? REST * (1 - charge) : REST;
    const long = !electric ? Math.min(1, turn) : charging ? REST * charge : (1 - REST) * load;
    put(this.gear, gear === "R" ? "후진" : electric ? (charge > 0.4 ? "충전" : "") : gear === "P" ? "" : `${gear}단`);
    flag(this.root, "electric", electric);
    flag(this.root, "charging", charging);
    this.fill.style.transform = `translateX(${(from * 100).toFixed(1)}%) scaleX(${long.toFixed(3)})`;
  }
}
