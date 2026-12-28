// 부딪히면 구르는 물건: 고깔, 상자, 드럼통, 타이어, 부표. 모서리의 점들이 바닥과 차와 벽에 닿는 힘으로 움직이는 강체다.
// 건드리지 않은 물건은 잠들어 있어서 계산하지 않는다.
import { Quaternion, Vector3 } from "three";
import { clamp } from "./motion.js";

const GRAVITY = 9.81;
const ROUNDS = 4; // 닿은 점들의 힘을 이만큼 되풀이해서 맞춘다
const RUB = 0.55; // 바닥의 마찰
const ROLL = 0.09; // 구르는 것을 멎게 하는 마찰
// 차는 범퍼 높이(low~high)에서 민다. 그보다 높은 자리(tall)는 보닛 위라 닿지 않는다. curve: 앞뒤가 둥글어서 모서리로 친 물건은 옆으로 비켜 난다
const CAR = { bounce: 0.12, rub: 0.2, low: 0.2, high: 0.6, tall: 0.95, curve: [0.35, 0.6] };
const EACH = { bounce: 0.15, rub: 0.35, soft: 0.25 }; // 물건끼리. soft보다 느리게 닿으면 잠든 물건은 깨지 않는다(m/s)
const LEAP = 2.4; // 물건이 튀어 오르는 가장 빠른 속도(m/s). 이보다 빠르면 풍선처럼 떠 보인다
const QUIET = 0.35; // 이만큼 가만히 있으면 잠든다(초)

const r = new Vector3(), n = new Vector3(), up = new Vector3(), arm = new Vector3(), push = new Vector3(), side = new Vector3();
const gap = new Vector3(), flat = new Vector3(), spot = new Vector3(), slip = new Vector3(), speed = new Vector3(), lid = new Vector3();
const UP = new Vector3(0, 1, 0);
const inverse = new Quaternion(), spin = new Quaternion();
const cross = (out, a, b) => out.crossVectors(a, b);

// 무게 중심에서 윗면과 바닥까지의 높이(top, foot)와, 위에 얹힌 것을 받치는 반지름(hold)
const boundsOf = ({ points, wide, round }) => (round ? { top: round, foot: round, hold: round } : {
  top: Math.max(...points.map(({ y }) => y)),
  foot: -Math.min(...points.map(({ y }) => y)),
  hold: Math.max(wide, ...points.map(({ x, z }) => Math.hypot(x, z))) + 0.01,
});

export class Tumble {
  // things: [{ shape, at, turn }]. shape는 { points 무게 중심에서 잰 모서리, inertia 돌리기 어려운 정도(무게로 나눈 값), size 어림한 반지름,
  //   wide 다른 물건과 닿는 반지름, bounce 바닥에서 튀는 정도, heft 차 무게에 견준 무게, round 둥근 물건 }
  // floorAt(body)는 그 자리의 길, wallAt(on, 쪽)은 벽까지의 거리
  constructor(things, { floorAt, wallAt }) {
    this.floorAt = floorAt;
    this.wallAt = wallAt;
    this.bodies = things.map((thing) => ({ ...thing, shape: { ...thing.shape, ...boundsOf(thing.shape) }, home: thing.at.clone(), stood: thing.turn.clone(), v: new Vector3(), w: new Vector3() }));
    this.reset();
  }

