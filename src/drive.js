// 시승: 차를 움직이는 물리, 따라가는 카메라, 한 바퀴 기록.
import { Quaternion, Vector3 } from "three";
import { steerAlong } from "./autopilot.js";
import { Engine } from "./engine.js";
import { Ghost } from "./ghost.js";
import { CONE, MISSED, TICKS, Trail } from "./lap.js";
import { clamp, ease, mix, smooth, spring, wrap } from "./motion.js";
import { aim } from "./rig.js";

const STEP = 1 / TICKS; // 물리는 화면 주사율과 상관없이 늘 같은 간격으로 계산한다
const PAST = 1.3; // 한 바퀴를 마친 뒤 결과를 보여 주기까지(초). 결승선을 지나 멀어지는 차를 본다
const BACK = 5; // 후진할 때 낼 수 있는 속도(m/s)
export const LOCK = 0.58; // 앞바퀴가 꺾이는 최대 각도
const OFF = 0.7; // 길 끝에서 이만큼 벗어나면 길 밖이다(m)
const GRAVITY = 9.81;
const ROUGH = { pace: 9, drag: 1.3, grip: 0.62 }; // 길 밖: 이 속도까지는 갈 수 있고, 그 위로는 속도가 빠르게 준다

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const turn = new Quaternion();
const toward = (value, goal, most) => value + clamp(goal - value, -most, most);

export class Drive {
  constructor(stage, calm, onEvent) {
    this.stage = stage;
    this.calm = calm;
    this.onEvent = onEvent;
    this.ghost = new Ghost();
    this.best = null; // 이 차의 내 최고 기록(lap.js)
    this.rival = null; // 같이 달릴 상대의 기록. 유령차가 path를 따라 달린다
    this.input = { steer: 0, gas: 0, brake: 0, hand: 0 };
    this.cockpit = false;
    this.brake = 0;
  }

  // 처음 출발하는 순간 끊기지 않도록 한가할 때 유령차 모양과 셰이더를 만들어 둔다.
  async prepare() {
    const { stage } = this;
    const { car } = stage;
    this.ghostReady ??= stage.prepare(this.ghost.root);
    await this.ghostReady;
    stage.renderer.initRenderTarget(stage.rear.target);
    await this.ghost.shape(car);
  }

  start({ cockpit = false } = {}) {
    const { stage } = this;
    this.car = stage.car;
    const { course } = stage.site;
    this.course = course;
    course.root.add(this.ghost.root);
    this.feel = this.car.spec.drive;
    this.engine = new Engine(this.car.spec.engine);
    this.ghost.wear(this.car);
    this.cockpit = cockpit;
    course.racing = true;
    this.car.dry();
    // 카메라는 보던 자리에서 이어서 차 뒤로 돌아간다.
    this.now = { ...stage.rig.now };
    this.vel = { ...stage.rig.vel };
    this.from = { x: this.now.x, z: this.now.z };
    this.lead = 0;
    this.glance = 0;
    stage.pilot = this;
    this.reset();
    stage.wake();
  }

  stop() {
    const { stage } = this;
    stage.pilot = stage.rig;
    stage.rig.move(null);
    this.course.root.remove(this.ghost.root);
    this.course.rest();
    this.brake = 0;
    this.car.park();
  }

  // 출발선에 다시 선다.
  reset() {
    this.stand(this.course.gates[0]);
    this.course.resetMarks();
    this.beginLap();
  }

  // 길 위의 한 자리에 멈춰 세운다.
  stand({ x, z, heading }) {
    this.on = this.course.route.find(x, z);
    this.body = { x, z, heading, ahead: 0, across: 0, spin: 0, steer: 0, rolled: 0 };
    this.push = { along: 0, across: 0 };
    this.slide = 0;
    this.shake = 0;
    this.left = 0;
    this.off = false;
    this.back = null; // 길 밖에 있을 때 길 쪽 방향
    this.lookAz = heading + Math.PI;
    this.engine.rest();
    this.course.lift(0);
    this.course.lift(1);
    this.car.park();
  }

