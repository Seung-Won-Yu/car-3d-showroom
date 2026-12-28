// 게임패드: 왼쪽 막대나 십자 버튼으로 돌리고 방아쇠 두 개로 밟는다. 표준 배치를 따르는 패드만 읽는다.
import { clamp } from "./motion.js";

const DEAD = 0.1; // 막대가 가운데에서 이만큼은 쉰다
const HELD = { a: 0, y: 3, right: 5, brake: 6, gas: 7, menu: 9, dpadLeft: 14, dpadRight: 15 };

export class Gamepad {
  // onChange는 핸들과 페달이 달라질 때, onPress는 버튼을 새로 눌렀을 때("seat" | "again") 불린다
  constructor({ onChange, onPress }) {
    Object.assign(this, { onChange, onPress });
    this.on = false;
    this.input = { steer: 0, gas: 0, brake: 0, hand: 0 };
    this.down = {};
    window.addEventListener("gamepadconnected", () => this.watch());
  }

  get pad() {
    return [...(navigator.getGamepads?.() ?? [])].find((pad) => pad?.connected && pad.mapping === "standard");
  }

  // 시승하는 동안에만, 그것도 패드가 꽂혀 있을 때만 살핀다
  listen(on) {
    this.on = on;
    this.input = { steer: 0, gas: 0, brake: 0, hand: 0 };
    this.watch();
  }

  watch() {
    if (this.frame || !this.on) return;
    const look = () => {
      const { pad } = this;
      this.frame = this.on && pad ? requestAnimationFrame(look) : 0;
      if (this.on) this.read(pad);
    };
    look();
  }

  read(pad) {
    const value = (name) => pad?.buttons[HELD[name]]?.value ?? 0;
    const lean = pad?.axes[0] ?? 0;
    // 가운데 근처는 둔하게 해서 곧게 달리기 쉽게 한다
    const turned = Math.sign(lean) * clamp((Math.abs(lean) - DEAD) / (0.95 - DEAD), 0, 1) ** 1.5;
    const input = {
      steer: clamp(value("dpadLeft") - value("dpadRight") - turned, -1, 1),
      gas: value("gas"),
      brake: value("brake"),
      hand: Math.max(value("a"), value("right")) > 0.5 ? 1 : 0,
    };
    if (Object.keys(input).some((key) => Math.abs(input[key] - this.input[key]) > 0.004)) {
      this.input = input;
      this.onChange();
    }
    for (const [name, what] of [["y", "seat"], ["menu", "again"]]) {
      const down = value(name) > 0.5;
      if (down && !this.down[name]) this.onPress(what);
      this.down[name] = down;
    }
  }

  // 부딪힌 세기만큼 손에 울린다
  rumble(force) {
    this.pad?.vibrationActuator?.playEffect?.("dual-rumble", { duration: 60 + 140 * force, strongMagnitude: force, weakMagnitude: force * 0.6 })?.catch(() => {});
  }
}
