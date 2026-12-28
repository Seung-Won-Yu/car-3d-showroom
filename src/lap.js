// 한 바퀴 기록. 달리며 지나간 자리를 적고, 링크에 담을 만큼 짧은 글자로 줄였다가 다시 편다.
// 기록은 { id, name, time, hits, missed, splits, path }. path는 [x, z, 방향, x, z, 방향, …]
import { clamp, wrap } from "./motion.js";

export const TICKS = 120; // 1초에 물리를 계산하는 횟수. 시간은 모두 이 간격의 배수다
const GAP = 48; // 자리를 적는 간격(틱)
const EVERY = GAP / TICKS;
const GRAIN = [0.05, 0.05, 0.012]; // 자리와 방향을 이만큼 단위로 줄여 적는다(m, m, 라디안)
export const CONE = 1; // 고깔 하나에 더하는 시간(초)
export const MISSED = 3; // 지나친 게이트 하나에 더하는 시간. 질러가는 것보다 늘 손해다
const VERSION = 1;
const LONGEST = 1023; // 링크에 담는 자리의 수. 7분쯤이다
const NAME = 10; // 이름의 가장 긴 글자 수

// ---- 자리 적기

export class Trail {
  constructor() {
    this.path = [];
    this.next = 0;
  }

  // 물리를 계산할 때마다 부른다.
  note({ x, z, heading }) {
    if (this.next % GAP === 0) this.path.push(x, z, heading);
    this.next += 1;
  }
}

// 더한 시간을 뺀, 실제로 달린 시간(초)
export const ranOf = ({ time, hits, missed }) => time - hits * CONE - missed * MISSED;

// 끝까지 달리는 데 걸리는 시간(초)
export const lasts = (path) => (path.length / 3 - 1) * EVERY;

// 시간에 맞는 자리와 그때의 빠르기. 적어 둔 점 사이는 부드러운 곡선으로 잇는다. 달리기 전이나 다 달린 뒤면 null
export function along(path, time) {
  const last = path.length / 3 - 1;
  if (!(time >= 0) || time > last * EVERY) return null;
  const i = Math.min(Math.floor(time / EVERY), last - 1);
  const t = time / EVERY - i;
  const [value, rate] = [[], []];
  for (let k = 0; k < 3; k += 1) {
    const b = path[i * 3 + k];
    const c = path[(i + 1) * 3 + k];
    const a = i > 0 ? path[(i - 1) * 3 + k] : 2 * b - c;
    const d = i + 2 <= last ? path[(i + 2) * 3 + k] : 2 * c - b;
    const [m, n] = [(c - a) / 2, (d - b) / 2];
    const [p, q] = [2 * (b - c) + m + n, 3 * (c - b) - 2 * m - n];
    value.push(((p * t + q) * t + m) * t + b);
    rate.push(((3 * p * t + 2 * q) * t + m) / EVERY);
  }
  return { x: value[0], z: value[1], heading: value[2], vx: rate[0], vz: rate[1], spin: rate[2] };
}

// ---- 줄이기: 앞의 두 점으로 다음 점을 짐작하고, 빗나간 만큼만 적는다. 작은 수일수록 적은 비트를 쓴다.

class Bits {
  constructor(bytes = []) {
    this.bytes = bytes;
    this.at = 0;
  }

  put(value, count) {
    for (let i = count - 1; i >= 0; i -= 1) {
      if (this.at % 8 === 0) this.bytes.push(0);
      this.bytes[this.at >> 3] |= ((value >>> i) & 1) << (7 - (this.at & 7));
      this.at += 1;
    }
  }

  get(count) {
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      if (this.at >= this.bytes.length * 8) throw new Error("기록이 중간에 잘렸다");
      value = value * 2 + ((this.bytes[this.at >> 3] >> (7 - (this.at & 7))) & 1);
      this.at += 1;
    }
    return value;
  }

  // k비트에 들어가면 k+1비트로 끝나고, 넘칠 때마다 두 비트씩 더 쓴다.
  putSmall(value, k) {
    let size = k;
    let from = 0;
    while (value - from >= 2 ** size) {
      this.put(1, 1);
      from += 2 ** size;
      size += 1;
    }
    this.put(0, 1);
    this.put(value - from, size);
  }

  getSmall(k) {
    let size = k;
    let from = 0;
    while (this.get(1)) {
      from += 2 ** size;
      size += 1;
      if (size > 24) throw new Error("기록을 읽을 수 없다");
    }
    return from + this.get(size);
  }
}

const fold = (value) => (value < 0 ? -2 * value - 1 : 2 * value); // 0, -1, 1, -2, 2 → 0, 1, 2, 3, 4
const unfold = (value) => (value % 2 ? -(value + 1) / 2 : value / 2);
const cost = (values, k) => values.reduce((sum, value) => sum + 1 + k + 2 * Math.max(0, Math.floor(Math.log2(value / 2 ** k + 1))), 0);

