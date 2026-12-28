// 스스로 길을 따라가는 운전. 연습 차의 기록을 만들 때와, 한 바퀴를 마친 차를 세울 때 쓴다.
import { clamp, wrap } from "./motion.js";

// 조금 앞의 길을 보고 핸들을 꺾는다.
export function steerAlong({ line }, { x, z, heading, ahead }, index) {
  const gap = line[1].along - line[0].along;
  const to = line[(index + Math.round((3 + Math.abs(ahead) * 0.42) / gap)) % line.length];
  return clamp(wrap(Math.atan2(to.x - x, to.z - z) - heading) * 3.2, -1, 1);
}

// 앞의 굽이마다 돌 수 있는 속도와 거기까지 줄일 수 있는 거리를 보고, 지금 낼 수 있는 가장 빠른 속도를 구한다.
// push: 타이어가 버티는 힘을 얼마나 쓰는지(1이면 끝까지)
export function limitAhead({ line }, ahead, index, feel, push) {
  const gap = line[1].along - line[0].along;
  const v = Math.abs(ahead);
  const slow = Math.min(feel.stop, feel.grip) * 0.75; // 돌면서 멈출 몫을 남긴 감속
  let most = feel.top;
  for (let k = 0; k < (v * v) / (2 * slow * gap) + 6; k += 1) {
    const bend = Math.max(0.001, Math.abs(line[(index + k) % line.length].bend));
    most = Math.min(most, Math.sqrt((feel.grip * push) / bend + 2 * slow * Math.max(0, k * gap - v * 0.2)));
  }
  return most;
}

// pace: 낼 수 있는 속도를 얼마나 내는지
export function driveAlong(route, body, index, feel, { push, pace }) {
  const goal = limitAhead(route, body.ahead, index, feel, push) * pace;
  const v = Math.abs(body.ahead);
  return { steer: steerAlong(route, body, index), gas: Number(v < goal), brake: Number(v > goal + 1), hand: 0 };
}
