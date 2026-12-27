// 길의 모양: 가운데 선과 높이. 화면과 상관없는 계산만 두어서 지형을 만드는 도구(tools/places)도 같이 쓴다.
// 점마다 { x, z, y 높이, heading 나아가는 방향, along 출발선에서 온 거리, bend 굽은 정도(왼쪽이 +), slope 오르막 }
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);

class Route {
  // half: 길 너비의 절반(m), count: 게이트 수, lost: 이만큼 멀어지면 길로 데려온다
  constructor(line, length, { half = 3.6, count = 8 } = {}) {
    Object.assign(this, { line, length, half });
    this.gates = Array.from({ length: count }, (_, i) => this.at((length * i) / count));
  }

  at(along) {
    const { line, length } = this;
    return line[Math.round((along / length) * line.length) % line.length];
  }

  // 가장 가까운 길 위의 자리. across는 가운데에서 왼쪽으로 떨어진 거리. from을 주면 그 둘레만 찾아서 빠르다.
  find(x, z, from) {
    const { line } = this;
    const count = line.length;
    let best = 0;
    let near = Infinity;
    const [start, end] = from === undefined ? [0, count] : [from - 14, from + 15];
    for (let k = start; k < end; k += 1) {
      const i = (k + count) % count;
      const away = (line[i].x - x) ** 2 + (line[i].z - z) ** 2;
      if (away < near) [best, near] = [i, away];
    }
    const point = line[best];
    const sin = Math.sin(point.heading), cos = Math.cos(point.heading);
    const dx = x - point.x, dz = z - point.z;
    const ahead = dx * sin + dz * cos;
    const next = line[(best + (ahead < 0 ? count - 1 : 1)) % count];
    const t = Math.min(1, Math.abs(ahead) / Math.hypot(next.x - point.x, next.z - point.z));
    const blend = (key) => point[key] + (next[key] - point[key]) * t;
    return {
      index: best,
      along: point.along + ahead,
      across: dx * cos - dz * sin,
      away: Math.sqrt(near),
      x: point.x + ahead * sin,
      z: point.z + ahead * cos,
      y: blend("y"),
      slope: blend("slope"),
      bend: blend("bend"),
      heading: point.heading + wrap(next.heading - point.heading) * t,
    };
  }
}

// ---- 평평한 시승장: [길이(m), 그동안 도는 각도]. 왼쪽으로 돌면 +. 한 바퀴를 돌면 정확히 출발선으로 돌아온다.
const YARD = [[22, 0], [28.798, 110], [17.122, 0], [12.217, 70], [4, 0], [13.963, -50], [8, 0], [25.133, 120], [12, 0], [17.802, -60], [6, 0], [41.539, 170], [41.641, 0]];

// 1m보다 촘촘한 간격으로 걸어가며 가운데 선을 만든다.
function walk(path) {
  const line = [];
  let x = 0, z = 0, heading = 0, along = 0;
  for (const [length, degrees] of path) {
    const count = Math.max(1, Math.round(length / 0.7));
    const step = length / count;
    const bend = (degrees * Math.PI) / 180 / count;
    for (let i = 0; i < count; i += 1) {
      line.push({ x, z, y: 0, heading, along, bend: bend / step, slope: 0 });
      x += Math.sin(heading + bend / 2) * step;
      z += Math.cos(heading + bend / 2) * step;
      heading += bend;
      along += step;
    }
  }
  return new Route(line, along);
}

// ---- 산길: 지나가는 자리 [x, 높이, z]. 앞의 세 점이 한 줄이라 출발선에서는 평평하고 곧다.
const PASS = [
  [0, 0, -28], [0, 0, 0], [0, 0, 28], [-2, 0.8, 54], [-9, 3, 78], [-9, 5.4, 102], [6, 7.6, 122], [30, 9.6, 133],
  [57, 11.8, 131], [82, 14, 134], [103, 16, 122], [100, 18, 101], [79, 20, 94], [56, 22, 98], [36, 24, 88], [36, 26.2, 66],
  [57, 28.4, 57], [82, 30.8, 60], [107, 33, 54], [126, 34.6, 37], [133, 35, 12], [128, 33.8, -13], [135, 31.2, -38], [130, 27.8, -64],
  [109, 24.2, -76], [88, 20.6, -88], [82, 17, -112], [66, 13.4, -131], [42, 9.8, -132], [27, 6.7, -114], [21, 4, -91], [6, 1.8, -72], [0, 0.4, -52],
];

