import "./styles.css";
import { Board, exact, HINT } from "./board.js";
import { cars } from "./cars.js";
import { Cockpit } from "./cockpit.js";
import { $, flag, handheld, press, put } from "./dom.js";
import { Film, filmable } from "./film.js";
import { Finder } from "./finder.js";
import { Lens } from "./lens.js";
import { nextFrame } from "./motion.js";
import { Photo } from "./photo.js";
import { Player } from "./player.js";
import { bindPointer } from "./pointer.js";
import { Records } from "./records.js";
import { Spots } from "./spots.js";
import { Stage } from "./stage.js";

const app = $("#app");
const canvas = $("#stage");
const nameEl = $("#car-name");
const lineEl = $("#car-line");
const creditEl = $("#credit");
const doorButton = $("#door");
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const VIEWS = [
  { id: "exterior", label: "외관" },
  { id: "interior", label: "실내" },
  { id: "wheel", label: "휠" },
];

const PODIUM = { ...cars[0].views.exterior, az: 0.5, spin: false }; // 한 바퀴를 마친 차를 앞에서 본다
const records = new Records();
let stage;
let cockpit;
let board;
let player;
let photo;
let film;
let finished = null; // 방금 마친 한 바퀴
let spots;
let letter = null; // 달리거나 찍는 중에 연 주소
let invite = null; // 링크로 받은 기록: { spec, text }
let closeUp = null; // 가까이 보고 있는 특징: { undo } 돌아갈 때 되돌릴 일
let spec = cars[0];
let view = "exterior";
const chosen = new Map(); // 차마다 고른 색
let pending = 0; // 화면이 바뀌는 중이면 그 번호
let turn = 0; // 화면을 바꿀 때마다 1씩 늘린다. 기다리는 사이 다른 것을 고르면 먼저 것은 그만둔다.

const ready = () => stage.car?.spec === spec;

// ---- 화면: show 전시, board 순위, drive 시승, result 한 바퀴를 마친 뒤, replay 다시 보기, photo 사진, film 영상

const mode = () => app.dataset.mode;

function enter(next) {
  app.dataset.mode = next;
  measure();
}

// 카메라가 차 안에 있는지 밖에 있는지를 화면과 차에 함께 알린다
function face(name) {
  app.dataset.view = name;
  stage.setCabin(name === "interior");
}

// ---- 주소: #차/색/시점. 주소를 보내면 받은 사람도 같은 화면을 본다. #차/색/race/기록 이면 그 기록과 겨룬다

function readAddress() {
  const [carId, paintId, viewId, code] = location.hash.slice(1).split("/");
  const car = cars.find(({ id }) => id === carId) ?? cars[0];
  invite = viewId === "race" && car.id === carId ? receive(car, paintId, code ?? "") : null;
  return { car, paint: car.paints.find(({ id }) => id === paintId), view: VIEWS.some(({ id }) => id === viewId) ? viewId : "exterior" };
}

const busy = () => cockpit.on || player.on || photo.on;

function visit() {
  letter = null;
  const next = readAddress();
  if (mode() === "board") enter("show");
  view = next.view;
  check("view", view);
  pickCar(next.car.id, { paint: next.paint });
}

function writeAddress() {
  if (!ready() || letter) return; // 아직 열지 못한 주소를 덮어쓰지 않는다
  const parts = [spec.id, stage.car.paintId, view];
  history.replaceState(null, "", parts.join("/") === `${cars[0].id}/${cars[0].paints[0].id}/exterior` ? location.pathname : `#${parts.join("/")}`);
}

function receive(car, paintId, code) {
  try {
    const { id, name, time, mine } = records.meet(car, paintId, code);
    if (mine) return { spec: car, text: `내가 보낸 기록이에요. ${exact(time)}초에 달렸어요.` };
    cockpit.picks.set(car.id, `friend-${id}`);
    return { spec: car, text: `${name || "친구"}의 기록은 ${exact(time)}초예요. 이겨 보세요.`, duel: true };
  } catch (error) {
    console.warn(error);
    return { spec: car, text: "기록을 읽을 수 없어요. 링크를 다시 받아 주세요." };
  }
}

