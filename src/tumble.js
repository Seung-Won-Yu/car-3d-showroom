// 부딪히면 구르는 물건: 고깔, 상자, 드럼통, 타이어, 부표. 모서리의 점들이 바닥과 차와 벽에 닿는 힘으로 움직이는 강체다.
// 건드리지 않은 물건은 잠들어 있어서 계산하지 않는다.
import { Quaternion, Vector3 } from "three";
import { clamp } from "./motion.js";

const GRAVITY = 9.81;
const ROUNDS = 4; // 닿은 점들의 힘을 이만큼 되풀이해서 맞춘다
const FLOOR = { bounce: 0.28, rub: 0.55 };
const CAR = { bounce: 0.35, rub: 0.3, lift: 0.2, high: 5, tall: 1 }; // lift: 비스듬한 범퍼가 물건을 띄우는 정도, high: 위로 뜨는 가장 빠른 속도(m/s), tall: 부딪히는 높이
const QUIET = 0.35; // 이만큼 가만히 있으면 잠든다(초)

const r = new Vector3(), n = new Vector3(), up = new Vector3(), arm = new Vector3(), push = new Vector3(), side = new Vector3();
const inverse = new Quaternion(), spin = new Quaternion();
const cross = (out, a, b) => out.crossVectors(a, b);

export class Tumble {
  // things: [{ shape, at, turn }]. shape는 { points 무게 중심에서 잰 모서리, inertia 돌리기 어려운 정도(무게로 나눈 값), size 다른 물건과 닿는 반지름, heft 차 무게에 견준 무게, round 둥근 물건 }
  // floorAt(body)는 그 자리의 길, wallAt(on, 쪽)은 벽까지의 거리
  constructor(things, { floorAt, wallAt }) {
    this.floorAt = floorAt;
    this.wallAt = wallAt;
    this.bodies = things.map((thing) => ({ ...thing, home: thing.at.clone(), stood: thing.turn.clone(), v: new Vector3(), w: new Vector3() }));
    this.reset();
  }

  reset() {
    for (const body of this.bodies) {
      body.on = this.floorAt(body.home);
      body.at.copy(body.home);
      body.turn.copy(body.stood);
      body.v.set(0, 0, 0);
      body.w.set(0, 0, 0);
      Object.assign(body, { awake: false, touched: false, still: 0 });
    }
    this.moved = true;
  }

  get alive() {
    return this.bodies.some(({ awake }) => awake);
  }

  // dt초 움직인다. car는 { x, z, heading, vx, vz, spin, size }. 새로 친 물건들과, 그 때문에 차가 밀린 정도를 돌려준다
  step(dt, car) {
    const struck = [];
    const recoil = { x: 0, z: 0 };
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    const [wide, long] = [car.size[0] / 2, car.size[2] / 2];
    const reach = Math.hypot(wide, long);
    for (const body of this.bodies) {
      const { shape, at } = body;
      const [dx, dz] = [at.x - car.x, at.z - car.z];
      const near = dx * dx + dz * dz < (reach + shape.size * 2) ** 2;
      if (!near && !body.awake) continue;
      if (near && this.touchCar(body, car, { sin, cos, wide, long, y: body.on.y }, recoil)) {
        if (!body.touched) struck.push(body);
        body.touched = true;
        this.rouse(body);
      }
      if (body.awake) this.fall(body, dt);
    }
    this.meet();
    return { struck, recoil };
  }

  // 받치던 물건이 밀려나면 위에 쌓인 것도 깨어난다
  rouse(body) {
    body.awake = true;
    body.still = 0;
    this.moved = true;
    for (const other of this.bodies) {
      if (other.awake || other.at.distanceToSquared(body.at) > (body.shape.size + other.shape.size) ** 2 * 1.7) continue;
      if (other.at.y > body.at.y + 0.05) this.rouse(other);
    }
  }

  // r만큼 떨어진 점에 힘 along*amount를 준다
  hit(body, along, amount) {
    body.v.addScaledVector(along, amount);
    body.w.add(this.twist(body, cross(arm, r, along).multiplyScalar(amount)));
  }

