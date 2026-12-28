// 차에 걸리는 힘: 페달, 앞뒤로 쏠리는 무게, 앞바퀴와 뒷바퀴가 따로 버티는 힘, 그 안에서 핸들을 잡아 주는 손.
// 힘은 모두 차 무게로 나눈 값(m/s²)이다. 화면과 상관없는 계산만 둔다.
import { clamp, ease, mix, smooth } from "./motion.js";

const GRAVITY = 9.81;
export const LOCK = 0.58; // 앞바퀴가 꺾이는 최대 각도
const BACK = 5; // 후진할 때 낼 수 있는 속도(m/s)
const ROUGH = { pace: 9, drag: 1.3, grip: 0.62 }; // 길 밖: 이 속도까지는 갈 수 있고, 그 위로는 속도가 빠르게 준다
const PEAK = 0.13; // 타이어가 가장 세게 버티는 미끄럼 각도(라디안)
const SHAPE = 1.35; // 그 각도를 넘기면 버티는 힘이 조금씩 준다
const BITE = Math.tan(Math.PI / 2 / SHAPE);
const STICK = 1.18; // grip에 곱하는 값. 앞뒤 타이어가 나눠 버티면서 줄어드는 만큼 채운다
const BOTH = 4; // 옆으로 버티면서 앞뒤로도 쓸 수 있는 몫. 실제 타이어는 2에 가깝지만 넉넉하게 두어 돌면서도 잘 멈춘다
const HAND = 15; // 손이 도는 빠르기를 맞추는 세기(1/초)
const GUIDE = 0.5; // 핸들을 놓았을 때 길이 굽은 만큼 따라 도는 정도
// 키를 톡 치면 tap까지는 바로, 누르고 있으면 끝까지 천천히 꺾인다. 놓거나 반대로 누르면 빨리 돌아온다(1/초)
const WHEEL = { tap: 0.6, quick: 14, slow: 2.4, back: 12 };

const toward = (value, goal, most) => value + clamp(goal - value, -most, most);
// 미끄럼 각도에 따라 타이어가 버티는 비율(-1~1)과, 그만큼 버티게 하는 각도
const hold = (slip) => Math.sin(SHAPE * Math.atan((BITE * slip) / PEAK));
const slipFor = (part) => (Math.tan(Math.asin(clamp(part, -0.98, 0.98)) / SHAPE) * PEAK) / BITE;
// 한쪽으로 part만큼 쓰고 있을 때 다른 쪽으로 더 쓸 수 있는 비율
const left = (part) => (1 - Math.min(1, Math.abs(part)) ** BOTH) ** (1 / BOTH);

// 멈춰 선 차. x와 z는 차의 가운데, ahead와 across는 앞과 왼쪽으로 가는 속도, spin은 도는 빠르기, along과 aside는 앞과 왼쪽으로 받는 힘
export const still = ({ x, z, heading }) => ({ x, z, heading, ahead: 0, across: 0, spin: 0, steer: 0, rolled: 0, wheel: 0, gas: 0, brake: 0, load: 0, along: 0, aside: 0, vx: 0, vz: 0, slide: 0, plow: 0 });

