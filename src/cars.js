// 차마다 다른 값은 모두 여기에 둔다. 길이 단위는 m, 차 앞쪽이 +z.
const deg = (value) => (value * Math.PI) / 180;

const exterior = { az: deg(38), pol: deg(77), portrait: { az: deg(30), pol: deg(71) }, target: [0, 0.6, 0], fov: 26, zoom: [0.42, 1.2], polRange: [deg(28), deg(88)], spin: true };
const cabin = { az: Math.PI, pol: deg(80), fov: 58, portrait: { fov: 74 }, look: true, zoom: [0.5, 1.1], polRange: [deg(52), deg(128)] };
const wheel = { az: deg(62), pol: deg(80), fov: 26, dist: 2.6, zoom: [0.65, 1.7], polRange: [deg(58), deg(88)], azRange: [deg(-58), deg(58)] };
// 세로 화면은 좌우가 좁아서 눈높이는 그대로 두고 핸들 쪽으로 더 다가앉는다.
const views = (eye, hub, more) => ({
  exterior,
  interior: { ...cabin, target: eye, portrait: { ...cabin.portrait, target: [eye[0] && eye[0] + 0.12, eye[1], eye[2]] }, ...more?.interior },
  wheel: { ...wheel, target: hub, ...more?.wheel },
});
const box = (width, height, length) => [[-width / 2, 0, -length / 2], [width / 2, height, length / 2]];

const paints = {
  red: { id: "red", label: "빨강", color: "#8e0a10" },
  white: { id: "white", label: "흰색", color: "#d9dad6", metal: 0.05, rough: 0.35 },
  blue: { id: "blue", label: "남색", color: "#0f2f56" },
  azure: { id: "azure", label: "파랑", color: "#0b4aa8", metal: 0.45, rough: 0.34 },
  sky: { id: "sky", label: "하늘", color: "#86a9b8", metal: 0.05, rough: 0.38 },
  green: { id: "green", label: "초록", color: "#173a2b" },
  silver: { id: "silver", label: "은색", color: "#a4abaf", metal: 0.7, rough: 0.34 },
  orange: { id: "orange", label: "주황", color: "#b8480a", metal: 0.15, rough: 0.36 },
  yellow: { id: "yellow", label: "노랑", color: "#dcab04", metal: 0.05, rough: 0.38 },
  black: { id: "black", label: "검정", color: "#0b0c0e", metal: 0.2, rough: 0.3 },
};

export const cars = [
  {
    id: "sports",
    name: "스포츠카",
    line: "둥근 전조등에 큰 뒷날개를 달았어요.",
    basis: "포르쉐 911",
    bytes: 1_385_000,
    length: 4.307,
    box: box(1.8, 1.32, 4.31),
    doorAngle: deg(60),
    paints: [paints.yellow, paints.red, paints.silver, paints.green, paints.black],
    views: views([0.2, 1.04, -0.32], [0.8, 0.34, 1.2]),
  },
  {
    id: "super",
    name: "슈퍼카",
    line: "엔진이 좌석 뒤에 있어요. 뒷유리로 보여요.",
    bytes: 1_238_000,
    length: 4.456,
    box: box(2.0, 1.15, 4.46),
    doorAngle: deg(58),
    paints: [paints.azure, paints.orange, paints.white, paints.yellow, paints.black],
    views: views([0.22, 0.96, -0.28], [0.9, 0.36, 1.31], { wheel: { dist: 2.8 } }),
  },
  {
    id: "limo",
    name: "대형 세단",
    line: "앞뒤로 가는 불빛이 한 줄씩 이어져요.",
    basis: "현대 그랜저",
    bytes: 1_259_000,
    length: 5.025,
    box: box(2.0, 1.46, 5.03),
    doorAngle: deg(62),
    paints: [paints.black, paints.white, paints.blue, paints.green, paints.silver],
    views: views([0.24, 1.17, -0.3], [0.9, 0.38, 1.59], { wheel: { dist: 2.8 } }),
  },
  {
    id: "hatch",
    name: "해치백",
    line: "70년대 국산차처럼 각지고 작아요.",
    basis: "현대 포니",
    bytes: 1_226_000,
    length: 4.074,
    box: box(1.7, 1.37, 4.07),
    doorAngle: deg(62),
    paints: [paints.sky, paints.yellow, paints.white, paints.red, paints.green],
    views: views([0.2, 1.1, -0.32], [0.74, 0.32, 1.33]),
  },
  {
    id: "coupe",
    name: "쿠페",
    line: "보닛이 길고 뒤가 매끈하게 흘러요.",
    bytes: 1_295_000,
    length: 4.302,
    box: box(1.8, 1.24, 4.3),
    doorAngle: deg(60),
    paints: [paints.silver, paints.red, paints.blue, paints.green, paints.black],
    views: views([0.2, 1.0, -0.42], [0.84, 0.38, 1.3]),
  },
  {
    id: "sedan",
    name: "세단",
    line: "80년대 분위기로 각지게 만들었어요.",
    bytes: 1_189_000,
    length: 4.606,
    box: box(1.88, 1.43, 4.6),
    doorAngle: deg(62),
    paints: [paints.green, paints.white, paints.red, paints.blue, paints.black],
    views: views([0.2, 1.14, -0.36], [0.8, 0.36, 1.35]),
  },
  {
    id: "hotrod",
    name: "핫로드",
    line: "엔진을 가리지 않고 드러냈어요.",
    bytes: 1_432_000,
    length: 3.819,
    box: box(1.89, 1.47, 3.82),
    doorAngle: deg(-62), // 경첩이 뒤에 있어서 반대로 열린다
    paints: [paints.orange, paints.black, paints.red, paints.blue, paints.white],
    views: views([0.18, 1.21, -0.38], [0.72, 0.5, 1.35], { wheel: { dist: 3 } }),
  },
  {
    id: "concept",
    name: "콘셉트카",
    line: "문이 열리고 운전석이 가운데 있어요.",
    credit: { title: "Car Concept", author: "Eric Chadwick", url: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" },
    bytes: 2_609_000,
    length: 4.55,
    box: [[-1.17, 0, -2.28], [1.17, 1.2, 2.28]],
    doorAngle: deg(58),
    paints: [paints.red, paints.white, paints.blue, paints.green, paints.black],
    views: views([0, 0.98, -0.02], [1.0, 0.42, 1.3], { interior: { pol: deg(78) }, wheel: { dist: 2.9 } }),
  },
];
