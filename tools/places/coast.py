"""바닷가 마을의 땅을 만든다: 언덕을 따라 층층이 선 집, 방파제와 등대, 매어 둔 고깃배.
사용: Blender -b --factory-startup --python tools/places/coast.py -- 길.json 저장할폴더 (land.sh가 부른다)"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np

from ground import EDGE, LENGTH, Ground, beside, plan, road_height, smooth, survey
from solid import Solid

PINE, LEAN, TREE, FLOWER, GRASS, REED = range(6)
SUN = [-0.66, math.tan(math.radians(37)) * 0.83, 0.5]
SEA = -2.0  # 물 높이. src/coast.js의 SEA와 같다
WALL = 4.6  # 길 양옆의 담이 선 자리. src/coast.js의 WALL과 같다
HARBOR = (498, 98)  # 방파제를 따라가는 구간(출발선을 지나 이어진다)
land = Ground(1202, SUN, (-150, 220, -220, 250), {PINE: ("round", 0.3), LEAN: ("round", 0.3), TREE: ("round", 0.36)})
rng, fbm = land.rng, land.fbm
quay = lambda spot: ((np.asarray(spot) % LENGTH) > HARBOR[0]) | ((np.asarray(spot) % LENGTH) < HARBOR[1])

# ---- 바닷가의 선: 마을 앞은 방파제 길을 따라가고, 양쪽 끝은 바다 쪽으로 뻗은 곶이다
_front = np.array([beside(s, -(WALL + 0.62)) for s in np.concatenate([np.arange(HARBOR[0] + 2, LENGTH, 3), np.arange(0, HARBOR[1] - 2, 3)])]).astype(float)
_order = np.argsort(_front[:, 1])
SHORE_Z = np.concatenate([[-400, -260, -190, -150, -125, -108], _front[_order, 1], [_front[_order[-1], 1] + 14, 128, 150, 185, 240, 400]])
SHORE_X = np.concatenate([[-190, -120, -76, -42, -20, -7], _front[_order, 0], [_front[_order[-1], 0] - 1.5, -20, -34, -62, -104, -190]])
shore = lambda z: np.interp(z, SHORE_Z, SHORE_X)


def bare(x, z, away, across, spot, base):
    """집터를 고르기 전의 땅"""
    road = road_height(spot)
    hill = 40 * smooth(x, 92, 205) + 24 * smooth(z, 128, 215) * smooth(x, -70, 30) + 17 * smooth(-z, 122, 200) * smooth(x, -70, 20)
    inland = base + hill * smooth(away, 8, 60) + (fbm(x, z, 60, 3) * 7 + fbm(x + 40, z, 15, 3) * 1.5) * smooth(away, 16, 60)
    ground = road + (inland - road) * smooth(away, WALL + 0.2, 17)
    # 바다로 내려가는 비탈: 마을 앞은 옹벽이라 바로 깊고, 곶은 바위와 모래로 천천히 잠긴다
    out = shore(z) - x
    front = smooth(z, -92, -78) * smooth(z, 104, 92)
    steep = smooth(out, -0.25, 0.9)
    rocky = np.clip((out + 24) / 40, 0, 1) ** 0.8 + fbm(x, z, 11, 3) * 0.24 * smooth(out, -26, -4)
    down = steep * front + np.clip(rocky, 0, 1) * smooth(out, -26, -2) * (1 - front)
    deep = SEA - 2.6 - np.clip(out, 0, 60) * 0.05
    return ground + (deep - ground) * np.clip(down, 0, 1)


# ---- 집터 고르기
class Site:
    def __init__(self, x, z, turn, w, d, floor, kind):
        self.x, self.z, self.turn, self.w, self.d, self.floor, self.kind = float(x), float(z), float(turn), w, d, floor, kind

    def outside(self, x, z):
        """집 둘레까지의 거리. 안이면 음수"""
        dx, dz = x - self.x, z - self.z
        a = np.abs(dx * math.cos(self.turn) - dz * math.sin(self.turn)) - self.w / 2
        b = np.abs(dx * math.sin(self.turn) + dz * math.cos(self.turn)) - self.d / 2
        return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0)

    def rim(self):
        u = np.array([(a, b) for a in (-1, -0.5, 0, 0.5, 1) for b in (-1, 0, 1)])
        c, s = math.cos(self.turn), math.sin(self.turn)
        return self.x + u[:, 0] * self.w / 2 * c + u[:, 1] * self.d / 2 * s, self.z - u[:, 0] * self.w / 2 * s + u[:, 1] * self.d / 2 * c


sites = []


def ground_at(x, z):
    x, z = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float))
    away, across, spot, other, base = survey(x, z)
    return bare(x, z, away, across, spot, base), away


def fits(site, gap):
    x, z = site.rim()
    if (x - shore(z)).min() < 3 or ground_at(x, z)[1].min() < WALL + 1.0:
        return False
    return all(other.outside(x, z).min() > gap and site.outside(*other.rim()).min() > gap for other in sites)


# 길가의 집: 길을 보고 선다. 바다 쪽 내리막에서는 지붕이 눈높이보다 낮은 집만 두어 바다가 보이게 한다
for side in (1, -1):
    spot = 3.0
    while spot < LENGTH - 6:
        w, d = rng.uniform(7.2, 10.5), rng.uniform(5.6, 7.2)
        x, z, turn = beside(spot, side * (WALL + 0.4 + rng.uniform(0.9, 3.0) + d / 2))
        road, soil = float(road_height(spot % LENGTH)), float(ground_at(x, z)[0][0])
        two = rng.random() < (0.55 if quay(spot) else 0.26)
        lower = soil < road - 0.9
        site = Site(x, z, turn - side * math.pi / 2, w, d, soil + 0.2 if lower else min(soil + 0.25, road + 2.4), "flat" if two or rng.random() < 0.25 else "gable")
        site.high = 2 if two and not lower else 1
        if (lower and soil > road - 3.1 and rng.random() < 0.75) or rng.random() < 0.13 or not fits(site, 1.5):
            spot += 2.0
            continue
        sites.append(site)
        spot += w + rng.uniform(1.6, 5.0)
# 차를 세워 두는 출발선 옆의 집은 차를 둘러보는 카메라가 들어가지 않게 뒤로 물린다
for site in sites:
    if 0 < site.x < 14 and 0 < site.z < 16:
        site.x = max(site.x, 9.2 + site.d / 2)
        site.floor = float(ground_at(site.x, site.z)[0][0]) + 0.25
beside_road = len(sites)
# 언덕의 집: 바다를 보고 선다
for _ in range(2600):
    if len(sites) > 96:
        break
    x, z = rng.uniform(8, 128), rng.uniform(-128, 150)
    soil, away = ground_at(x, z)
    if away[0] > 46 or soil[0] < 0.4:
        continue
    turn = -math.pi / 2 + rng.normal(0, 0.16) + (0.5 if z > 90 else 0)
    site = Site(x, z, turn, rng.uniform(6.8, 9.6), rng.uniform(5.4, 6.8), float(soil[0]) + 0.3, "flat" if rng.random() < 0.34 else "gable")
    site.high = 2 if site.kind == "flat" and rng.random() < 0.4 else 1
    if fits(site, 2.6):
        sites.append(site)


def shape(x, z, away, across, spot, other, base):
    ground = bare(x, z, away, across, spot, base)
    for site in sites:
        near = (np.abs(x - site.x) < 11) & (np.abs(z - site.z) < 11)
        if near.any():
            w = 1 - smooth(site.outside(x[near], z[near]), 0.7, 3.0)
            w = w * smooth(away[near], WALL + 0.1, WALL + 1.3)
            ground[near] = ground[near] * (1 - w) + (site.floor - 0.12) * w
    return ground


land.lay(shape)
level = lambda x, z: float(land.level(x, z)[0])

# ---- 물건. 재질 번호는 src/coast.js의 THING과 같다: 0 회벽, 1 돌담, 2 기와, 4 창과 등(색이 밝으면 밤에 켜진다), 5 콘크리트, 6 칠한 쇠,
# 7 등대의 등, 8 초록 옥상, 9 그림을 그린 방파제 벽. 11~13은 물에 떠서 흔들린다: 11 배의 칠, 12 배의 창, 13 집어등
things = Solid()
wires, lamps, halos = [], [], []
WHITES = [(0.68, 0.66, 0.60), (0.70, 0.70, 0.69), (0.64, 0.58, 0.46), (0.44, 0.58, 0.64), (0.68, 0.48, 0.40), (0.52, 0.62, 0.50), (0.70, 0.58, 0.32)]
ROOFS = [(0.045, 0.16, 0.40), (0.045, 0.16, 0.40), (0.50, 0.125, 0.045), (0.36, 0.085, 0.05), (0.10, 0.11, 0.125), (0.04, 0.24, 0.27), (0.58, 0.20, 0.06)]
CEMENT, STONE, FRAME, WOOD = (0.44, 0.43, 0.40), (0.30, 0.285, 0.26), (0.66, 0.66, 0.64), (0.24, 0.15, 0.085)


def glass(r):
    """켜 둔 창이면 밝은 색"""
    if r.random() < 0.42:
        return (0.02, 0.025, 0.03)
    return ((0.95, 0.62, 0.28), (0.9, 0.7, 0.42), (0.72, 0.78, 0.8))[int(r.choice([0, 0, 1, 2]))]


def window(r, face, along, up, wide, high, w, d, y, door=False):
    """face는 f 앞, b 뒤, l 왼쪽(+x), r 오른쪽 벽"""
    s = {"f": 1, "b": -1, "l": 1, "r": -1}[face]
    if not door:
        bar(face, along, up, high, w, d, y)
    paint = (0.10, 0.13, 0.15) if door else glass(r)
    if face in "fb":
        z = d / 2 * s
        for grow, out, color, kind in ((0.08, 0.03, FRAME, 0), (0, 0.05, paint, 4)):
            a, b, q = along - (wide / 2 + grow) * s, along + (wide / 2 + grow) * s, z + out * s
            things.quad([a, y + up - grow, q], [b, y + up - grow, q], [b, y + up + high + grow, q], [a, y + up + high + grow, q], color, kind, 9)
    else:
        x = w / 2 * s
        for grow, out, color, kind in ((0.08, 0.03, FRAME, 0), (0, 0.05, paint, 4)):
            a, b, q = along + (wide / 2 + grow) * s, along - (wide / 2 + grow) * s, x + out * s
            things.quad([q, y + up - grow, a], [q, y + up - grow, b], [q, y + up + high + grow, b], [q, y + up + high + grow, a], color, kind, 9)


def bar(face, along, up, high, w, d, y):
    """미닫이창 가운데의 살"""
    s = {"f": 1, "b": -1, "l": 1, "r": -1}[face]
    out = ((d if face in "fb" else w) / 2 + 0.065) * s
    at = (lambda a, h: [along + a * s, y + up + h, out]) if face in "fb" else (lambda a, h: [out, y + up + h, along - a * s])
    things.quad(at(-0.035, 0), at(0.035, 0), at(0.035, high), at(-0.035, high), FRAME, 0, 9)


def openings(r, w, d, floors):
    for k in range(floors):
        y = k * 2.8 + 0.1
        front = [-w * 0.3, w * 0.3] if k == 0 else [-w * 0.27, w * 0.27]
        for a in front:
            window(r, "f", a, 0.85 if k else 0.55, min(2.1, w * 0.26), 1.25 if k else 1.65, w, d, y)
        if k == 0:
            window(r, "f", 0, 0.02, 1.0, 2.1, w, d, y, door=True)
        for face, reach in (("l", d), ("r", d), ("b", w)):
            if r.random() < 0.8:
                window(r, face, r.uniform(-0.2, 0.2) * reach, 0.95, 1.2, 1.05, w, d, y)


def roof(w, d, y, paint, hip, pitch):
    """기와지붕. hip이면 네 쪽으로 기운다"""
    a, b, over = w / 2 + 0.45, d / 2 + 0.55, 0.13
    top, ridge = y + b * pitch, (a - b * 0.75 if hip else a)
    low = [[-a, y - over, b], [a, y - over, b], [a, y - over, -b], [-a, y - over, -b]]
    left, right = [ridge, top, 0], [-ridge, top, 0]
    things.quad(low[0], low[1], left, right, paint, 2, 3)
    things.quad(low[2], low[3], right, left, paint, 2, 3)
    if hip:
        things.quad(low[1], low[2], left, left, paint, 2, 3)
        things.quad(low[3], low[0], right, right, paint, 2, 3)
    drop = np.array([0, 0.12, 0])
    for p, q in zip(low, low[1:] + low[:1]):  # 처마의 두께
        things.quad(np.array(p) - drop, np.array(q) - drop, q, p, np.array(paint) * 0.6, 0, 9)
    things.quad(*(np.array(p) - drop for p in low[::-1]), (0.34, 0.32, 0.29), 0, 9)
    things.tube([right, left], 0.11, np.array(paint) * 0.7, sides=6)
    return top


def tank(x, y, z, paint):
    things.lathe([x, y, z], [[0.62, 0], [0.66, 0.5], [0.62, 1.0], [0.62, 1.0], [0.3, 1.22], [0.3, 1.22], [0.3, 1.32], [0.3, 1.32], [0, 1.32]], paint, 6, 12)


def house(site, seed):
    r = np.random.default_rng(seed)
    w, d, floors = site.w, site.d, site.high
    wall = np.array(WHITES[r.integers(len(WHITES))]) * r.uniform(0.9, 1.04)
    things.place(site.x, site.floor, site.z, site.turn)
    things.box([0, -3.2, 0], [w + 0.5, 3.3, d + 0.5], CEMENT if r.random() < 0.5 else STONE, 5 if r.random() < 0.5 else 1, skip="u", cut=3)
    high = floors * 2.8 + 0.1
    things.box([0, 0.1, 0], [w, high, d], wall, 0, skip="tu", cut=2.6)
    openings(r, w, d, floors)
    if site.kind == "gable":
        hip = r.random() < 0.55
        paint = np.array(ROOFS[r.integers(len(ROOFS))]) * r.uniform(0.85, 1.12)
        pitch = r.uniform(0.42, 0.56)
        roof(w, d, high + 0.1, paint, hip, pitch)
        if not hip:
            for s in (1, -1):
                peak = [w / 2 * s, high + 0.1 + d / 2 * pitch, 0]
                things.quad([w / 2 * s, high + 0.05, d / 2 * s], [w / 2 * s, high + 0.05, -d / 2 * s], peak, peak, wall, 0, 9)
        if r.random() < 0.5:  # 앞에 덧댄 처마
            things.quad([-w * 0.42, 2.25, d / 2 + 1.5], [w * 0.42, 2.25, d / 2 + 1.5], [w * 0.42, 2.62, d / 2], [-w * 0.42, 2.62, d / 2], paint * 0.9, 2, 3)
            things.quad([w * 0.42, 2.2, d / 2 + 1.5], [-w * 0.42, 2.2, d / 2 + 1.5], [-w * 0.42, 2.57, d / 2], [w * 0.42, 2.57, d / 2], (0.3, 0.29, 0.27), 0, 3)
            for a in (-w * 0.4, w * 0.4):
                things.tube([[a, 0, d / 2 + 1.42], [a, 2.25, d / 2 + 1.42]], 0.045, FRAME, 6, 5, False)
    else:
        top = high + 0.1
        things.quad([-w / 2, top - 0.02, d / 2], [w / 2, top - 0.02, d / 2], [w / 2, top - 0.02, -d / 2], [-w / 2, top - 0.02, -d / 2], (0.045, 0.27, 0.13), 8, 2.6)
        for at, size in (([0, top - 0.05, d / 2 - 0.08], [w, 0.5, 0.16]), ([0, top - 0.05, -d / 2 + 0.08], [w, 0.5, 0.16]), ([w / 2 - 0.08, top - 0.05, 0], [0.16, 0.5, d - 0.32]), ([-w / 2 + 0.08, top - 0.05, 0], [0.16, 0.5, d - 0.32])):
            things.box(at, size, wall * 0.95, 0, skip="u", cut=4)
        a, b = w * r.uniform(-0.34, 0.34), -d * 0.24
        things.box([a, top, b], [1.5, 0.35, 1.5], CEMENT, 5, skip="u", cut=9)
        tank(a, top + 0.35, b, (0.03, 0.14, 0.42) if r.random() < 0.6 else (0.72, 0.47, 0.03))
        if r.random() < 0.6:  # 옥상에 널어 둔 빨래
            y, z = top + 1.75, d * 0.18
            for s in (-1, 1):
                things.tube([[w * 0.36 * s, top, z], [w * 0.36 * s, y, z]], 0.03, FRAME, 6, 5, False)
            along = -w * 0.32
            while along < w * 0.27:
                wide, tall = r.uniform(0.45, 0.95), r.uniform(0.6, 1.15)
                paint = ((0.82, 0.82, 0.8), (0.75, 0.2, 0.16), (0.2, 0.36, 0.62), (0.84, 0.7, 0.3), (0.8, 0.8, 0.82))[r.integers(5)]
                for s in (1, -1):
                    p = [[along, y - tall, z], [along + wide, y - tall, z], [along + wide, y, z], [along, y, z]]
                    things.quad(*(p if s > 0 else [p[1], p[0], p[3], p[2]]), paint, 0, 9)
                along += wide + r.uniform(0.1, 0.4)
        if floors == 2:  # 바깥 계단
            for k in range(9):
                things.box([w / 2 + 0.5, 0.05 + k * 0.31, d / 2 - 0.5 - k * 0.42], [0.95, 0.16, 0.44], CEMENT, 5, cut=9)
            things.box([w / 2 + 0.5, 2.78, -d / 2 + 0.7], [1.0, 0.14, 1.5], CEMENT, 5, cut=9)
            things.tube([[w / 2 + 0.95, 0.95, d / 2 - 0.4], [w / 2 + 0.95, 3.75, -d / 2 + 1.2], [w / 2 + 0.95, 3.75, -d / 2 + 0.1]], 0.03, FRAME, 6, 5, False)


for i, site in enumerate(sites):
    house(site, 7000 + i)

# ---- 길 양옆의 담. 땅이 높으면 돌로 쌓은 옹벽, 낮으면 난간, 비슷하면 낮은 담이다
STEP = 1.5
spots = np.linspace(0, LENGTH, round(LENGTH / STEP) + 1)[:-1]


def band(sel, side, near, far, paint, kind, low, high, foot):
    """길을 따라 선 담. low와 high는 길에서 잰 높이(줄마다 달라도 된다), foot은 바깥쪽이 내려가는 깊이"""
    lane = road_height(spots[sel])
    line = lambda across: np.stack(beside(spots[sel], side * across)[:2], 1)
    a, b = line(near), line(far)
    up = lambda p, y: np.stack([p[:, 0], y, p[:, 1]], 1)
    high = np.broadcast_to(high, len(sel))
    rows = [(up(a, lane + low), up(a, lane + high)), (up(a, lane + high), up(b, lane + high)), (up(b, lane + high), up(b, lane + foot))]
    for low_, high_ in rows:
        grid = np.stack([low_, high_])
        things.sheet(grid if side > 0 else grid[:, ::-1], paint, kind)


def runs(kind):
    """같은 값이 이어지는 구간들. 끝이 이웃과 맞닿게 하나씩 더한다"""
    n = len(kind)
    first = next((i for i in range(n) if kind[i] != kind[i - 1]), 0)
    i = 0
    while i < n:
        j = i
        while j < n and kind[(first + j) % n] == kind[(first + i) % n]:
            j += 1
        yield kind[(first + i) % n], np.arange(first + i, first + j + 1) % n
        i = j


things.place()
for side in (1, -1):
    x, z, _ = beside(spots, side * 9.5)
    rise = np.convolve(np.pad(land.level(x, z) - road_height(spots), 6, "wrap"), np.ones(13) / 13, "valid")
    kind = np.where(rise < -0.9, "rail", np.where(rise > 0.9, "stone", "low")).astype(object)
    if side < 0:
        kind[quay(spots)] = "sea"
    for name, sel in runs(kind):
        if name == "sea":
            band(sel, side, WALL, WALL + 0.42, (0.80, 0.80, 0.77), 9, -0.3, 0.72, SEA - 3.5)
        elif name == "stone":
            band(sel, side, WALL, WALL + 0.5, STONE, 1, -0.3, np.clip(rise[sel] * 0.95, 0.8, 2.5), -0.4)
        elif name == "low":
            band(sel, side, WALL, WALL + 0.3, WHITES[int(rng.integers(3))], 0, -0.3, 0.78, -0.8)
        else:
            band(sel, side, WALL, WALL + 0.35, CEMENT, 5, -0.3, 0.16, -2.6)
            lane = road_height(spots[sel])
            x, z, _ = beside(spots[sel], side * (WALL + 0.17))
            for up in (0.55, 0.98):
                things.tube(np.stack([x, lane + up, z], 1), 0.035, FRAME, 6, 5, False)
            for a, y, b in zip(x[::2], lane[::2], z[::2]):
                things.tube([[a, y + 0.1, b], [a, y + 1.0, b]], 0.045, FRAME, 6, 6, False)

# ---- 전봇대와 가로등
POLES = 19
tops = []
for k in range(POLES):
    spot = LENGTH * (k + 0.5) / POLES  # 차를 세워 두는 출발선은 두 기둥의 한가운데다
    x, z, turn = (float(v) for v in beside(spot, WALL + 0.72))
    y = level(x, z)
    road = float(road_height(spot % LENGTH))
    things.place(x, y - 0.5, z, turn, tilt=(rng.normal(0, 0.012), rng.normal(0, 0.012)))
    high = road - y + 8.3
    things.tube([[0, 0, 0], [0, high * 0.5, 0], [0, high, 0]], [0.17, 0.145, 0.115], (0.50, 0.49, 0.47), 5, 8)
    things.box([0, high - 0.55, 0.13], [1.7, 0.11, 0.09], (0.3, 0.3, 0.3), 6, cut=9)
    if k % 3 == 1:
        things.lathe([0.42, high - 2.1, 0.0], [[0.24, 0], [0.24, 0.75], [0.24, 0.75], [0, 0.8]], (0.42, 0.43, 0.42), 6, 10)
    tops.append([[x + math.cos(turn) * a, road + 7.86, z - math.sin(turn) * a] for a in (-0.7, 0, 0.7)] + [[x, road + 6.4, z]])


def lamp(x, y, z, turn, arm, road):
    """길 위로 뻗은 가로등"""
    things.place(x, y, z, turn)
    things.tube([[0, 0, 0], [arm * 0.5, 0.32, 0], [arm, 0.4, 0]], 0.035, FRAME, 6, 5, False)
    things.box([arm * 1.12, 0.33, 0], [0.62, 0.1, 0.24], (0.36, 0.37, 0.38), 6, cut=9)
    things.quad([arm * 1.12 - 0.26, 0.325, -0.1], [arm * 1.12 + 0.26, 0.325, -0.1], [arm * 1.12 + 0.26, 0.325, 0.1], [arm * 1.12 - 0.26, 0.325, 0.1], (1.0, 0.8, 0.5), 4, 9)
    a, b = x + math.cos(turn) * arm * 1.12, z - math.sin(turn) * arm * 1.12
    lamps.append([a, b, road, 1.0])
    halos.append([a, y + 0.3, b, 2.2, 0])


for k in range(POLES):
    spot = LENGTH * (k + 0.5) / POLES
    if quay(spot):
        continue
    x, z, turn = (float(v) for v in beside(spot, WALL + 0.72))
    lamp(x, float(road_height(spot % LENGTH)) + 5.3, z, turn, -1.7, float(road_height(spot % LENGTH)))
for spot in [*np.arange(512, LENGTH - 10, 24), *np.arange(12, 97, 24)]:
    x, z, turn = (float(v) for v in beside(spot, -(WALL + 0.21)))
    road = float(road_height(spot % LENGTH))
    things.place(x, road + 0.6, z, turn)
    things.tube([[0, 0, 0], [0, 5.0, 0]], [0.075, 0.05], (0.70, 0.71, 0.72), 6, 7, False)
    lamp(x, road + 5.5, z, turn, 1.3, road)


def line(a, b, sag, steps=7):
    t = np.linspace(0, 1, steps + 1)[:, None]
    path = np.array(a) * (1 - t) + np.array(b) * t - np.array([0, 1, 0]) * sag * 4 * t * (1 - t)
    for p, q in zip(path[:-1], path[1:]):
        wires.extend([*p, *q])


for k in range(POLES):
    for a, b in zip(tops[k], tops[(k + 1) % POLES]):
        line(a, b, 0.8)
    # 집으로 들어가는 줄
    x, y, z = tops[k][3]
    for site in sorted(sites, key=lambda s: (s.x - x) ** 2 + (s.z - z) ** 2)[:3]:
        line([x, y, z], [site.x, site.floor + site.high * 2.8, site.z], 0.35, 4)

# ---- 방파제와 등대
def jetty(path, seed, paint):
    r = np.random.default_rng(seed)
    path = np.array(path, float)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    t = np.linspace(0, run[-1], round(run[-1] / 3) + 1)
    x, z = np.interp(t, run, path[:, 0]), np.interp(t, run, path[:, 1])
    for _ in range(4):
        x[1:-1], z[1:-1] = (x[:-2] + x[2:] + 2 * x[1:-1]) / 4, (z[:-2] + z[2:] + 2 * z[1:-1]) / 4
    way = np.stack([np.gradient(x), np.gradient(z)], 1)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    side = np.stack([way[:, 1], -way[:, 0]], 1)  # 왼쪽
    out = np.sign(side[len(t) // 2] @ np.array([-1.0, 0.0])) or 1  # 바깥 바다 쪽
    row = lambda a, y: np.stack([x + side[:, 0] * a * out, np.full(len(t), float(y)), z + side[:, 1] * a * out], 1)
    things.place()
    profile = [(-3.6, SEA - 4), (-2.6, 0.7), (-2.6, 0.7), (1.7, 0.7), (1.7, 0.7), (1.7, 1.6), (1.7, 1.6), (2.4, 1.6), (2.4, 1.6), (4.6, SEA - 4)]
    for (a, p), (b, q) in zip(profile[::2], profile[1::2]):
        grid = np.stack([row(a, p), row(b, q)])
        things.sheet(grid[:, ::-1] if out > 0 else grid, CEMENT, 5)
    end = np.array([x[-1], z[-1]]) - way[-1] * 0.5
    things.lathe([end[0], SEA - 4, end[1]], [[4.6, 0], [4.0, 4.7], [4.0, 4.7], [0, 4.7]], CEMENT, 5, 18)
    # 네 발 달린 콘크리트 블록
    legs = np.array([[0, 1, 0], [0.943, -0.333, 0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]])
    for i in range(1, len(t) - 1):
        for a in (3.4, 5.0):
            if r.random() < 0.18:
                continue
            at = row(a + r.uniform(-0.4, 0.4), 0)[i] + [r.uniform(-1, 1), 0, r.uniform(-1, 1)]
            things.place(at[0], (0.45 if a < 4 else -0.75) + r.uniform(-0.25, 0.25), at[2], r.uniform(0, 6.3), 1, (r.uniform(-1, 1), r.uniform(-1, 1)))
            for leg in legs:
                things.tube([[0, 0, 0], leg * 1.15, leg * 1.22], [0.46, 0.29, 0.06], np.array(CEMENT) * r.uniform(0.85, 1.1), 5, 5, False)
    things.place(end[0], 0.7, end[1])
    things.lathe([0, 0, 0], [[1.9, 0], [1.9, 0.5], [1.9, 0.5], [1.35, 0.5], [1.35, 0.5], [1.0, 6.4], [1.0, 6.4], [1.55, 6.6], [1.55, 6.6], [1.55, 6.85], [1.55, 6.85], [0.75, 6.85]], paint, 6, 20)
    things.lathe([0, 6.85, 0], [[0.62, 0], [0.62, 1.15]], (1.0, 0.9, 0.7), 7, 14)
    things.lathe([0, 8.0, 0], [[0.86, 0], [0.86, 0], [0.8, 0.14], [0.5, 0.5], [0, 0.72]], paint, 6, 16)
    things.tube([[0, 8.7, 0], [0, 9.6, 0]], 0.03, FRAME, 6, 4, False)
    for a in np.arange(10) * math.tau / 10:
        things.tube([[math.sin(a) * 1.48, 6.85, math.cos(a) * 1.48], [math.sin(a) * 1.48, 7.75, math.cos(a) * 1.48]], 0.025, FRAME, 6, 4, False)
    things.tube([[math.sin(a) * 1.48, 7.75, math.cos(a) * 1.48] for a in np.linspace(0, math.tau, 21)], 0.03, FRAME, 6, 4, False)
    things.box([0, 0.5, -1.18], [0.8, 1.9, 0.3], (0.75, 0.75, 0.73), 0, cut=9)
    return [end[0], 0.7 + 7.4, end[1]]


RED, WHITE = (0.52, 0.03, 0.02), (0.82, 0.82, 0.80)
light = jetty([(-16, 121), (-28, 125), (-40, 119), (-43, 106), (-37, 93)], 5, RED)
other = jetty([(-9, -106), (-32, -106), (-56, -94), (-66, -70), (-64, -44), (-58, -24)], 6, WHITE)
halos.append([*light, 5.0, 1])
halos.append([*other, 4.0, 2])


# ---- 고깃배
def boat(x, z, turn, long, wide, stripe, seed, squid=False):
    r = np.random.default_rng(seed)
    things.place(x, SEA, z, turn)
    t = np.linspace(0, 1, 13)
    beam = wide / 2 * np.minimum(1, 0.82 + t * 0.7) * np.sqrt(np.clip(1 - np.clip((t - 0.45) / 0.56, 0, 1) ** 2.4, 0, 1))
    deck = 0.85 + 0.75 * np.clip((t - 0.35) / 0.65, 0, 1) ** 1.8 + 0.12 * (1 - t) ** 2
    zed = (t - 0.5) * long
    row = lambda k, y, push=0.0: np.stack([beam * k, y, zed + push * np.clip((t - 0.5) * 2, 0, 1) ** 2], 1)
    hull = [row(0.55, np.full(13, -0.5), -0.6), row(0.86, np.full(13, 0.02)), row(0.86, np.full(13, 0.02)), row(0.98, deck - 0.34, 0.25), row(0.98, deck - 0.34, 0.25), row(1.0, deck - 0.1, 0.32), row(1.0, deck - 0.1, 0.32), row(1.03, deck + 0.12, 0.4)]
    for k, paint in ((0, (0.30, 0.05, 0.035)), (2, (0.80, 0.80, 0.78)), (4, stripe), (6, (0.82, 0.82, 0.80))):
        for s in (1, -1):
            grid = np.stack([hull[k], hull[k + 1]]) * [s, 1, 1]
            things.sheet(grid[:, ::-1] if s > 0 else grid, paint, 11)
    top = row(0.98, deck - 0.12, 0.36)
    things.sheet(np.stack([top, top * [-1, 1, 1]])[:, ::-1], (0.28, 0.44, 0.40), 11)
    back = [hull[0][0], hull[7][0]]
    things.quad(back[0] * [1, 1, 1], back[0] * [-1, 1, 1], back[1] * [-1, 1, 1], back[1], (0.78, 0.78, 0.76), 11, 9)
    # 조타실
    c, h, base = -long * 0.17, 1.95, float(np.interp(0.33, t, deck)) - 0.12
    a, b = wide * 0.27, long * 0.115
    things.box([0, base, c], [a * 2, h, b * 2], (0.82, 0.83, 0.82), 11, skip="u", cut=9)
    things.box([0, base + h, c + 0.1], [a * 2 + 0.3, 0.1, b * 2 + 0.5], stripe, 11, cut=9)
    lit = (0.9, 0.7, 0.4) if squid else (0.03, 0.04, 0.05)
    y0, y1 = base + 1.0, base + 1.65
    things.quad([-a * 0.86, y0, c + b + 0.02], [a * 0.86, y0, c + b + 0.02], [a * 0.86, y1, c + b + 0.02], [-a * 0.86, y1, c + b + 0.02], lit, 12, 9)
    for s in (1, -1):
        p = [[(a + 0.02) * s, y0, c + b * 0.8 * s], [(a + 0.02) * s, y0, c - b * 0.8 * s], [(a + 0.02) * s, y1, c - b * 0.8 * s], [(a + 0.02) * s, y1, c + b * 0.8 * s]]
        things.quad(*p, lit, 12, 9)
    # 돛대와 줄
    mast = base + h + (2.6 if squid else 1.7)
    things.tube([[0, base + h, c], [0, mast, c]], 0.045, (0.75, 0.75, 0.74), 11, 5, False)
    bow = [0, float(deck[-1]) + 0.9, long * 0.47]
    things.tube([[0, float(deck[-1]), long * 0.47], bow], 0.04, (0.75, 0.75, 0.74), 11, 5, False)
    for end in (bow, [0, base + 1.4, -long * 0.48]):
        things.tube([[0, mast - 0.1, c], end], 0.012, (0.2, 0.2, 0.2), 11, 3, False)
    if squid:  # 집어등을 두 줄로 매단다
        for s in (1, -1):
            rail = [[wide * 0.34 * s, base + 2.75, z_] for z_ in (-long * 0.42, long * 0.36)]
            things.tube(rail, 0.03, (0.7, 0.7, 0.7), 11, 4, False)
            for z_ in np.linspace(rail[0][2] + 0.3, rail[1][2] - 0.3, 11):
                things.lathe([wide * 0.34 * s, base + 2.28, z_], [[0.0, 0], [0.1, 0.08], [0.1, 0.24], [0.03, 0.38]], (0.80, 0.84, 0.86), 13, 6)
        halos.extend([x + math.sin(turn) * u * long, SEA + base + 2.4, z + math.cos(turn) * u * long, 8.5, 3] for u in (-0.32, 0, 0.28))
        lamps.append([x + 3, z, 0.0, 0.7])
    # 뱃전에 매단 타이어와 상자
    for s in (1, -1):
        for u in (-0.3, -0.05, 0.18):
            w = float(np.interp(u + 0.5, t, beam))
            things.tube([[(w + 0.1) * s, 0.42 + 0.26 * math.cos(v), long * u + 0.26 * math.sin(v)] for v in np.linspace(0, math.tau, 8)], 0.09, (0.03, 0.03, 0.03), 11, 3, False)
    for _ in range(4):
        things.box([r.uniform(-0.5, 0.5) * wide * 0.5, float(np.interp(0.72, t, deck)) - 0.12, long * r.uniform(0.08, 0.27)], [0.62, 0.36, 0.44], ((0.05, 0.16, 0.5), (0.62, 0.30, 0.04), (0.55, 0.06, 0.05))[r.integers(3)], 11, cut=9)


BLUE, GREEN, CORAL, SKYBLUE = (0.03, 0.13, 0.42), (0.03, 0.27, 0.19), (0.62, 0.09, 0.05), (0.09, 0.36, 0.52)
FLEET = [(-8.4, -62, 0.0, 9.5, 2.9, BLUE), (-8.7, -48.5, 0.03, 11.5, 3.3, GREEN), (-12.4, -47, 0.05, 9.0, 2.7, CORAL), (-8.3, -20, 3.14, 8.6, 2.7, SKYBLUE), (-8.8, 13, 0.02, 13.0, 3.7, BLUE), (-13.0, 14.5, 0.0, 10.0, 3.0, CORAL),
         (-10.7, 36, 3.1, 9.0, 2.8, GREEN), (-15.8, 57, -0.2, 11.0, 3.2, SKYBLUE), (-31, 41, 0.6, 13.5, 3.8, GREEN), (-44, -14, 2.2, 10.0, 3.0, BLUE), (-20.2, 78, -0.1, 8.6, 2.7, CORAL)]
for i, (x, z, turn, long, wide, stripe) in enumerate(FLEET):
    boat(x, z, turn, long, wide, stripe, 90 + i, squid=i in (4, 8))
# 물에 뜬 선착장
things.place(-8.0, SEA, -34, 0)
things.box([-3.6, -0.3, 0], [9.0, 0.75, 2.6], (0.46, 0.44, 0.40), 11, skip="u")
for a in (-7.4, 0.2):
    things.tube([[a, -3, 1.6], [a, 2.3, 1.6]], 0.16, (0.5, 0.5, 0.5), 5, 8)
# 줄 맞춘 부표
for k in range(26):
    things.place(-34 - (k % 13) * 3.2, SEA - 0.06, -6 - (k // 13) * 9 + rng.normal(0, 0.3), 0)
    things.lathe([0, 0, 0], [[0, -0.2], [0.26, -0.04], [0.3, 0.12], [0.2, 0.32], [0, 0.4]], (0.75, 0.22, 0.03) if k % 4 == 0 else (0.8, 0.8, 0.78), 11, 8)

# ---- 길가의 오징어 덕장과 상자
for start, side in ((26, 1), (548, 1)):
    for row_ in range(2):
        ends = []
        for k in range(3):
            x, z, turn = (float(v) for v in beside(start + k * 3.4, side * (WALL + 1.0 + row_ * 0.9)))
            y = level(x, z)
            things.place(x, y - 0.1, z, turn)
            things.tube([[0, 0, 0], [0, 2.05, 0]], 0.045, WOOD, 0, 5)
            ends.append(np.array([x, y + 1.85, z]))
        for a, b in zip(ends[:-1], ends[1:]):
            line(a, b, 0.05, 2)
            things.place()
            for u in np.linspace(0.08, 0.92, 9):
                p = a + (b - a) * u - [0, 0.05, 0]
                way = (b - a) / np.linalg.norm(b - a)
                paint = np.array([0.66, 0.50, 0.36]) * rng.uniform(0.85, 1.15)
                for w0, w1, h0, h1 in ((0.13, 0.13, 0.0, 0.42), (0.1, 0.03, 0.42, 0.72)):
                    q = [p - way * w1 - [0, h1, 0], p + way * w1 - [0, h1, 0], p + way * w0 - [0, h0, 0], p - way * w0 - [0, h0, 0]]
                    things.quad(*q, paint, 0, 9)
                    things.quad(q[1], q[0], q[3], q[2], paint, 0, 9)

things.close()
land.wall = things


# ---- 나무와 풀
def free(x, z, gap):
    out = x - shore(z) > 2.0
    for site in sites:
        near = (np.abs(x - site.x) < 12) & (np.abs(z - site.z) < 12)
        out[near] &= site.outside(x[near], z[near]) > gap
    return out


def grove(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    wood = fbm(x, z, 50, 3)
    town = smooth(away, 44, 22)
    kind = np.where(rng.random(n) < 0.2 + 0.55 * town, TREE, np.where(rng.random(n) < 0.6, PINE, LEAN))
    tall = np.where(kind == TREE, rng.uniform(3.4, 5.6, n), rng.uniform(7.5, 13.5, n))
    keep = (away > WALL + 2.2) & (ground > 0.6) & (rng.random(n) < np.where(town > 0.5, 0.34, 0.45 + smooth(wood, -0.2, 0.3) * 0.55))
    keep &= ~((away < 17) & (kind != TREE)) & free(x, z, 1.9) & (land.normals(x, z)[:, 1] > 0.7)
    return keep, kind, tall


def tufts(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    clump = fbm(x + 40, z + 11, 9, 3) + rng.normal(0, 0.08, n)
    beach = ground < 0.5
    kind = np.where(beach, REED, np.where((clump > 0.16) & (away < 30), FLOWER, GRASS))
    tall = np.choose(kind - FLOWER, [rng.uniform(0.75, 1.3, n), rng.uniform(0.4, 0.95, n), rng.uniform(0.9, 1.7, n)])
    keep = (away > WALL + 0.75) & (ground > SEA + 0.9) & (rng.random(n) < smooth(away, 70, 16) * (0.35 + 0.65 * smooth(clump, -0.2, 0.2))) & free(x, z, 0.7)
    keep &= ~(quay(spot) & (across < 0) & (away < 12))
    # 담 앞의 좁은 틈에도 난다
    stray = (away > EDGE + 0.06) & (away < WALL - 0.14) & (rng.random(n) < 0.34 * smooth(clump, -0.05, 0.2))
    return keep | stray, np.where(stray & (kind == REED), GRASS, kind), np.where(stray, tall * 0.52, tall)


land.scatter(7000, 3.6, grove)
land.trees = len(land.plants)
land.scatter(76000, 0.8, tufts, root=0.1)
kinds = [int(p[0]) for p in land.plants]
print("나무", land.trees, "풀", len(kinds) - land.trees, [kinds.count(k) for k in range(6)], "집", len(sites), "길가", beside_road)

land.shadow()
plants = land.rows()
land.terrain([EDGE - 0.05, WALL + 0.1, 5.3, 6.4, 8.0, 10.0, 12.5, 16, 20, 25], SEA - 1.4, 5.0)
things.store(land)

# 바다의 깊이(1/10m). 얕은 곳의 물빛과 물가의 거품에 쓴다
gx, gz = np.arange(-120, 13, 4.0), np.arange(-164, 193, 4.0)
mx, mz = (m.ravel() for m in np.meshgrid(gx, gz, indexing="ij"))
depth = np.clip((SEA - land.level(mx, mz)) * 10, -20, 60)
plan(plants=plants, wires=np.round(np.array(wires) * 50).astype(int).tolist(), lamps=[[round(v, 2) for v in row] for row in lamps], halos=[[round(float(v), 2) for v in row] for row in halos],
     light=[round(float(v), 3) for v in light], depth=np.round(depth).astype(int).tolist())
land.top()
