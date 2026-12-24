// 카메라 하나를 스프링으로 움직인다. 입력을 잠그는 구간이 없어서 이동 중에도 언제든 방향을 바꿀 수 있다.
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => a - TAU * Math.round(a / TAU);
const KEYS = ["az", "pol", "dist", "x", "y", "z", "fov", "shift"];

// 임계 감쇠 스프링의 정확한 해. 프레임 간격이 달라도 같은 궤적을 그린다.
function spring(state, key, goal, omega, dt) {
  const offset = state.now[key] - goal;
  const decay = Math.exp(-omega * dt);
  const push = (state.vel[key] + omega * offset) * dt;
  state.vel[key] = (state.vel[key] - omega * push) * decay;
  state.now[key] = goal + (offset + push) * decay;
}

export class Rig {
  constructor(camera) {
    this.camera = camera;
    this.now = { az: 0.7, pol: 1.36, dist: 9, x: 0, y: 0.6, z: 0, fov: 28, shift: 0 };
    this.vel = Object.fromEntries(KEYS.map((key) => [key, 0]));
    this.goal = { ...this.now };
    this.zoom = 1;
    this.view = null;
    this.box = [[-1, 0, -2.2], [1, 1.3, 2.2]];
    this.frame = { width: 1, height: 1, top: 0, bottom: 0 };
    this.pending = { x: 0, y: 0 };
    this.fling = { x: 0, y: 0 };
    this.dragging = false;
    this.spinOn = false;
    this.spinSpeed = 0;
    this.quietUntil = 0;
  }

  // 화면에서 글자가 차지하지 않는 영역에 차가 꽉 차도록 거리를 구한다.
  fitDistance(az, pol, fov) {
    const { width, height, top, bottom } = this.frame;
    const half = Math.tan((fov * Math.PI) / 360);
    const free = Math.max(0.3, (height - top - bottom) / height);
    const limitX = half * (width / height) * 0.96;
    const limitY = half * free * 0.92;
    const sinA = Math.sin(az), cosA = Math.cos(az), sinP = Math.sin(pol), cosP = Math.cos(pol);
    const [lo, hi] = this.box;
    let need = 0;
    for (let i = 0; i < 8; i += 1) {
      const px = (i & 1 ? hi[0] : lo[0]) * 0.94 - this.now.x;
      const py = (i & 2 ? hi[1] : lo[1]) - this.now.y;
      const pz = (i & 4 ? hi[2] : lo[2]) * 0.96 - this.now.z;
      const side = px * cosA - pz * sinA;
      const flat = px * sinA + pz * cosA;
      const depth = flat * sinP + py * cosP;
      const up = py * sinP - flat * cosP;
      need = Math.max(need, Math.abs(side) / limitX + depth, Math.abs(up) / limitY + depth);
    }
    return need;
  }

  setFrame(frame) {
    this.frame = frame;
    this.camera.aspect = frame.width / frame.height;
  }

  setView(base, { snap = false } = {}) {
    const portrait = this.frame.width < this.frame.height;
    const view = portrait && base.portrait ? { ...base, ...base.portrait } : base;
    this.view = view;
    this.zoom = 1;
    this.fling.x = this.fling.y = 0;
    this.goal.az = this.now.az + wrap(view.az - this.now.az);
    this.goal.pol = view.pol;
    [this.goal.x, this.goal.y, this.goal.z] = view.target;
    this.goal.fov = this.viewFov();
    if (snap) this.snap();
  }

  viewFov() {
    return this.view.fov;
  }

  snap() {
    this.resolve();
    for (const key of KEYS) {
      this.now[key] = this.goal[key];
      this.vel[key] = 0;
    }
    this.resolve();
    this.now.dist = this.goal.dist;
    this.apply();
  }