// 옮기다 글자가 빠지거나 바뀌었는지 알아보는 값
function check(bytes) {
  let sum = 0xffff;
  for (const byte of bytes) {
    sum ^= byte << 8;
    for (let i = 0; i < 8; i += 1) sum = sum & 0x8000 ? ((sum << 1) ^ 0x1021) & 0xffff : (sum << 1) & 0xffff;
  }
  return sum;
}

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const toBytes = (text) => Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

// 이름은 남이 보낸 글자일 수 있다. 보이지 않는 글자를 빼고 길이를 자른다.
export const tidy = (name) => [...String(name).normalize("NFC").replace(/[\p{C}\p{Z}]+/gu, " ").trim()].slice(0, NAME).join("").trim();

export function pack({ id, name, time, hits, missed, splits, path }, route) {
  const bits = new Bits();
  const letters = new TextEncoder().encode(tidy(name));
  const ticks = (seconds) => Math.round(seconds * TICKS);
  bits.put(VERSION, 4);
  bits.put(Math.round(route.length) % 4096, 12); // 길이 바뀌면 옛 기록은 쓰지 않는다
  bits.put(id, 24);
  bits.put(letters.length, 6);
  for (const letter of letters) bits.put(letter, 8);
  bits.put(ticks(time), 16);
  bits.put(Math.min(hits, 63), 6);
  bits.put(Math.min(missed, 15), 4);
  splits.forEach((split, i) => bits.putSmall(ticks(split) - ticks(splits[i - 1] ?? 0), 9));

  const count = path.length / 3;
  if (count > LONGEST) throw new Error("너무 긴 기록이다");
  bits.put(count, 10);
  for (let k = 0; k < 3; k += 1) {
    const spots = Array.from({ length: count }, (_, i) => Math.round(path[i * 3 + k] / GRAIN[k]));
    const misses = spots.map((spot, i) => fold(spot - 2 * (spots[i - 1] ?? 0) + (spots[i - 2] ?? 0)));
    const sizes = Array.from({ length: 8 }, (_, size) => cost(misses, size));
    const best = sizes.indexOf(Math.min(...sizes));
    bits.put(best, 3);
    for (const miss of misses) bits.putSmall(miss, best);
  }
  const sum = check(bits.bytes);
  return toText([...bits.bytes, sum >> 8, sum & 255]);
}

// 읽을 수 없거나 그 길을 달린 기록이 아니면 오류를 낸다. top은 그 차가 낼 수 있는 속도(m/s)
export function unpack(text, route, top) {
  if (!/^[\w-]{40,6000}$/.test(text)) throw new Error("기록이 아니다");
  const bytes = toBytes(text);
  const sum = bytes.splice(-2);
  if (check(bytes) !== sum[0] * 256 + sum[1]) throw new Error("기록이 중간에 바뀌었다");
  const bits = new Bits(bytes);
  if (bits.get(4) !== VERSION || bits.get(12) !== Math.round(route.length) % 4096) throw new Error("다른 길을 달린 기록이다");
  const id = bits.get(24);
  const name = tidy(new TextDecoder().decode(Uint8Array.from({ length: bits.get(6) }, () => bits.get(8))));
  const time = bits.get(16) / TICKS;
  const hits = bits.get(6);
  const missed = bits.get(4);
  let past = 0;
  const splits = route.gates.map(() => (past += bits.getSmall(9)) / TICKS);

  const count = bits.get(10);
  const path = new Array(count * 3);
  for (let k = 0; k < 3; k += 1) {
    const size = bits.get(3);
    let [before, last] = [0, 0];
    for (let i = 0; i < count; i += 1) {
      const spot = unfold(bits.getSmall(size)) + 2 * last - before;
      path[i * 3 + k] = spot * GRAIN[k];
      [before, last] = [last, spot];
    }
  }
  const lap = { id, name, time, hits, missed, splits, path };
  prove(lap, route, top);
  return lap;
}

// 출발선에(길 가운데나 자기 차로에) 서 있다가 길을 따라 한 바퀴를 돌았고, 그 차로 낼 수 있는 속도였는지 본다.
function prove(lap, route, top) {
  const { time, splits, path } = lap;
  const ran = ranOf(lap);
  if (Math.abs(splits.at(-1) - time) > 0.02 || path.length < 60 || Math.abs(lasts(path) - ran - 1) > 2) throw new Error("시간이 맞지 않는다");
  let gone = 0;
  let from = 0;
  for (let i = 0; i < path.length; i += 3) {
    const [x, z] = [path[i], path[i + 1]];
    if (i && Math.hypot(x - path[i - 3], z - path[i - 2]) > top * 1.15 * EVERY + 0.2) throw new Error("이 차보다 빠르다");
    const on = route.find(x, z);
    if (on.away > 80 || (i === 0 && on.away > Math.abs(route.lane) + 1)) throw new Error("길에서 너무 멀다");
    const step = on.along - from - route.length * Math.round((on.along - from) / route.length);
    gone += clamp(step, -60, 60);
    from = on.along;
  }
  if (gone < route.length * 0.97 || Math.abs(wrap(path[2])) > 0.2) throw new Error("한 바퀴를 돌지 않았다");
}