  beginLap() {
    this.time = 0;
    this.hits = 0;
    this.missed = 0;
    this.splits = [];
    this.trail = new Trail();
    this.running = false;
    this.done = null; // 마친 한 바퀴
    this.shown = false; // 결과를 보여 주는 중
    this.gate = 1;
    this.course.resetCones();
    this.course.aimAt(1);
  }

  // 브레이크등과 후진등
  get lamps() {
    return { brake: this.brake, reverse: Number(this.body.ahead < -0.2) };
  }

  get speed() {
    return Math.hypot(this.body.ahead, this.body.across);
  }

  // 차가 있는 자리와 보는 쪽
  get home() {
    const { body, on } = this;
    return { x: body.x, y: on.y, z: body.z, heading: body.heading };
  }

  // 길 끝에서 벗어났는지
  get astray() {
    return this.on.away > this.course.route.half + OFF;
  }

  // 타이어가 끌리는 정도. 손브레이크로 바퀴가 잠겨도 끌린다
  get skid() {
    return Math.max(this.slide, this.input.hand && this.speed > 2 ? 0.6 : 0);
  }

  // 지금 들려야 하는 소리
  get heard() {
    const { engine, speed, skid, off, ear } = this;
    return { rpm: engine.rpm, redline: engine.redline, load: engine.load, speed, slide: skid, off, seated: this.stage.inside, ear };
  }

  // 계기판에 보여 줄 값
  get dash() {
    const { engine, body, course } = this;
    const speed = Math.round(this.speed * 3.6);
    const still = !this.running && speed === 0;
    const gear = still ? "P" : body.ahead < -0.2 ? "R" : engine.electric ? "D" : String(engine.gear + 1);
    return { speed, rpm: engine.rpm, gear, load: engine.load, lap: this.running ? this.total : null, best: this.best?.time, clock: "0.0", spot: body, passed: `${this.splits.length}/${course.gates.length}` };
  }

  // ---- 차

  move(dt) {
    const { body, input, car, feel } = this;
    const { pull, stop, top, loose, quick } = feel;
    const grip = feel.grip * (this.off ? ROUGH.grip : 1);
    const { front, rear } = car.axles;
    const base = front - rear;
    const v = body.ahead;
    const fast = Math.abs(v);

    // 빠를수록 바퀴를 덜 꺾어서, 화살표를 끝까지 눌러도 도는 만큼만 돈다.
    const most = Math.min(LOCK, Math.atan((base * feel.grip * 1.25) / Math.max(1, v * v)));
    body.steer = toward(body.steer, input.steer * most, dt * (Math.abs(input.steer) > 0.02 ? quick : 4.2));

    let along = 0;
    // 기어를 바꾸는 순간에는 힘이 잠깐 빠진다.
    if (input.gas && v > -0.2) along += pull * input.gas * (1 - (Math.max(0, v) / top) ** 1.6) * (this.engine.shifting ? 0.35 : 1);
    else if (input.gas) along += stop * input.gas;
    if (input.brake) {
      if (v > 0.3) along -= stop * input.brake;
      else along -= 3.7 * input.brake * (1 - clamp(-v / BACK, 0, 1));
    }
    if (this.off && fast > ROUGH.pace) along -= Math.sign(v) * (fast - ROUGH.pace) * ROUGH.drag;
    // 비탈에서는 아래로 끌린다. 페달을 놓고 서면 그 자리에 머문다.
    this.on = this.course.route.find(body.x, body.z, this.on.index);
    if (input.gas || fast > 0.4) along -= GRAVITY * this.climb;
    if (input.hand) along -= Math.sign(v) * Math.min(6.5, fast / dt);
    along -= Math.sign(v) * Math.min(0.5 + fast * 0.035, fast / dt);

    // 앞바퀴가 이끄는 만큼 돌되, 타이어가 버티는 힘까지만. 손브레이크를 당기면 뒤가 흐르고,
    // 뒤가 가벼운 차는 돌면서 세게 밟아도 흐른다.
    const spill = loose * input.gas * smooth(fast, 4, 9) * Math.min(1, Math.abs(body.steer) / most);
    const hold = grip * (input.hand ? 0.5 : 1 - spill);
    const wish = (v * Math.tan(body.steer)) / base;
    const limit = (grip * (input.hand ? 1.55 : 1.12)) / Math.max(2, fast);
    body.spin += (clamp(wish, -limit, limit) - body.spin) * ease(input.hand ? 6 : 11, dt);
    const need = body.spin * v + (body.spin * -rear - body.across) * 12;
    const across = clamp(need, -hold, hold);
    this.slide = clamp((Math.abs(need) - hold) / 9, 0, 1);

    body.ahead += (along + body.spin * body.across) * dt;
    body.across += (across - body.spin * v) * dt;
    if (!input.gas && !input.brake && fast < 0.08) body.ahead = 0;
    if (fast < 0.5) body.across *= 1 - ease(20, dt);
    body.heading += body.spin * dt;

    const sin = Math.sin(body.heading), cos = Math.cos(body.heading);
    this.vx = body.ahead * sin + body.across * cos;
    this.vz = body.ahead * cos - body.across * sin;
    body.x += this.vx * dt;
    body.z += this.vz * dt;
    body.rolled += body.ahead * dt * (input.hand ? 0.1 : 1);
    this.push.along += (along - this.push.along) * ease(14, dt);
    this.push.across += (across - this.push.across) * ease(14, dt);
    this.revving = this.engine.step(dt, body.ahead < -0.2 ? { ahead: body.ahead, gas: input.brake } : { ahead: body.ahead, gas: input.gas });
  }

