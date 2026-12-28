// 차에 걸리는 힘: 페달, 네 바퀴가 따로 받치는 무게와 버티는 힘, 스프링 위의 차체, 벽에 부딪히는 힘, 그 안에서 핸들을 잡아 주는 손.
// 힘은 모두 차 무게로 나눈 값(m/s²)이다. 화면과 상관없는 계산만 둔다.
import { clamp, ease, mix, smooth } from "./motion.js";

const GRAVITY = 9.81;
export const LOCK = 0.58; // 앞바퀴가 꺾이는 최대 각도
const BACK = 5; // 후진할 때 낼 수 있는 속도(m/s)
const ROUGH = { pace: 9, drag: 1.3 }; // 흙 위: 이 속도까지는 갈 수 있고, 그 위로는 속도가 빠르게 준다
const PEAK = 0.13; // 타이어가 가장 세게 버티는 미끄럼 각도(라디안)
const SHAPE = 1.35; // 그 각도를 넘기면 버티는 힘이 조금씩 준다
const BITE = Math.tan(Math.PI / 2 / SHAPE);
const STICK = 1.21; // grip에 곱하는 값. 앞뒤 타이어가 나눠 버티면서 줄어드는 만큼 채운다
const TIRED = 0.08; // 한쪽 바퀴에 무게가 몰리면 두 바퀴가 버티는 힘의 합이 줄어드는 정도
const BOTH = 4; // 옆으로 버티면서 앞뒤로도 쓸 수 있는 몫. 실제 타이어는 2에 가깝지만 넉넉하게 두어 돌면서도 잘 멈춘다
const TWIST = 0.5; // 왼쪽과 오른쪽 바퀴가 미는 힘이 다를 때 차가 돌아가는 정도. 실제는 1
const HAND = 15; // 손이 도는 빠르기를 맞추는 세기(1/초)
// 키를 톡 치면 tap까지는 바로, 누르고 있으면 끝까지 천천히 꺾인다. 놓거나 반대로 누르면 빨리 돌아온다(1/초)
const WHEEL = { tap: 0.6, quick: 14, slow: 2.4, back: 12 };

// 서스펜션. spring은 스프링의 세기, damp는 출렁임이 잦아드는 정도, bar는 좌우로 기우는 것을 막는 봉, nod와 tip은 앞뒤와 좌우로 기울이기 어려운 정도
const RIDE = { spring: 150, damp: 0.42, bar: 46, nod: 1.1, tip: 0.55 };

// 벽: 튀는 정도와 스치는 마찰, 부딪혀 돌아가는 정도(실제는 1). 벽에 기대어 달리면 pace까지 속도가 빠르게 준다
const WALL = { bounce: 0.2, rub: 0.2, twist: 0.35, pace: 7, drag: 0.8 };

// 부딪혀서 속도가 1 m/s 바뀔 때마다 차체가 숙이고 기우는 빠르기(라디안/초)와 그 한계
const JAR = { nod: 0.075, tip: 0.06, most: 0.9 };

const toward = (value, goal, most) => value + clamp(goal - value, -most, most);
// 미끄럼 각도에 따라 타이어가 버티는 비율(-1~1)과, 그만큼 버티게 하는 각도
const hold = (slip) => Math.sin(SHAPE * Math.atan((BITE * slip) / PEAK));
const slipFor = (part) => (Math.tan(Math.asin(clamp(part, -0.98, 0.98)) / SHAPE) * PEAK) / BITE;
// 한쪽으로 part만큼 쓰고 있을 때 다른 쪽으로 더 쓸 수 있는 비율
const left = (part) => (1 - Math.min(1, Math.abs(part)) ** BOTH) ** (1 / BOTH);
export const middleOf = (feel, { front, rear }) => rear + (front - rear) * feel.nose; // 무게 중심

// 네 바퀴의 자리 [왼쪽 +1, 앞 +1]. 바퀴마다 적는 값은 모두 이 차례다
export const WHEELS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

// 멈춰 선 차. x와 z는 차의 가운데, ahead와 across는 앞과 왼쪽으로 가는 속도, spin은 도는 빠르기, along과 aside는 앞과 왼쪽으로 받는 힘.
// heave, pitch, lean은 차체가 뜨고 숙이고 기운 정도, under는 바퀴가 밟은 바닥의 높이, load는 바퀴가 받치는 무게
export const still = ({ x, z, heading }) => ({
  x, z, heading, ahead: 0, across: 0, spin: 0, steer: 0, rolled: 0, wheel: 0, gas: 0, brake: 0, along: 0, aside: 0, vx: 0, vz: 0, slide: 0, plow: 0,
  heave: 0, pitch: 0, lean: 0, heaving: 0, pitching: 0, leaning: 0, under: [0, 0, 0, 0], load: [0, 0, 0, 0], most: 0, thud: 0,
});