// 한 걸음(dt초) 움직인다. road: { climb 가는 쪽으로 오르막, crest 위아래로 굽은 정도, bend 길이 굽은 정도(왼쪽이 +), off 길 밖 }
export function roll(body, feel, axles, input, road, engine, dt) {
  const { front, rear } = axles;
  const base = front - rear;
  const middle = rear + base * feel.nose; // 무게 중심
  const [a, b] = [front - middle, middle - rear];
  const u = body.ahead;
  const v = body.across + body.spin * middle; // 무게 중심이 옆으로 가는 속도
  const fast = Math.abs(u);
  const back = Math.sign(u);

  // 핸들도 페달도 누르는 순간 끝까지 가지 않고 차오르듯 듣는다.
  const further = input.steer * body.wheel >= 0 && Math.abs(input.steer) > Math.abs(body.wheel);
  body.wheel = toward(body.wheel, input.steer, dt * (!further ? WHEEL.back : Math.abs(body.wheel) < WHEEL.tap ? WHEEL.quick : WHEEL.slow));
  const turning = Math.abs(body.wheel);
  body.gas = toward(body.gas, input.gas, dt / (input.gas > body.gas ? feel.rise : 0.08));
  body.brake = toward(body.brake, input.brake, dt / (input.brake > body.brake ? 0.14 : 0.07));

  // 앞뒤 바퀴가 버틸 수 있는 힘. 멈출 때는 무게가 앞으로, 달려 나갈 때는 뒤로 쏠린다. 고갯마루를 넘을 때는 차가 가벼워진다.
  body.load += (body.along - body.load) * ease(9, dt);
  const loose = road.off ? 0 : feel.loose; // 흙 위에서는 뒤를 흘리지 않고 길로 돌아오게 한다
  const mu = ((feel.grip * STICK) / GRAVITY) * (road.off ? ROUGH.grip : 1);
  const weight = GRAVITY + clamp(u * u * road.crest, -4, 4);
  const shift = clamp(body.load * (0.1 + feel.soft * 0.03), -weight * 0.3, weight * 0.3);
  const onFront = mu * (weight * feel.nose - shift);
  const onRear = mu * (weight * (1 - feel.nose) + shift);

  // 누른 만큼 돌 때의 빠르기와, 그러려면 옆으로 써야 하는 힘의 비율
  const most = Math.min((fast * Math.tan(LOCK)) / base, (mu * weight) / Math.max(2, fast));
  const used = (turning * most * fast) / (mu * weight);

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

  // 핸들을 잡은 손. 플레이어는 얼마나 돌지만 정하고, 손은 타이어가 가장 잘 버티는 각도 안에서 그만큼 돌게 앞바퀴를 꺾는다.
  // 뒤가 흐르면 흐르는 쪽으로 돌려 잡는다. loose가 큰 차일수록, 손브레이크를 당겼을 때는 더 크게 흐르게 둔다.
  // 핸들을 놓으면 길이 굽은 쪽으로 조금 따라 돌고, turn이 큰 차일수록 천천히 잡아서 조금 더 돌다가 멎는다. 미끄러질 때는 바로 잡는다.
  const nearly = onFront * left(forth / onFront);
  const fore = v + body.spin * a;
  const plain = Math.min(LOCK, Math.atan((base * feel.grip) / Math.max(1, u * u)) + PEAK) * body.wheel;
  const allow = mix(0.05, input.hand ? 0.8 : PEAK + loose * 0.8, turning);
  const stray = Math.sign(slipRear) * Math.max(0, Math.abs(slipRear) - allow);
  const wish = stray && turning > 0.1 && !input.hand
    ? mix(body.wheel * most, body.aside / Math.max(3, fast), 0.8) + stray * 4
    : body.wheel * most * (input.hand ? 1.5 : 1) + stray * 3 + (1 - turning) * GUIDE * u * road.bend;
  const tight = Math.max(turning, smooth(Math.abs(stray), 0.1, 0.3));
  const need = b * (wish - body.spin) * HAND * mix(feel.turn ** -3, 1, tight) + (b / a) * sideRear;
  const caught = Math.atan2(fore, Math.max(3, fast)) + slipFor(need / Math.max(0.5, nearly));
  const goal = clamp(mix(plain, caught, u > 0 ? smooth(fast, 3, 7) : 0), -LOCK, LOCK);
  body.steer = toward(body.steer, goal, dt * feel.quick * 3);

  // 앞바퀴가 옆으로 버티는 힘
  const sin = Math.sin(body.steer), cos = Math.cos(body.steer);
  const slipFront = Math.atan((fore * cos - u * sin) / Math.max(3, Math.abs(u * cos + fore * sin)));
  const sideFront = -hold(slipFront) * nearly;

  // 공기와 바닥, 길 밖의 흙, 비탈. 페달을 놓고 서면 비탈에서도 그 자리에 머문다.
  const drag = 0.2 + 0.0014 * u * u + (road.off ? Math.max(0, fast - ROUGH.pace) * ROUGH.drag : 0);
  body.along = forth * cos - sideFront * sin + hind - back * Math.min(drag, fast / dt);
  body.aside = forth * sin + sideFront * cos + sideRear;
  const fall = input.gas || fast > 0.4 ? GRAVITY * road.climb : 0;

  // 무게가 있는 것은 바로 돌지 않고, 돌기 시작하면 바로 멈추지도 않는다.
  const rest = Math.hypot(u, v) < 0.5 ? 1 - ease(20, dt) : 1;
  body.ahead = u + (body.along - fall + body.spin * v) * dt;
  if (!input.gas && !input.brake && Math.abs(body.ahead) < 0.08) body.ahead = 0;
  const across = (v + (body.aside - body.spin * u) * dt) * rest;
  body.spin = (body.spin + ((a * (sideFront * cos + forth * sin) - b * sideRear) / (a * b * feel.turn)) * dt) * rest;
  body.across = across - body.spin * middle;

  body.heading += body.spin * dt;
  const s = Math.sin(body.heading), c = Math.cos(body.heading);
  body.vx = body.ahead * s + body.across * c;
  body.vz = body.ahead * c - body.across * s;
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.rolled += body.ahead * dt * (input.hand ? 0.1 : 1);
  const rolling = smooth(fast, 1, 4);
  body.slide = rolling * smooth(Math.abs(slipRear), PEAK * 1.1, 0.42); // 뒤가 흐르는 정도
  body.plow = rolling * smooth(Math.abs(slipFront), PEAK * 1.2, 0.45); // 앞이 밀리는 정도
}