// ---- 고르는 버튼은 모두 라디오라서 키보드로도 같은 방식으로 움직인다

function buildChoices(host, group, items, className, onPick) {
  host.querySelectorAll("label").forEach((label) => label.remove());
  for (const item of items) {
    const label = Object.assign(document.createElement("label"), { className });
    const input = Object.assign(document.createElement("input"), { type: "radio", name: group, value: item.id });
    input.addEventListener("change", () => onPick(item.id));
    if (item.color) {
      label.style.setProperty("--swatch", item.color);
      label.title = item.label;
      input.setAttribute("aria-label", item.label);
      label.append(input);
    } else {
      const text = Object.assign(document.createElement("span"), { textContent: item.label });
      const picture = item.image ? [Object.assign(new Image(252, 90), { src: item.image, alt: "", draggable: false })] : [];
      label.append(input, ...picture, text);
    }
    host.append(label);
  }
}

function check(group, id) {
  const input = app.querySelector(`input[name="${group}"][value="${id}"]`);
  if (input) input.checked = true;
  return input;
}

// 고른 차의 앞 차를 다른 글자와 같은 왼쪽 선에 맞춰, 앞뒤에 무엇이 있는지 늘 보이게 한다.
function alignCar(label, smooth) {
  const row = $("#cars");
  const lead = label.previousElementSibling?.matches("label") ? label.previousElementSibling : label;
  const left = lead.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft);
  row.scrollTo({ left, behavior: smooth && !calm.matches ? "smooth" : "instant" });
}

const line = () => (invite?.spec === spec ? invite.text : view === "interior" ? spec.inside : spec.line);
const say = (text = line()) => put(lineEl, text);

// 길을 다 받을 때까지 기다린다. 오래 걸리면 note에 알리고 끝나면 평소의 글(usual)로 되돌린다. 그사이 다른 것을 골랐거나 받지 못했으면 false
async function road(note, usual) {
  const mine = ++turn; // 기다리던 화면 전환을 그만둔다
  const waiting = "길을 불러오는 중이에요";
  put(note, usual);
  const late = setTimeout(() => mine === turn && put(note, waiting), 200);
  try {
    await stage.site.load(spec);
  } catch (error) {
    console.error(error);
    if (mine === turn) put(note, "길을 불러오지 못했어요. 다시 눌러 주세요.");
    return false;
  } finally {
    clearTimeout(late);
    if (note.textContent === waiting) put(note, usual);
  }
  return mine === turn && ready();
}

// ---- 켜고 끄는 것

function setSpin(on) {
  stage.rig.spinOn = on;
  stage.rig.quietUntil = 0;
  press($("#spin"), on);
  stage.wake();
}

function setDoors(open) {
  stage.car.open = open;
  press(doorButton, open);
  doorButton.textContent = open ? "문 닫기" : "문 열기";
  stage.wake();
}

function setDark(on) {
  stage.setDark(on);
  app.dataset.dark = String(on);
  press($("#dark"), on);
  press($("#photo-dark"), on);
  tint();
}

// 배경은 차가 서 있는 곳을 따라간다. 차가 사라졌다 나타나는 동안 색이 이어서 바뀐다.
function tint() {
  const { place } = stage.site.of(spec);
  for (const part of ["top", "haze", "floor"]) app.style.setProperty(`--day-${part}`, place[part]);
  app.style.setProperty("--night-haze", place.night);
  app.dataset.deep = String(Boolean(place.deep));
  $('meta[name="theme-color"]').content = stage.dark ? "#08090a" : place.top;
}

function pickPaint(id) {
  if (!ready()) return;
  const paint = spec.paints.find((one) => one.id === id);
  chosen.set(spec.id, paint);
  stage.car.paint(paint);
  stage.wake();
  writeAddress();
}

// ---- 화면 상태

