// 시승 화면: 키보드와 터치 조작을 받고, 시간과 속도와 기록을 보여 준다.
import { clamp, wrap } from "./motion.js";
import { exact } from "./board.js";
import { Drive } from "./drive.js";
import { Sound } from "./sound.js";

const $ = (selector) => document.querySelector(selector);
const KEYS = {
  ArrowUp: "gas", KeyW: "gas",
  ArrowDown: "brake", KeyS: "brake",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  Space: "hand",
};

const seconds = (value) => value.toFixed(1);
const compare = (gap, who) => (Math.abs(gap) < 0.05 ? "지금 나란히 달려요" : `${who}보다 ${seconds(Math.abs(gap))}초 ${gap < 0 ? "빨라요" : "늦어요"}`);
const ASTRAY = "길을 벗어났어요. 화살표 쪽으로 돌아와 주세요.";
const put = (node, text) => node.textContent === text || (node.textContent = text);

export class Cockpit {
  constructor(stage, calm, records, { listens, onLeave, onSeat, onAgain, onLap }) {
    Object.assign(this, { stage, records, listens, onLeave, onLap });
    this.picks = new Map(); // 차마다 고른 상대. 고르지 않았으면 바로 위의 기록과 달린다
    this.held = new Set();
    this.touch = { steer: 0, gas: 0, brake: 0, hand: 0 };
    this.on = false;
    this.sound = new Sound(() => stage.wake());
    this.drive = new Drive(stage, calm, (type, detail) => this.tell(type, detail));
    this.els = { lap: $("#lap"), speed: $("#speed"), note: $("#lap-note"), gate: $("#lap-gate"), way: $("#way"), tag: $("#tag") };

    $("#leave").addEventListener("click", () => onLeave());
    // 버튼에 초점이 남으면 스페이스가 손브레이크 대신 버튼을 다시 누른다
    const back = () => $("#stage").focus({ preventScroll: true });
    this.onAgain = () => (onAgain(), back());
    $("#again").addEventListener("click", this.onAgain);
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
    return this.stage.site.load(this.stage.car.spec);
  }

  // 한가할 때 미리 해 두는 준비
  async prepare() {
    await this.load();
    await this.drive.prepare();
    await this.sound.prepare(this.stage.car.spec.engine.voice);
  }

  start(cockpit) {
    this.on = true;
    this.spec = this.stage.car.spec;
    this.drive.start({ cockpit });
    this.meet();
    this.drawMap();
    this.sound.start(this.spec.engine.voice);
    this.sit(cockpit);
    this.greet();
  }

  // 같이 달릴 상대
  rivalOf(spec) {
    return this.records.table(spec).find(({ key }) => key === this.picks.get(spec.id)) ?? this.records.next(spec);
  }

  meet() {
    this.rival = this.rivalOf(this.spec);
    this.drive.best = this.records.best(this.spec);
    this.drive.rival = this.rival?.lap;
    put(this.els.tag, this.rival?.kind === "me" ? "내 기록" : (this.rival?.name ?? ""));
  }

  stop() {
    this.finish();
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

  // 결과가 나오기 전에 떠나거나 다시 출발해도 마친 기록은 남긴다.
  finish() {
    this.hush = true;
    this.drive.seal();
    this.hush = false;
  }

  again() {
    this.finish();
    this.drive.reset();
    this.release();
    this.drive.sitIn(this.drive.cockpit);
    this.meet();
    this.greet();
    this.stage.wake();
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
      if (!drive.done) this.say(`고깔 ${drive.hits}개, ${drive.hits}초를 더해요.`);
    } else if (type === "bump") {
      navigator.vibrate?.(40);
      sound.cone(9);
    } else if (type === "off") {
      if (!drive.done) this.say(ASTRAY, 0);
    } else if (type === "on") {
      if (!this.result) this.say("", 0);
    } else if (type === "miss") {
      if (!this.result) this.say(`게이트 ${detail}개를 지나쳐서 ${detail * 3}초를 더해요.`, 4);
    } else if (type === "gate") {
      sound.gate();
      if (this.result) return; // 한 바퀴 결과를 읽는 동안에는 덮어쓰지 않는다
      const rival = drive.rival?.splits[drive.splits.length - 1];
      if (drive.splits.length === 1 && !drive.hits) this.say("", 0);
      if (rival) this.say(compare(drive.splits.at(-1) - rival, this.rival.kind === "me" ? "내 기록" : this.rival.name));
    } else if (type === "finish") {
      this.release();
      sound.gate(true);
      this.say("한 바퀴를 마쳤어요.", 0);
      this.result = true;
    } else if (type === "lap") {
      this.keep(detail);
    }
  }

