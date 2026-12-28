// 차마다 다른 값은 모두 여기에 둔다. 길이 단위는 m, 차 앞쪽이 +z, 운전석에서 본 왼쪽이 +x. size는 너비, 높이, 길이.
// 맨 앞 차가 처음 뜬다. short는 차 고르는 줄에, inside는 실내를 볼 때 소개 글 대신 쓰고, bytes(car.glb 크기)는 그 차의 불러오는 비율을 보여 줄 때 쓴다.
//
// spots: 눌러 보는 특징. at은 점을 찍는 자리, face는 그 자리가 바라보는 쪽(뒤로 돌아가면 점을 숨긴다),
//        see는 다가가서 보는 각도와 거리, act는 함께 일어나는 일(doors, dark, 색 이름)
// drive: 시승에서 느껴지는 차이. 실제 제원이 아니라 몰아 보는 맛을 정한 값이다.
//        pull 가속, stop 감속, top 가장 빠른 속도(m/s), grip 옆으로 버티는 힘, loose 가속하며 돌 때 뒤가 흐르는 정도,
//        snap 낮은 속도에서 더 세게 나가는 정도(전기차), quick 핸들이 꺾이는 빠르기, soft 차체가 기우는 정도, nose 앞바퀴에 실린 무게의 비율, turn 도는 데 버티는 무게(클수록 늦게
//        돌고 늦게 멎는다), rise 페달을 밟고 힘이 다 차기까지(초), ease 발을 뗐을 때 속도가 주는 정도, front 앞바퀴가 나눠 받는 힘
// road: 서 있고 달리는 길(site.js). 하늘과 바닥 색, 차가 받는 빛도 길을 따른다
// engine: 기어마다 끝까지 찼을 때의 속도(m/s)와 회전수. 전기차는 기어가 하나이고, ease가 크면 발을 뗐을 때 충전한다.
//         voice는 소리 종류, early부터 turbo까지는 디젤의 느낌을 정한다(engine.js)
const deg = (value) => (value * Math.PI) / 180;

// 길과 하늘이 함께 보이게 낮은 자리에서 본다. 세로 화면은 화각을 넓혀야 차가 작아지지 않으면서 카메라가 길을 벗어나지 않는다.
const exterior = { az: deg(38), pol: deg(84), portrait: { pol: deg(81), fov: 48 }, target: [0, 0.6, 0], fov: 30, zoom: [0.42, 1.2], polRange: [deg(28), deg(88)], spin: true };
const cabin = { az: Math.PI, pol: deg(80), fov: 58, portrait: { fov: 74 }, look: true, zoom: [0.5, 1.1], polRange: [deg(52), deg(128)] };
const wheel = { az: deg(62), pol: deg(80), fov: 26, dist: 2.6, zoom: [0.65, 1.7], polRange: [deg(58), deg(88)], azRange: [deg(-58), deg(58)] };
const see = (az, pol, dist, more) => ({ ...exterior, az: deg(az), pol: deg(pol), dist, fov: 26, portrait: undefined, spin: false, zoom: [0.5, 1.8], ...more });
// 세로 화면은 좌우가 좁아서 차 가운데 쪽으로 조금 옮겨 앉아 계기판과 콘솔이 함께 보이게 한다.
// front는 처음 보여 주는 각도. 그 길에서 가장 볼 만한 풍경이 차 뒤에 오게 고른다.
const views = (front, eye, hub, more) => ({
  exterior: { ...exterior, az: deg(front), ...more?.exterior },
  interior: { ...cabin, target: eye, portrait: { ...cabin.portrait, target: [eye[0] * 0.82, eye[1], eye[2]] }, ...more?.interior },
  // 가운데로 가는 쪽이 아니라 바퀴가 보이는 바깥쪽에서 본다.
  wheel: { ...wheel, az: Math.sign(hub[0]) * wheel.az, target: hub, ...more?.wheel },
});

