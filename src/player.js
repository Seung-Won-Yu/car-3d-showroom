// 다시 보기 화면: 멈추고, 원하는 때로 옮기고, 보는 자리를 바꾼다.
import { exact } from "./board.js";
import { Replay } from "./replay.js";

const $ = (selector) => document.querySelector(selector);
const put = (node, text) => node.textContent === text || (node.textContent = text);

export class Player {
  // onClose: 닫을 때
  constructor(stage, calm, cockpit, { onClose }) {
    Object.assign(this, { stage, cockpit, onClose });
    this.replay = new Replay(stage, calm, cockpit.drive.ghost, (type) => (type === "end" ? this.show() : type === "frame" && this.tick()));
    this.on = false;
    this.at = $("#replay-at");
    this.els = { clock: $("#lap"), speed: $("#speed"), play: $("#replay-play"), slow: $("#replay-slow") };
    this.at.addEventListener("input", () => {
      this.replay.seek((this.at.value / this.at.max) * this.replay.end);
      this.mark();
    });
    this.els.play.addEventListener("click", () => this.toggle());
    this.els.slow.addEventListener("click", () => {
      this.replay.slow = !this.replay.slow;
      this.show();
    });
    $("#replay-looks").addEventListener("change", (event) => this.replay.choose(event.target.value));
    // 마우스로 누른 단추에 초점이 남으면 스페이스가 그 단추를 또 누른다
    $("#replay").addEventListener("click", (event) => event.detail && setTimeout(() => this.on && $("#stage").focus({ preventScroll: true })));
    window.addEventListener("keydown", (event) => {
      if (!this.on || this.replay.held || this.replay.window || this.stage.filming || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") return this.onClose();
      if (event.target.closest?.("button, input:not(#replay-at)")) return;
      const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key];
      if (step) this.replay.seek(this.replay.time + step);
      else if (event.key === " ") this.toggle();
      else return;
      event.preventDefault();
    });
  }

  // name: 누구의 기록인지
  open({ lap, rival, name }) {
    this.on = true;
    const { sound } = this.cockpit;
    this.loud = sound.playing; // 시승하다 왔으면 돌아가서도 소리가 이어진다
    sound.start(this.stage.car.spec.engine.voice);
    this.replay.start({ lap, rival });
    $("#replay-looks input").checked = true;
    put($("#lap-note"), `${name}의 한 바퀴 ${exact(lap.time)}초`);
    this.show();
  }

  close() {
    this.on = false;
    this.replay.stop();
    if (this.loud) this.quiet(false); // 영상을 만들다 닫았으면 꺼져 있다
    else this.cockpit.sound.stop();
  }

  toggle(on = !this.replay.playing) {
    this.replay.play(on);
    this.show();
  }

  show() {
    const { replay, els } = this;
    put(els.play, replay.playing ? "멈춤" : replay.time >= replay.end ? "처음부터" : "재생");
    els.slow.setAttribute("aria-pressed", String(replay.slow));
    this.tick();
  }

  tick() {
    const { replay, els, at } = this;
    if (this.stage.filming) return;
    put(els.clock, replay.total.toFixed(1));
    put(els.speed, String(Math.round(replay.speed * 3.6)));
    if (document.activeElement !== at || replay.playing) at.value = Math.round((replay.time / replay.end) * at.max);
    this.mark();
    this.cockpit.sound.follow(this.heard);
  }

  // 지금 들려야 하는 소리
  get heard() {
    const { engine, speed, slide, off, ear } = this.replay;
    return { rpm: engine.rpm, redline: engine.redline, load: engine.load, speed, slide, off, seated: this.stage.inside, ear };
  }

  // 영상을 만드는 동안에는 소리를 내지 않는다
  quiet(on) {
    const { sound } = this.cockpit;
    if (on) sound.stop();
    else sound.start(this.stage.car.spec.engine.voice);
  }

  mark() {
    this.at.style.setProperty("--done", `${(this.at.value / this.at.max) * 100}%`);
    this.at.setAttribute("aria-valuetext", `${this.replay.total.toFixed(1)}초`);
  }
}