  // 지금 가는 쪽으로 얼마나 오르막인지
  get climb() {
    return this.on.slope * Math.cos(this.body.heading - this.on.heading);
  }

  seat(dt) {
    const { body, car } = this;
    car.root.position.set(body.x, 0, body.z);
    this.course.settle(car.root, body.heading, this.on);
    car.now.steer = body.steer;
    car.turnWheels(body.rolled);
    const still = this.calm.matches ? 0 : 1;
    car.lean(this.push.along * still, this.push.across * still, dt, this.feel.soft * 1.15);
    car.stepDoors(dt, this.calm.matches);

    const strength = this.off ? 0 : this.skid * 0.5;
    const sin = Math.sin(body.heading), cos = Math.cos(body.heading);
    [1, -1].forEach((side, which) => {
      if (strength < 0.08 || this.speed < 2) return this.course.lift(which);
      const { rear, track } = car.axles;
      const [x, z] = [body.x + sin * rear + cos * track * side, body.z + cos * rear - sin * track * side];
      this.course.mark(which, x, z, Math.atan2(this.vx, this.vz), this.course.route.find(x, z, this.on.index).y, strength);
    });
  }

  // ---- 규칙

  judge(before, dt) {
    const { course, body, car } = this;
    if (this.running) {
      this.trail.note(body);
      this.time += dt;
    }

    const hits = course.strike({ ...body, vx: this.vx, vz: this.vz, size: car.spec.size });
    if (hits) {
      if (!this.done) this.hits += hits;
      this.shake = Math.min(1, this.shake + 0.35);
      body.ahead *= 0.97;
      this.onEvent("hit");
    }

    const wall = course.bump(body, car.spec.size, this.on);
    if (wall) this.bounce(wall);

    if (this.done || !course.crossing(this.gate, before, body)) return;
    course.beat = 1;
    this.passGate();
  }

  // 가로등 기둥이나 가드레일에 부딪히면 튕겨 나온다. along이 있으면 차 머리를 그쪽으로 돌려 벽을 타고 흐르게 한다.
  bounce({ x, z, depth, along }) {
    const { body } = this;
    body.x += x * depth;
    body.z += z * depth;
    const into = this.vx * x + this.vz * z;
    if (into >= 0) return;
    if (along !== undefined) {
      const off = wrap(body.heading - along);
      const straight = Math.abs(off) > Math.PI / 2 ? wrap(off - Math.PI) : off;
      body.heading -= straight * Math.min(0.5, -into * 0.05);
    }
    this.vx -= into * 1.3 * x;
    this.vz -= into * 1.3 * z;
    const sin = Math.sin(body.heading), cos = Math.cos(body.heading);
    body.ahead = this.vx * sin + this.vz * cos;
    body.across = this.vx * cos - this.vz * sin;
    if (into > -0.8) return;
    this.shake = Math.min(1, this.shake + 0.5);
    this.onEvent("bump");
  }

