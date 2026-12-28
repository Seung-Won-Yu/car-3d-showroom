// 엔진과 변속기: 속도와 가속 페달로 회전수와 기어를 정한다. 물리와 계기판과 소리가 같이 쓴다.
import { clamp, ease, mix, smooth } from "./motion.js";

const SHIFT = 0.22; // 기어를 바꾸는 동안 힘이 빠지는 시간(초)
const CHARGE = 2; // 발을 뗐을 때 이보다 세게(m/s²) 느려지는 전기차는 충전하는 차로 본다

export class Engine {
  // gears: 기어마다 회전수가 끝까지 찼을 때의 속도(m/s). 전기차는 하나뿐이다.
  // early: 끝까지 밟지 않았을 때 기어를 올리는 회전수(redline의 몇 배), shift: 기어를 바꾸는 시간, slack: 바꾸는 동안 남는 힘
  // turbo: 터보 압력이 차오르는 데 걸리는 시간(초). 0이면 터보를 기다리지 않는다
  constructor({ gears, idle, redline, early = 0.74, shift = SHIFT, slack = 0.35, turbo = 0 }, { ease: hold = 0 } = {}) {
    Object.assign(this, { gears, idle, redline, early, shiftFor: shift, slack, turbo });
    this.electric = gears.length === 1;
    this.recharging = this.electric && hold > CHARGE;
    this.rest();
  }

  rest() {
    this.gear = 0;
    this.rpm = this.idle;
    this.load = 0; // 엔진이 내는 힘(0~1)
    this.boost = 0; // 터보 압력(0~1)
    this.charge = 0; // 모터가 발전기가 되어 배터리를 채우는 정도(0~1)
    this.shifting = 0;
  }

  // 막 시동이 걸린 엔진은 한 번 부르릉 올라갔다가 내려앉는다
  fire() {
    this.rest();
    if (this.turbo) this.rpm = this.idle * 2.1;
  }

  // 가속 페달이 부르는 힘 가운데 지금 바퀴까지 가는 비율. 터보는 압력이 차야 제 힘을 낸다
  get push() {
    return (this.shifting ? this.slack : 1) * (this.turbo ? mix(0.36, 1, this.boost) : 1);
  }

  // 아직 회전수가 움직이는 중이면 true
  step(dt, { ahead, gas }) {
    const speed = Math.abs(ahead);
    const { early, turbo } = this;
    this.shifting = Math.max(0, this.shifting - dt);
    if (!this.electric && !this.shifting && ahead > 0) {
      const ratio = speed / this.gears[this.gear];
      // 살살 밟으면 일찍 올리고, 속도가 떨어지면 다시 내린다. 두 기준을 벌려 두어 오르내리기를 되풀이하지 않는다.
      if (ratio > early + gas * 0.22 && this.gear < this.gears.length - 1) this.shift(1);
      else if (this.gear > 0 && speed / this.gears[this.gear - 1] < early - 0.22 + gas * 0.14) this.shift(-1);
    }
    if (ahead < 0) this.gear = 0;

    // 출발할 때는 클러치가 미끄러져서 바퀴보다 엔진이 먼저 돈다.
    const slip = this.electric ? 0 : gas * 0.34 * clamp(1 - speed / 7, 0, 1);
    const goal = Math.max(this.idle, this.redline * clamp(Math.max(speed / this.gears[this.gear], slip), 0, 1));
    const load = this.shifting ? 0 : gas;
    this.rpm += (goal - this.rpm) * ease(this.shifting ? 16 : turbo ? 7 : 12, dt);
    this.load += (load - this.load) * ease(18, dt);
    const full = turbo ? gas * smooth(this.rpm / this.redline, 0.16, 0.36) : 0;
    if (turbo) this.boost += (full - this.boost) * ease(full > this.boost ? 2.3 / turbo : 5, dt);
    const charge = this.recharging && ahead > 0 ? (1 - Math.min(1, gas * 8)) * smooth(speed, 0.6, 5) : 0;
    this.charge += (charge - this.charge) * ease(14, dt);
    return Math.abs(goal - this.rpm) > 4 || Math.abs(load - this.load) > 0.01 || Math.abs(full - this.boost) > 0.01 || Math.abs(charge - this.charge) > 0.01;
  }

  shift(by) {
    this.gear += by;
    this.shifting = this.shiftFor;
  }
}
