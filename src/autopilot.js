// 스스로 길을 따라가는 운전. 연습 차의 기록을 만들 때와, 한 바퀴를 마친 차를 세울 때 쓴다.
import { clamp, wrap } from "./motion.js";

// 조금 앞의 길을 보고 핸들을 꺾는다.
export function steerAlong({ line }, { x, z, heading, ahead }, index) {
  const gap = line[1].along - line[0].along;
  const to = line[(index + Math.round((3 + Math.abs(ahead) * 0.42) / gap)) % line.length];
  return clamp(wrap(Math.atan2(to.x - x, to.z - z) - heading) * 3.2, -1, 1);
}

// 앞의 굽이를 보고 속도를 정한다. push: 타이어가 버티는 힘을 얼마나 쓰는지(1이면 끝까지), pace: 낼 수 있는 속도를 얼마나 내는지
export function driveAlong(route, body, index, feel, { push, pace }) {
  const { line } = route;
  const gap = line[1].along - line[0].along;
  const v = Math.abs(body.ahead);
  let bend = 0.001;
  for (let k = 0; k < (v * v / (feel.stop * 1.3) + 4) / gap; k += 1) bend = Math.max(bend, Math.abs(line[(index + k) % line.length].bend));
  const goal = Math.min(feel.top, Math.sqrt((feel.grip * push) / bend)) * pace;
  return { steer: steerAlong(route, body, index), gas: Number(v < goal), brake: Number(v > goal + 1), hand: 0 };
}
