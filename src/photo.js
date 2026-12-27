// 사진 화면: 차 둘레를 돌며 구도를 잡고, 렌즈와 흐림을 고르고, 찍어서 저장한다.
import { Lens } from "./lens.js";
import { clamp } from "./motion.js";

const $ = (selector) => document.querySelector(selector);
const MM = [24, 135]; // 렌즈의 초점거리. 36mm 필름 기준
const VIEW = { target: [0, 0.55, 0], zoom: [0.4, 1.8], polRange: [0.5, 1.57], fov: 40, spin: false };
const OPEN = 0.13; // 흐림을 끝까지 올렸을 때 렌즈의 반지름(m)
const SHUTTER = 0.2; // 속도감을 끝까지 올렸을 때 셔터가 열려 있는 시간(초)
const FONT = 'Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

export class Photo {
  constructor(stage, calm) {
    Object.assign(this, { stage, calm });
    this.lens = new Lens(stage);
    this.on = false;
    this.values = { mm: 50, blur: 0.42, rush: 0.45 };
    this.shape = [4, 5];
    this.els = { finder: $("#finder"), print: $("#print"), shot: $("#print img"), aim: $("#photo-aim"), kept: $("#photo-kept"), dot: $("#focus"), shutter: $("#shutter"), save: $("#photo-save"), send: $("#photo-send"), rush: $("#photo-rush").parentElement, note: $("#photo-note") };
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
    this.els.save.addEventListener("click", () => this.save());
    this.els.send.addEventListener("click", () => navigator.share({ files: [this.printed] }).catch((error) => error.name !== "AbortError" && this.save()));
    $("#photo-again").addEventListener("click", () => this.retake());
  }

  // subject: { name, credit, home, clear, nudge, from } nudge는 달리는 중에만
  open(subject) {
    this.on = true;
    this.subject = subject;
    this.focused = false;
    const { lens, stage } = this;
    lens.nudge = null;
    stage.lens = this;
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

  // 찍을 네모. area는 글자가 가리지 않는 곳
  fit({ width, height, top, bottom, panel }, gap) {
    const [w, h] = this.shape;
    // 넓은 화면에서는 고르는 판의 위와 옆 가운데 더 크게 잡히는 쪽에 둔다
    const places = [{ left: gap, wide: width - gap * 2, high: height - top - bottom - gap }, { left: panel + gap, wide: width - panel - gap * 2, high: height - top - gap }];
    for (const place of places) place.scale = Math.min(place.wide / w, place.high / h);
    const { left, wide, high, scale } = places[0].scale > places[1].scale ? places[0] : places[1];
    const crop = { width: Math.round(w * scale), height: Math.round(h * scale) };
    crop.x = Math.round(left + (wide - crop.width) / 2);
    crop.y = Math.round(top + (high - crop.height) / 2);
    this.crop = crop;
    for (const el of [this.els.finder, this.els.print]) Object.assign(el.style, { left: `${crop.x}px`, top: `${crop.y}px`, width: `${crop.width}px`, height: `${crop.height}px` });
    this.zoom();
    return { width, height, top: crop.y, bottom: height - crop.y - crop.height, side: (width - crop.width) / 2, slide: (width - crop.width) / 2 - crop.x };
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
    if (this.printed || this.busy) return;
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
    if (this.printed) return true;
    const { lens } = this;
    if (moving && !this.busy) {
      this.fresh = true;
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
      this.els.finder.style.setProperty("--done", lens.count / lens.total);
      if (lens.done) this.busy();
      return true;
    }
    return lens.count < this.next;
  }

  get waiting() {
    return !this.printed && (this.fresh || !this.lens.done);
  }

  // 새로 그린 화면 위, 찍을 네모 안에만 지금까지 겹친 그림을 얹는다
  paint() {
    const { lens, crop, stage } = this;
    if (this.printed || this.busy || this.fresh || lens.count < this.next) return;
    this.next = Math.min(lens.total, lens.count * 2);
    if (lens.done) this.next = Infinity;
    const { renderer, rig } = stage;
    renderer.setViewport(crop.x, rig.frame.height - crop.y - crop.height, crop.width, crop.height);
    lens.develop();
    renderer.setViewport(0, 0, rig.frame.width, rig.frame.height);
  }

  async shoot() {
    if (this.busy || this.printed) return;
    const { lens, stage, els } = this;
    const [w, h] = this.shape;
    const phone = window.matchMedia("(pointer: coarse)").matches;
    const area = phone ? 3.3e6 : 5.8e6;
    const unit = Math.sqrt(area / (w * h));
    const [width, height] = [Math.round((unit * w) / 2) * 2, Math.round((unit * h) / 2) * 2];
    els.finder.dataset.busy = "true";
    els.finder.style.setProperty("--done", 0);
    els.shutter.disabled = true;
    try {
      const exposed = new Promise((resolve) => (this.busy = resolve));
      stage.rig.release(0, 0);
      this.tune();
      lens.begin(width, height, this.crop, phone ? 144 : 320);
      this.fresh = false;
      this.pace = 2;
      stage.wake();
      await exposed;
      if (!this.on) return;
      const canvas = await lens.print();
      this.sign(canvas);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.93));
      canvas.width = canvas.height = 0;
      if (!this.on) return;
      this.printed = new File([blob], `${this.subject.file}.jpg`, { type: "image/jpeg" });
      els.shot.src = URL.createObjectURL(this.printed);
      await els.shot.decode();
      els.send.hidden = !this.shares;
      els.print.hidden = els.kept.hidden = false;
      els.aim.hidden = true;
      els.save.focus({ preventScroll: true });
    } catch (error) {
      console.error(error);
      els.note.textContent = "사진을 만들지 못했어요. 다시 찍어 주세요.";
      this.printed = null;
    } finally {
      this.busy = null;
      delete els.finder.dataset.busy;
      els.shutter.disabled = false;
      lens.dispose();
      this.again();
    }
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

  get shares() {
    return Boolean(navigator.canShare?.({ files: [this.printed] }));
  }

  save() {
    Object.assign(document.createElement("a"), { href: this.els.shot.src, download: this.printed.name }).click();
    this.els.note.textContent = "사진을 저장했어요.";
  }

  retake() {
    const { els } = this;
    if (this.printed) URL.revokeObjectURL(els.shot.src);
    this.printed = null;
    els.shot.removeAttribute("src");
    els.print.hidden = els.kept.hidden = true;
    els.aim.hidden = false;
    els.note.textContent = "";
    this.again();
  }
}