  reset() {
    for (const body of this.bodies) {
      body.on = this.floorAt(body.home);
      body.at.copy(body.home);
      body.turn.copy(body.stood);
      body.v.set(0, 0, 0);
      body.w.set(0, 0, 0);
      Object.assign(body, { awake: false, touched: false, propped: false, still: 0 });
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
      if (!bySide) {
        const from = x / box.wide;
        const round = CAR.curve[0] * from + CAR.curve[1] * from ** 3;
        n.set(n.x + box.cos * round, 0, n.z - box.sin * round).normalize();
      }
      r.y = clamp(at.y + r.y - box.y, CAR.low, CAR.high) + box.y - at.y;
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
        this.contact(body, 0, 0, round ? 0 : shape.bounce, RUB);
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
    // 바닥에 닿아 구르거나 다른 물건에 얹힌 것은 차츰 멎는다
    grounded ||= body.propped;
    body.propped = false;
    const drag = Math.exp(-(grounded ? 1.6 : 0.2) * dt);
    w.multiplyScalar(drag);
    v.multiplyScalar(Math.exp(-(grounded ? 0.5 : 0.0015 / shape.heft) * dt)); // 가벼운 것은 바람을 받아 멀리 가지 못한다
    if (grounded) {
      const slow = 1 - Math.min(1, (ROLL * GRAVITY * dt) / Math.max(1e-6, v.length()));
      v.multiplyScalar(slow);
      if (shape.round) w.multiplyScalar(slow);
    }
    v.y = Math.min(v.y, LEAP);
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

  // along 쪽(sign이 -1이면 반대쪽)으로 물건이 나와 있는 길이. 물건은 원기둥이나 공으로 본다
  extent({ shape, turn }, along, sign = 1) {
    if (shape.round) return shape.round;
    const upright = clamp(arm.copy(UP).applyQuaternion(turn).dot(along) * sign, -1, 1);
    return (upright > 0 ? shape.top : -shape.foot) * upright + shape.wide * Math.sqrt(1 - upright * upright);
  }

  meet() {
    const { bodies } = this;
    bodies.forEach((a, i) => {
      if (a.awake) bodies.forEach((b, j) => a !== b && (j > i || !b.awake) && this.bump(a, b));
    });
  }

  // 두 물건이 부딪힌다. 옆으로 닿으면 서로 밀고, 위아래로 닿으면 얹힌다.
  bump(a, b) {
    gap.subVectors(b.at, a.at);
    const far = Math.hypot(gap.x, gap.z);
    const near = a.shape.wide + a.shape.top + b.shape.wide + b.shape.top;
    if (far > near || Math.abs(gap.y) > near) return;
    if (far > 1e-3) flat.set(gap.x / far, 0, gap.z / far);
    else flat.set(1, 0, 0);
    const [wideA, wideB] = [this.extent(a, flat), this.extent(b, flat, -1)];
    const into = wideA + wideB - far;
    if (into <= 0) return;
    // 아래 물건이 서 있으면 그 윗면에, 누워 있으면 가장 높은 자리에 얹힌다
    const [low, top] = gap.y > 0 ? [a, b] : [b, a];
    lid.copy(UP).applyQuaternion(low.turn);
    if (low.shape.round || Math.abs(lid.y) < 0.9) lid.copy(UP);
    else lid.multiplyScalar(Math.sign(lid.y));
    const above = Math.sign(gap.y) || 1;
    const [highA, highB] = [this.extent(a, lid, above), this.extent(b, lid, -above)];
    const over = highA + highB - Math.abs(gap.dot(lid));
    if (over <= 0) return;
    if (over < into) {
      n.copy(lid);
      top.propped = true;
      this.press(low, top, over, this.rests(low, top, low === a ? highA : highB), true);
    } else {
      // 두 물건의 높이가 겹치는 자리의 가운데
      const lo = Math.max(a.at.y - this.extent(a, UP, -1), b.at.y - this.extent(b, UP, -1));
      const hi = Math.min(a.at.y + this.extent(a, UP), b.at.y + this.extent(b, UP));
      n.copy(flat);
      this.press(a, b, into, [a.at.clone().addScaledVector(flat, wideA).setY((lo + hi) / 2)]);
    }
  }

  // 위에 얹힌 물건을 받치는 자리들: 아래 물건의 윗면(무게 중심에서 high만큼 위)에 놓인 모서리.
  // 모서리가 다 밖에 있으면 무게 중심에 가장 가까운 자리
  rests(low, top, high) {
    const found = [];
    const { hold } = low.shape;
    for (const point of top.shape.points) {
      spot.copy(point).applyQuaternion(top.turn).add(top.at);
      r.subVectors(spot, low.at);
      const up = r.dot(n);
      if (up < high + 0.004 && r.lengthSq() - up * up < hold * hold) found.push(spot.clone());
    }
    if (found.length) return found;
    r.subVectors(top.at, low.at);
    r.addScaledVector(n, -r.dot(n));
    r.multiplyScalar(Math.min(1, low.shape.wide / Math.max(1e-3, r.length())));
    return [r.clone().addScaledVector(n, high).add(low.at)];
  }

  // a가 b를 n 쪽으로 민다. places: 닿은 자리들, stacked: b가 a 위에 얹혔는지
  press(a, b, depth, places, stacked = false) {
    const speedOf = (body, out) => out.crossVectors(body.w, r.subVectors(spot, body.at)).add(body.v);
    const closingAt = (place) => {
      spot.copy(place);
      return speedOf(a, slip).sub(speedOf(b, speed)).dot(n);
    };
    // 잠든 물건과 받치고 있는 물건은 가만히 닿으면 꿈쩍하지 않고, 세게 닿으면 움직인다
    const gentle = depth < 0.02 && places.every((place) => closingAt(place) < EACH.soft);
    const [ma, mb] = [a, b].map((body) => (gentle && (!body.awake || (stacked && body === a)) ? 0 : 1 / body.shape.heft));
    if (!ma && !mb) return;
    const give = (along) => {
      r.subVectors(spot, a.at);
      const own = this.ease(a, along) * ma;
      r.subVectors(spot, b.at);
      return own + this.ease(b, along) * mb;
    };
    const strike = (along, amount) => {
      r.subVectors(spot, a.at);
      this.hit(a, along, -amount * ma);
      r.subVectors(spot, b.at);
      this.hit(b, along, amount * mb);
    };
    for (let round = 0; round < ROUNDS; round += 1) {
      for (const place of places) {
        const closing = closingAt(place);
        if (closing <= 0) continue;
        const force = ((1 + (closing > 0.5 ? EACH.bounce : 0)) * closing) / give(n);
        slip.addScaledVector(n, -closing);
        strike(n, force);
        const fast = slip.length();
        if (fast < 1e-3) continue;
        slip.multiplyScalar(1 / fast);
        strike(slip, Math.min(fast / give(slip), EACH.rub * force));
      }
    }
    const apart = clamp(depth - 0.002, 0, 0.02) / (ma + mb);
    a.at.addScaledVector(n, -apart * ma);
    b.at.addScaledVector(n, apart * mb);
    for (const body of [a, b]) if (!body.awake && !gentle) this.rouse(body);
  }
}