  passGate(missed = false) {
    const { course } = this;
    this.splits.push(this.total);
    if (this.gate === 0) {
      this.done = { time: this.total, hits: this.hits, missed: this.missed, splits: this.splits, path: this.trail.path };
      this.until = this.time + PAST;
      this.planted = this.stage.camera.position.clone();
      this.onEvent("finish", this.done);
      return;
    }
    this.gate = (this.gate + 1) % course.gates.length;
    course.aimAt(this.gate);
    if (!missed) this.onEvent("gate");
  }

  // 길 위에 있는지 살핀다. 게이트를 지나쳤으면 시간을 더하고 다음 게이트로 넘어가서, 되돌아갈 일이 없다.
  watch(dt) {
    const { course, body, on } = this;
    const off = this.astray;
    this.back = off ? Math.atan2(on.x - body.x, on.z - body.z) : null;
    if (off !== this.off) {
      this.off = off;
      this.onEvent(off ? "off" : "on");
    }
    if (this.done || off || body.ahead <= 0 || Math.cos(body.heading - on.heading) < 0) return;
    let skipped = 0;
    for (let past = course.beyond(this.gate, on.along); past > 6 && past < course.route.length / 2; past = course.beyond(this.gate, on.along)) {
      skipped += 1;
      this.missed += 1;
      this.passGate(true);
      if (this.done) break;
    }
    if (skipped) this.onEvent("miss", skipped);
  }

  // 마친 차는 스스로 길을 따라가며 선다. 잠깐 뒤에 기록을 마무리하고 결과를 보여 준다.
  coast() {
    const { body, input } = this;
    const rolling = body.ahead > 0.6;
    Object.assign(input, { steer: rolling ? steerAlong(this.course.route, body, this.on.index) : 0, gas: 0, brake: rolling ? 0.5 : 0, hand: 0 });
    if (this.running && this.time > this.until) this.seal();
  }

  // 기록을 더 적지 않는다. 결과가 나오기 전에 떠나도 기록은 남는다.
  seal() {
    if (!this.done || !this.running) return;
    this.running = false;
    this.onEvent("lap", this.done);
  }

  get total() {
    return this.done?.time ?? this.time + this.hits * CONE + this.missed * MISSED;
  }

  // ---- 매 프레임. 서 있고 움직이는 것이 없으면 false

  step(dt) {
    const { body, input } = this;
    const pressed = Boolean(input.gas || input.brake || input.hand || input.steer);
    // 뒤로 물러나도 시계는 간다.
    if (!this.running && !this.done && (input.gas || this.speed > 0.3)) this.running = true;
    this.left += dt;
    while (this.left >= STEP) {
      if (this.done) this.coast();
      const before = { x: body.x, z: body.z };
      this.move(STEP);
      this.judge(before, STEP);
      this.left -= STEP;
    }
    this.watch(dt);
    this.seat(dt);
    this.brake += ((body.ahead > 0.2 && (input.brake || input.hand) ? 1 : 0) - this.brake) * ease(24, dt);
    const floor = this.scenery(dt, this.running ? this.time : 0);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const looking = this.shown ? this.salute(dt) : this.cockpit ? this.sit(dt) : this.done ? this.wave(dt) : this.follow(dt);
    this.onEvent("frame");
    return pressed || this.running || this.revving || this.speed > 0.01 || floor || looking || this.shake > 0 || this.brake > 0.01;
  }

  // 길 위의 것들과 유령차를 움직인다. 아직 움직이는 것이 있으면 true
  scenery(dt, time) {
    const { body, course, stage } = this;
    const dark = smooth(stage.now.dark, 0.3, 1);
    const alive = course.step(dt, { ...body, dark, on: this.on, calm: this.calm.matches });
    this.ghost.follow(this.rival?.path, time, body, course.place.deep ? 1 : dark, course);
    return alive;
  }

  // ---- 카메라

  get frame() {
    return this.stage.rig.frame;
  }

  // 운전석과 바깥 시점을 오갈 때 카메라를 차 바로 뒤에서 시작한다.
  sitIn(cockpit) {
    this.cockpit = cockpit;
    this.lookAz = this.body.heading + Math.PI;
    this.now.az = this.lookAz;
    this.vel.az = 0;
    this.stage.wake();
  }

