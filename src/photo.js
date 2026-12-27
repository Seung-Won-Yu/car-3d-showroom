// 사진 화면: 차 둘레를 돌며 구도를 잡고, 렌즈와 흐림을 고르고, 찍어서 저장한다.
import { FONT } from "./finder.js";
import { Lens } from "./lens.js";
import { clamp } from "./motion.js";

const $ = (selector) => document.querySelector(selector);
const MM = [24, 135]; // 렌즈의 초점거리. 36mm 필름 기준
export const WIDEST = 125; // 24mm로 세로 화면 전체를 볼 때의 화각
const VIEW = { target: [0, 0.55, 0], zoom: [0.4, 1.8], polRange: [0.5, 1.57], fov: 40, spin: false };
const OPEN = 0.13; // 흐림을 끝까지 올렸을 때 렌즈의 반지름(m)
const SHUTTER = 0.2; // 속도감을 끝까지 올렸을 때 셔터가 열려 있는 시간(초)

export class Photo {
  constructor(stage, calm, finder) {
    Object.assign(this, { stage, calm, finder });
    this.lens = new Lens(stage);
    this.on = false;
    this.widest = WIDEST;
    this.values = { mm: 50, blur: 0.42, rush: 0.45 };
    this.shape = [4, 5];
    this.els = { dot: $("#focus"), shutter: $("#shutter"), rush: $("#photo-rush").parentElement, aim: $("#photo-aim"), dark: $("#photo-dark") };
    for (const key of ["mm", "blur", "rush"]) {
      const slide = $(`#photo-${key}`);
      slide.addEventListener("input", () => {
        const share = slide.value / slide.max;
        this.values[key] = key === "mm" ? Math.round(MM[0] * (MM[1] / MM[0]) ** share) : share;
        this.tell();
        if (key === "mm") this.zoom();
        this.again();
      });
    }
    $("#photo-shape").addEventListener("change", (event) => {
      this.shape = event.target.value.split(":").map(Number);
      this.onShape();
      this.zoom();
    });
    this.els.shutter.addEventListener("click", () => this.shoot());
  }

  // subject: { name, credit, home, clear, nudge, from } nudge는 달리는 중에만
  open(subject) {
    this.on = true;
    this.subject = subject;
    this.focused = false;
    const { lens, stage } = this;
    lens.nudge = null;
    stage.lens = this;
    this.finder.onAgain = () => this.retake();
    this.els.rush.hidden = !subject.nudge;
    stage.rig.move(subject.home, subject.clear);
    stage.rig.setView({ ...VIEW, az: subject.from.az, pol: clamp(subject.from.pol, 0.9, 1.53) }, { snap: true });
    this.zoom();
    stage.rig.snap();
    this.tell();
    this.retake();
  }

  close() {
    this.on = false;
    this.busy?.(); // 찍던 중이면 그만둔다
    this.retake();
    this.stage.lens = null;
    this.lens.dispose();
  }

  // 찍을 네모를 놓고, 차가 그 안에 들어오게 하는 화면 크기를 돌려준다
  fit(area, gap) {
    const frame = this.finder.fit(area, this.shape, gap);
    this.crop = this.finder.crop;
    this.zoom();
    return frame;
  }

  // 초점거리를 화면 전체의 화각으로 바꾼다
  zoom() {
    const { view } = this.stage.rig;
    if (!this.on || !view) return;
    const { width, height } = this.crop;
    view.fov = clamp((Math.atan(((18 / this.values.mm) * this.stage.rig.frame.height) / Math.max(width, height)) * 360) / Math.PI, 4, 120);
    this.stage.wake();
  }

  tell() {
    const { mm, blur, rush } = this.values;
    for (const [key, share, text] of [["mm", Math.log(mm / MM[0]) / Math.log(MM[1] / MM[0]), `${mm}mm`], ["blur", blur, `${Math.round(blur * 100)}`], ["rush", rush, `${Math.round(rush * 100)}`]]) {
      const slide = $(`#photo-${key}`);
      slide.value = share * slide.max;
      slide.style.setProperty("--done", `${share * 100}%`);
      slide.setAttribute("aria-valuetext", text);
      slide.nextElementSibling.textContent = text;
    }
  }

  // 겹치던 것을 버리고 다시 시작한다
  again() {
    this.fresh = true;
    this.stage.wake();
  }

  focus(x, y) {
    if (this.finder.file || this.busy) return;
    const { crop, lens, els } = this;
    const at = [(x - crop.x) / crop.width, (y - crop.y) / crop.height];
    if (at.some((share) => share < 0 || share > 1)) return;
    this.ready();
    lens.focusAt(...at);
    this.focused = true;
    els.dot.style.left = `${at[0] * 100}%`;
    els.dot.style.top = `${at[1] * 100}%`;
    els.dot.getAnimations().forEach((one) => one.cancel());
    els.dot.animate([{ opacity: 0, transform: "scale(1.5)" }, { opacity: 1, transform: "none", offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: this.calm.matches ? 600 : 1100, easing: "ease-out" });
    this.again();
  }

  // 화면으로 보여 줄 때의 크기로 준비한다
  ready() {
    const { lens, crop, stage } = this;
    const scale = Math.min(stage.full, 2);
    lens.begin(Math.round(crop.width * scale), Math.round(crop.height * scale), crop, 96);
  }

  tune() {
    const { lens, values, subject, stage } = this;
    lens.radius = OPEN * values.blur ** 2;
    lens.nudge = subject.nudge && values.rush ? (share) => subject.nudge(share * SHUTTER * values.rush ** 1.5) : null;
    if (this.focused) return;
    // 따로 고르지 않았으면 카메라에 가까운 쪽 차체에 맞춘다
    const { home } = stage.rig;
    const { position } = stage.camera;
    const [dx, dz] = [position.x - home.x, position.z - home.z];
    const far = Math.hypot(dx, dz) || 1;
    const turn = Math.atan2(dx, dz) - home.heading;
    const [wide, , long] = stage.rig.size;
    const reach = 0.72 * Math.min(wide / 2 / Math.max(0.01, Math.abs(Math.sin(turn))), long / 2 / Math.max(0.01, Math.abs(Math.cos(turn))));
    lens.focus.set(home.x + (dx / far) * reach, home.y + 0.6, home.z + (dz / far) * reach);
  }

  // 카메라나 불빛이 움직였는지. 파도처럼 늘 움직이는 것은 세지 않는다
  get moving() {
    const { camera, now, dark } = this.stage;
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const seen = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements, now.dark, Number(dark) !== now.dark];
    const same = this.seen?.every((value, i) => Math.abs(value - seen[i]) < 1e-5);
    this.seen = seen;
    return !same;
  }

