// 시승 화면: 키보드와 터치 조작을 받고, 시간과 속도와 기록을 보여 준다.
import { clamp, wrap } from "./motion.js";
import { Drive } from "./drive.js";
import { isTrail } from "./ghost.js";
import { Sound } from "./sound.js";

const $ = (selector) => document.querySelector(selector);
const STORE = "showroom:records"; // 차마다 { time, splits, path, road }. road는 달린 코스이고, 시승장에서 달린 기록에는 없다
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
  best({ id, road }) {
    const lap = this.all()[id];
    return Number.isFinite(lap?.time) && lap.road === road && Array.isArray(lap.splits) && isTrail(lap.path) ? lap : null;
  },
  save({ id, road }, lap) {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...this.all(), [id]: { ...lap, road } }));
    } catch {
      // 이번에 달리는 동안의 기록만 남는다
    }
  },
};

const seconds = (value) => value.toFixed(1);
const compare = (gap) => (Math.abs(gap) < 0.05 ? "내 기록과 똑같아요" : `내 기록보다 ${Math.abs(gap).toFixed(1)}초 ${gap < 0 ? "빨라요" : "늦어요"}`);
const ASTRAY = "길을 벗어났어요. 화살표 쪽으로 돌아와 주세요.";
const put = (node, text) => node.textContent === text || (node.textContent = text);

export class Cockpit {
  constructor(stage, calm, { onLeave, onSeat, onLost }) {
    this.stage = stage;
    this.onLeave = onLeave;
    this.held = new Set();
    this.touch = { steer: 0, gas: 0, brake: 0, hand: 0 };
    this.on = false;
    this.onLost = onLost;
    this.sound = new Sound(() => stage.wake());
    this.drive = new Drive(stage, calm, (type, detail) => this.tell(type, detail));
    this.els = { lap: $("#lap"), speed: $("#speed"), note: $("#lap-note"), gate: $("#lap-gate"), way: $("#way") };

    $("#leave").addEventListener("click", () => onLeave());
    // 버튼에 초점이 남으면 스페이스가 손브레이크 대신 버튼을 다시 누른다
    const back = () => $("#stage").focus({ preventScroll: true });
    $("#again").addEventListener("click", () => {
      this.again();
      back();
    });
    $("#cockpit").addEventListener("click", () => onSeat(!this.drive.cockpit));
    $("#sound").setAttribute("aria-pressed", String(this.sound.on));
    $("#sound").addEventListener("click", () => {
      this.sound.set(!this.sound.on);
      $("#sound").setAttribute("aria-pressed", String(this.sound.on));
      this.stage.wake();
      back();
    });
    this.bindKeys();
    this.bindPad();
  }

  // 떠나기 전에 꼭 있어야 하는 것
  load() {
    return this.drive.load();
  }

  // 한가할 때 미리 해 두는 준비
  async prepare() {
    await this.drive.prepare();
    await this.sound.prepare(this.stage.car.spec.engine.voice);
  }

  keep(specs) {
    this.drive.keep(specs);
  }

  start(cockpit) {
    this.on = true;
    this.spec = this.stage.car.spec;
    this.drive.best = laps.best(this.spec);
    this.drive.start({ cockpit });
    this.drawMap();
    this.sound.start(this.spec.engine.voice);
    this.sit(cockpit);
    this.greet();
  }

  stop() {
    this.on = false;
    this.release();
    this.sound.stop();
    this.drive.stop();
  }

  sit(cockpit) {
    if (cockpit !== this.drive.cockpit) this.drive.sitIn(cockpit);
    $("#cockpit").setAttribute("aria-pressed", String(cockpit));
    // 운전석에서는 룸미러와 겹치지 않는 쪽에 지도를 둔다.
    $("#map").dataset.side = cockpit && this.spec.views.interior.target[0] > 0 ? "left" : "right";
  }

  again() {
    this.release();
    this.drive.reset();
    this.greet();
    this.stage.wake();
  }

  // 너무 멀리 가서 길로 데려왔을 때
  rescue() {
    this.drive.rescue();
    this.say("길로 다시 데려왔어요.");
  }

  greet() {
    const keys = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    this.say(`${this.spec.drive.feel} ${keys ? "방향키로 달리고, 스페이스로 뒤를 미끄러뜨려요." : "왼손으로 방향을 잡고 오른손으로 달려요."}`, 0);
  }

  // ---- 알림. hold초가 지나면 지운다(0이면 다음 알림까지 둔다). 아직 길 밖이면 길 안내로 돌아간다.

  say(text, hold = 2.6) {
    clearTimeout(this.clear);
    this.result = false;
    put(this.els.note, text);
    if (hold) this.clear = setTimeout(() => this.say(this.drive.off ? ASTRAY : "", 0), hold * 1000);
  }

