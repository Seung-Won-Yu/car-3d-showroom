"""황무지의 땅을 만든다: 붉은 흙과 바위산, 전봇대와 울타리, 풍차와 버려진 가게.
사용: Blender -b --factory-startup --python tools/places/dust.py -- 길.json 저장할폴더 (land.sh가 부른다)"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np

from ground import EDGE, LENGTH, Ground, beside, plan, road_height, smooth, survey
from solid import Solid

GUM, DEAD, MULGA, BUSH, SPINIFEX, STRAW = range(6)
SUN = [0.88, math.tan(math.radians(21)), 0.47]
BANK = 9.9  # 길 고르는 차가 밀어 놓은 흙둑의 자리. src/dust.js의 BANK와 같다
land = Ground(1973, SUN, (-230, 350, -300, 350), {GUM: ("round", 0.25), DEAD: ("bare", 0.18), MULGA: ("round", 0.4)})
rng, fbm = land.rng, land.fbm


def shape(x, z, away, across, spot, other, base):
    road = road_height(spot)
    ground = road + (base - road) * smooth(away, 11, 26)
    bank = 0.62 * np.exp(-((away - BANK - 0.6) / 0.62) ** 2) * (0.75 + 0.5 * fbm(spot, across * 0, 9, 2))
    dip = -0.35 * smooth(away, BANK + 0.6, BANK + 2.6) * smooth(away, 26, 15)
    rough = fbm(x, z, 90, 3) * 9 * smooth(away, 18, 90) + fbm(x + 50, z, 13, 3) * 0.9 * smooth(away, 12, 22)
    return ground - 0.06 * smooth(away, EDGE, BANK) + bank + dip + rough


land.lay(shape)
level = lambda x, z: float(land.level(x, z)[0])

# ---- 물건. 재질 번호는 src/land.js의 THING과 같다: 0 무늬 없음, 1 바위, 2 골함석, 3 도는 것
WOOD, STEEL, RUST = (0.19, 0.145, 0.105), (0.42, 0.43, 0.42), (0.27, 0.12, 0.06)
things = Solid()
wires = []


def rock(x, z, wide, high, seed, long=1.0, turn=0.0, layers=22, around=38, squat=0.0):
    """층층이 쌓인 바위. 단단한 층은 튀어나오고 무른 층은 들어간다"""
    r = np.random.default_rng(seed)
    t = np.arange(around) * math.tau / around
    h = np.linspace(0, 1, layers)
    hard = np.interp(h, np.linspace(0, 1, 11), r.uniform(-1, 1, 11))
    step = np.sign(hard) * np.abs(hard) ** 0.5 * 0.05
    slump = 0.3 * (1 - smooth(h, 0, 0.42)) ** 1.6  # 발치에 흘러내린 돌
    cap = 1 - 0.9 * smooth(h, 0.9, 1.0) ** 2.4 - squat * h ** 2
    phase = r.uniform(0, 90, 2)
    rough = fbm(np.cos(t) * 1.6 + phase[0], np.sin(t) * 1.6 + phase[1], 1.0, 4) * 0.62
    grid = np.empty((layers, around, 3))
    floor = level(x, z)
    for k in range(layers):
        cleft = fbm(np.cos(t) * 5 + phase[1], np.sin(t) * 5 + h[k] * 1.1, 1.0, 3) * 0.2
        rad = wide * (0.86 + rough + cleft + step[k] + slump[k]) * cap[k]
        a, b = np.cos(t) * rad * long, np.sin(t) * rad
        px, pz = x + a * math.cos(turn) + b * math.sin(turn), z - a * math.sin(turn) + b * math.cos(turn)
        top = floor + high * h[k] * (1 + 0.14 * fbm(px, pz, wide * 0.9, 2)) - 0.6
        grid[k] = np.stack([px, np.where(k == 0, np.minimum(top, land.level(px, pz) - 0.5), top), pz], 1)
    things.place()
    tone = np.array([0.40, 0.155, 0.075]) * r.uniform(0.85, 1.12)
    things.sheet(grid[:, ::-1], tone, 1, ring=True)
    crown = grid[-1].mean(0)
    things.mesh(np.concatenate([[crown], grid[-1]]), [[0, 1 + (i + 1) % around, 1 + i] for i in range(around)], np.tile([0, 1.0, 0], (around + 1, 1)), tone, 1)


# 바위산 [x, z, 너비, 높이, 길쭉한 정도, 도는 각도]. 출발선에서 곧장 보이는 첫 번째가 가장 크다
for i, (x, z, wide, high, long, turn) in enumerate([
    (-34, 214, 27, 40, 1.5, 0.3), (64, 222, 17, 22, 1.4, 1.0), (70, 62, 22, 29, 1.3, 0.4), (101, 112, 11, 15, 1.4, 1.7), (52, -28, 17, 22, 1.4, 0.9),
    (102, -62, 12, 16, 1.2, 2.0), (216, 88, 19, 27, 1.4, 0.3), (196, -24, 12, 15, 1.3, 1.7), (212, -128, 19, 26, 1.3, 2.4), (106, -166, 14, 18, 1.5, 0.6),
    (18, -166, 17, 21, 1.4, 1.2), (-96, -106, 20, 26, 1.3, 0.7), (-62, 104, 13, 17, 1.4, 0.5), (-86, 22, 24, 30, 1.2, 0.2), (232, 190, 30, 38, 1.5, 0.9),
]):
    if survey(np.array([float(x)]), np.array([float(z)]))[0][0] < wide * long * 1.5 + 11:
        print("물건 바위가 길에 가까움", i)
    rock(x, z, wide, high, 40 + i, long, turn)
# 떨어져 나온 돌
for i in range(130):
    spot, across = rng.uniform(0, LENGTH), rng.choice([-1, 1]) * (BANK + 2.4 + rng.exponential(9))
    x, z, _ = beside(spot, across)
    if survey(np.atleast_1d(x), np.atleast_1d(z))[0][0] < BANK + 2:
        continue
    size = rng.uniform(0.3, 1.0) * (2.2 if rng.random() < 0.12 else 1)
    rock(float(x), float(z), size, size * rng.uniform(0.9, 1.5), 300 + i, rng.uniform(1, 1.5), rng.uniform(0, 6), layers=5, around=8, squat=0.3)


def line(points, sag, steps=8):
    """두 기둥 사이에 늘어진 줄"""
    for a, b in zip(points[:-1], points[1:]):
        t = np.linspace(0, 1, steps + 1)[:, None]
        path = np.array(a) * (1 - t) + np.array(b) * t - np.array([0, 1, 0]) * sag * 4 * t * (1 - t)
        for p, q in zip(path[:-1], path[1:]):
            wires.extend([*p, *q])


# 전봇대: 길 오른쪽을 따라간다
POLES = 21
tops = [[], [], []]
for k in range(POLES + 1):
    x, z, turn = beside(LENGTH * (k % POLES) / POLES + 12, -14.2)
    x, z, turn = float(x), float(z), float(turn)
    y = level(x, z)
    if k < POLES:
        things.place(x, y - 0.6, z, turn, tilt=(rng.normal(0, 0.018), rng.normal(0, 0.022)))
        things.tube([[0, 0, 0], [0, 4, 0], [0, 8.4, 0]], [0.15, 0.13, 0.1], WOOD, sides=8)
        things.box([0, 7.7, 0.12], [2.1, 0.13, 0.1], WOOD)
        for a in (-0.95, 0, 0.95):
            things.tube([[a, 7.83, 0.12], [a, 8.0, 0.12]], [0.045, 0.06], (0.5, 0.52, 0.5), sides=6)
    for j, a in enumerate((-0.95, 0, 0.95)):
        tops[j].append([x + math.cos(turn) * a, y + 7.42, z - math.sin(turn) * a])
for row in tops:
    line(row, 0.75)

# 목장 울타리: 왼쪽에 드문드문
for start, end in ((18, 100), (330, 420), (560, 700)):
    posts = []
    for spot in np.arange(start, end, 5.0):
        x, z, turn = beside(spot, 16.5)
        x, z = float(x), float(z)
        y = level(x, z)
        lean = rng.normal(0, 0.05, 2)
        things.place(x, y - 0.3, z, float(turn), tilt=tuple(lean))
        things.box([0, 0, 0], [0.13, 1.62 * rng.uniform(0.92, 1.06), 0.13], np.array(WOOD) * rng.uniform(0.85, 1.35), taper=0.86, skip="u")
        posts.append([x, y, z])
    for up in (0.42, 0.78, 1.14):
        line([[x, y + up, z] for x, y, z in posts], 0.03, 2)

# 풍차와 물탱크: 바람이 불면 날개가 돈다
x, z, turn = beside(92, 21)
x, z = float(x), float(z)
y = level(x, z)
things.place(x, y, z, 0.5)
HIGH = 10.6
legs = [np.array([a * 1.35, -0.4, b * 1.35]) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
head = [np.array([a * 0.16, HIGH, b * 0.16]) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
for a, b in zip(legs, head):
    things.tube([a, b], 0.045, STEEL, sides=4, cap=False)
for t in np.linspace(0.12, 0.9, 6):
    ring = [a + (b - a) * t for a, b in zip(legs, head)]
    after = [a + (b - a) * min(1, t + 0.15) for a, b in zip(legs, head)]
    for i in range(4):
        things.tube([ring[i], ring[(i + 1) % 4]], 0.024, STEEL, sides=4, cap=False)
        things.tube([ring[i], after[(i + 1) % 4]], 0.012, STEEL, sides=3, cap=False)
hub = np.array([0, HIGH + 0.35, 0.55])
things.tube([[0, HIGH, 0], [0, HIGH + 0.5, 0]], 0.09, STEEL, sides=6)
things.tube([[0, HIGH + 0.35, -2.5], hub], 0.05, STEEL, sides=5)
things.quad([0.02, HIGH - 0.15, -2.4], [0.02, HIGH - 0.35, -3.6], [0.02, HIGH + 1.05, -3.6], [0.02, HIGH + 0.85, -2.4], (0.33, 0.1, 0.06), 2)
things.quad([-0.02, HIGH - 0.35, -3.6], [-0.02, HIGH - 0.15, -2.4], [-0.02, HIGH + 0.85, -2.4], [-0.02, HIGH + 1.05, -3.6], (0.33, 0.1, 0.06), 2)
for k in range(18):
    a = k * math.tau / 18
    out, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    twist = np.array([0, 0, 0.16])
    p = [hub + out * 0.55 - side * 0.09 - twist * 0.5, hub + out * 1.7 - side * 0.2 - twist, hub + out * 1.7 + side * 0.2 + twist, hub + out * 0.55 + side * 0.09 + twist * 0.5]
    things.quad(*p, STEEL, 3, 9)
    things.quad(*p[::-1], STEEL, 3, 9)
for r in (0.6, 1.62):
    things.tube([hub + np.array([math.cos(t), math.sin(t), 0]) * r for t in np.linspace(0, math.tau, 25)], 0.018, STEEL, 3, 3, False)
pivot = things.at + things.spin @ hub
axis = things.spin @ np.array([0, 0, 1.0])
things.lathe([4.6, -0.3, 1.2], [[2.3, 0], [2.3, 2.5], [2.3, 2.5], [2.36, 2.5], [2.36, 2.6], [2.36, 2.6], [0.1, 2.95]], np.array(RUST) * 1.15, 2, 28)
things.tube([[0.4, 0.1, 0.2], [2.4, 0.1, 0.8]], 0.05, STEEL, sides=5)

# 버려진 길가 가게: 함석지붕과 처마, 녹슨 드럼통
x, z, turn = beside(472, 19)
x, z = float(x), float(z)
y = level(x, z)
WALL, ROOF, DARK = (0.46, 0.42, 0.34), (0.30, 0.16, 0.10), (0.02, 0.018, 0.016)
things.place(x, y - 0.25, z, float(turn) - math.pi / 2)  # 앞이 길 쪽을 본다
things.box([0, 0, 0], [9.5, 3.5, 6], WALL, 2, skip="ut")
for a in (-3.1, 3.0):
    things.box([a, 1.25, 3.0], [1.7, 1.1, 0.08], DARK, skip="b")
    things.box([a, 1.13, 3.04], [1.9, 0.1, 0.16], WOOD)
things.box([0, 0.2, 3.0], [1.15, 2.3, 0.08], (0.05, 0.035, 0.025), skip="b")
for side in (1, -1):  # 앞뒤로 기운 지붕
    a, b = [-5.1, 3.35, 3.35 * side], [5.1, 3.35, 3.35 * side]
    c, d = [5.1, 4.9, 0], [-5.1, 4.9, 0]
    things.quad(*([a, b, c, d] if side > 0 else [b, a, d, c]), ROOF, 2)
    under = [np.array(p) - [0, 0.07, 0] for p in (a, b, c, d)]
    things.quad(*([under[3], under[2], under[1], under[0]] if side > 0 else [under[2], under[3], under[0], under[1]]), (0.1, 0.07, 0.05), 0)
for side in (1, -1):  # 박공
    things.quad([4.75 * side, 3.5, 3.0 * side], [4.75 * side, 3.5, -3.0 * side], [4.75 * side, 4.85, 0], [4.75 * side, 4.85, 0], WALL, 2)
things.quad([-5.1, 2.62, 6.1], [5.1, 2.62, 6.1], [5.1, 3.3, 3.0], [-5.1, 3.3, 3.0], ROOF, 2)
things.quad([-5.1, 3.24, 3.0], [5.1, 3.24, 3.0], [5.1, 2.56, 6.1], [-5.1, 2.56, 6.1], (0.1, 0.07, 0.05), 0)
for a in (-4.8, -1.6, 1.6, 4.8):
    things.box([a, 0, 5.85], [0.12, 2.62, 0.12], WOOD, skip="u")
for a, b in ((5.8, 4.6), (6.5, 4.9), (6.1, 5.4), (-6.3, 2.2)):
    things.lathe([a, 0.15, b], [[0.29, 0], [0.29, 0.3], [0.31, 0.31], [0.29, 0.32], [0.29, 0.6], [0.31, 0.61], [0.29, 0.62], [0.29, 0.88], [0.29, 0.88], [0.0, 0.88]], np.array(RUST) * rng.uniform(0.8, 1.5), 0, 14)

things.close()
land.wall = things

# ---- 나무와 풀
def free(x, z):
    """물건이 선 자리는 비워 둔다"""
    out = np.ones(len(x), bool)
    for spot, across, r in ((92, 21, 9), (472, 19, 10)):
        a, b, _ = beside(spot, across)
        out &= (x - a) ** 2 + (z - b) ** 2 > r * r
    return out


def grove(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    wet = fbm(x, z, 70, 3)
    kind = np.where(wet > 0.1, np.where(rng.random(n) < 0.75, GUM, MULGA), np.where(rng.random(n) < 0.36, DEAD, MULGA))
    tall = np.choose(kind, [rng.uniform(7, 12.5, n), rng.uniform(4.5, 8, n), rng.uniform(2.6, 4.6, n)])
    keep = (away > BANK + 4 + tall * 0.2) & (rng.random(n) < (0.16 + 0.6 * smooth(wet, 0.05, 0.3)) * smooth(away, 150, 40)) & free(x, z) & (np.abs(across + 14.2) > 3)
    return keep, kind, tall


def tufts(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    clump = fbm(x + 40, z + 11, 26, 3) + rng.normal(0, 0.08, n)
    kind = np.where(clump > 0.12, STRAW, np.where(rng.random(n) < 0.2, BUSH, SPINIFEX))
    tall = np.choose(kind - BUSH, [rng.uniform(0.7, 1.5, n), rng.uniform(0.45, 0.95, n), rng.uniform(0.55, 1.05, n)])
    near = smooth(away, 62, 14) * (0.2 + 0.8 * smooth(clump, -0.22, 0.16))
    keep = (away > BANK + 0.2) & (rng.random(n) < near) & free(x, z)
    # 갓길에도 드문드문 난다
    stray = (away > EDGE + 1.4) & (away <= BANK + 0.2) & (rng.random(n) < 0.05) & (kind != BUSH)
    return keep | stray, kind, np.where(stray, tall * 0.6, tall)


land.scatter(5200, 5.0, grove)
land.trees = len(land.plants)
land.scatter(90000, 1.5, tufts)
kinds = [int(p[0]) for p in land.plants]
print("나무", land.trees, "풀", len(kinds) - land.trees, [kinds.count(k) for k in range(6)])

land.shadow()
plants = land.rows()
land.terrain([EDGE - 0.05, 6.2, 7.8, 9.0, 9.7, 10.3, 10.9, 11.8, 13.5, 17, 23], -1e9, 8.0)
things.store(land)
plan(plants=plants, wires=np.round(np.array(wires) * 50).astype(int).tolist(), pivot=[round(float(v), 3) for v in (*pivot, *axis)])
land.top()
