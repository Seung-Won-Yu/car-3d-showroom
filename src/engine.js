// 엔진과 변속기: 속도와 가속 페달로 회전수와 기어를 정한다. 계기판과 소리가 같이 쓴다.
import { clamp, ease } from "./motion.js";

const SHIFT = 0.22; // 기어를 바꾸는 동안 힘이 빠지는 시간(초)

export class Engine {
  // gears: 기어마다 회전수가 끝까지 찼을 때의 속도(m/s). 전기차는 하나뿐이다.
  constructor({ gears, idle, redline }) {
    Object.assign(this, { gears, idle, redline });
    this.electric = gears.length === 1;
    this.rest();
  }

  rest() {
    this.gear = 0;
    this.rpm = this.idle;
    this.load = 0; // 엔진이 내는 힘(0~1)
    this.shifting = 0;
  }

  // 아직 회전수가 움직이는 중이면 true
  step(dt, { ahead, gas }) {
    const speed = Math.abs(ahead);
    this.shifting = Math.max(0, this.shifting - dt);
    if (!this.electric && !this.shifting && ahead > 0) {
      const ratio = speed / this.gears[this.gear];
      // 살살 밟으면 일찍 올리고, 속도가 떨어지면 다시 내린다. 두 기준을 벌려 두어 오르내리기를 되풀이하지 않는다.
      if (ratio > 0.74 + gas * 0.22 && this.gear < this.gears.length - 1) this.shift(1);
      else if (this.gear > 0 && speed / this.gears[this.gear - 1] < 0.52 + gas * 0.14) this.shift(-1);
    }
    if (ahead < 0) this.gear = 0;

    // 출발할 때는 클러치가 미끄러져서 바퀴보다 엔진이 먼저 돈다.
    const slip = this.electric ? 0 : gas * 0.34 * clamp(1 - speed / 7, 0, 1);
    const goal = Math.max(this.idle, this.redline * clamp(Math.max(speed / this.gears[this.gear], slip), 0, 1));
    const load = this.shifting ? 0 : gas;
    this.rpm += (goal - this.rpm) * ease(this.shifting ? 16 : 12, dt);
    this.load += (load - this.load) * ease(18, dt);
    return Math.abs(goal - this.rpm) > 4 || Math.abs(load - this.load) > 0.01;
  }

  shift(by) {
    this.gear += by;
    this.shifting = SHIFT;
  }
}