  // stage가 매 프레임 그리기 전에 묻는다. 겹치는 중이라 화면을 그대로 두면 되면 true
  draw(moving, interval) {
    if (this.finder.file) return true;
    const { lens } = this;
    if (moving) {
      // 찍는 중에 화면 크기가 바뀌었거나 그림판을 잃었다 되찾았으면 처음부터 다시 겹친다
      if (this.busy) this.expose();
      else this.fresh = true;
      return false;
    }
    if (this.fresh) {
      this.fresh = false;
      this.ready();
      this.tune();
      this.pace = 4;
      this.next = 16;
      return false;
    }
    if (lens.done) return true;
    // 기기가 버티는 만큼만 한 번에 겹친다
    this.pace = clamp(this.pace * (interval > 40 ? 0.6 : interval < 24 ? 1.3 : 1), 1, 12);
    lens.expose(Math.floor(this.pace));
    if (this.busy) {
      this.finder.progress(lens.count / lens.total);
      if (lens.done) this.busy();
      return true;
    }
    return lens.count < this.next;
  }

  // 그림판을 잃었다 되찾았을 때
  renew() {
    this.seen = null;
  }

  get waiting() {
    return !this.finder.file && (this.fresh || !this.lens.done);
  }

  // 새로 그린 화면 위, 찍을 네모 안에만 지금까지 겹친 그림을 얹는다
  paint() {
    const { lens, crop, stage } = this;
    if (this.finder.file || this.busy || this.fresh || lens.count < this.next) return;
    this.next = Math.min(lens.total, lens.count * 2);
    if (lens.done) this.next = Infinity;
    const { renderer, rig } = stage;
    renderer.setViewport(crop.x, rig.frame.height - crop.y - crop.height, crop.width, crop.height);
    lens.develop();
    renderer.setViewport(0, 0, rig.frame.width, rig.frame.height);
  }

  async shoot() {
    if (this.busy || this.finder.file) return;
    const { lens, stage, finder } = this;
    const [w, h] = this.shape;
    const phone = window.matchMedia("(pointer: coarse)").matches;
    const area = phone ? 3.3e6 : 5.8e6;
    const unit = Math.sqrt(area / (w * h));
    const [width, height] = [Math.round((unit * w) / 2) * 2, Math.round((unit * h) / 2) * 2];
    this.lock(true);
    try {
      const exposed = new Promise((resolve) => (this.busy = resolve));
      stage.rig.release(0, 0);
      stage.rig.snap();
      this.expose = () => {
        this.tune();
        lens.begin(width, height, this.crop, phone ? 144 : 320);
        this.fresh = false;
        this.pace = 2;
      };
      this.expose();
      stage.wake();
      await exposed;
      if (!this.on) return;
      const canvas = await lens.print();
      this.sign(canvas);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.93));
      canvas.width = canvas.height = 0;
      if (!this.on) return;
      await finder.show(blob, `${this.subject.file}.jpg`);
    } catch (error) {
      console.error(error);
      finder.say("사진을 만들지 못했어요. 다시 찍어 주세요.");
    } finally {
      this.busy = null;
      this.lock(false);
      lens.dispose();
      this.again();
    }
  }

  // 찍는 동안에는 구도와 렌즈를 바꾸지 못한다
  lock(on) {
    const { aim, dark, shutter } = this.els;
    this.finder.progress(on ? 0 : null);
    aim.inert = dark.disabled = shutter.disabled = on;
  }

  // 모델을 만든 사람과 사용 조건을 사진에도 남긴다(CC BY)
  sign(canvas) {
    const { width, height } = canvas;
    const pen = canvas.getContext("2d");
    const unit = Math.min(width, height) / 100;
    const shade = pen.createLinearGradient(0, height - unit * 14, 0, height);
    shade.addColorStop(0, "rgb(8 10 12 / 0)");
    shade.addColorStop(1, "rgb(8 10 12 / 0.5)");
    pen.fillStyle = shade;
    pen.fillRect(0, height - unit * 14, width, unit * 14);
    pen.textBaseline = "alphabetic";
    pen.fillStyle = "#fff";
    pen.font = `600 ${unit * 2.5}px ${FONT}`;
    pen.fillText(this.subject.name, unit * 3.6, height - unit * 3.8);
    pen.textAlign = "right";
    pen.globalAlpha = 0.86;
    pen.font = `400 ${unit * 1.75}px ${FONT}`;
    pen.fillText(`3D 모델 ${this.subject.credit}, CC BY 4.0`, width - unit * 3.6, height - unit * 3.8);
  }

  retake() {
    this.finder.hide();
    this.again();
  }
}
