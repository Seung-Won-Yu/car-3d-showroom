// 시승 화면: 키보드와 터치 조작을 받고, 시간과 속도와 기록을 보여 준다.
import { clamp } from "./motion.js";
import { Drive } from "./drive.js";

const $ = (selector) => document.querySelector(selector);
const STORE = "showroom:laps";
const KEYS = {
  ArrowUp: "gas", KeyW: "gas",
  ArrowDown: "brake", KeyS: "brake",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  Space: "hand",
};

// 저장이 막힌 브라우저에서도 달리는 데는 문제가 없어야 한다.
const laps = {
  all() {
    try {
      return JSON.parse(localStorage.getItem(STORE)) ?? {};
    } catch {
      return {};
    }
  },
  best(id) {
    const lap = this.all()[id];
    return Number.isFinite(lap?.time) && Array.isArray(lap.splits) ? lap : null;
  },
  save(id, lap) {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...this.all(), [id]: lap }));
    } catch {
      // 이번에 달리는 동안의 기록만 남는다
    }
  },
};

const seconds = (value) => value.toFixed(1);
const signed = (value) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)}초`;
const put = (node, text) => node.textContent === text || (node.textContent = text);

export class Cockpit {
  constructor(stage, calm, { onLeave, onSeat }) {
    this.stage = stage;
    this.onLeave = onLeave;
    this.held = new Set();
    this.touch = { steer: 0, gas: 0, brake: 0 };
    this.on = false;
    this.best = null;
    this.drive = new Drive(stage, calm, (type, detail) => this.tell(type, detail));
    this.els = { lap: $("#lap"), speed: $("#speed"), note: $("#lap-note"), gate: $("#lap-gate") };

    $("#leave").addEventListener("click", () => onLeave());
    $("#again").addEventListener("click", () => {
      this.again();
      // 버튼에 초점이 남으면 스페이스가 손브레이크 대신 버튼을 다시 누른다
      $("#stage").focus({ preventScroll: true });
    });
    $("#cockpit").addEventListener("click", () => onSeat(!this.drive.cockpit));
    this.drawMap();
    this.bindKeys();
    this.bindPad();
  }

  start(cockpit) {
    this.on = true;
    this.carId = this.stage.car.spec.id;
    this.best = laps.best(this.carId);
    this.drive.start({ cockpit });
    this.sit(cockpit);
    this.greet();
  }

  stop() {
    this.on = false;
    this.release();
    this.drive.stop();
  }

  sit(cockpit) {
    if (cockpit !== this.drive.cockpit) this.drive.sitIn(cockpit);
    $("#cockpit").setAttribute("aria-pressed", String(cockpit));
  }

  again() {
    this.release();
    this.drive.reset();
    this.greet();
    this.stage.wake();
  }

  greet() {
    const keys = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    this.say(keys ? "방향키로 달려요. 스페이스를 누르면 뒤가 미끄러져요." : "왼손은 방향, 오른손은 속도예요.", 0);
  }

  // ---- 알림. hold초가 지나면 지운다(0이면 다음 알림까지 둔다)

  say(text, hold = 2.6) {
    clearTimeout(this.clear);
    this.result = false;
    put(this.els.note, text);
    if (hold) this.clear = setTimeout(() => this.say("", 0), hold * 1000);
  }

  tell(type, detail) {
    const { drive } = this;
    if (type === "frame") {
      this.show();
    } else if (type === "hit") {
      navigator.vibrate?.(18);
      this.say(`고깔 ${drive.hits}개, ${drive.hits}초를 더해요.`);
    } else if (type === "miss") {
      this.say("게이트를 지나쳤어요. 돌아가 주세요.", 4);
    } else if (type === "gate") {
      if (this.result) return; // 한 바퀴 결과를 읽는 동안에는 덮어쓰지 않는다
      const rival = this.best?.splits[drive.splits.length - 1];
      if (drive.splits.length === 1 && !drive.hits) this.say("", 0);
      if (rival) this.say(`내 기록보다 ${signed(drive.splits.at(-1) - rival)}`);
    } else if (type === "finish") {
      const before = this.best?.time;
      const record = !before || detail.time < before;
      const cones = detail.hits ? ` 고깔 ${detail.hits}개를 쳤어요.` : "";
      if (record) {
        this.best = { time: detail.time, splits: detail.splits };
        laps.save(this.carId, this.best);
      }
      this.say(`한 바퀴 ${seconds(detail.time)}초. ${!before ? "첫 기록이에요." : record ? `${seconds(before - detail.time)}초 빨라졌어요.` : `최고 기록은 ${seconds(before)}초예요.`}${cones}`, 6);
      this.result = true;
    }
  }

  show() {
    const { drive, els } = this;
    this.moveMap();
    put(els.lap, seconds(drive.total));
    put(els.speed, String(Math.round(drive.speed * 3.6)));
    const count = drive.course.gates.length;
    const passed = `게이트 ${drive.splits.length}/${count}`;
    put(els.gate, this.best ? `${passed}, 최고 ${seconds(this.best.time)}초` : passed);
  }

  // ---- 작은 지도. 출발할 때 보는 쪽이 위다.

  drawMap() {
    const { line } = this.drive.course;
    const map = $("#map");
    const xs = line.map(({ x }) => -x);
    const ys = line.map(({ z }) => -z);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    map.setAttribute("viewBox", `${left} ${top} ${Math.max(...xs) - left} ${Math.max(...ys) - top}`);
    map.querySelector("path").setAttribute("d", `M${line.map((_, i) => `${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`).join("L")}Z`);
    this.els.dot = map.querySelector("circle");
    this.els.next = map.querySelector("line");
  }

  moveMap() {
    const { body, gate, course } = this.drive;
    this.els.dot.setAttribute("transform", `translate(${-body.x} ${-body.z})`);
    if (gate === this.shownGate) return;
    this.shownGate = gate;
    const { x, z, heading } = course.gates[gate];
    const [dx, dz] = [Math.cos(heading) * 6, -Math.sin(heading) * 6];
    for (const [name, value] of Object.entries({ x1: -x - dx, y1: -z - dz, x2: -x + dx, y2: -z + dz })) this.els.next.setAttribute(name, value);
  }

  // ---- 조작

  release() {
    this.held.clear();
    this.touch = { steer: 0, gas: 0, brake: 0 };
    for (const pedal of document.querySelectorAll(".pedal")) delete pedal.dataset.on;
    $("#wheel-pad i").style.transform = "";
    this.apply();
  }

  apply() {
    const { held, touch, drive } = this;
    const on = (name) => Number([...held].some((code) => KEYS[code] === name));
    drive.input.steer = clamp(on("left") - on("right") + touch.steer, -1, 1);
    drive.input.gas = Math.max(on("gas"), touch.gas);
    drive.input.brake = Math.max(on("brake"), touch.brake);
    drive.input.hand = on("hand");
    if (this.on) this.stage.wake();
  }

  bindKeys() {
    window.addEventListener("keydown", (event) => {
      if (!this.on || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === "Escape") return this.onLeave();
      // 버튼에 초점이 있으면 스페이스는 그 버튼을 누르는 키다
      if (event.code === "Space" && event.target.closest?.("button")) return;
      if (event.code === "KeyR" && !event.repeat) return this.again();
      if (event.code === "KeyC" && !event.repeat) return $("#cockpit").click();
      if (!KEYS[event.code]) return;
      event.preventDefault();
      this.held.add(event.code);
      this.apply();
    });
    window.addEventListener("keyup", (event) => {
      // macOS는 Cmd를 누른 채 뗀 키를 알려 주지 않아서, Cmd를 떼면 모두 놓은 것으로 본다
      if (event.key === "Meta" && this.on) return this.release();
      if (this.held.delete(event.code)) this.apply();
    });
    window.addEventListener("blur", () => this.on && this.release());
  }

  bindPad() {
    const wheel = $("#wheel-pad");
    const knob = wheel.querySelector("i");
    let from = null;
    const steer = (event) => {
      const reach = wheel.clientWidth / 2 - 14;
      const x = clamp(event.clientX - from.x, -reach, reach);
      knob.style.transform = `translateX(${x}px)`;
      // 가운데 근처는 둔하게 해서 곧게 달리기 쉽게 한다
      const amount = x / reach;
      this.touch.steer = -Math.sign(amount) * Math.abs(amount) ** 1.4;
      this.apply();
    };
    wheel.addEventListener("pointerdown", (event) => {
      wheel.setPointerCapture(event.pointerId);
      const box = wheel.getBoundingClientRect();
      from = { id: event.pointerId, x: box.left + box.width / 2 };
      steer(event);
    });
    wheel.addEventListener("pointermove", (event) => from?.id === event.pointerId && steer(event));
    const straight = (event) => {
      if (from?.id !== event.pointerId) return;
      from = null;
      knob.style.transform = "";
      this.touch.steer = 0;
      this.apply();
    };
    wheel.addEventListener("pointerup", straight);
    wheel.addEventListener("pointercancel", straight);

    for (const [id, name] of [["#pedal-gas", "gas"], ["#pedal-brake", "brake"]]) {
      const pedal = $(id);
      const press = (value) => {
        this.touch[name] = value;
        if (value) pedal.dataset.on = "";
        else delete pedal.dataset.on;
        this.apply();
      };
      pedal.addEventListener("pointerdown", (event) => {
        pedal.setPointerCapture(event.pointerId);
        press(1);
      });
      pedal.addEventListener("pointerup", () => press(0));
      pedal.addEventListener("pointercancel", () => press(0));
    }
  }
}
