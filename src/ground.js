// 바퀴가 밟는 바닥: 길마다 다른 요철과 길가의 흙. 화면과 상관없는 계산만 둔다.
import { smooth } from "./motion.js";

const TAU = Math.PI * 2;
// 길이가 서로 맞물리지 않는 물결을 겹친다. 왼쪽 바퀴와 오른쪽 바퀴는 다른 자리를 밟는다. rows는 [높이(m), 물결의 길이(m), 옆으로 어긋나는 정도]
const waves = (rows, along, across) => {
  let sum = 0;
  for (const [high, long, skew] of rows) sum += high * Math.sin((TAU * along) / long + across * skew);
  return sum;
};

// road: 포장한 길, soil: 길 끝에 더해지는 흙의 요철, grip: 흙이 버티는 비율, sink: 흙이 바퀴를 붙잡는 정도. 연석이나 담까지 포장한 길에는 흙이 없다
const FLOORS = {
  pass: { road: [[0.005, 9.1, 0.5], [0.0035, 3.7, 1.3], [0.0015, 1.9, 2.1]], soil: [[0.012, 2.7, 1.9], [0.007, 1.3, 3.1]], grip: 0.74, sink: 1 },
  dust: { road: [[0.009, 11.3, 0.4], [0.006, 4.3, 1.1], [0.0025, 2.1, 2.3]], soil: [[0.022, 3.9, 1.4], [0.011, 1.7, 2.9]], grip: 0.7, sink: 0.4 },
  city: { road: [[0.0025, 7.7, 0.6], [0.0012, 2.9, 1.7]] },
  coast: { road: [[0.006, 8.3, 0.7], [0.004, 3.1, 1.5], [0.0015, 1.6, 2.6]] },
};

// 그 자리의 높이(high, 매끈한 길보다 얼마나 높은지)와 흙이 바퀴를 붙잡는 정도(soil, 0~1), 타이어가 버티는 비율(grip)을 out에 적는다.
export function tread(route, along, across, out) {
  const { road, soil, grip, sink } = FLOORS[route.name];
  out.high = waves(road, along, across);
  out.soil = 0;
  out.grip = 1;
  const deep = soil ? smooth(Math.abs(across) - route.half, 0.1, 0.7) : 0;
  if (!deep) return out;
  out.high += waves(soil, along, across) * deep;
  out.soil = sink * deep;
  out.grip -= (1 - grip) * deep;
  return out;
}
