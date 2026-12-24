// 차마다 다른 값은 모두 여기에 둔다. 길이 단위는 m, 차 앞쪽이 +z.
const deg = (value) => (value * Math.PI) / 180;

const exterior = { az: deg(38), pol: deg(77), portrait: { az: deg(30), pol: deg(71) }, target: [0, 0.6, 0], fov: 26, zoom: [0.42, 1.2], polRange: [deg(28), deg(88)], spin: true };
const cabin = { fov: 58, portrait: { fov: 74 }, look: true, zoom: [0.5, 1.1], polRange: [deg(52), deg(128)] };
const wheel = { fov: 26, zoom: [0.65, 1.7], polRange: [deg(58), deg(88)], azRange: [deg(-58), deg(58)] };

const paints = {
  red: { id: "red", label: "빨강", color: "#8e0a10" },
  white: { id: "white", label: "흰색", color: "#d9dad6", metal: 0.05, rough: 0.35 },
  blue: { id: "blue", label: "파랑", color: "#0f2f56" },
  green: { id: "green", label: "초록", color: "#173a2b" },
  black: { id: "black", label: "검정", color: "#0b0c0e", metal: 0.2, rough: 0.3 },
};

export const cars = [
  {
    id: "concept",
    name: "콘셉트카",
    line: "문이 열리고 운전석이 가운데 있어요.",
    credit: { title: "Car Concept", author: "Eric Chadwick", url: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" },
    bytes: 3_000_000,
    length: 4.55,
    wheelRadius: 0.4,
    box: [[-1.17, 0, -2.28], [1.17, 1.2, 2.28]],
    doorAngle: deg(58),
    backdrop: ["#eceded", "#c6cacc"],
    paints: [paints.red, paints.white, paints.blue, paints.green, paints.black],
    views: {
      exterior,
      interior: { ...cabin, az: Math.PI, pol: deg(78), target: [0, 0.98, -0.02] },
      wheel: { ...wheel, az: deg(62), pol: deg(80), target: [1.0, 0.42, 1.3], dist: 2.9 },
    },
  },
];