function describe() {
  tint();
  nameEl.textContent = spec.name;
  $("#drive").textContent = invite?.spec === spec && invite.duel ? "겨뤄 보기" : "달려 보기";
  const { title, author, url, more = "" } = spec.credit;
  creditEl.href = url;
  creditEl.title = `${title}. 로고를 지우고 문, 재질, 크기를 고쳐서 써요. ${more}`.trim();
  creditEl.textContent = `모델 ${author}, CC BY 4.0. 제조사와 관련 없어요`;
}

function measure() {
  const top = $(".top").getBoundingClientRect().bottom;
  const panel = $({ board: "#board", result: "#board", replay: "#replay", photo: ".photo", film: ".photo" }[mode()] ?? ".panel").getBoundingClientRect();
  const { clientWidth: width, clientHeight: height } = app;
  const frame = { width, height, top, bottom: height - panel.top, panel: panel.right };
  // 순위가 왼쪽에 기둥처럼 서면 차는 남은 오른쪽 가운데에 온다
  if (panel.width < width * 0.6) Object.assign(frame, { bottom: 24, side: panel.width / 2, slide: -panel.width / 2 });
  const maker = { photo, film }[mode()];
  const edge = $("h1").getBoundingClientRect().left;
  stage.resize(maker ? maker.fit({ ...frame, bottom: height - panel.top, edge }, width < 1000 ? 16 : 24) : frame);
}

function applyView(options) {
  face(view);
  say();
  app.dataset.near = "false";
  measure();
  stage.rig.setView(spec.views[view], options);
  stage.wake();
  writeAddress();
}

// 화면을 어둡게 넘기는 사이에 change를 한다. 그동안 다른 것을 고르면 하지 않는다.
async function cut(change) {
  const mine = ++turn;
  pending = mine;
  app.dataset.ready = "false";
  await wait(calm.matches ? 0 : 200);
  if (mine !== turn) return;
  pending = 0;
  change();
  app.dataset.ready = "true";
  if (letter && !busy()) visit();
}

// 실내로 드나들 때만 화면을 넘기고, 나머지 시점은 카메라가 그대로 이어서 움직인다.
function pickView(next) {
  if (next === view && !closeUp) return;
  endCloseUp();
  const jump = next === "interior" || view === "interior";
  view = next;
  check("view", next);
  if (!ready()) return;
  if (jump) cut(() => applyView({ snap: true }));
  else applyView();
}

async function pickCar(id, { first = false, paint } = {}) {
  const mine = ++turn;
  if (ready()) endCloseUp();
  spec = cars.find((car) => car.id === id);
  alignCar(check("car", id).parentElement, !first);
  describe();
  buildChoices($("#paints"), "paint", spec.paints, "swatch", pickPaint);
  if (paint) chosen.set(id, paint);
  paint = chosen.get(id);
  check("paint", (paint ?? spec.paints[0]).id);

  const late = setTimeout(() => mine === turn && say("불러오는 중이에요"), first ? 0 : 260);
  const progress = (ratio) => {
    if (mine !== turn || ready()) return;
    if (first) say(ratio < 1 ? `불러오는 중이에요 ${Math.round(ratio * 100)}%` : "거의 다 됐어요");
    if (ratio > 0.99 && !saving()) stage.site.fetch(spec); // 차를 조립하는 동안 노는 회선으로 길을 받는다
  };

  try {
    app.dataset.ready = "false";
    const shown = nextFrame(); // 어두워지기 시작한 화면이 나간 뒤에 무거운 일을 한다
    const faded = shown.then(() => wait(first || calm.matches ? 0 : 200));
    const car = await stage.load(spec, progress);
    await shown;
    if (mine !== turn) return;
    stage.studio.brew(stage.site.of(spec).place.light);
    await faded;
    if (mine !== turn) return;
    clearTimeout(late);
    if (paint) car.paint(paint, { instant: true });
    stage.show(car, { roll: view === "exterior" && !calm.matches });
    spots.wear(car);
    check("paint", car.paintId);
    setDoors(car.open);
    applyView({ snap: true });
    app.dataset.ready = "true";
    performance.mark(`car:${id}`);
    // 휴대폰에서는 메모리가 넘치지 않게 지금 차와 옆 차만 남긴다.
    if (handheld.matches) for (const holder of [stage, stage.site]) holder.keep([spec, ...beside(spec)]);
    if (!saving()) stage.site.load(spec).catch((error) => console.warn(error)); // 길은 받는 대로 차 둘레부터 펼쳐진다
    preload();
  } catch (error) {
    clearTimeout(late);
    if (mine !== turn) return;
    console.error(error);
    lineEl.textContent = "모델을 불러오지 못했어요. ";
    const retry = Object.assign(document.createElement("button"), { type: "button", className: "retry", textContent: "다시 불러오기" });
    retry.addEventListener("click", () => pickCar(id, { first, paint }));
    lineEl.append(retry);
  }
}

