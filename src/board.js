// 순위 화면: 누구와 달릴지 고르고, 내 기록을 링크로 보낸다. 한 바퀴를 마쳤을 때와 전시 화면에서 같이 쓴다.
import { tidy } from "./lap.js";

const $ = (selector) => document.querySelector(selector);
const make = (tag, values) => Object.assign(document.createElement(tag), values);
const HINT = "고른 상대가 유령차로 같이 달려요.";

// 0.01초까지 적는다. 순위에서는 이만큼 차이로도 갈린다.
export const exact = (time) => time.toFixed(2);

export class Board {
  // paintOf: 지금 차 색, onPick: 상대를 바꿨을 때
  constructor(records, calm, { paintOf, onPick }) {
    Object.assign(this, { records, calm, paintOf, onPick });
    this.rows = $("#rows");
    this.note = $("#board-note");
    this.form = $("#sender");
    this.input = $("#sender-name");
    this.rows.addEventListener("change", (event) => {
      this.pick(event.target.value);
      this.onPick(event.target.value);
    });
    $("#forget").addEventListener("click", () => {
      this.records.forget(this.spec, this.picked);
      const next = this.records.next(this.spec);
      this.draw(next?.key);
      this.onPick(next?.key);
      this.rows.querySelector("input:checked")?.focus();
    });
    $("#send").addEventListener("click", () => this.ask(true));
    $("#sender-cancel").addEventListener("click", () => this.ask(false));
    this.input.addEventListener("keydown", (event) => {
      event.stopPropagation(); // 글자를 치는 동안 화면의 단축키가 먹지 않게 한다
      if (event.key === "Escape") this.ask(false);
    });
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.send();
    });
  }

  // before: 이번에 달리기 전의 순위. 있으면 그 순서로 먼저 보여 주고 새 자리로 옮긴다.
  open(spec, picked, before) {
    this.spec = spec;
    $("#board-title").textContent = `${spec.short} 순위`;
    this.ask(false, false);
    this.rows.replaceChildren(this.rows.firstElementChild);
    clearTimeout(this.later);
    if (before && !this.calm.matches) {
      this.draw(picked, before);
      this.later = setTimeout(() => this.draw(this.picked), 650); // 그사이 상대를 바꿨을 수 있다
    } else {
      this.draw(picked);
    }
  }

  draw(picked, table = this.records.table(this.spec)) {
    const old = new Map([...this.rows.querySelectorAll("label")].map((row) => [row.dataset.key, row]));
    const tops = new Map([...old].map(([key, row]) => [key, row.offsetTop]));
    const rows = table.map(({ key, kind, name, lap }, i) => {
      const row = old.get(key) ?? this.row(key, kind);
      const [rank, who, time] = row.querySelectorAll("span");
      rank.textContent = i + 1;
      who.textContent = name;
      time.textContent = exact(lap.time);
      return row;
    });
    this.rows.replaceChildren(this.rows.firstElementChild, ...rows);
    this.pick(picked);
    $("#send").hidden = !table.some(({ kind }) => kind === "me");
    // 자리가 바뀐 줄은 있던 곳에서 미끄러져 온다.
    if (tops.size && !this.calm.matches) {
      for (const row of rows) {
        const from = tops.get(row.dataset.key);
        const by = from === undefined ? 0 : from - row.offsetTop;
        if (by) row.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 520, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" });
        else if (from === undefined) row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420 });
      }
    }
    this.reveal(table.findIndex(({ kind }) => kind === "me"));
  }

  row(key, kind) {
    const row = make("label", { className: "row" });
    Object.assign(row.dataset, { key, kind });
    row.append(make("input", { type: "radio", name: "rival", value: key }), ...["rank", "who", "time"].map((className) => make("span", { className })));
    return row;
  }

  // 내 기록과 고른 상대가 보이게 밀어 둔다.
  reveal(mine) {
    const { rows } = this;
    const list = rows.querySelectorAll("label");
    const chosen = rows.querySelector("input:checked")?.parentElement;
    const top = Math.min(...[list[Math.max(0, mine)], chosen].filter(Boolean).map((row) => row.offsetTop));
    if (Number.isFinite(top)) rows.scrollTop = Math.max(0, top - 44);
  }

  pick(key) {
    this.picked = key;
    const input = [...this.rows.querySelectorAll("input")].find(({ value }) => value === key);
    if (input) input.checked = true;
    this.say();
    $("#forget").hidden = input?.parentElement.dataset.kind !== "friend";
  }

  say(text = HINT) {
    this.note.textContent = text;
  }

  // ---- 내 기록 보내기

  ask(on, move = true) {
    this.form.hidden = !on;
    $("#board-actions").hidden = on;
    this.rows.hidden = on;
    this.note.parentElement.hidden = on;
    this.say();
    if (!on) return move && $("#send").focus();
    this.input.value = this.records.name;
    this.input.focus();
  }

  link() {
    const { spec, records } = this;
    const code = records.pack(spec, records.best(spec));
    return `${location.origin}${location.pathname}#${spec.id}/${this.paintOf()}/race/${code}`;
  }

  async send() {
    this.records.name = tidy(this.input.value);
    const { spec, records } = this;
    const text = `${spec.name} 한 바퀴 ${exact(records.best(spec).time)}초. 이겨 보세요!`;
    const url = this.link();
    // 휴대폰에서는 메신저를 바로 고르게 하고, 컴퓨터에서는 붙여 넣을 수 있게 복사한다.
    if (window.matchMedia("(pointer: coarse)").matches && navigator.share) {
      try {
        await navigator.share({ title: "3D 자동차 쇼룸", text, url });
        return this.ask(false);
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      this.ask(false);
      this.say("링크를 복사했어요. 메신저에 붙여 넣어 보내세요.");
    } catch {
      window.prompt("이 링크를 복사해서 보내세요.", url);
      this.ask(false);
    }
  }
}
