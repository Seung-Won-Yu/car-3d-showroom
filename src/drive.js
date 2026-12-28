// 시승: 차를 움직이는 물리, 따라가는 카메라, 한 바퀴 기록.
import { Quaternion, Vector3 } from "three";
import { limitAhead, steerAlong } from "./autopilot.js";
import { Engine } from "./engine.js";
import { Ghost } from "./ghost.js";
import { tread } from "./ground.js";
import { CONE, MISSED, TICKS, Trail } from "./lap.js";
import { clamp, ease, mix, smooth, spring, wrap } from "./motion.js";
import { aim } from "./rig.js";
import { LOCK, WHEELS, knock, middleOf, roll, shove, still } from "./weight.js";

const STEP = 1 / TICKS; // 물리는 화면 주사율과 상관없이 늘 같은 간격으로 계산한다
const PAST = 1.3; // 한 바퀴를 마친 뒤 결과를 보여 주기까지(초). 결승선을 지나 멀어지는 차를 본다
const OFF = 0.7; // 길 끝에서 이만큼 벗어나면 길 밖이다(m)
// 앞 굽이에서 타이어를 얼마나 쓰는 속도까지 두는지. 핸들을 놓고 있으면 easy로 천천히 돌고, 직접 꺾어 달리면 돌 수 없는 속도만 막는다
const PUSH = { easy: 0.45, own: 1.15 };
const SWEEP = 1.7; // 벽에 코를 박고 가속할 때 머리가 돌아가는 빠르기(라디안/초)
const RESTED = 7; // 핸들에서 손을 뗀 것으로 보기까지(초)

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const turn = new Quaternion();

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
    this.engine = new Engine(this.car.spec.engine, this.feel);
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
    this.stand(this.course.route.start);
    this.course.resetMarks();
    this.beginLap();
  }

  // 길 위의 한 자리에 멈춰 세운다.
  stand({ x, z, heading }) {
    this.on = this.course.route.find(x, z);
    this.body = still({ x, z, heading });
    this.push = { along: 0, across: 0 }; // 몸이 쏠리는 힘. 차체가 기울고 카메라가 밀린다
    this.shake = 0;
    this.left = 0;
    this.floor = WHEELS.map(() => ({ high: 0, soil: 0, grip: 1 })); // 바퀴마다 밟은 바닥
    this.hands = 1; // 직접 핸들을 잡고 달리는 정도
    this.wall = { side: 0, since: 9, stuck: 0 }; // 닿은 벽의 쪽과 지난 시간, 코를 박고 멈춰 있은 시간
    this.thudded = 0;
    this.off = false;
    this.back = null; // 길 밖에 있을 때 길 쪽 방향
    this.lookAz = heading + Math.PI;
    this.engine.fire();
    this.quiet = this.beat = this.rough = 0; // 아무것도 하지 않고 서 있은 시간, 떨림의 박자와 세기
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
    this.course.tidy();
    this.course.aimAt(1);
  }

  // 브레이크등과 후진등
  get lamps() {
    return { brake: this.brake, reverse: Number(this.body.ahead < -0.2) };
  }

  get speed() {
    return Math.hypot(this.body.ahead, this.body.across);
  }

  // 화면에 보여 줄 자리. 물리는 정해진 간격으로 움직이므로, 다음 계산까지 남은 만큼 더 간 것으로 그려야 떨리지 않는다
  get seen() {
    const { body, left } = this;
    return { x: body.x + body.vx * left, z: body.z + body.vz * left, heading: body.heading + body.spin * left };
  }

  // 차가 있는 자리와 보는 쪽
  get home() {
    return { ...this.seen, y: this.on.y };
  }

  // 길 끝에서 벗어났는지
  get astray() {
    return this.on.away > this.course.route.half + OFF;
  }

  // 뒷바퀴가 끌리는 정도. 손브레이크로 바퀴가 잠겨도 끌린다
  get skid() {
    return Math.max(this.body.slide, this.input.hand && this.speed > 2 ? 0.6 : 0);
  }

  // 지금 들려야 하는 소리
  get heard() {
    const { engine, speed, skid, body, off, ear } = this;
    return { rpm: engine.rpm, redline: engine.redline, load: engine.load, boost: engine.boost, charge: engine.charge, speed, slide: Math.max(skid, body.plow * 0.7), off, seated: this.stage.inside, ear };
  }

  // 계기판에 보여 줄 값
  get dash() {
    const { engine, body, course } = this;
    const speed = Math.round(this.speed * 3.6);
    const still = !this.running && speed === 0;
    const gear = still ? "P" : body.ahead < -0.2 ? "R" : engine.electric ? "D" : String(engine.gear + 1);
    return { speed, rpm: engine.rpm, turn: engine.rpm / engine.redline, gear, electric: engine.electric, load: engine.load, boost: engine.boost, charge: engine.charge, lap: this.running ? this.total : null, best: this.best?.time, clock: "0.0", spot: body, passed: `${this.splits.length}/${course.gates.length}` };
  }

  // ---- 차

  move(dt) {
    const { body, input, push, engine, wall, feel } = this;
    const { route } = this.course;
    const on = (this.on = route.find(body.x, body.z, this.on.index));
    this.hands = input.steer || input.hand ? Math.min(1, this.hands + dt * 3) : Math.max(0, this.hands - dt / RESTED);
    wall.since += dt;
    const astray = wrap(body.heading - on.heading);
    roll(body, feel, this.car.axles, input, {
      climb: this.climb,
      crest: on.crest,
      bend: this.bend,
      off: this.off,
      floor: this.feet(),
      astray,
      across: on.across,
      half: route.half,
      lane: Math.max(0.4, route.half - this.car.spec.size[0] / 2 - 0.35),
      limit: limitAhead(route, body.ahead, on.index, feel, mix(PUSH.easy, PUSH.own * (1 - feel.loose * 0.3), this.hands)),
      wall: wall.since < 0.3 ? wall.side : 0,
    }, engine, dt);
    // 벽에 코를 박고 멈췄으면, 가속만 밟아도 꺾은 쪽이나 길 쪽으로 머리가 돌아가 빠져나온다.
    const nosed = wall.stuck > 0.3 ? wall.since < 1 && this.speed < 7 && Math.abs(astray) > 0.3 : wall.since < 0.3 && this.speed < 1.5;
    wall.stuck = input.gas && nosed ? wall.stuck + dt : 0;
    if (wall.stuck > 0.3) this.sweep(input.steer || clamp(-astray * 3, -1, 1), dt);
    push.along += (body.along - push.along) * ease(14, dt);
    push.across += (body.aside - push.across) * ease(14, dt);
    this.revving = engine.step(dt, { ahead: body.ahead, gas: body.ahead < -0.2 ? body.brake : body.gas });
  }

  // 벽을 긁으며 머리를 돌린다. 뒷바퀴는 제자리에 두고 앞바퀴를 끝까지 꺾은 채 앞이 옆으로 쓸려 간다.
  sweep(side, dt) {
    const { body, wall, car } = this;
    const turn = side * SWEEP * smooth(wall.stuck, 0.3, 0.6) * dt;
    const { rear } = car.axles;
    const from = [Math.sin(body.heading) * rear, Math.cos(body.heading) * rear];
    body.heading += turn;
    body.x += from[0] - Math.sin(body.heading) * rear;
    body.z += from[1] - Math.cos(body.heading) * rear;
    body.rolled += Math.abs(turn) * (car.axles.front - rear);
    body.steer += (side * LOCK - body.steer) * ease(10, dt);
    body.spin -= body.spin * ease(12, dt);
  }

  // 네 바퀴가 밟은 바닥
  feet() {
    const { on, floor, car, body } = this;
    const { front, rear, track } = car.axles;
    const turn = body.heading - on.heading;
    const sin = Math.sin(turn), cos = Math.cos(turn);
    WHEELS.forEach(([side, end], i) => {
      const [x, z] = [side * track, end > 0 ? front : rear];
      tread(this.course.route, on.along + z * cos - x * sin, on.across + z * sin + x * cos, floor[i]);
    });
    return floor;
  }

  // 지금 가는 쪽으로 얼마나 오르막인지
  get climb() {
    return this.on.slope * Math.cos(this.body.heading - this.on.heading);
  }

  // 길을 따라가고 있을 때 앞길이 굽은 정도. 길과 어긋나 있으면 0
  get bend() {
    return this.on.bend * smooth(Math.cos(this.body.heading - this.on.heading), 0.8, 0.97);
  }

  seat(dt) {
    const { body, car, seen } = this;
    this.on = this.course.route.find(seen.x, seen.z, this.on.index);
    car.root.position.set(seen.x, 0, seen.z);
    this.course.settle(car.root, seen.heading, this.on);
    car.now.steer = body.steer;
    car.turnWheels(body.rolled + body.ahead * this.left);
    car.sit(this.calm.matches ? { heave: 0, pitch: 0, lean: 0 } : body, middleOf(this.feel, car.axles));
    this.rocking = Math.abs(body.heaving) + Math.abs(body.pitching) + Math.abs(body.leaning) > 0.004;
    car.stepDoors(dt, this.calm.matches);
    this.shudder(dt);

    const strength = this.off ? 0 : this.skid * 0.5;
    const sin = Math.sin(body.heading), cos = Math.cos(body.heading);
    [1, -1].forEach((side, which) => {
      if (strength < 0.08 || this.speed < 2) return this.course.lift(which);
      const { rear, track } = car.axles;
      const [x, z] = [body.x + sin * rear + cos * track * side, body.z + cos * rear - sin * track * side];
      this.course.mark(which, x, z, Math.atan2(body.vx, body.vz), this.course.route.find(x, z, this.on.index).y, strength);
    });
  }

  // 디젤은 낮은 회전수에서 차체가 떨린다. 운전석에서는 바깥 풍경이 함께 흔들리므로 훨씬 작게 떤다.
  // 가만히 서 있으면 떨림이 잦아들어서 화면을 더 그리지 않는다.
  shudder(dt) {
    const { engine, car, input } = this;
    this.quiet = input.gas || input.brake || this.speed > 0.1 ? 0 : this.quiet + dt;
    const before = this.rough;
    const rough = (this.rough = engine.turbo && !this.calm.matches ? smooth(engine.rpm, 1900, 800) * smooth(this.quiet, 14, 9) : 0);
    if (!rough && !before) return;
    this.beat += dt * (engine.rpm / engine.idle) * 10;
    const reach = rough * (0.7 + engine.load * 0.9) * (this.stage.inside ? 0.0011 : 0.0042);
    car.shudder(Math.sin(this.beat * Math.PI * 2) * reach + Math.sin(this.beat * 4.1) * reach * 0.6);
  }

  // ---- 규칙

  judge(before, dt) {
    const { course, body, car } = this;
    if (this.running) {
      this.trail.note(body);
      this.time += dt;
    }

    const { cones, kind, recoil } = course.strike({ ...body, size: car.spec.size }, dt);
    if (recoil.x || recoil.z) shove(body, recoil.x, recoil.z);
    if (kind) {
      if (!this.done) this.hits += cones;
      this.jolt(cones ? 0.35 : 0.25);
      this.onEvent(cones ? "hit" : "nudge", kind);
    }

    const touches = course.bump(body, car.spec.size, this.on);
    if (touches.length) this.bounce(touches);
    this.thudded += dt;
    if (body.thud > 0.35 && this.thudded > 0.4) {
      this.thudded = 0;
      this.jolt(clamp(body.thud * 0.25, 0, 0.4));
      this.onEvent("thud", body.thud);
    }

    if (this.done || !course.crossing(this.gate, before, body)) return;
    course.beat = 1;
    this.passGate();
  }

  // 화면이 흔들린다.
  jolt(force) {
    this.shake = Math.min(1, this.shake + force);
  }

  // 벽에 닿은 모서리에서 튕긴다. 스치는 정도면 벽을 타고 흐른다.
  bounce(touches) {
    const { body, feel, car, wall } = this;
    const force = knock(body, feel, car.axles, touches);
    const fresh = wall.since > 0.25;
    Object.assign(wall, { side: touches[0].wall, since: 0 });
    if (force < (fresh ? 0.7 : 2.5)) return;
    this.jolt(clamp(force * 0.09, 0.12, 0.7));
    this.onEvent("bump", force);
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

  // 마친 차는 스스로 자기 차로를 따라가며 선다. 잠깐 뒤에 기록을 마무리하고 결과를 보여 준다.
  coast() {
    const { body, input } = this;
    const rolling = body.ahead > 0.6;
    Object.assign(input, { steer: rolling ? steerAlong(this.course.route, body, this.on.index, this.course.route.lane) : 0, gas: 0, brake: rolling ? 0.5 : 0, hand: 0 });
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
    this.brake += ((body.ahead > 0.2 && (input.brake || input.hand || body.brake > 0.2 || this.engine.charge > 0.5) ? 1 : 0) - this.brake) * ease(24, dt); // 충전하며 느려질 때도 켜진다
    const floor = this.scenery(dt, this.running ? this.time : 0);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const looking = this.shown ? this.salute(dt) : this.cockpit ? this.sit(dt) : this.done ? this.wave(dt) : this.follow(dt);
    this.onEvent("frame");
    return pressed || this.running || this.revving || this.rough > 0 || this.speed > 0.01 || this.rocking || floor || looking || this.shake > 0 || this.brake > 0.01;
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
    const calm = this.calm.matches;
    const pace = calm ? 0 : smooth(this.speed, 3, 26);
    // 미끄러질 때는 차 머리가 아니라 실제로 가는 쪽을 조금 더 본다.
    const drift = body.ahead > 2 ? Math.atan2(body.across, body.ahead) * 0.6 : 0;
    this.lookAz += wrap(body.heading + drift + this.peek() + Math.PI - this.lookAz) * ease(4.6, dt);
    const [, high, long] = this.car.spec.size;
    const big = clamp(high - 1.4, 0, 0.6); // 키가 큰 차는 지붕 너머로 길이 보이게 더 높은 데서 본다
    const goal = {
      az: now.az + wrap(this.lookAz - now.az),
      pol: (tall ? 1.32 : 1.38) - big * 0.07 + this.course.low + Math.atan(this.climb) * 0.9,
      dist: long * (tall ? 1.95 : 1.9) + pace * 0.5 + (calm ? 0 : this.push.along * 0.06), // 튀어 나가면 멀어지고 멈추면 다가온다
      y: 1.05 + big,
      fov: (tall ? 57 : 40) + pace * 9,
      shift: tall ? 0.015 : -0.06, // 넓은 화면에서는 차를 조금 아래에 두고 지평선 위로 풍경을 넓게 남긴다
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
    // 넓은 화면에서는 도는 쪽을 넓게 보여 주고, 좁은 화면에서는 차가 끝으로 밀리지 않게 카메라가 보는 쪽을 따른다
    const toward = tall ? now.az : this.lookAz;
    const [sin, cos] = [Math.sin(toward), Math.cos(toward)];
    const swing = calm ? 0 : this.push.across * (tall ? 0.015 : 0.03); // 도는 동안 차가 화면에서 바깥으로 조금 밀린다
    const { seen } = this;
    now.x = seen.x + this.from.x - sin * this.lead - cos * swing;
    now.z = seen.z + this.from.z - cos * this.lead + sin * swing;
    const { camera } = this.stage;
    aim(camera, { ...now, y: now.y + this.on.y + this.climb * this.lead }, this.frame);
    this.tremble(camera, 0.16);
    return alive;
  }

  // 굽이가 다가오면 카메라가 먼저 그쪽을 본다. 돌아야 할 길이 차에 가리지 않는다.
  peek() {
    const { body, on } = this;
    const { line } = this.course.route;
    const far = Math.round((9 + this.speed * 0.6) / (line[1].along - line[0].along));
    const to = line[(on.index + far) % line.length];
    const turn = wrap(Math.atan2(to.x - body.x, to.z - body.z) - body.heading);
    return clamp(turn, -0.6, 0.6) * 0.5 * smooth(Math.cos(turn), 0.2, 0.7) * smooth(body.ahead, 2, 9);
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
    // 몸도 힘을 받는 반대쪽으로 몇 cm 쏠린다.
    const sway = this.calm.matches ? 0 : 0.0035;
    camera.position.set(x - this.push.across * sway, y + 0.02, z - this.push.along * sway).applyMatrix4(car.chassis.matrixWorld);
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
