import "./styles.css";
import { cars } from "./cars.js";
import { Stage } from "./stage.js";

const $ = (selector) => document.querySelector(selector);
const app = $("#app");
const canvas = $("#stage");
const nameEl = $("#car-name");
const lineEl = $("#car-line");
const creditEl = $("#credit");
const spinButton = $("#spin");
const doorButton = $("#door");
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const VIEWS = [
  { id: "exterior", label: "외관" },
  { id: "interior", label: "실내" },
  { id: "wheel", label: "휠" },
];

let stage;
let spec = cars[0];
let view = "exterior";
let turn = 0;

// ---- 고르는 버튼은 모두 라디오라서 키보드로도 같은 방식으로 움직인다

function buildChoices(host, group, items, onPick) {
  host.querySelectorAll("label").forEach((label) => label.remove());
  items.forEach((item) => {
    const label = document.createElement("label");
    label.className = item.color ? "swatch" : "tab";
    const input = Object.assign(document.createElement("input"), { type: "radio", name: group, value: item.id });
    input.addEventListener("change", () => onPick(item.id));
    label.append(input);
    if (item.color) {
      label.style.setProperty("--swatch", item.color);
      label.title = item.label;
      input.setAttribute("aria-label", item.label);
    } else {
      const text = document.createElement("span");
      text.textContent = item.label;
      label.append(text);
    }
    host.append(label);
  });
}

function check(group, id) {
  const input = app.querySelector(`input[name="${group}"][value="${id}"]`);
  if (input) input.checked = true;
  return input;
}

// 차 이름이 한 줄에 다 안 들어가면 옆으로 밀어서 본다. 고른 차의 앞 이름을 다른 글자와 같은 왼쪽 선에 맞춘다.
function alignCar(label, smooth) {
  const row = $("#cars");
  const lead = label.previousElementSibling?.matches("label") ? label.previousElementSibling : label;
  const left = lead.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft);
  row.scrollTo({ left, behavior: smooth && !calm.matches ? "smooth" : "instant" });
}

function say(text) {
  if (lineEl.textContent !== text) lineEl.textContent = text;
}

// ---- 화면 상태

function setSpin(on) {
  stage.rig.spinOn = on;
  stage.rig.quietUntil = 0;
  spinButton.setAttribute("aria-pressed", String(on));
  stage.wake();
}

function setDoors(open) {
  stage.setDoors(open);
  doorButton.setAttribute("aria-pressed", String(open));
  doorButton.textContent = open ? "문 닫기" : "문 열기";
}

function describe() {
  nameEl.textContent = spec.name;
  // 직접 만든 차는 출처 링크가 없고, 참고한 차가 있으면 비공식임을 밝힌다.
  if (spec.credit) {
    creditEl.href = spec.credit.url;
    creditEl.title = `${spec.credit.title}. 색, 유리, 크기를 고쳐서 써요.`;
  } else {
    creditEl.removeAttribute("href");
    creditEl.removeAttribute("title");
  }
  if (spec.credit) creditEl.textContent = `모델 ${spec.credit.author}, CC BY 4.0`;
  else creditEl.textContent = spec.basis ? `${spec.basis} 참고, 제조사와 관련 없는 모델` : "직접 만든 모델";
  doorButton.hidden = !spec.doorAngle;
}

function measure() {
  const top = $(".top").getBoundingClientRect().bottom;
  const panel = $(".panel").getBoundingClientRect();
  stage.resize({ width: app.clientWidth, height: app.clientHeight, top, bottom: app.clientHeight - panel.top });
}

function applyView(options) {
  app.dataset.view = view;
  stage.setCabin(view === "interior");
  stage.rig.setView(spec.views[view], options);
  stage.wake();
}

async function fade(out) {
  app.dataset.ready = String(!out);
  if (out) await wait(calm.matches ? 0 : 200);
}

// 실내로 드나들 때만 화면을 잠깐 어둡게 넘기고, 나머지 시점은 카메라가 그대로 이어서 움직인다.
async function pickView(next) {
  if (next === view) return;
  const cut = next === "interior" || view === "interior";
  view = next;
  check("view", next);
  if (!stage.car || stage.car.spec !== spec) return;
  if (!cut) return applyView();
  const mine = ++turn;
  await fade(true);
  if (mine !== turn) return;
  applyView({ snap: true });
  fade(false);
}

async function pickCar(id, { first = false } = {}) {
  const mine = ++turn;
  spec = cars.find((car) => car.id === id);
  alignCar(check("car", id).parentElement, !first);
  describe();
  buildChoices($("#paints"), "paint", spec.paints, (paintId) => {
    if (stage.car?.spec !== spec) return;
    stage.paint(stage.car, spec.paints.find((paint) => paint.id === paintId));
  });
  check("paint", spec.paints[0].id);

  const late = setTimeout(() => mine === turn && say("불러오는 중이에요"), first ? 0 : 260);
  const progress = (ratio) => {
    if (mine === turn && stage.car?.spec !== spec) say(ratio < 1 ? `불러오는 중이에요 ${Math.round(ratio * 100)}%` : "거의 다 됐어요");
  };

  try {
    const [car] = await Promise.all([stage.load(spec, first ? progress : undefined), first ? null : fade(true)]);
    if (mine !== turn) return;
    clearTimeout(late);
    stage.show(car, { roll: view !== "interior" && !calm.matches });
    check("paint", car.paintId);
    setDoors(car.doorGoal === 1);
    say(spec.line);
    measure();
    applyView({ snap: true });
    fade(false);
    performance.mark(`car:${id}`);
    preload();
  } catch (error) {
    clearTimeout(late);
    if (mine !== turn) return;
    console.error(error);
    lineEl.textContent = "모델을 불러오지 못했어요. ";
    const retry = Object.assign(document.createElement("button"), { type: "button", className: "retry", textContent: "다시 불러오기" });
    retry.addEventListener("click", () => pickCar(id, { first }));
    lineEl.append(retry);
  }
}