  tell(type, detail) {
    const { drive, sound } = this;
    if (type === "frame") {
      this.show();
    } else if (type === "hit") {
      navigator.vibrate?.(18);
      sound.cone(drive.speed);
      this.say(`고깔 ${drive.hits}개, ${drive.hits}초를 더해요.`);
    } else if (type === "bump") {
      navigator.vibrate?.(40);
      sound.cone(9);
    } else if (type === "off") {
      this.say(ASTRAY, 0);
    } else if (type === "on") {
      if (!this.result) this.say("", 0);
    } else if (type === "lost") {
      this.onLost();
    } else if (type === "miss") {
      if (!this.result) this.say(`게이트 ${detail}개를 지나쳐서 ${detail * 3}초를 더해요.`, 4);
    } else if (type === "gate") {
      sound.gate();
      if (this.result) return; // 한 바퀴 결과를 읽는 동안에는 덮어쓰지 않는다
      const rival = drive.best?.splits[drive.splits.length - 1];
      if (drive.splits.length === 1 && !drive.hits) this.say("", 0);
      if (rival) this.say(compare(drive.splits.at(-1) - rival));
    } else if (type === "finish") {
      sound.gate(true);
      const before = drive.best?.time;
      const record = !before || detail.time < before;
      const cones = `${detail.missed ? ` 게이트 ${detail.missed}개를 지나쳤어요.` : ""}${detail.hits ? ` 고깔 ${detail.hits}개를 쳤어요.` : ""}`;
      if (record) {
        drive.best = { time: detail.time, splits: detail.splits, path: detail.path };
        laps.save(this.spec, drive.best);
      }
      this.say(`한 바퀴 ${seconds(detail.time)}초. ${!before ? "첫 기록이에요. 이제 유령차가 이 기록으로 달려요." : record ? `${seconds(before - detail.time)}초 빨라졌어요.` : `최고 기록은 ${seconds(before)}초예요.`}${cones}`, 6);
      this.result = true;
    }
  }

  show() {
    const { drive, els } = this;
    const { engine } = drive;
    this.moveMap();
    this.pointBack();
    this.sound.follow({ rpm: engine.rpm, redline: engine.redline, load: engine.load, speed: drive.speed, slide: Math.max(drive.slide, drive.input.hand && drive.speed > 2 ? 0.6 : 0), off: drive.off, seated: drive.cockpit });
    put(els.lap, seconds(drive.total));
    put(els.speed, String(Math.round(drive.speed * 3.6)));
    const count = drive.course.gates.length;
    const passed = `게이트 ${drive.splits.length}/${count}`;
    put(els.gate, drive.best ? `${passed}, 최고 ${seconds(drive.best.time)}초` : passed);
  }

  // ---- 작은 지도. 출발할 때 보는 쪽이 위다.

  drawMap() {
    const { line } = this.drive.course.route;
    this.shownGate = null;
    const map = $("#map");
    const xs = line.map(({ x }) => -x);
    const ys = line.map(({ z }) => -z);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    map.setAttribute("viewBox", `${left} ${top} ${Math.max(...xs) - left} ${Math.max(...ys) - top}`);
    const track = `M${line.map((_, i) => `${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`).join("L")}Z`;
    for (const path of map.querySelectorAll("path")) path.setAttribute("d", track);
    this.edge = { left: left - 3, top: top - 3, right: Math.max(...xs) + 3, bottom: Math.max(...ys) + 3 };
    this.els.dot = map.querySelector(".me");
    this.els.ghost = map.querySelector(".ghost");
    this.els.next = map.querySelector("line");
  }

  moveMap() {
    const { body, gate, course, ghost } = this.drive;
    const { left, top, right, bottom } = this.edge;
    // 코스에서 멀어져도 점은 지도 가장자리에 남는다.
    this.els.dot.setAttribute("transform", `translate(${clamp(-body.x, left, right)} ${clamp(-body.z, top, bottom)})`);
    this.els.ghost.style.display = ghost.at ? "" : "none";
    if (ghost.at) this.els.ghost.setAttribute("transform", `translate(${-ghost.at.x} ${-ghost.at.z})`);
    if (gate === this.shownGate) return;
    this.shownGate = gate;
    const { x, z, heading } = course.gates[gate];
    const [dx, dz] = [Math.cos(heading) * 6, -Math.sin(heading) * 6];
    for (const [name, value] of Object.entries({ x1: -x - dx, y1: -z - dz, x2: -x + dx, y2: -z + dz })) this.els.next.setAttribute(name, value);
  }

  // 길 밖에서는 길이 어느 쪽인지 화살표로 알려 준다. 화면 위쪽이 카메라가 보는 쪽이다.
  pointBack() {
    const { drive, els } = this;
    const { back } = drive;
    els.way.dataset.on = String(back !== null);
    if (back === null) return;
    const facing = drive.cockpit ? drive.body.heading : drive.lookAz + Math.PI;
    els.way.style.setProperty("--turn", `${wrap(facing - back)}rad`);
  }

  // ---- 조작

  release() {
    this.held.clear();
    this.touch = { steer: 0, gas: 0, brake: 0, hand: 0 };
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
    drive.input.hand = Math.max(on("hand"), touch.hand);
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
      if (event.code === "KeyM" && !event.repeat) return $("#sound").click();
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

    for (const [id, name] of [["#pedal-gas", "gas"], ["#pedal-brake", "brake"], ["#pedal-hand", "hand"]]) {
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