  follow(dt) {
    const { body, now } = this;
    const { width, height } = this.frame;
    const tall = width < height;
    const pace = this.calm.matches ? 0 : smooth(this.speed, 3, 26);
    // 미끄러질 때는 차 머리가 아니라 실제로 가는 쪽을 조금 더 본다.
    const drift = body.ahead > 2 ? Math.atan2(body.across, body.ahead) * 0.6 : 0;
    this.lookAz += wrap(body.heading + drift + Math.PI - this.lookAz) * ease(4.6, dt);
    const long = this.car.spec.size[2];
    const goal = {
      az: now.az + wrap(this.lookAz - now.az),
      pol: (tall ? 1.24 : 1.31) + this.course.low + Math.atan(this.climb) * 0.9,
      dist: long * (tall ? 1.95 : 1.9) + pace * 0.5,
      y: 0.95,
      fov: (tall ? 58 : 40) + pace * 9,
      shift: tall ? 0.02 : 0.03,
      slide: 0, // 순위 판을 비켜 있던 차가 가운데로 돌아온다
      ahead: tall ? 1.6 : 1.8,
    };
    let alive = false;
    for (const key of ["az", "pol", "dist", "y", "fov", "shift", "slide"]) {
      spring(this, key, goal[key], key === "az" ? 9 : 5, dt);
      alive ||= Math.abs(now[key] - goal[key]) > 1e-3;
    }
    const pull = ease(9, dt);
    this.lead = mix(this.lead, goal.ahead, pull);
    this.from.x *= 1 - pull;
    this.from.z *= 1 - pull;
    now.x = body.x + this.from.x - Math.sin(this.lookAz) * this.lead;
    now.z = body.z + this.from.z - Math.cos(this.lookAz) * this.lead;
    const { camera } = this.stage;
    aim(camera, { ...now, y: now.y + this.on.y + this.climb * this.lead }, this.frame);
    this.tremble(camera, 0.16);
    return alive;
  }

  // 결승선에 멈춰 서서 멀어지는 차를 바라본다.
  wave(dt) {
    const { body, on, now } = this;
    const { camera, rig } = this.stage;
    const { width, height } = rig.frame;
    now.fov = mix(now.fov, width < height ? 40 : 28, ease(1.6, dt));
    camera.position.copy(this.planted);
    camera.lookAt(body.x, on.y + 0.7, body.z);
    camera.fov = now.fov;
    camera.setViewOffset(width, height, 0, now.shift * height, width, height);
    return true;
  }

  // 결과를 보여 주는 동안에는 선 차를 둘러본다. 카메라는 전시할 때 쓰는 것과 같다.
  salute(dt) {
    const { rig } = this.stage;
    rig.move(this.home, this.course.clear);
    return rig.step(dt);
  }

  sit(dt) {
    const { camera } = this.stage;
    const { car, body } = this;
    const { width, height } = this.frame;
    const tall = width < height;
    const [x, y, z] = car.spec.views.interior.target;
    car.root.updateMatrixWorld(true);
    camera.position.set(x, y + 0.02, z).applyMatrix4(car.chassis.matrixWorld);
    // 굽은 길에서는 고개를 도는 쪽으로 조금 돌린다.
    const glance = body.steer * (this.calm.matches ? 0 : 0.5);
    this.glance = mix(this.glance, glance, ease(5, dt));
    camera.quaternion.setFromRotationMatrix(car.chassis.matrixWorld)
      .multiply(turn.setFromAxisAngle(Y, Math.PI + this.glance))
      .multiply(turn.setFromAxisAngle(X, tall ? -0.12 : -0.08));
    camera.fov = tall ? 78 : 60;
    camera.setViewOffset(width, height, 0, (tall ? 0.04 : 0) * height, width, height);
    this.tremble(camera, 0.02);
    return Math.abs(this.glance - glance) > 1e-3;
  }

  tremble(camera, reach) {
    if (!this.shake || this.calm.matches) return;
    const at = performance.now() / 1000;
    const force = this.shake * this.shake * reach;
    camera.position.x += Math.sin(at * 51) * force;
    camera.position.y += Math.sin(at * 69) * force;
  }
}