// 차체가 네 스프링 위에서 움직인다. force: { along, aside 차가 받는 힘, lift 길이 위로 휘는 힘, floor 바퀴마다 밟은 바닥 }
export function ride(body, feel, axles, { along, aside, lift, floor }, dt) {
  const { front, rear, track } = axles;
  const middle = middleOf(feel, axles);
  const spring = RIDE.spring / feel.soft;
  const damp = 2 * RIDE.damp * feel.soft ** -0.3 * Math.sqrt(spring);
  const high = 0.42 + feel.soft * 0.05; // 무게 중심의 높이
  const stop = 0.05 + feel.soft * 0.02; // 이만큼 눌리면 고무가 받친다
  const tie = (RIDE.bar * body.lean) / track / 2;
  let [up, nod, tip, thud] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i += 1) {
    const [side, end] = WHEELS[i];
    const x = side * track;
    const z = (end > 0 ? front : rear) - middle;
    const share = (end > 0 ? feel.nose : 1 - feel.nose) / 2;
    const before = body.under[i];
    body.under[i] += (floor[i].high - before) * ease(50, dt); // 타이어가 작은 요철을 먹는다
    const press = body.under[i] - (body.heave - body.pitch * z + body.lean * x);
    const rate = (body.under[i] - before) / dt - (body.heaving - body.pitching * z + body.leaning * x);
    const over = Math.max(0, press - stop);
    // 스프링은 밀기만 한다. 바퀴가 받치는 무게는 0보다 작아지지 않는다
    const force = Math.max(-GRAVITY * share, share * (spring * press + damp * rate + spring * 8 * over) - side * tie * share * 2);
    body.load[i] = GRAVITY * share + force;
    up += force;
    nod -= force * z;
    tip += force * x;
    if (over) thud = Math.max(thud, rate);
  }
  body.heaving += (up - lift) * dt;
  body.pitching += ((nod - along * high) / ((front - middle) * (middle - rear) * RIDE.nod)) * dt;
  body.leaning += ((tip + aside * high) / RIDE.tip) * dt;
  body.heave += body.heaving * dt;
  body.pitch += body.pitching * dt;
  body.lean += body.leaning * dt;
  body.thud = thud; // 스프링이 바닥을 친 세기(m/s)
}