const idle = () => new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 2500 }) : setTimeout(resolve, 900)));

// 고르는 줄에서 바로 옆에 있는 차
const beside = (car) => [1, -1].map((by) => cars[cars.indexOf(car) + by]).filter(Boolean);

// 데이터 절약 모드에서는 고른 차만 받는다.
const saving = () => navigator.connection?.saveData;

// 미리 받지 못했으면 달려 보기를 누를 때 다시 받으므로 여기서는 알리지 않는다
const prepareDrive = () => cockpit.prepare().catch((error) => console.warn(error));

// 한가할 때 시승 코스를 준비하고 바로 옆 차 두 대를 미리 받아 둔다. 달리는 동안에는 하지 않는다.
async function preload() {
  const mine = spec;
  const free = () => spec === mine && !cockpit.on;
  await wait(1200); // 차가 굴러 들어와 서는 동안에는 다른 일을 하지 않는다
  await idle();
  if (!free()) return;
  if (saving()) return; // 길은 달려 보기를 누를 때 받는다
  await prepareDrive();
  for (const car of beside(mine)) {
    await idle();
    if (!free()) return;
    await stage.load(car).then(() => stage.site.load(car)).catch(() => {});
  }
}

function bindCars() {
  const row = $("#cars");
  // 마우스를 올리는 순간부터 받기 시작한다.
  row.addEventListener("pointerover", (event) => {
    const car = cars.find(({ id }) => id === event.target.closest("label")?.firstElementChild.value);
    if (car && event.pointerType === "mouse" && !saving()) stage.load(car).catch(() => {});
  });
  const edges = () => {
    row.dataset.before = String(row.scrollLeft > 4);
    row.dataset.after = String(row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  };
  row.addEventListener("scroll", edges, { passive: true });
  new ResizeObserver(edges).observe(row);
}

// ---- 특징을 가까이 보기

function showSpot(spot) {
  if (!ready() || cockpit.on) return;
  endCloseUp();
  // 특징을 보여 주려고 연 문과 끈 불은 돌아갈 때 되돌린다. 색은 마음에 들면 그대로 쓰라고 둔다.
  const undo = [];
  if (spot.act === "doors" && !stage.car.open) undo.push(() => setDoors(false)), setDoors(true);
  else if (spot.act === "dark" && !stage.dark) undo.push(() => setDark(false)), setDark(true);
  else if (spec.paints.some(({ id }) => id === spot.act)) check("paint", spot.act), pickPaint(spot.act);
  closeUp = { undo };
  spots.mark(spot);
  app.dataset.near = "true";
  stage.rig.setView({ ...spot.see, target: spot.at });
  say(spot.text);
  measure();
}

function endCloseUp() {
  if (!closeUp) return;
  for (const back of closeUp.undo) back();
  closeUp = null;
  spots.mark(null);
  say();
}

// ---- 차를 직접 누르기: 특징은 가까이 보여 주고, 문은 열고, 바퀴는 다가가고, 전조등은 켠다

function tap(x, y) {
  if (mode() === "photo") return photo.focus(x, y);
  if (mode() !== "show") return;
  const spot = view === "exterior" && spots.at(x, y);
  if (spot) return showSpot(spot);
  const part = stage.pick(x, y);
  if (!part && closeUp) pickView("exterior");
  if (part === "door") setDoors(!stage.car.open);
  if (part === "lamp") setDark(!stage.dark);
  if (part === "wheel") pickView(view === "wheel" ? "exterior" : "wheel");
}

function hover(x, y) {
  if (mode() !== "show") return;
  const spot = view === "exterior" ? spots.at(x, y) : null;
  spots.hover(spot);
  const part = spot ? "spot" : stage.pick(x, y);
  if (part) canvas.dataset.over = part;
  else delete canvas.dataset.over;
}

// ---- 시승

async function startDrive() {
  if (!ready() || cockpit.on || app.dataset.ready !== "true") return;
  endCloseUp();
  setDoors(false);
  if (!(await (mode() === "board" ? road(board.note, HINT) : road(lineEl, line())))) return;
  // 기다리는 사이에 가까이 보거나 연 것을 되돌린다
  endCloseUp();
  setDoors(false);
  delete canvas.dataset.over;
  enter("drive");
  cockpit.start(view === "interior");
  tint();
  canvas.focus({ preventScroll: true });
}

// 화면이 바뀌는 짧은 동안 누른 것은 받지 않는다. 먼저 누른 것과 엇갈리면 반만 바뀐 화면이 남는다.
const changing = () => pending === turn;
let leaving = 0; // 시승에서 나가는 전환의 번호

function leaveDrive() {
  if (changing()) return;
  const left = cut(() => {
    view = cockpit.drive.cockpit ? "interior" : "exterior";
    cockpit.stop();
    invite = null;
    describe();
    enter("show");
    check("view", view);
    applyView({ snap: true });
    $("#drive").focus({ preventScroll: true });
    preload();
  });
  leaving = turn;
  return left;
}

// 같은 길을 쓰는 다른 차. 번갈아 몰면 차마다 다른 느낌이 가장 잘 드러난다
const twin = () => cars.find((car) => car !== spec && car.road === spec.road);

async function swapCar() {
  const other = twin();
  if (changing()) return;
  await leaveDrive();
  if (mode() !== "show") return;
  await pickCar(other.id);
  if (spec === other) startDrive();
}

// 한 바퀴를 마치면 선 차를 앞에서 보여 주고 순위를 연다.
function showResult({ lap, before }) {
  if (leaving === turn) return;
  finished = lap;
  cut(() => {
    face("exterior");
    cockpit.drive.shown = true;
    board.open(spec, cockpit.rivalOf(spec)?.key, before);
    $("#race").textContent = "한 바퀴 더";
    $("#swap").hidden = !twin();
    $("#swap").textContent = `${twin()?.short}로 달려 보기`;
    enter("result");
    stage.rig.setView(PODIUM, { snap: true });
    stage.wake();
    $("#board").focus({ preventScroll: true });
  });
}

function driveAgain() {
  if (changing()) return;
  if (mode() !== "result") return cockpit.again();
  cut(() => {
    face(cockpit.drive.cockpit ? "interior" : "exterior");
    enter("drive");
    cockpit.again();
    canvas.focus({ preventScroll: true });
  });
}

// ---- 다시 보기. 닫으면 보던 화면으로 돌아간다

async function openReplay() {
  if (changing()) return;
  const from = mode();
  const rows = records.table(spec);
  const picked = rows.find(({ key }) => key === board.picked);
  // 막 달렸으면 그 한 바퀴를 상대와 함께, 순위에서는 고른 기록을 본다
  const film = from === "result" ? { lap: finished, rival: picked?.lap, name: "나" } : { lap: picked.lap, name: picked.name };
  if (!(await road(board.note, HINT))) return;
  setDoors(false);
  cut(() => {
    player.from = from;
    face("exterior");
    enter("replay");
    player.open(film);
    canvas.focus({ preventScroll: true });
  });
}

function closeReplay() {
  if (changing() || mode() !== "replay") return;
  cut(() => {
    player.close();
    enter(player.from);
    if (player.from === "result") {
      cockpit.say(cockpit.news, 0);
      stage.rig.setView(PODIUM, { snap: true });
    } else {
      face(view);
      stage.rig.setView(spec.views[view], { snap: true });
    }
    stage.wake();
    $("#watch").focus({ preventScroll: true });
  });
}

// ---- 사진. 전시, 완주, 다시 보기에서 들어오고, 닫으면 그 화면으로 돌아간다

async function openPhoto() {
  if (!ready() || app.dataset.ready !== "true") return;
  const from = mode();
  if (from === "show") {
    endCloseUp();
    if (!(await road(lineEl, line()))) return;
    endCloseUp();
  }
  // 지금 보던 쪽에서 그대로 시작한다
  const { camera, rig } = stage;
  const inside = stage.inside;
  if (from === "replay") player.toggle(false);
  cut(() => {
    if (from === "replay") player.replay.hold(true);
    const { home } = { show: rig, result: cockpit.drive, replay: player.replay }[from];
    const [dx, dy, dz] = [camera.position.x - home.x, camera.position.y - home.y - 0.55, camera.position.z - home.z];
    photo.from = from;
    face("exterior");
    enter("photo");
    photo.open({
      ...label(),
      home,
      clear: from === "show" ? stage.site.course.over : stage.site.course.clear,
      nudge: from === "replay" ? (shift) => player.replay.nudge(shift) : null,
      from: inside ? { az: PODIUM.az, pol: PODIUM.pol } : { az: Math.atan2(dx, dz) - home.heading, pol: Math.acos(dy / Math.hypot(dx, dy, dz)) },
    });
    measure();
    rig.snap();
    $("#shutter").focus({ preventScroll: true });
  });
}

function closePhoto() {
  if (changing() || mode() !== "photo") return;
  cut(() => {
    const { from } = photo;
    photo.close();
    if (from === "replay") {
      player.replay.hold(false);
      enter("replay");
    } else if (from === "result") {
      enter("result");
      stage.rig.setView(PODIUM, { snap: true });
    } else {
      stage.rig.move(null);
      enter("show");
      applyView({ snap: true });
    }
    stage.wake();
    $({ replay: "#replay-photo", result: "#result-photo" }[from] ?? "#photo").focus({ preventScroll: true });
  });
}

// ---- 영상. 다시 보기에서만 들어온다

const label = () => ({ name: spec.name, credit: spec.credit.author, file: `${spec.id}-${new Date().toISOString().slice(0, 10)}` });

function openFilm() {
  if (app.dataset.ready !== "true") return;
  enter("film");
  film.open(label());
  $("#film-go").focus({ preventScroll: true });
}

function closeFilm() {
  if (mode() !== "film") return;
  film.close();
  enter("replay");
  player.replay.choose(player.replay.look);
  $("#replay-film").focus({ preventScroll: true });
}

// ---- 순위

function openBoard() {
  if (!ready() || changing()) return;
  turn += 1; // 길을 기다리던 시승이나 사진을 그만둔다
  endCloseUp();
  board.open(spec, cockpit.rivalOf(spec)?.key);
  $("#race").textContent = "달려 보기";
  enter("board");
  stage.wake();
  $("#board").focus({ preventScroll: true });
}

function closeBoard() {
  if (changing()) return;
  turn += 1; // 길을 기다리던 다시 보기를 그만둔다
  enter("show");
  stage.wake();
  $("#ranks").focus({ preventScroll: true });
}

function takeSeat(inside) {
  if (changing() || mode() !== "drive") return;
  cut(() => {
    face(inside ? "interior" : "exterior");
    cockpit.sit(inside);
  });
  canvas.focus({ preventScroll: true });
}

// ---- 시작

function start() {
  try {
    stage = new Stage(canvas, calm);
  } catch (error) {
    console.error(error);
    nameEl.textContent = "3D를 켤 수 없어요";
    say("이 브라우저에서 WebGL을 쓸 수 없어요.");
    for (const part of [".tools", "#drive"]) $(part).hidden = true;
    return;
  }

  cockpit = new Cockpit(stage, calm, records, { listens: () => ["drive", "result"].includes(mode()), onLeave: leaveDrive, onSeat: takeSeat, onAgain: driveAgain, onLap: showResult });
  board = new Board(records, calm, { paintOf: () => stage.car.paintId, onPick: (key) => cockpit.picks.set(spec.id, key) });
  player = new Player(stage, calm, cockpit, { onClose: closeReplay });
  const finder = new Finder();
  const lens = new Lens(stage);
  photo = new Photo(stage, calm, finder, lens);
  film = new Film(stage, player, finder, lens);
  photo.onShape = film.onShape = measure;
  $("#replay-film").hidden = !filmable();
  const wanted = readAddress();
  view = wanted.view;
  spots = new Spots($("#spots"), stage, showSpot);
  stage.onDraw = () => {
    if (photo.on) photo.paint();
    flag(app, "covered", stage.site.covered);
    if (mode() === "show" && view === "exterior") spots.place();
  };
  buildChoices($("#cars"), "car", cars.map(({ id, short }) => ({ id, label: short, image: `${import.meta.env.BASE_URL}cars/${id}/side.webp` })), "slot", (id) => pickCar(id));
  buildChoices($("#views"), "view", VIEWS, "tab", pickView);
  check("view", view);
  bindPointer(canvas, stage, { active: () => !["drive", "replay", "film"].includes(mode()) && !photo.busy, onTap: tap, onHover: hover });
  bindCars();

  $("#spin").addEventListener("click", () => {
    const on = !stage.rig.spinOn;
    setSpin(on);
    if (on) pickView("exterior");
  });
  $("#dark").addEventListener("click", () => setDark(!stage.dark));
  $("#whole").addEventListener("click", () => {
    pickView("exterior");
    canvas.focus({ preventScroll: true });
  });
  // 이미 고른 시점을 다시 누르면 가까이 보던 것에서 돌아온다.
  $("#views").addEventListener("click", (event) => closeUp && event.target.value === view && pickView(view));
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (mode() === "board") closeBoard();
    else if (mode() === "photo") photo.finder.file ? photo.retake() : closePhoto();
    else if (mode() === "film") film.making ? film.cancel() : film.finder.file ? film.again() : closeFilm();
    else if (closeUp) pickView("exterior");
  });
  $("#ranks").addEventListener("click", openBoard);
  $("#board-close").addEventListener("click", closeBoard);
  $("#result-leave").addEventListener("click", leaveDrive);
  $("#watch").addEventListener("click", openReplay);
  $("#replay-close").addEventListener("click", closeReplay);
  for (const id of ["#photo", "#result-photo", "#replay-photo"]) $(id).addEventListener("click", openPhoto);
  $("#photo-close").addEventListener("click", closePhoto);
  $("#replay-film").addEventListener("click", openFilm);
  $("#film-close").addEventListener("click", closeFilm);
  $("#photo-dark").addEventListener("click", () => setDark(!stage.dark));
  $("#swap").addEventListener("click", swapCar);
  $("#race").addEventListener("click", () => (mode() === "result" ? driveAgain() : startDrive()));
  doorButton.addEventListener("click", () => ready() && setDoors(!stage.car.open));
  $("#drive").addEventListener("click", startDrive);
  // 차가 뜨자마자 누르러 가면 한가할 때까지 기다리지 않고 바로 준비한다.
  for (const type of ["pointerenter", "focus"]) $("#drive").addEventListener(type, () => ready() && !cockpit.on && prepareDrive());
  new ResizeObserver(() => stage.car && measure()).observe(app);
  window.addEventListener("hashchange", () => {
    letter = location.hash;
    if (!busy()) visit();
  });
  window.addEventListener("storage", () => ["board", "result"].includes(mode()) && board.draw(cockpit.rivalOf(spec)?.key));

  pickCar(wanted.car.id, { first: true, paint: wanted.paint });
  setSpin(!calm.matches);

  // 운전석에 앉아만 있어도 계기판 시계가 맞게 간다.
  setInterval(() => document.visibilityState === "visible" && view === "interior" && !cockpit.on && stage.wake(), 10_000);
  if (import.meta.env.DEV) import("./debug.js").then(({ expose }) => expose({ stage, cockpit }));
}

start();