// ---- 황무지: 길게 뻗은 길과 크게 도는 굽이, 앞이 안 보이는 언덕마루
const DUST = [
  [0, 0, -34], [0, 0, 0], [0, 0, 34], [0, 0.7, 68], [3, 2.6, 100], [14, 5, 130], [34, 6.6, 154], [62, 6.4, 168],
  [94, 4.4, 170], [124, 3, 160], [148, 3.6, 138], [160, 5.8, 110], [160, 8, 80], [150, 8.6, 52], [138, 7.4, 26], [136, 5.6, -2],
  [146, 4.6, -30], [152, 4.6, -60], [142, 5, -90], [118, 4.6, -110], [88, 3.2, -114], [62, 2, -104], [38, 1.4, -100], [16, 0.9, -108],
  [-6, 0.5, -124], [-30, 0.4, -126], [-46, 0.3, -108], [-42, 0.2, -84], [-20, 0.1, -70], [-4, 0, -58],
];

// ---- 도심: 네거리에서 꺾이는 넓은 길. 비에 젖은 바닥에 불빛이 비치도록 평평하게 둔다
const CITY = [
  [0, -36], [0, 0], [0, 36], [0, 72], [0, 104], [2, 126], [20, 140], [44, 142], [66, 144], [80, 160], [84, 184],
  [98, 202], [124, 206], [150, 204], [170, 190], [176, 166], [176, 136], [176, 104], [170, 74], [154, 50], [142, 26], [142, -4], [142, -34],
  [140, -62], [122, -80], [96, -84], [70, -84], [52, -98], [34, -110], [12, -104], [2, -84], [0, -60],
].map(([x, z]) => [x, 0, z]);

// ---- 바닷가 마을: 방파제를 따라가다 골목으로 언덕을 올라 바다를 내려다보고 돌아온다
const COAST = [
  [0, 0, -24], [0, 0, 0], [0, 0, 24], [-2, 0, 46], [-8, 0.2, 68], [-10, 0.6, 90], [-2, 1.4, 110], [16, 2.6, 122], [38, 4, 122], [56, 5.6, 112],
  [62, 7.2, 92], [54, 8.8, 74], [40, 10.2, 60], [36, 11.6, 42], [48, 12.8, 26], [68, 13.6, 20], [84, 13.6, 6], [84, 12.6, -16], [70, 11.2, -30], [50, 9.6, -32],
  [36, 8, -42], [36, 6.2, -62], [50, 4.6, -76], [54, 3, -96], [38, 1.6, -110], [16, 0.7, -106], [3, 0.2, -88], [0, 0, -66], [0, 0, -44],
];

// 점들을 부드럽게 잇는다(3차 B-스플라인). 굽은 정도와 기울기가 끊기지 않아서 핸들과 차체가 튀지 않는다.
function weave(points, shape) {
  const count = points.length;
  const curve = (t) => {
    const i = Math.floor(t), u = t - i;
    const weights = [(1 - u) ** 3, 3 * u ** 3 - 6 * u ** 2 + 4, -3 * u ** 3 + 3 * u ** 2 + 3 * u + 1, u ** 3];
    return [0, 1, 2].map((k) => weights.reduce((sum, w, j) => sum + w * points[(i + j) % count][k], 0) / 6);
  };
  const FINE = 80;
  const fine = Array.from({ length: count * FINE + 1 }, (_, i) => curve(i / FINE));
  const run = [0];
  for (let i = 1; i < fine.length; i += 1) run.push(run[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][2] - fine[i - 1][2]));
  const length = run.at(-1);
  const steps = Math.round(length / 0.7);
  let k = 0;
  const line = Array.from({ length: steps }, (_, i) => {
    const along = (length * i) / steps;
    while (run[k + 1] < along) k += 1;
    const t = (along - run[k]) / (run[k + 1] - run[k]);
    const [x, y, z] = [0, 1, 2].map((j) => fine[k][j] + (fine[k + 1][j] - fine[k][j]) * t);
    return { x, y, z, along };
  });
  const gap = length / steps;
  const near = (i, by) => line[(i + by + steps) % steps];
  line.forEach((p, i) => {
    const [a, b] = [near(i, -1), near(i, 1)];
    p.heading = Math.atan2(b.x - a.x, b.z - a.z);
    p.slope = (b.y - a.y) / (gap * 2);
  });
  line.forEach((p, i) => { p.bend = wrap(near(i, 2).heading - near(i, -2).heading) / (gap * 4); });
  return new Route(line, length, shape);
}

const makers = {
  yard: () => walk(YARD),
  pass: () => weave(PASS),
  dust: () => weave(DUST, { half: 3.8 }),
  city: () => weave(CITY, { half: 5 }),
  coast: () => weave(COAST, { half: 3 }),
};
const made = {};
export const routeOf = (name = "yard") => (made[name] ??= makers[name]());