// 한 걸음(dt초) 움직인다.
// road: { climb 가는 쪽으로 오르막, crest 위아래로 굽은 정도, bend 길이 굽은 정도(왼쪽이 +), off 길 밖, floor 바퀴마다 밟은 바닥,
//   astray 길과 어긋난 방향, across 길 가운데에서 왼쪽으로 떨어진 거리, half 길 너비의 절반, lane 손을 떼면 머무는 너비, limit 앞 굽이를 돌 수 있는 속도, wall 닿은 벽의 쪽 }
export function roll(body, feel, axles, input, road, engine, dt) {
  const { front, rear, track } = axles;
  const base = front - rear;
  const middle = middleOf(feel, axles);
  const [a, b] = [front - middle, middle - rear];
  const u = body.ahead;
  const v = body.across + body.spin * middle; // 무게 중심이 옆으로 가는 속도
  const fast = Math.abs(u);
  const back = Math.sign(u);
  const { floor } = road;

  // 네 바퀴가 지금 받치는 무게만큼 버틴다. 멈출 때는 앞, 달려 나갈 때는 뒤, 돌 때는 바깥 바퀴에 무게가 실린다.
  ride(body, feel, axles, { along: body.along, aside: body.aside, lift: u * u * road.crest, floor }, dt);
  const mu = (feel.grip * STICK) / GRAVITY;
  const grips = body.load.map((load, i) => {
    const share = (GRAVITY * (i < 2 ? feel.nose : 1 - feel.nose)) / 2;
    return mu * floor[i].grip * load * Math.max(0.4, 1 - TIRED * (load / share - 1));
  });
  const onFront = Math.max(0.3, grips[0] + grips[1]);
  const onRear = Math.max(0.3, grips[2] + grips[3]);
  const loose = road.off ? 0 : feel.loose; // 흙 위에서는 뒤를 흘리지 않고 길로 돌아오게 한다
  body.most = body.most ? body.most + (onFront + onRear - body.most) * ease(9, dt) : onFront + onRear;

  // 길과 크게 어긋나는 쪽으로 꺾거나, 길 끝으로 밀려나는 중에 바깥으로 꺾거나, 벽에 닿은 채 벽 쪽으로 꺾으면 그만큼 덜 듣는다. 손브레이크를 당기면 간섭하지 않는다.
  const facing = u > 1.5 && !input.hand ? smooth(Math.cos(road.astray), 0.3, 0.8) * smooth(u, 1.5, 5) : 0; // 길을 따라가고 있는 정도
  const soon = road.across + u * Math.sin(road.astray) * 0.5;
  const veering = road.astray + (body.spin - u * road.bend) * 0.2;
  const brink = facing * smooth(Math.abs(soon), road.half - 0.8, road.half + 0.6);
  // 길을 거스르고 선 채 핸들을 놓고 있으면 길 쪽으로 돌아선다
  const lost = !input.steer && !input.hand && u > -0.2 && Math.cos(road.astray) < 0.25;
  let asked = lost ? -Math.sign(road.astray) : input.steer;
  if (asked * veering > 0) asked *= 1 - 0.75 * facing * smooth(Math.abs(veering), 0.2, 0.6);
  if (asked * soon > 0) asked *= 1 - 0.65 * brink;
  if (asked * road.wall > 0) asked *= 0.15;

  // 핸들도 페달도 누르는 순간 끝까지 가지 않고 차오르듯 듣는다.
  const further = asked * body.wheel >= 0 && Math.abs(asked) > Math.abs(body.wheel);
  body.wheel = toward(body.wheel, asked, dt * (!further ? WHEEL.back : Math.abs(body.wheel) < WHEEL.tap ? WHEEL.quick : WHEEL.slow));
  const turning = Math.abs(body.wheel);

  // 앞 굽이를 돌 수 없는 속도면 발을 떼고 살짝 밟아 준다.
  const over = input.hand ? 0 : u - (lost ? 5 : Math.max(6, road.limit));
  const gas = input.gas * (1 - smooth(over, 0, 1.6));
  const brake = Math.max(input.brake, smooth(over, 0.8, 4.5) * 0.85);
  body.gas = toward(body.gas, gas, dt / (gas > body.gas ? feel.rise : 0.08));
  body.brake = toward(body.brake, brake, dt / (brake > body.brake ? 0.14 : 0.07));

  // 누른 만큼 돌 때의 빠르기와, 그러려면 옆으로 써야 하는 힘의 비율
  const most = Math.min((fast * Math.tan(LOCK)) / base, body.most / Math.max(2, fast));
  const used = Math.min(1, (Math.max(turning * most, Math.abs(body.spin)) * fast) / body.most);

  // 엔진과 브레이크. 돌면서 밟으면 옆으로 버틸 몫을 남기고 힘을 쓴다. loose가 큰 차는 덜 남겨서 뒤가 흐른다.
  let drive = 0;
  let halt = 0;
  if (u > -0.2) drive = feel.pull * body.gas * (1 - (Math.max(0, u) / feel.top) ** 1.6) * (1 + (feel.snap ?? 0) * (1 - smooth(u, 2, 13))) * engine.push;
  else halt += feel.stop * body.gas;
  if (u > 0.3) halt += feel.stop * body.brake;
  else if (!input.gas) drive -= 3.7 * body.brake * (1 - clamp(-u / BACK, 0, 1));
  const hang = u > 0 ? feel.ease * (1 - body.gas) * smooth(fast, 0.5, engine.recharging ? 3 : 7) : 0; // 발을 떼면 엔진이나 모터가 붙잡는다
  const spare = left(used * (0.95 - loose * 0.9));
  // 돌면서 멈출 때는 앞바퀴가 더 맡는다. 뒷바퀴까지 세게 잡으면 뒤가 흘러 가려던 길을 놓친다.
  const share = onFront / (onFront + onRear);
  const forth = clamp(drive * feel.front, -onFront * spare, onFront * spare) - back * Math.min(halt * share, onFront * 0.97 * left(used * 0.9));
  const hind = input.hand
    ? -back * Math.min(onRear * 0.72, fast / dt)
    : clamp(drive * (1 - feel.front), -onRear * spare, onRear * spare) - back * Math.min(halt * (1 - share) + hang, onRear * 0.97 * left(used * 0.97));

  // 뒷바퀴가 옆으로 버티는 힘. 앞뒤로 쓰고 남은 만큼만 버틴다.
  const slipRear = Math.atan((v - body.spin * b) / Math.max(3, fast));
  const spill = 1 - 0.8 * loose * body.gas * turning * smooth(fast, 4, 9); // 뒤가 가벼운 차는 돌면서 밟으면 흐른다
  const sideRear = -hold(slipRear) * onRear * spill * (input.hand ? 0.46 - loose * 0.5 : left(hind / onRear));

  // 핸들을 놓으면 손이 길을 따라간다. 길 끝이나 벽에 가까우면 lane 안쪽으로 돌아온다. 꺾은 만큼 손을 놓는다.
  const inside = clamp(road.across, -road.lane, road.lane) - road.across;
  const veer = clamp((inside * 0.9) / Math.max(4, u * 0.55), -0.35, 0.35);
  const guide = clamp(u * road.bend + (veer - road.astray) * 2.6, -most * 0.88, most * 0.88);
  const follow = facing * Math.max(1 - turning, brink * 0.5);

  // 핸들을 잡은 손. 플레이어는 얼마나 돌지만 정하고, 손은 타이어가 가장 잘 버티는 각도 안에서 그만큼 돌게 앞바퀴를 꺾는다.
  // 뒤가 흐르면 흐르는 쪽으로 돌려 잡는다. loose가 큰 차일수록, 손브레이크를 당겼을 때는 더 크게 흐르게 둔다.
  // turn이 큰 차일수록 천천히 잡아서 조금 더 돌다가 멎는다. 미끄러질 때는 바로 잡는다.
  const nearly = onFront * left(forth / onFront);
  const fore = v + body.spin * a;
  const plain = Math.min(LOCK, Math.atan((base * feel.grip) / Math.max(1, u * u)) + PEAK) * body.wheel + follow * Math.atan((base * guide) / Math.max(2, fast));
  const allow = mix(0.05, input.hand ? 0.8 : PEAK + loose * 0.8, turning);
  const stray = Math.sign(slipRear) * Math.max(0, Math.abs(slipRear) - allow);
  const wish = stray && turning > 0.1 && !input.hand
    ? mix(body.wheel * most, body.aside / Math.max(3, fast), 0.8) + stray * 4
    : body.wheel * most * (input.hand ? 1.5 : 1) + stray * 3 + follow * guide;
  const tight = Math.max(turning, follow * 0.5, smooth(Math.abs(stray), 0.1, 0.3));
  const need = b * (wish - body.spin) * HAND * mix(feel.turn ** -3, 1, tight) + (b / a) * sideRear;
  const caught = Math.atan2(fore, Math.max(3, fast)) + slipFor(need / Math.max(0.5, nearly));
  const goal = clamp(mix(plain, caught, u > 0 ? smooth(fast, 3, 7) : 0), -LOCK, LOCK);
  body.steer = toward(body.steer, goal, dt * feel.quick * 3);

  // 앞바퀴가 옆으로 버티는 힘
  const sin = Math.sin(body.steer), cos = Math.cos(body.steer);
  const slipFront = Math.atan((fore * cos - u * sin) / Math.max(3, Math.abs(u * cos + fore * sin)));
  const sideFront = -hold(slipFront) * nearly;

  // 공기와 바닥, 흙에 빠진 바퀴, 비탈. 페달을 놓고 서면 비탈에서도 그 자리에 머문다.
  const sunk = floor.map(({ soil }) => (soil * Math.max(0, fast - ROUGH.pace) * ROUGH.drag) / 4);
  const scrape = road.wall ? Math.max(0, fast - WALL.pace) * WALL.drag : 0;
  const drag = 0.2 + 0.0014 * u * u + scrape + sunk[0] + sunk[1] + sunk[2] + sunk[3];
  body.along = forth * cos - sideFront * sin + hind - back * Math.min(drag, fast / dt);
  body.aside = forth * sin + sideFront * cos + sideRear;
  const fall = input.gas || fast > 0.4 ? GRAVITY * road.climb : 0;
  // 왼쪽과 오른쪽 바퀴가 미는 힘이 다르면 차가 그쪽으로 돌아간다. 한쪽 바퀴만 흙에 빠지면 그쪽으로 끌린다.
  const lopsided = (forth * (grips[1] - grips[0])) / onFront + (hind * (grips[3] - grips[2])) / onRear + back * (sunk[0] + sunk[2] - sunk[1] - sunk[3]);

  // 무게가 있는 것은 바로 돌지 않고, 돌기 시작하면 바로 멈추지도 않는다.
  const rest = Math.hypot(u, v) < 0.5 ? 1 - ease(20, dt) : 1;
  body.ahead = u + (body.along - fall + body.spin * v) * dt;
  if (!input.gas && !input.brake && Math.abs(body.ahead) < 0.08) body.ahead = 0;
  const across = (v + (body.aside - body.spin * u) * dt) * rest;
  body.spin = (body.spin + ((a * (sideFront * cos + forth * sin) - b * sideRear + lopsided * track * TWIST) / (a * b * feel.turn)) * dt) * rest;
  body.across = across - body.spin * middle;

  body.heading += body.spin * dt;
  aimSpeed(body);
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.rolled += body.ahead * dt * (input.hand ? 0.1 : 1);
  const rolling = smooth(fast, 1, 4);
  body.slide = rolling * smooth(Math.abs(slipRear), PEAK * 1.1, 0.42); // 뒤가 흐르는 정도
  body.plow = rolling * smooth(Math.abs(slipFront), PEAK * 1.2, 0.45); // 앞이 밀리는 정도
}