const paints = {
  red: { id: "red", label: "빨강", color: "#8e0a10" },
  white: { id: "white", label: "흰색", color: "#d9dad6", metal: 0.05, rough: 0.35 },
  blue: { id: "blue", label: "남색", color: "#0f2f56" },
  azure: { id: "azure", label: "파랑", color: "#0b4aa8", metal: 0.45, rough: 0.34 },
  sky: { id: "sky", label: "하늘", color: "#86a9b8", metal: 0.05, rough: 0.38 },
  green: { id: "green", label: "초록", color: "#173a2b" },
  silver: { id: "silver", label: "은색", color: "#a4abaf", metal: 0.7, rough: 0.34 },
  orange: { id: "orange", label: "주황", color: "#d65a05", metal: 0.05, rough: 0.36 },
  yellow: { id: "yellow", label: "노랑", color: "#dcab04", metal: 0.05, rough: 0.38 },
  sand: { id: "sand", label: "모래", color: "#8d8470", metal: 0.6, rough: 0.36 },
  black: { id: "black", label: "검정", color: "#0b0c0e", metal: 0.2, rough: 0.3 },
};

export const cars = [
  {
    id: "turbo",
    name: "포르쉐 911 터보 S",
    short: "911 터보 S",
    line: "뒤에 엔진을 얹은 네 바퀴 굴림 스포츠카예요.",
    inside: "회전계가 계기판 한가운데 있어요.",
    credit: { title: "Porsche 911 with interior", author: "n.brizitskaya", url: "https://sketchfab.com/3d-models/porsche-911-with-interior-877b1bc1739f4a2bb65d62fd7ffd9f75" },
    bytes: 2_921_000,
    size: [2.03, 1.31, 4.53],
    doorAngle: deg(62),
    paints: [paints.silver, paints.red, paints.yellow, paints.blue, paints.black],
    road: "pass",
    drive: { feel: "세게 튀어 나가고 단단히 붙어요.", pull: 10.5, stop: 14, top: 36, grip: 12.6, loose: 0.05, quick: 3, soft: 0.8, nose: 0.42, turn: 1, rise: 0.22, ease: 1.5, front: 0.35 },
    engine: { voice: "flat6", gears: [10, 16, 22.5, 30, 38], idle: 900, redline: 7200 },
    spots: [
      { id: "intake", name: "옆 흡기구", at: [0.88, 0.72, -0.8], face: [1, 0, 0], see: see(100, 78, 2.3), text: "엔진이 마실 공기가 들어가는 구멍이에요. 양쪽 옆구리에 있어요." },
      { id: "wing", name: "뒤 날개", at: [0.39, 0.97, -2.07], face: [0, 0.7, -0.7], see: see(158, 66, 3), text: "달리는 속도에 맞춰 움직여서 차가 뜨지 않게 눌러 줘요." },
      { id: "engine", name: "엔진", at: [0, 0.97, -1.7], face: [0, 0.8, -0.6], see: see(180, 58, 2.8), text: "이 아래에 6기통 엔진과 터보 두 개가 들어 있어요." },
      { id: "wheels", name: "앞뒤가 다른 바퀴", at: [0.95, 0.36, -1.21], face: [1, 0, 0], see: see(118, 80, 2.4), text: "앞은 20인치, 뒤는 21인치예요. 타이어도 뒤가 더 넓어요." },
    ],
    views: views(33, [0.345, 1.03, -0.2], [0.93, 0.35, 1.25]),
  },
  {
    id: "falcon",
    name: "포드 팰컨 GT",
    short: "팰컨 GT",
    line: "1973년 호주에서 태어난 머슬카예요.",
    inside: "호주는 왼쪽으로 달려서 운전석이 오른쪽에 있어요.",
    credit: { title: "Ford Falcon GT 1973", author: "Tom Zimmermann", url: "https://sketchfab.com/3d-models/ford-falcon-gt-1973-13d628c752db4ae0acb755e3ba927aa0" },
    bytes: 4_153_000,
    size: [2.09, 1.37, 4.81],
    doorAngle: deg(62),
    paints: [paints.orange, paints.yellow, paints.red, paints.white, paints.black],
    road: "dust",
    drive: { feel: "묵직하고 뒤가 잘 흘러요.", pull: 7, stop: 9, top: 32, grip: 9.6, loose: 0.34, quick: 2, soft: 1.9, nose: 0.54, turn: 1.4, rise: 0.3, ease: 0.7, front: 0 },
    engine: { voice: "v8", gears: [11, 18, 26, 35], idle: 750, redline: 5600 },
    spots: [
      { id: "scoops", name: "보닛 흡기구", at: [0.33, 0.93, 1.72], face: [0, 0.8, 0.6], see: see(24, 62, 2.7), text: "XB 팰컨 GT의 보닛에는 깊은 구멍이 두 개 나 있어요." },
      { id: "engine", name: "V8 엔진", at: [0, 0.72, 2.25], face: [0, 0, 1], see: see(8, 80, 3.2), text: "이 안에 5.8리터 V8 엔진이 들어가요." },
      { id: "film", name: "영화 속 그 차", at: [0.91, 0.94, -1.3], face: [0.9, 0.4, 0], see: see(118, 76, 5.4), act: "black", text: "영화 매드맥스의 추격차가 1973년 XB 팰컨 GT예요. 검은색으로 칠해 봤어요." },
    ],
    views: views(40, [-0.36, 1.12, -0.12], [-0.93, 0.337, 1.51]),
  },
  {
    id: "n74",
    name: "현대 N 비전 74",
    short: "N 비전 74",
    line: "포니 쿠페를 오늘로 데려온 콘셉트카예요.",
    inside: "뒷자리 대신 경주차처럼 뼈대를 둘렀어요.",
    credit: { title: "HYUNDAI CAR N74 (N Vision74)", author: "MojoLeeDa", url: "https://sketchfab.com/3d-models/hyundai-car-n74-n-vision74-3666c797cf9c44089fbc5f791e65b033", more: "실내는 원본에 없어서 새로 만들었어요." },
    bytes: 4_859_000,
    size: [2.08, 1.29, 4.95],
    doorAngle: deg(60),
    paints: [paints.silver, paints.white, paints.blue, paints.red, paints.black],
    road: "city",
    drive: { feel: "밟는 대로 바로 나가고 뒤가 살짝 흘러요.", pull: 9, stop: 12.5, top: 34, grip: 11.8, loose: 0.2, quick: 2.8, soft: 0.8, nose: 0.5, turn: 1.2, rise: 0.1, ease: 1.2, front: 0 },
    engine: { voice: "sport", gears: [36], idle: 0, redline: 12000 },
    spots: [
      { id: "lamps", name: "픽셀 전조등", at: [0.62, 0.66, 2.36], face: [0, 0, 1], see: see(20, 80, 2.7), act: "dark", text: "네모난 점으로 그린 불빛이에요. 포니 쿠페의 네모난 등에서 가져왔어요." },
      { id: "pillar", name: "굵은 기둥", at: [0.72, 1.02, -0.63], face: [0.9, 0.4, 0], see: see(88, 78, 4), text: "1974년 포니 쿠페의 옆모습과 기둥 모양을 이어받았어요." },
      { id: "motors", name: "뒷바퀴 모터", at: [0.99, 0.367, -1.304], face: [1, 0, 0], see: see(116, 80, 2.5), text: "모터 두 개가 왼쪽과 오른쪽 뒷바퀴를 따로 굴려요." },
      { id: "fuel", name: "수소와 배터리", at: [0.45, 0.98, -1.75], face: [0, 0.8, -0.5], see: see(148, 62, 3.8), text: "수소로 만든 전기와 배터리를 함께 쓰는 차예요." },
    ],
    views: views(36, [0.37, 1.04, -0.17], [0.94, 0.367, 1.514]),
  },
  {
    id: "hondae",
    name: "혼다 e",
    short: "혼다 e",
    line: "동그란 전조등이 귀여운 전기차예요.",
    inside: "대시보드 양 끝 화면이 옆 거울이에요.",
    credit: { title: "FREE // Honda E (Detailed Interior) 2021", author: "Alex Murias", url: "https://sketchfab.com/3d-models/free-honda-e-detailed-interior-2021-814cf3f8cfd64594b1c4f96e873c3cef" },
    bytes: 5_969_000,
    size: [1.73, 1.52, 3.89],
    doorAngle: deg(58),
    paints: [paints.white, paints.blue, paints.yellow, paints.red, paints.black],
    road: "coast",
    drive: { feel: "밟는 순간 튀어 나가고, 발을 떼면 충전하면서 느려져요.", pull: 6.4, snap: 0.45, stop: 11, top: 26, grip: 10.4, loose: 0, quick: 3.6, soft: 1.3, nose: 0.5, turn: 0.95, rise: 0.06, ease: 2.8, front: 0 },
    engine: { voice: "city", gears: [28], idle: 0, redline: 12000 },
    spots: [
      { id: "camera", name: "카메라 거울", at: [0.88, 0.96, 0.69], face: [1, 0.2, 0.3], see: see(52, 74, 2), text: "거울 대신 카메라가 달려 있어요. 화면은 대시보드 양 끝에 있어요." },
      { id: "charge", name: "충전구", at: [0, 0.99, 1.52], face: [0, 0.9, 0.4], see: see(14, 58, 2.4), text: "보닛 한가운데 유리 덮개 아래에 충전구가 있어요." },
      { id: "handle", name: "숨은 손잡이", at: [0.83, 0.87, -0.16], face: [1, 0.2, 0], see: see(66, 76, 3.8), act: "doors", text: "차 열쇠를 들고 다가가면 손잡이가 튀어나와요." },
      { id: "motor", name: "뒷바퀴 굴림", at: [0.84, 0.32, -1.2], face: [1, 0, 0], see: see(116, 80, 2.5), text: "모터가 뒤에 있어서 뒷바퀴를 굴려요." },
    ],
    views: views(47, [0.34, 1.2, -0.16], [0.72, 0.325, 1.25]),
  },
  {
    id: "rodius",
    name: "쌍용 로디우스",
    short: "로디우스",
    line: "온 식구가 타는 커다란 디젤 미니밴이에요.",
    inside: "계기판이 대시보드 가운데에 있어요.",
    credit: { title: "Ssangyong Rodius 2010", author: "arkviz", url: "https://sketchfab.com/3d-models/ssangyong-rodius-2010-31bc81ec74a04d52add496c9c3c9ea79" },
    bytes: 3_338_000,
    size: [2.25, 1.85, 5.19],
    doorAngle: deg(60),
    paints: [paints.sand, paints.white, paints.silver, paints.blue, paints.black],
    road: "coast",
    drive: { feel: "한 박자 쉬었다가 묵직하게 밀어 줘요.", pull: 6.6, stop: 9.5, top: 26, grip: 9.3, loose: 0, quick: 3.2, soft: 2.1, nose: 0.53, turn: 1, rise: 0.25, ease: 0.35, front: 0 },
    engine: { voice: "diesel", gears: [7, 12, 18, 25, 33], idle: 780, redline: 4500, early: 0.5, shift: 0.34, slack: 0.12, turbo: 0.75 },
    spots: [
      { id: "engine", name: "디젤 엔진", at: [0.2, 1.122, 1.95], face: [0, 0.9, 0.4], see: see(16, 62, 3.2), text: "2.7리터 5기통 디젤이에요. 터보가 차오를 때까지 한 박자 걸려요." },
      { id: "doors", name: "옆문 네 짝", at: [0.965, 0.97, -0.55], face: [1, 0.2, 0], see: see(100, 74, 4.6), act: "doors", text: "뒷문도 미닫이가 아니라 앞문처럼 밖으로 열려요." },
      { id: "glass", name: "따로 얹은 유리", at: [0.77, 1.41, -1.8], face: [0.95, 0.3, 0], see: see(122, 74, 3.8), text: "옆 창이 끝난 뒤에 유리가 한 장 더 나와요. 뒤쪽 지붕을 따로 얹은 것처럼 보여요." },
    ],
    // 차가 길어서 화각을 넓힌다. 그대로 물러나면 카메라가 길가의 담을 넘어간다
    views: views(47, [0.4, 1.38, 0.18], [0.92, 0.35, 1.61], { exterior: { fov: 39, portrait: { ...exterior.portrait, fov: 60 } } }),
  },
];
