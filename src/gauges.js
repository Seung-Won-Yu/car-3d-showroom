// 계기판: 모델 안의 화면에 속도와 지도를 그리고, 바늘을 돌린다.
import { CanvasTexture, BufferAttribute, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from "three";
import { FONT } from "./dom.js";
import { routeOf } from "./route.js";

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const turn = new Quaternion();
const spot = new Vector3();

function write(pen, text, x, y, size, { color = "#fff", weight = 600, align = "center" } = {}) {
  pen.font = `${weight} ${size}px ${FONT}`;
  pen.fillStyle = color;
  pen.textAlign = align;
  pen.textBaseline = "middle";
  pen.fillText(text, x, y);
}

function arc(pen, x, y, r, from, to, width, color) {
  pen.beginPath();
  pen.arc(x, y, r, (from - 90) * DEG, (to - 90) * DEG);
  pen.lineWidth = width;
  pen.strokeStyle = color;
  pen.stroke();
}

function course(pen, { line }, at, x, y, w, h, colors) {
  const xs = line.map((p) => -p.x), ys = line.map((p) => -p.z);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(w / (right - left), h / (bottom - top));
  const place = (px, pz) => [x + w / 2 + (-px - (left + right) / 2) * scale, y + h / 2 + (-pz - (top + bottom) / 2) * scale];
  pen.beginPath();
  line.forEach((p, i) => i % 3 || pen.lineTo(...place(p.x, p.z)));
  pen.closePath();
  pen.lineWidth = 5;
  pen.lineJoin = "round";
  pen.strokeStyle = colors.line;
  pen.stroke();
  if (!at) return;
  pen.beginPath();
  pen.arc(...place(at.x, at.z), 9, 0, Math.PI * 2);
  pen.fillStyle = colors.dot;
  pen.fill();
}

const lap = (time) => (time === null ? "" : time.toFixed(1));

// 전시장에 서 있을 때
export const parked = () => {
  const now = new Date();
  return { speed: 0, rpm: 0, gear: "P", load: 0, boost: 0, charge: 0, lap: null, best: null, passed: "", spot: null, clock: `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}` };
};

// 화면마다 그리는 법. s는 parked()와 같은 모양이고, key가 달라졌을 때만 다시 그린다.
const SCREENS = {
  turbo: {
    screen_left: {
      wide: 512,
      key: (s) => s.speed,
      draw(pen, w, h, s) {
        write(pen, String(s.speed), w * 0.58, h * 0.48, h * 0.36);
        write(pen, "km/h", w * 0.58, h * 0.74, h * 0.1, { color: "#9aa0a4", weight: 500 });
      },
    },
    screen_right: {
      wide: 512,
      key: (s) => (s.lap === null ? s.clock : `${lap(s.lap)}/${s.best}`),
      draw(pen, w, h, s) {
        // 핸들 테에 가리지 않게 안쪽으로 붙인다.
        write(pen, s.lap === null ? s.clock : lap(s.lap), w * 0.37, h * 0.48, h * 0.21);
        if (s.lap !== null) write(pen, s.best ? `최고 ${s.best.toFixed(1)}` : "한 바퀴", w * 0.37, h * 0.7, h * 0.1, { color: "#9aa0a4", weight: 500 });
      },
    },
    screen_mini: {
      wide: 256,
      key: (s) => s.gear,
      draw: (pen, w, h, s) => write(pen, s.gear, w / 2, h * 0.54, h * 0.9),
    },
    screen_middle: {
      wide: 768,
      key: (s) => (s.spot ? `${s.spot.x.toFixed(0)}/${s.spot.z.toFixed(0)}/${s.passed}` : "rest"),
      draw(pen, w, h, s) {
        const route = routeOf("pass");
        course(pen, route, s.spot, w * 0.08, h * 0.12, w * 0.34, h * 0.76, { line: "#5d646a", dot: "#fff" });
        write(pen, "산길", w * 0.54, h * 0.4, h * 0.13, { align: "left" });
        write(pen, s.spot ? `게이트 ${s.passed}` : `${Math.round(route.length / 10) * 10} m`, w * 0.54, h * 0.6, h * 0.11, { align: "left", color: "#9aa0a4", weight: 500 });
      },
    },
  },

  n74: {
    screen_drive: {
      wide: 1024,
      key: (s) => `${s.speed}/${s.gear}/${Math.round(s.load * 12)}/${s.lap === null ? s.clock : lap(s.lap)}`,
      draw(pen, w, h, s) {
        const on = "#b5e2f7", off = "#2b4450";
        for (let i = 0; i < 12; i += 1) {
          pen.fillStyle = i < Math.round(s.load * 12) ? on : off;
          const tall = h * (0.2 + i * 0.026);
          pen.fillRect(w * (0.075 + i * 0.0185), h * 0.82 - tall, w * 0.0115, tall);
        }
        write(pen, "출력", w * 0.075, h * 0.2, h * 0.13, { color: "#5f8798", weight: 500, align: "left" });
        write(pen, String(s.speed), w * 0.492, h * 0.27, h * 0.44, { color: on });
        write(pen, "km/h", w * 0.565, h * 0.34, h * 0.12, { color: "#5f8798", weight: 500, align: "left" });
        ["P", "R", "D"].forEach((name, i) => write(pen, name, w * (0.69 + i * 0.034), h * 0.3, h * 0.24, { color: name === s.gear ? on : off }));
        write(pen, s.lap === null ? s.clock : lap(s.lap), w * 0.93, h * 0.3, h * 0.24, { color: on, align: "right" });
        pen.fillStyle = off;
        for (const x of [0.36, 0.645]) pen.fillRect(w * x, h * 0.14, 2, h * 0.7);
      },
    },
  },

  hondae: {
    screen_drive: {
      wide: 512,
      key: (s) => `${s.speed}/${s.gear}/${Math.round(s.load * 24)}/${Math.round(s.charge * 12)}`,
      // 왼쪽 아래로는 충전, 오른쪽으로는 쓰는 힘이 찬다
      draw(pen, w, h, s) {
        const ring = (from, to, color) => arc(pen, w / 2, h * 0.56, h * 0.41, from, to, 9, color);
        const charging = s.charge > 0.04;
        ring(-120, -62, "#173a29");
        ring(-58, 120, "#24303c");
        if (charging) ring(-60 - 60 * s.charge, -62, "#37c871");
        else if (s.load > 0.02) ring(-58, -58 + 178 * s.load, "#dfe9f2");
        write(pen, String(s.speed), w / 2, h * 0.52, h * 0.36);
        write(pen, charging ? "충전" : "km/h", w / 2, h * 0.76, h * 0.1, { color: charging ? "#5fe39a" : "#94a1ad", weight: charging ? 700 : 500 });
        write(pen, s.gear, w * 0.9, h * 0.5, h * 0.2);
      },
    },
  },

  rodius: {
    // 운전대 너머의 가로로 긴 표시창. 터보 압력이 차오르는 것이 보인다
    screen_driver: {
      wide: 1024,
      key: (s) => `${s.gear}/${Math.round(s.boost * 20)}/${s.lap === null ? s.clock : lap(s.lap)}`,
      draw(pen, w, h, s) {
        const on = "#ffb45c", off = "#3a2716";
        write(pen, s.gear, w * 0.085, h * 0.54, h * 0.66, { color: on });
        write(pen, "터보", w * 0.2, h * 0.54, h * 0.32, { color: "#b9824a", align: "left" });
        for (let i = 0; i < 20; i += 1) {
          pen.fillStyle = i < Math.round(s.boost * 20) ? on : off;
          pen.fillRect(w * (0.305 + i * 0.0205), h * 0.3, w * 0.013, h * 0.44);
        }
        write(pen, s.lap === null ? s.clock : lap(s.lap), w * 0.94, h * 0.54, h * 0.56, { color: on, align: "right" });
      },
    },
    screen_radio: {
      wide: 384,
      key: (s) => (s.lap === null ? s.clock : s.passed),
      draw(pen, w, h, s) {
        pen.fillStyle = "#8fae2a";
        pen.fillRect(0, 0, w, h);
        write(pen, s.lap === null ? s.clock : `게이트 ${s.passed}`, w / 2, h * 0.54, h * (s.lap === null ? 0.6 : 0.4), { color: "#1b2408", weight: 700 });
      },
    },
  },
};

// 바늘이 그림에 찍혀 있던 차는 눈금판을 새로 그려 얹는다. from~to: 바늘이 도는 각도(위가 0, 시계 방향이 +)
const DIALS = {
  falcon: [
    { at: [-0.3402, 0.8881, 0.7334], radius: 0.0412, tilt: 18.6, unit: "RPM x100", from: -118, to: 128, most: 7000, step: 1000, small: 200, label: (v) => v / 100, red: [5200, 6200], value: (s) => s.rpm },
    { at: [-0.5028, 0.8881, 0.7334], radius: 0.0412, tilt: 18.6, unit: "km/h", from: -145, to: 150, most: 240, step: 20, small: 5, label: (v) => v, red: [110, 240], value: (s) => s.speed },
  ],
};

// 모델에 있는 바늘: 회전수 1이나 시속 1km마다 도는 각도
const NEEDLES = {
  turbo: { needle_rpm: { gain: 29.6 / 1000, value: (s) => s.rpm } },
  rodius: { needle_rpm: { gain: 25 / 1000, value: (s) => s.rpm }, needle_speed: { gain: 0.9, value: (s) => s.speed } },
};

function canvas(width, height) {
  const sheet = Object.assign(document.createElement("canvas"), { width, height });
  const texture = new CanvasTexture(sheet);
  texture.colorSpace = SRGBColorSpace;
  return { sheet, texture, pen: sheet.getContext("2d") };
}

function face({ from, to, most, step, small, label, red, unit }) {
  const { sheet, texture, pen } = canvas(512, 512);
  const [c, cream] = [256, "#e9e6da"];
  const turnTo = (v) => from + ((to - from) * v) / most;
  pen.fillStyle = "#0b0b0c";
  pen.fillRect(0, 0, 512, 512);
  arc(pen, c, c, 168, from, to, 4, cream);
  arc(pen, c, c, 156, turnTo(red[0]), turnTo(red[1]), 12, "#c8321c");
  for (let v = 0; v <= most; v += small) {
    const long = v % step === 0;
    const a = (turnTo(v) - 90) * DEG;
    pen.beginPath();
    pen.moveTo(c + Math.cos(a) * 168, c + Math.sin(a) * 168);
    pen.lineTo(c + Math.cos(a) * (long ? 194 : 180), c + Math.sin(a) * (long ? 194 : 180));
    pen.lineWidth = long ? 6 : 3;
    pen.strokeStyle = cream;
    pen.stroke();
    if (long) write(pen, String(label(v)), c + Math.cos(a) * 221, c + Math.sin(a) * 221, 34, { color: cream });
  }
  write(pen, unit, c, 398, 30, { color: cream });
  texture.anisotropy = 8;
  return texture;
}

export class Gauges {
  // nodes: 모델의 화면과 바늘(이름 → 노드), host: 눈금판을 붙일 차체
  constructor(id, { screens, needles }, host) {
    this.screens = [];
    this.needles = [];
    this.materials = [];
    this.drawn = -1e9;

    for (const mesh of screens) {
      const plan = SCREENS[id]?.[mesh.material.name];
      if (!plan) continue;
      const aspect = unfold(mesh);
      const page = canvas(plan.wide, Math.round(plan.wide / aspect));
      mesh.material = new MeshBasicMaterial({ name: mesh.material.name, map: page.texture, toneMapped: false });
      this.screens.push({ ...plan, ...page, skin: mesh.material, last: null });
    }
    for (const node of needles) {
      const plan = NEEDLES[id]?.[node.name];
      if (plan) this.needles.push({ ...plan, node, base: 0, axis: new Vector3(...node.userData.axis), rest: node.quaternion.clone() });
    }
    for (const dial of DIALS[id] ?? []) this.addDial(dial, host);
  }

  addDial(dial, host) {
    const sheet = face(dial);
    const paper = new MeshStandardMaterial({ name: "gauge", map: sheet, emissiveMap: sheet, emissive: 0x8c7f6b, emissiveIntensity: 0, roughness: 0.8 });
    const red = new MeshStandardMaterial({ name: "gauge", color: 0xc02a14, emissive: 0x8a1c0c, emissiveIntensity: 0, roughness: 0.6 });
    const group = new Group();
    group.position.set(...dial.at);
    group.quaternion.setFromAxisAngle(X, dial.tilt * DEG).multiply(turn.setFromAxisAngle(Y, Math.PI));
    const needle = new Mesh(new PlaneGeometry(0.0013, dial.radius * 0.86).translate(0, dial.radius * 0.33, 0), red);
    needle.position.z = 0.0008;
    group.add(new Mesh(new CircleGeometry(dial.radius, 48), paper), needle);
    host.add(group);
    this.materials.push(paper, red);
    const { from, to, most, value } = dial;
    this.needles.push({ node: needle, base: from, gain: (to - from) / most, value, axis: new Vector3(0, 0, 1), rest: new Quaternion() });
  }

  // 바늘은 늘 돌리고, 화면은 운전석에 앉아 있을 때만 다시 그린다. 아직 그릴 것이 남았으면 true
  show(state, { seated, now }) {
    for (const { node, base, gain, value, axis, rest } of this.needles) {
      node.quaternion.copy(rest).premultiply(turn.setFromAxisAngle(axis, -(base + gain * value(state)) * DEG));
    }
    if (!seated) return false;
    const old = this.screens.filter((screen) => String(screen.key(state)) !== screen.last);
    if (!old.length) return false;
    if (now - this.drawn < 60) return true;
    this.drawn = now;
    for (const screen of old) {
      screen.last = String(screen.key(state));
      const { pen, sheet, texture } = screen;
      pen.fillStyle = "#050607";
      pen.fillRect(0, 0, sheet.width, sheet.height);
      screen.draw(pen, sheet.width, sheet.height, state);
      texture.needsUpdate = true;
    }
    return false;
  }
}

// 화면 조각에 운전자가 보는 쪽에서 똑바로 비춘 그림 좌표를 붙이고, 너비가 높이의 몇 배인지 돌려준다.
function unfold({ geometry, matrixWorld }) {
  const { position } = geometry.attributes;
  const at = Array.from({ length: position.count }, (_, i) => spot.fromBufferAttribute(position, i).applyMatrix4(matrixWorld).toArray());
  const range = (k) => [Math.min(...at.map((p) => p[k])), Math.max(...at.map((p) => p[k]))];
  const [[x0, x1], [y0, y1], [z0, z1]] = [range(0), range(1), range(2)];
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(at.flatMap(([x, y]) => [(x1 - x) / (x1 - x0), (y - y0) / (y1 - y0)])), 2));
  const deep = z1 - z0 > (y1 - y0) * 0.3 ? z1 - z0 : 0; // 비스듬히 선 화면은 보이는 것보다 넓다
  return Math.hypot(x1 - x0, deep) / (y1 - y0);
}