  // 마친 기록을 순위에 올린다. 고른 상대를 이겼으면 다음에는 바로 위의 기록과 달린다.
  keep(detail) {
    const { spec, records, rival } = this;
    const [old, before] = [records.best(spec), records.table(spec)];
    const lap = records.add(spec, detail);
    if (lap && rival && lap.time < rival.lap.time) this.picks.delete(spec.id);
    if (this.hush) return;
    const table = records.table(spec);
    const place = table.findIndex(({ kind }) => kind === "me") + 1;
    const news = !lap ? "" : !old ? "첫 기록이에요." : lap.time < old.time ? `${exact(old.time - lap.time)}초 빨라졌어요.` : `내 최고는 ${exact(old.time)}초예요.`;
    const cost = [detail.missed && `게이트 ${detail.missed}개를 지나쳐 ${detail.missed * 3}초`, detail.hits && `고깔 ${detail.hits}개를 쳐서 ${detail.hits}초`].filter(Boolean);
    if (!lap) this.news = "이번 바퀴는 순위에 올리지 않았어요. 길을 따라 6분 안에 돌면 올라가요.";
    else this.news = `${news} ${table.length}개 기록 중 ${place}위예요.${cost.length ? ` ${cost.join(", ")}를 더했어요.` : ""}`;
    this.say(this.news, 0);
    this.result = true;
    this.onLap({ lap: lap ?? detail, before });
  }

  show() {
    const { drive, els } = this;
    const { engine } = drive;
    this.moveMap();
    this.pointBack();
    this.sound.follow({ rpm: engine.rpm, redline: engine.redline, load: engine.load, speed: drive.speed, slide: Math.max(drive.slide, drive.input.hand && drive.speed > 2 ? 0.6 : 0), off: drive.off, seated: drive.cockpit });
    put(els.lap, drive.done ? exact(drive.total) : seconds(drive.total));
    put(els.speed, String(Math.round(drive.speed * 3.6)));
    const count = drive.course.gates.length;
    const passed = `게이트 ${drive.splits.length}/${count}`;
    put(els.gate, this.rival ? `${passed}, 상대 ${seconds(this.rival.lap.time)}초` : passed);
    this.nameGhost();
  }

  // 앞서가는 유령차 위에 누구인지 적는다.
  nameGhost() {
    const { ghost } = this.drive;
    const { tag } = this.els;
    const on = ghost.root.visible && !this.drive.done;
    if (tag.dataset.on !== String(on)) tag.dataset.on = String(on);
    if (!on) return;
    const { width, height } = this.stage.rig.frame;
    const { x, y } = ghost.spot(this.stage.camera, this.spec.size[1]);
    tag.style.transform = `translate(${((x + 1) / 2) * width}px, ${((1 - y) / 2) * height}px) translate(-50%, -100%)`;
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
    if (drive.done) return; // 마친 차는 스스로 선다
    const on = (name) => Number([...held].some((code) => KEYS[code] === name));
    drive.input.steer = clamp(on("left") - on("right") + touch.steer, -1, 1);
    drive.input.gas = Math.max(on("gas"), touch.gas);
    drive.input.brake = Math.max(on("brake"), touch.brake);
    drive.input.hand = Math.max(on("hand"), touch.hand);
    if (this.on) this.stage.wake();
  }

  bindKeys() {
    window.addEventListener("keydown", (event) => {
      if (!this.on || !this.listens() || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === "Escape") return this.onLeave();
      // 버튼에 초점이 있으면 스페이스는 그 버튼을 누르는 키다
      if (event.code === "Space" && event.target.closest?.("button")) return;
      if (event.code === "KeyR" && !event.repeat) return this.onAgain();
      if (event.code === "KeyC" && !event.repeat) return $("#cockpit").click();
      if (event.code === "KeyM" && !event.repeat) return $("#sound").click();
      if (!KEYS[event.code] || this.drive.done) return;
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