  // 고정 목표가 아니라 지금 각도에 따라 달라지는 목표를 매 프레임 계산한다.
  resolve() {
    const { view, frame } = this;
    this.goal.fov = view.look ? this.viewFov() * this.zoom : this.viewFov();
    if (view.look) {
      this.goal.dist = 0.02;
      this.goal.shift = 0;
    } else {
      this.goal.shift = (frame.bottom - frame.top) / 2 / frame.height;
      this.goal.dist = view.dist
        ? view.dist * this.zoom * Math.max(1, 0.8 / (frame.width / frame.height))
        : this.fitDistance(this.now.az, this.now.pol, this.goal.fov) * this.zoom;
    }
  }

  drag(dx, dy) {
    this.pending.x += dx;
    this.pending.y += dy;
  }

  scale(factor) {
    const [lo, hi] = this.view.zoom;
    this.zoom = clamp(this.zoom * factor, lo, hi);
  }

  release(vx, vy) {
    this.dragging = false;
    this.fling.x = clamp(vx, -2400, 2400);
    this.fling.y = clamp(vy, -2400, 2400);
    this.quietUntil = performance.now() + 1100;
  }

  grab() {
    this.dragging = true;
    this.fling.x = this.fling.y = 0;
  }

  turn(dx, dy) {
    const { view } = this;
    const gain = (view.look ? -0.0034 : 0.0058) * (view.look ? this.now.fov / 60 : 1);
    const az = -dx * gain;
    let pol = -dy * gain;
    const nextPol = clamp(this.now.pol + pol, view.polRange[0], view.polRange[1]);
    pol = nextPol - this.now.pol;
    this.now.pol += pol;
    this.goal.pol = this.now.pol;
    if (view.azRange) {
      const from = wrap(this.now.az - view.az);
      const to = clamp(from + az, view.azRange[0], view.azRange[1]);
      this.now.az += to - from;
    } else {
      this.now.az += az;
    }
    this.goal.az = this.now.az;
    this.vel.az = this.vel.pol = 0;
  }

  // 아직 움직이는 중이면 true. false면 다음 프레임을 그리지 않아도 된다.
  step(dt) {
    let alive = false;

    if (this.pending.x || this.pending.y) {
      this.turn(this.pending.x, this.pending.y);
      this.pending.x = this.pending.y = 0;
      alive = true;
    }
    if (!this.dragging && Math.hypot(this.fling.x, this.fling.y) > 4) {
      this.turn(this.fling.x * dt, this.fling.y * dt);
      const decay = Math.exp(-4.2 * dt);
      this.fling.x *= decay;
      this.fling.y *= decay;
      alive = true;
    }

    const spinning = this.spinOn && this.view.spin;
    const rest = this.dragging || performance.now() < this.quietUntil;
    this.spinSpeed += ((spinning && !rest ? 0.27 : 0) - this.spinSpeed) * (1 - Math.exp(-2.6 * dt));
    if (Math.abs(this.spinSpeed) > 1e-4) {
      this.now.az += this.spinSpeed * dt;
      this.goal.az += this.spinSpeed * dt;
    }
    alive ||= spinning || this.dragging || Math.abs(this.spinSpeed) > 1e-3;

    this.resolve();
    for (const key of KEYS) {
      const omega = key === "dist" || key === "fov" ? 6.4 : 5.4;
      spring(this, key, this.goal[key], omega, dt);
      if (Math.abs(this.now[key] - this.goal[key]) > 2e-4 || Math.abs(this.vel[key]) > 1e-3) alive = true;
    }
    this.apply();
    return alive;
  }

  apply() {
    const { camera, now, frame } = this;
    const sinP = Math.sin(now.pol);
    camera.position.set(
      now.x + now.dist * sinP * Math.sin(now.az),
      now.y + now.dist * Math.cos(now.pol),
      now.z + now.dist * sinP * Math.cos(now.az),
    );
    camera.lookAt(now.x, now.y, now.z);
    camera.fov = now.fov;
    camera.setViewOffset(frame.width, frame.height, 0, now.shift * frame.height, frame.width, frame.height);
  }
}