// 차가 보는 쪽의 속도(ahead, across)를 바닥 위의 속도(vx, vz)로
function aimSpeed(body) {
  const s = Math.sin(body.heading), c = Math.cos(body.heading);
  body.vx = body.ahead * s + body.across * c;
  body.vz = body.ahead * c - body.across * s;
}

// 바닥 위에서 (x, z)만큼 밀린다. 물건을 치거나 벽에 부딪혔을 때 쓴다.
export function shove(body, x, z, spin = 0) {
  body.vx += x;
  body.vz += z;
  body.spin += spin;
  const s = Math.sin(body.heading), c = Math.cos(body.heading);
  const [ahead, across] = [body.vx * s + body.vz * c, body.vx * c - body.vz * s];
  body.pitching = clamp(body.pitching + (body.ahead - ahead) * JAR.nod, -JAR.most, JAR.most);
  body.leaning = clamp(body.leaning + (across - body.across) * JAR.tip, -JAR.most, JAR.most);
  Object.assign(body, { ahead, across });
}

// 차의 모서리가 벽에 닿았다. 닿은 자리에서 튕기므로 비스듬히 부딪히면 차가 돌아가고, 스치면 벽을 타고 흐른다.
// touches: [{ x, z 벽이 미는 방향, depth 묻힌 깊이, at 차 가운데에서 잰 닿은 자리 [x, z] }]. 가장 세게 부딪힌 속도를 돌려준다.
export function knock(body, feel, axles, touches) {
  const middle = middleOf(feel, axles);
  const [gx, gz] = [Math.sin(body.heading) * middle, Math.cos(body.heading) * middle];
  const heavy = (axles.front - middle) * (middle - axles.rear) * feel.turn; // 돌리기 어려운 정도
  let [mx, mz] = [0, 0];
  const most = 0.03 + Math.hypot(body.vx, body.vz) / 90; // 벽이 갑자기 좁아지는 자리에서도 한 번에 튀어나오지 않게 나눠 밀어낸다
  for (const { x, z, depth } of touches) {
    const deep = Math.max(0, Math.min(depth, most) - mx * x - mz * z); // 앞에서 밀어낸 만큼은 뺀다
    mx += x * deep;
    mz += z * deep;
  }
  body.x += mx;
  body.z += mz;
  let hardest = 0;
  for (let round = 0; round < 3; round += 1) {
    for (const { x, z, at } of touches) {
      const [rx, rz] = [at[0] - gx, at[1] - gz];
      // 닿은 자리의 속도. 차가 도는 만큼 모서리는 더 빨리 움직인다
      const sx = body.vx + body.spin * at[1], sz = body.vz - body.spin * at[0];
      const into = sx * x + sz * z;
      if (into >= 0) continue;
      hardest = Math.max(hardest, -into);
      const arm = x * rz - z * rx;
      const push = (-(1 + (into < -1.5 && !round ? WALL.bounce : 0)) * into) / (1 + (WALL.twist * arm * arm) / heavy);
      const [tx, tz] = [z, -x];
      const rub = clamp(-(sx * tx + sz * tz), -WALL.rub * push, WALL.rub * push);
      const spin = ((push * arm + rub * (tx * rz - tz * rx)) * WALL.twist) / heavy;
      // 미는 힘은 무게 중심에 걸린다. 적어 두는 속도는 차 가운데의 것이라 돌아간 만큼 고친다
      shove(body, push * x + rub * tx - spin * gz, push * z + rub * tz + spin * gx, spin);
    }
  }
  return hardest;
}
