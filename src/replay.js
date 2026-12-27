// 다시 보기: 기록이 지나간 길을 차가 그대로 다시 달린다. 속도, 핸들, 차체 기울기, 브레이크등은 자리와 방향에서 되살린다.
import { Vector3 } from "three";
import { Drive } from "./drive.js";
import { along, lasts } from "./lap.js";
import { clamp, ease, mix, smooth } from "./motion.js";
import { frame, plan } from "./shots.js";

const SLOW = 0.25; // 느리게 볼 때의 빠르기
const VOICE = 340; // 소리의 빠르기(m/s)
const LOOKS = ["tv", "chase", "seat"];

export class Replay extends Drive {
  constructor(stage, calm, ghost, onEvent) {
    super(stage, calm, onEvent);
    this.ghost = ghost;
    this.aimed = new Vector3();
    this.ear = { level: 1, pitch: 1 }; // 카메라에서 들리는 크기와 높이
  }

  // lap: 볼 기록, rival: 함께 달리는 유령차의 기록
  start({ lap, rival, look = "tv" }) {
    this.origin = this.stage.pilot; // 다 보면 돌아갈 곳
    super.start();
    this.now.slide = 0;
    this.lap = lap;
    this.rival = rival;
    this.ran = lap.time - lap.hits - lap.missed * 3;
    this.end = lasts(lap.path);
    this.shots = plan(this.course, lap.path, this.ran);
    this.look = LOOKS.includes(look) ? look : "tv";
    this.slow = false;
    this.playing = true;
    this.held = false;
    this.window = this.still = null;
    this.running = true;
    this.shot = null;
    this.seek(0);
  }

  stop() {
    this.setInside(false);
    if (this.origin === this.stage.rig) return super.stop();
    this.stage.pilot = this.origin;
    this.course.resetMarks();
    this.stage.wake();
  }

  get total() {
    return Math.min(this.time, this.ran);
  }

  // 중계로 볼 때는 결승선을 지나는 순간만 저절로 느려진다
  get rate() {
    return this.rateAt(this.time);
  }

  rateAt(time) {
    if (this.slow) return SLOW;
    return this.look === "tv" && !this.calm.matches && Math.abs(time - this.ran) < 0.32 ? 0.3 : 1;
  }

  // 그 구간을 틀면 dt마다 한 장씩 몇 장이 나오는지
  lengthOf(from, to, dt) {
    let count = 0;
    for (let time = from; time < to; time += dt * this.rateAt(time)) count += 1;
    return count;
  }

  // 그때의 속도(m/s)
  paceAt(time) {
    const { vx, vz } = along(this.lap.path, clamp(time, 0, this.end));
    return Math.hypot(vx, vz);
  }

  // 구도를 잡을 화면의 크기. 영상을 만들 때는 영상의 크기, 고르는 동안에는 찍을 네모
  get frame() {
    return this.still ?? this.window ?? this.stage.rig.frame;
  }

  set frame(size) {
    this.still = size;
  }

  play(on) {
    if (on && this.time >= this.end) this.seek(0);
    this.playing = on;
    this.stage.wake();
  }

  seek(time) {
    this.time = clamp(time, 0, this.end);
    this.jumped = true;
    this.course.resetCones();
    this.course.lift(0);
    this.course.lift(1);
    this.stage.wake();
  }

  // 멈춘 순간을 share초만큼 앞뒤로 옮긴다. 사진의 셔터가 열려 있는 동안을 그릴 때 쓴다
  nudge(shift) {
    const { body, course, car, lap, stage } = this;
    const at = along(lap.path, clamp(this.time + shift, 0, this.end));
    const on = course.route.find(at.x, at.z, this.on.index);
    car.root.position.set(at.x, 0, at.z);
    course.settle(car.root, at.heading, on);
    car.turnWheels(body.rolled + body.ahead * shift);
    stage.rig.move({ x: at.x, y: on.y, z: at.z, heading: at.heading }, stage.rig.clear);
    stage.rig.apply();
  }

  // 사진을 찍는 동안에는 차 둘레를 도는 카메라에 맡긴다
  hold(on) {
    this.held = on;
    this.jumped = true;
    if (on) this.play(false);
    this.stage.wake();
  }

  choose(look) {
    this.look = look;
    this.jumped = true;
    this.stage.wake();
  }