  // 비트는 힘을 도는 빠르기로 바꾼다. 납작하거나 긴 물건은 축마다 돌리기 어려운 정도가 다르다
  twist({ turn, shape }, torque) {
    const [x, y, z] = shape.inertia;
    torque.applyQuaternion(inverse.copy(turn).conjugate());
    torque.set(torque.x / x, torque.y / y, torque.z / z);
    return torque.applyQuaternion(turn);
  }

  // 그 점을 along 쪽으로 밀 때 물건이 버티는 정도의 역수
  ease(body, along) {
    const turned = this.twist(body, cross(arm, r, along));
    return 1 + cross(push, turned, r).dot(along);
  }

  // r에 있는 점이 n 쪽으로 튕긴다. (sx, sz)는 닿은 상대의 속도. 민 세기를 돌려준다
  contact(body, sx, sz, bounce, rub) {
    const { v, w } = body;
    const speed = () => side.crossVectors(w, r).add(v).sub(up.set(sx, 0, sz));
    const into = speed().dot(n);
    if (into >= 0) return 0;
    const force = (-(1 + (into < -0.5 ? bounce : 0)) * into) / this.ease(body, n);
    this.hit(body, n, force);
    const slip = speed();
    slip.addScaledVector(n, -slip.dot(n));
    const fast = slip.length();
    if (fast < 1e-4) return force;
    const along = slip.multiplyScalar(-1 / fast).clone();
    this.hit(body, along, Math.min(fast / this.ease(body, along), rub * force));
    return force;
  }

  // 물건의 점들. 둥근 물건은 닿는 쪽으로 반지름만큼 나온 점 하나다
  *spots({ shape, turn }, towards) {
    if (shape.round) yield r.copy(towards).multiplyScalar(-shape.round);
    else for (const point of shape.points) yield r.copy(point).applyQuaternion(turn);
  }

  // 차는 길에 선 상자다. 가장 먼저 닿았을 면으로 밀어낸다.
  touchCar(body, car, box, recoil) {
    const { at, shape } = body;
    let touched = false;
    let deepest = 0;
    let [mx, mz] = [0, 0];
    const [cx, cz] = [at.x - car.x, at.z - car.z];
    const towards = side.set(cx, 0, cz).normalize().clone();
    for (const _ of this.spots(body, towards)) {
      const [dx, dz] = [cx + r.x, cz + r.z];
      const x = dx * box.cos - dz * box.sin;
      const z = dx * box.sin + dz * box.cos;
      const [out, front] = [box.wide - Math.abs(x), box.long - Math.abs(z)];
      if (out <= 0 || front <= 0 || at.y + r.y > box.y + CAR.tall) continue;
      // 그 자리에서 차의 속도
      const sx = car.vx + car.spin * dz, sz = car.vz - car.spin * dx;
      const [vx, vz] = [body.v.x - sx, body.v.z - sz];
      const closeSide = -(vx * box.cos - vz * box.sin) * Math.sign(x);
      const closeFront = -(vx * box.sin + vz * box.cos) * Math.sign(z);
      const bySide = out / (Math.max(0, closeSide) + 0.5) < front / (Math.max(0, closeFront) + 0.5);
      const [k, depth] = bySide ? [Math.sign(x), out] : [Math.sign(z), front];
      n.set(bySide ? box.cos * k : box.sin * k, 0, bySide ? -box.sin * k : box.cos * k);
      if (depth > deepest) [deepest, mx, mz] = [depth, n.x, n.z];
      n.y = CAR.lift;
      n.normalize();
      const force = this.contact(body, sx, sz, CAR.bounce, CAR.rub);
      recoil.x -= n.x * force * shape.heft;
      recoil.z -= n.z * force * shape.heft;
      touched ||= force > 0;
    }
    if (deepest) {
      at.x += mx * Math.min(deepest, 0.12);
      at.z += mz * Math.min(deepest, 0.12);
      touched = true;
    }
    body.v.y = Math.min(body.v.y, CAR.high);
    return touched;
  }

