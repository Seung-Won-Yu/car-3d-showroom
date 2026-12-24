// 움직임 계산에 같이 쓰는 함수. state는 { now, vel }이고 key마다 값 하나를 움직인다.
const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const wrap = (a) => a - TAU * Math.round(a / TAU);
export const smooth = (v, lo, hi) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
// 프레임 간격이 달라도 같은 빠르기로 목표에 다가가는 비율
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export const moving = (state, key, goal) => Math.abs(state.now[key] - goal) > 2e-4 || Math.abs(state.vel[key]) > 1e-3;

// 거의 다 왔으면 목표에 정확히 맞춰 놓는다. 작은 오차가 남아 쌓이지 않는다.
function rest(state, key, goal) {
  if (moving(state, key, goal)) return;
  state.now[key] = goal;
  state.vel[key] = 0;
}

// 임계 감쇠 스프링의 정확한 해. 넘치지 않고 멈춘다.
export function spring(state, key, goal, omega, dt) {
  const offset = state.now[key] - goal;
  const decay = Math.exp(-omega * dt);
  const push = (state.vel[key] + omega * offset) * dt;
  state.vel[key] = (state.vel[key] - omega * push) * decay;
  state.now[key] = goal + (offset + push) * decay;
  rest(state, key, goal);
}

// 몇 번 출렁이다 멈추는 스프링. 차체가 서스펜션 위에서 흔들리는 데 쓴다.
export function sway(state, key, goal, omega, damping, dt) {
  const steps = Math.ceil(dt * 120);
  const h = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    state.vel[key] += (omega * omega * (goal - state.now[key]) - 2 * damping * omega * state.vel[key]) * h;
    state.now[key] += state.vel[key] * h;
  }
  rest(state, key, goal);
}