  // 그 순간의 차를 되살린다.
  pose(time, dt) {
    const { body, car, course, feel } = this;
    const at = along(this.lap.path, time);
    const sin = Math.sin(at.heading), cos = Math.cos(at.heading);
    const ahead = at.vx * sin + at.vz * cos;
    const across = at.vx * cos - at.vz * sin;
    const { front, rear } = car.axles;
    const pull = dt && !this.jumped ? (ahead - body.ahead) / dt : 0;
    Object.assign(body, { x: at.x, z: at.z, heading: at.heading, ahead, across, spin: at.spin, rolled: body.rolled + ahead * dt });
    // 앞바퀴는 앞 차축이 실제로 가는 쪽을 본다. 미끄러질 때는 저절로 반대로 꺾인다
    const steer = Math.abs(ahead) > 0.8 ? clamp(Math.atan2(across + at.spin * front, Math.abs(ahead)), -0.58, 0.58) : 0;
    body.steer = this.jumped ? steer : mix(body.steer, steer, ease(18, dt));
    this.vx = at.vx;
    this.vz = at.vz;
    this.on = course.route.find(at.x, at.z, this.jumped ? undefined : this.on.index);
    this.off = this.on.away > course.route.half + 0.7;
    this.push.along += (pull - this.push.along) * ease(9, dt);
    this.push.across += (at.spin * ahead - this.push.across) * ease(12, dt);
    this.slide = clamp((Math.abs(across + at.spin * rear) - 0.7) / 3, 0, 1);
    const need = (this.push.along + 0.5 + ahead * 0.035) / (feel.pull * Math.max(0.15, 1 - (Math.max(0, ahead) / feel.top) ** 1.6));
    this.input.gas = clamp(need, 0, 1);
    this.input.brake = Number(this.push.along < -3);
    this.revving = this.engine.step(dt, { ahead, gas: this.input.gas });
    if (dt) course.strike({ ...body, vx: at.vx, vz: at.vz, size: car.spec.size });
    const past = course.beyond(this.gate, this.on.along);
    if (this.jumped) this.gate = (course.gates.findLastIndex(({ along: gate }) => gate <= this.on.along + 0.01) + 1) % course.gates.length;
    else if (past > 0 && past < 30) {
      this.gate = (this.gate + 1) % course.gates.length;
      course.beat = 1;
    }
    this.splits = this.lap.splits.slice(0, (this.gate || course.gates.length) - 1);
    course.aimAt(this.gate);
  }

  step(real) {
    const { body, course, stage } = this;
    const dt = this.playing ? real * this.rate : 0;
    this.time = Math.min(this.end, this.time + dt);
    const jumped = this.jumped;
    if (dt || jumped) this.pose(this.time, dt);
    this.seat(dt);
    this.brake += (this.input.brake - this.brake) * ease(24, dt);
    const dark = smooth(stage.now.dark, 0.3, 1);
    const floor = course.step(dt, { ...body, dark, on: this.on, calm: this.calm.matches });
    this.ghost.follow(this.rival?.path, this.time, body, course.place.deep ? 1 : dark, course);
    this.film(real, dt, jumped);
    if (this.shot?.kind !== "seat") this.ghost.clear(stage.camera.position, body, this.held || ["side", "chase"].includes(this.shot.kind));
    this.jumped = false;
    if (this.playing && this.time >= this.end) {
      this.playing = false;
      this.onEvent("end");
    }
    this.onEvent("frame");
    return this.playing || jumped || this.turning || (dt > 0 && floor);
  }

  // ---- 카메라

  film(real, dt, jumped) {
    const { stage, time } = this;
    this.shoot(real, dt, jumped);
    // 고른 네모 안이 영상의 구도가 되게 화면을 넓혀 그린다
    if (!this.window || this.still || this.held) return;
    const { x, y, width, height, full } = this.window;
    stage.camera.setViewOffset(width, height, -x, stage.camera.view.offsetY - y, full.width, full.height);
  }

  shoot(real, dt, jumped) {
    const { stage, time } = this;
    if (this.held) {
      this.setInside(false);
      this.hear(null, 0);
      this.shot = null;
      this.turning = stage.rig.step(real);
      return;
    }
    this.turning = false;
    let shot = { kind: this.look };
    if (this.look === "tv") shot = this.shots.find(({ to }) => time < to) ?? this.shots.at(-1);
    const cut = jumped || shot.kind !== this.shot?.kind || shot.from !== this.shot?.from;
    this.shot = shot;
    this.setInside(shot.kind === "seat");
    if (shot.kind === "seat") {
      this.sit(real);
      return this.hear(null, dt);
    }
    if (shot.kind === "chase" && this.look === "chase") {
      if (cut) this.sitIn(false);
      this.follow(real);
      return this.hear(null, dt);
    }
    const { camera } = stage;
    const { body, on, car } = this;
    const see = frame(shot, this.course, { x: body.x, y: on.y, z: body.z, heading: body.heading, along: on.along, across: on.across, size: car.spec.size, axles: car.axles }, this.frame);
    // 사람이 돌리는 카메라처럼 조금 늦게 따라간다
    const pull = cut || !see.pan ? 1 : ease(see.pan, Math.max(dt, 1e-4));
    this.aimed.lerp(see.at, pull);
    this.fov = cut ? see.fov : mix(this.fov, see.fov, ease(9, Math.max(dt, 1e-4)));
    camera.position.set(see.eye.x, see.eye.y, see.eye.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.aimed);
    camera.fov = this.fov;
    const { width, height, top = 0, bottom = 0 } = this.frame;
    camera.setViewOffset(width, height, 0, ((bottom - top) / 2) * 0.6, width, height);
    this.hear(see.fixed ? null : camera.position, dt);
  }

  setInside(inside) {
    if (inside === this.stage.inside) return;
    this.stage.setCabin(inside);
    this.glance = 0;
  }

  // 길가에서는 다가올 때 높고 멀어질 때 낮게, 먼 만큼 작게 들린다.
  hear(eye, dt) {
    const { body, ear } = this;
    let [level, pitch] = [1, 1];
    if (eye) {
      const [dx, dz] = [body.x - eye.x, body.z - eye.z];
      const far = Math.max(1, Math.hypot(dx, dz));
      level = 1.15 / (1 + far / 16);
      pitch = VOICE / (VOICE + (this.vx * dx + this.vz * dz) / far);
    }
    ear.level = dt ? level : 0;
    ear.pitch = pitch * (this.rate < 1 ? 0.62 : 1);
  }
}