  fall(body, dt) {
    const { at, turn, v, w, shape } = body;
    this.moved = true;
    v.y -= GRAVITY * dt;
    const on = (body.on = this.floorAt(at, body.on));
    const [gx, gz] = [on.slope * Math.sin(on.heading), on.slope * Math.cos(on.heading)];
    const flat = 1 / Math.hypot(1, on.slope);
    let deep = 0;
    let grounded = false;
    for (let round = 0; round < ROUNDS; round += 1) {
      n.set(-gx * flat, flat, -gz * flat);
      const towards = n.clone();
      for (const _ of this.spots(body, towards)) {
        const gap = at.y + r.y - (on.y + r.x * gx + r.z * gz);
        if (gap > 0.004) continue;
        if (!round) deep = Math.max(deep, -gap);
        n.copy(towards);
        this.contact(body, 0, 0, round ? 0 : FLOOR.bounce, FLOOR.rub);
        grounded = true;
      }
    }
    at.y += Math.max(0, deep - 0.002) * 0.5;
    // 벽을 넘어가지 않는다
    const wall = Math.sign(on.across) || 1;
    const past = Math.abs(on.across) + shape.size * 0.8 - this.wallAt(on, wall);
    if (past > 0) {
      const [x, z] = [-wall * Math.cos(on.heading), wall * Math.sin(on.heading)];
      at.x += x * past;
      at.z += z * past;
      const into = v.x * x + v.z * z;
      if (into < 0) {
        v.x -= into * 1.35 * x;
        v.z -= into * 1.35 * z;
      }
    }
    // 바닥에 닿아 구르는 것은 차츰 멎는다
    const drag = Math.exp(-(grounded ? 1.6 : 0.2) * dt);
    w.multiplyScalar(drag);
    v.multiplyScalar(Math.exp(-(grounded ? 0.5 : 0.0015 / shape.heft) * dt)); // 가벼운 것은 바람을 받아 멀리 가지 못한다
    const fast = w.length();
    if (fast > 30) w.multiplyScalar(30 / fast);
    at.addScaledVector(v, dt);
    if (fast > 1e-5) turn.premultiply(spin.setFromAxisAngle(side.copy(w).normalize(), w.length() * dt)).normalize();
    const calm = grounded && v.lengthSq() + w.lengthSq() * shape.size ** 2 < 0.03;
    body.still = calm ? body.still + dt : 0;
    if (body.still < QUIET) return;
    body.awake = false;
    v.set(0, 0, 0);
    w.set(0, 0, 0);
  }

  // 물건끼리는 공처럼 부딪힌다.
  meet() {
    const { bodies } = this;
    for (const a of bodies) {
      if (!a.awake) continue;
      for (const b of bodies) {
        if (a === b || (b.awake && bodies.indexOf(b) < bodies.indexOf(a))) continue;
        const gap = a.shape.size + b.shape.size;
        side.subVectors(b.at, a.at);
        const far = side.length();
        if (far >= gap || far < 1e-4) continue;
        side.multiplyScalar(1 / far);
        const into = a.v.dot(side) - b.v.dot(side);
        const total = a.shape.heft + b.shape.heft;
        const [give, take] = [b.shape.heft / total, a.shape.heft / total];
        const force = Math.max(0, into) * 1.3;
        const apart = clamp(gap - far, 0, 0.03);
        if (!b.awake && force < 0.25 && apart < 0.02) continue;
        a.v.addScaledVector(side, -force * give);
        b.v.addScaledVector(side, force * take);
        a.at.addScaledVector(side, -apart * give);
        b.at.addScaledVector(side, apart * take);
        // 스친 만큼 돌기 시작한다
        const slide = arm.subVectors(b.v, a.v).cross(side).multiplyScalar(0.25 / gap);
        a.w.add(slide);
        b.w.add(slide);
        if (!b.awake) this.rouse(b);
      }
    }
  }
}