// 한가할 때 바로 옆 차 두 대만 미리 받아 둔다. 데이터 절약 모드에서는 고를 때만 받는다.
async function preload() {
  if (navigator.connection?.saveData) return;
  const mine = turn;
  const at = cars.indexOf(spec);
  for (const car of [cars[at + 1], cars[at - 1]].filter(Boolean)) {
    await new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 2500 }) : setTimeout(resolve, 900)));
    if (mine !== turn) return;
    await stage.load(car).catch(() => {});
  }
}

// 이름에 마우스를 올리거나 손가락을 대는 순간부터 받기 시작한다.
function bindIntent() {
  const row = $("#cars");
  const start = (event) => {
    const car = cars.find(({ id }) => id === event.target.closest?.("label")?.firstElementChild?.value);
    if (car && !navigator.connection?.saveData) stage.load(car).catch(() => {});
  };
  row.addEventListener("pointerover", (event) => event.pointerType === "mouse" && start(event));
  row.addEventListener("click", start);
  const edges = () => {
    row.dataset.before = String(row.scrollLeft > 4);
    row.dataset.after = String(row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  };
  row.addEventListener("scroll", edges, { passive: true });
  new ResizeObserver(edges).observe(row);
}

// ---- 손과 마우스, 키보드

function bindPointer() {
  const points = new Map();
  let speed = { x: 0, y: 0, at: 0 };
  let travel = 0;
  let spread = 0;

  const center = () => {
    const list = [...points.values()];
    return { x: list.reduce((sum, p) => sum + p.x, 0) / list.length, y: list.reduce((sum, p) => sum + p.y, 0) / list.length };
  };
  const gap = () => {
    const [a, b] = [...points.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    canvas.setPointerCapture(event.pointerId);
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (points.size === 1) travel = 0;
    if (points.size === 2) spread = gap();
    speed = { x: 0, y: 0, at: event.timeStamp };
    stage.rig.grab();
    stage.wake();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!points.has(event.pointerId) || !stage.rig.view) return;
    const before = center();
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = center();
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    travel += Math.hypot(dx, dy);
    stage.rig.drag(dx, dy);
    const span = Math.max(1, event.timeStamp - speed.at);
    const blend = Math.min(1, span / 40);
    speed.x += ((dx / span) * 1000 - speed.x) * blend;
    speed.y += ((dy / span) * 1000 - speed.y) * blend;
    speed.at = event.timeStamp;
    if (points.size === 2) {
      const next = gap();
      if (spread) stage.rig.scale(spread / next);
      spread = next;
    }
    stage.wake();
  });

  const end = (event) => {
    if (!points.delete(event.pointerId)) return;
    spread = 0;
    if (points.size) return;
    const still = event.timeStamp - speed.at > 70 || calm.matches;
    stage.rig.release(still ? 0 : speed.x, still ? 0 : speed.y);
    if (event.type === "pointerup" && travel < 6 && spec.doorAngle && stage.hitDoor(event.clientX, event.clientY)) {
      setDoors(stage.car.doorGoal === 0);
    }
    stage.wake();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    if (!stage.rig.view) return;
    const step = event.deltaMode ? event.deltaY * 16 : event.deltaY;
    stage.rig.scale(Math.exp(Math.max(-60, Math.min(60, step)) * (event.ctrlKey ? 0.01 : 0.0022)));
    stage.wake();
  }, { passive: false });

  canvas.addEventListener("keydown", (event) => {
    const move = { ArrowLeft: [-420, 0], ArrowRight: [420, 0], ArrowUp: [0, -260], ArrowDown: [0, 260] }[event.key];
    if (!stage.rig.view) return;
    if (move) stage.rig.release(...move);
    else if (event.key === "+" || event.key === "=") stage.rig.scale(0.86);
    else if (event.key === "-") stage.rig.scale(1.16);
    else return;
    event.preventDefault();
    stage.wake();
  });
}

// ---- 시작

function start() {
  try {
    stage = new Stage(canvas);
  } catch (error) {
    console.error(error);
    nameEl.textContent = "3D를 켤 수 없어요";
    say("이 브라우저에서 WebGL을 쓸 수 없어요.");
    app.dataset.broken = "true";
    return;
  }

  buildChoices($("#cars"), "car", cars.map(({ id, name }) => ({ id, label: name })), (id) => pickCar(id));
  buildChoices($("#views"), "view", VIEWS, pickView);
  check("view", view);
  bindPointer();
  bindIntent();

  spinButton.addEventListener("click", () => {
    const on = !stage.rig.spinOn;
    setSpin(on);
    if (on) pickView("exterior");
  });
  doorButton.addEventListener("click", () => setDoors(stage.car?.doorGoal === 0));
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  new ResizeObserver(() => stage.car && measure()).observe(app);

  pickCar(spec.id, { first: true });
  setSpin(!calm.matches);

  if (import.meta.env.DEV) {
    window.showroomDebug = {
      stage,
      getCurrentCamera: async () => ({ position: stage.camera.position.toArray(), target: [stage.rig.now.x, stage.rig.now.y, stage.rig.now.z] }),
    };
  }
}

start();
