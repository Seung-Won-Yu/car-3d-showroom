// 기록 보관: 내 최고 기록과 링크로 받은 친구 기록을 이 브라우저에 두고, 연습 차와 함께 순위를 매긴다.
import { pack, tidy, unpack } from "./lap.js";
import { pacers } from "./pacers.js";
import { routeOf } from "./route.js";

const STORE = "showroom:laps"; // { me: { id, name }, best: { 차: 줄인 기록 }, friends: { 차: [[차 색, 줄인 기록], …] } }
const MOST = 30; // 차마다 남겨 두는 친구 기록 수

const each = (table, fit) => Object.fromEntries(Object.entries(table ?? {}).map(([car, value]) => [car, fit(value)]).filter(([, value]) => value));
const word = (value) => typeof value === "string" && value;

// 저장해 둔 것. 없거나 읽을 수 없으면 null, 모양이 틀린 칸은 버린다.
function stored() {
  try {
    const { me, best, friends } = JSON.parse(localStorage.getItem(STORE));
    if (!Number.isInteger(me.id)) return null;
    return { me: { id: me.id, name: tidy(me.name ?? "") }, best: each(best, word), friends: each(friends, (list) => Array.isArray(list) && list.filter((one) => word(one?.[0]) && word(one[1]))) };
  } catch {
    return null;
  }
}

export class Records {
  constructor() {
    this.kept = stored() ?? { me: { id: 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 0xfffffe), name: "" }, best: {}, friends: {} };
    this.laps = new Map(); // 한 번 편 기록
    window.addEventListener("storage", () => this.refresh());
  }

  // 다른 탭에서 남긴 기록을 덮어쓰지 않게, 고치기 전에 다시 읽는다. 저장이 막힌 브라우저에서는 들고 있던 것을 쓴다.
  refresh() {
    if (!this.full) this.kept = stored() ?? this.kept;
  }

  save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.kept));
      this.full = false;
    } catch {
      this.full = true; // 이번에 달리는 동안만 남는다. 저장된 옛것을 다시 읽어 덮어쓰지 않는다
    }
  }

  // 길이 바뀌었거나 망가진 기록은 없는 것으로 본다.
  read(spec, code) {
    const key = `${spec.id}/${code}`;
    if (!this.laps.has(key)) {
      let lap = null;
      try {
        lap = unpack(code, routeOf(spec.road), spec.drive.top);
      } catch {
        // null로 둔다
      }
      this.laps.set(key, lap);
    }
    return this.laps.get(key);
  }

  get name() {
    return this.kept.me.name;
  }

  set name(name) {
    this.refresh();
    this.kept.me.name = tidy(name);
    this.save();
  }

  // ---- 내 기록

  best(spec) {
    const code = this.kept.best[spec.id];
    return code ? this.read(spec, code) : null;
  }

  // 방금 달린 기록. 더 빨랐으면 최고 기록으로 남긴다. 링크로 보낼 때와 똑같이 줄였다가 편 것을 돌려준다.
  // 너무 오래 걸렸거나 길을 따라 돌지 않아서 링크로 보낼 수 없는 기록은 null
  add(spec, lap) {
    this.refresh();
    let code;
    try {
      code = this.pack(spec, lap);
    } catch {
      return null;
    }
    const mine = this.read(spec, code);
    const before = this.best(spec);
    if (mine && (!before || mine.time < before.time)) {
      this.kept.best[spec.id] = code;
      this.save();
    }
    return mine;
  }

  pack(spec, lap) {
    return pack({ ...lap, id: this.kept.me.id, name: this.name }, routeOf(spec.road));
  }

  // ---- 친구 기록

  // 링크로 받은 기록을 순위에 넣는다. 같은 사람이 다시 보내면 빠른 것만 남기고, 남긴 기록을 돌려준다. 읽을 수 없으면 오류를 낸다.
  meet(spec, paint, code) {
    const lap = unpack(code, routeOf(spec.road), spec.drive.top);
    this.refresh();
    if (lap.id === this.kept.me.id) return { ...lap, mine: true };
    const timeOf = ([, old]) => this.read(spec, old).time;
    const all = (this.kept.friends[spec.id] ?? []).filter(([, old]) => this.read(spec, old));
    const known = all.find(([, old]) => this.read(spec, old).id === lap.id);
    if (known && timeOf(known) <= lap.time) return this.read(spec, known[1]);
    // 자리가 차면 느린 것부터 뺀다. 방금 받은 것은 느려도 남긴다
    const others = all.filter((one) => one !== known).sort((a, b) => timeOf(a) - timeOf(b)).slice(0, MOST - 1);
    this.kept.friends[spec.id] = [...others, [spec.paints.some(({ id }) => id === paint) ? paint : spec.paints[0].id, code]];
    this.save();
    return lap;
  }

  forget(spec, key) {
    this.refresh();
    this.kept.friends[spec.id] = (this.kept.friends[spec.id] ?? []).filter(([, code]) => `friend-${this.read(spec, code)?.id}` !== key);
    this.save();
  }

  // ---- 순위. 빠른 순서로 { key, kind, name, lap, paint }

  table(spec) {
    const best = this.best(spec);
    const friends = (this.kept.friends[spec.id] ?? []).map(([paint, code]) => ({ paint, lap: this.read(spec, code) })).filter(({ lap }) => lap);
    return [
      ...(best ? [{ key: "me", kind: "me", name: "나", lap: best }] : []),
      ...friends.map(({ paint, lap }) => ({ key: `friend-${lap.id}`, kind: "friend", name: lap.name || "이름 없는 친구", lap, paint })),
      ...(pacers[spec.id] ?? []).map(([name, code], i) => ({ key: `pacer-${i}`, kind: "pacer", name, lap: this.read(spec, code) })).filter(({ lap }) => lap),
    ].sort((a, b) => a.lap.time - b.lap.time);
  }

  // 다음 상대: 나보다 바로 위에 있는 기록. 내가 가장 빠르면 내 기록, 아직 달리지 않았으면 가장 느린 기록이다.
  next(spec) {
    const rows = this.table(spec);
    const mine = rows.findIndex(({ kind }) => kind === "me");
    return rows.at(mine < 0 ? -1 : Math.max(0, mine - 1)) ?? null;
  }
}
