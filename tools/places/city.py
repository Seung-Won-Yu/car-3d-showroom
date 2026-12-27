"""비 갠 밤의 도심을 만든다: 길 양쪽의 건물 자리와 간판, 가로등과 가로수, 머리 위로 지나는 고가 철길.
사용: Blender -b --factory-startup --python tools/places/city.py -- 길.json 저장할폴더 (land.sh가 부른다)
건물의 창과 가게는 src/city.js의 셰이더가 그린다. 여기서는 자리와 크기, 불빛이 땅에 닿는 정도만 정한다."""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np

from ground import EDGE, HALF, LENGTH, Ground, beside, picture, plan, survey
from solid import Solid

ELM, ZELKOVA, HEDGE, BLOOM = range(4)
BOX = (-130, 310, -240, 340)
WALK = 0.15  # 보도의 높이
FRONT = 11.4  # 길 가운데에서 건물 앞까지
RAILWAY = 88.0  # 고가 철길이 지나는 z. src/city.js의 TRAIN과 같다
land = Ground(74, [0.5, 1, 0.5], BOX, {})
rng = land.rng
land.lay(lambda x, z, away, across, spot, other, base: np.where(away > EDGE + 0.03, WALK, 0.0))

# ---- 건물: 한 칸이 1m인 땅에 겹치지 않게 놓는다
taken = np.zeros((BOX[1] - BOX[0], BOX[3] - BOX[2]), bool)
gx, gz = (m.ravel() for m in np.meshgrid(np.arange(BOX[0], BOX[1]) + 0.5, np.arange(BOX[2], BOX[3]) + 0.5, indexing="ij"))
AWAY = survey(gx, gz)[0].reshape(taken.shape)
taken |= AWAY < FRONT - 0.7
taken |= (np.abs(gz - RAILWAY) < 6.5).reshape(taken.shape)
buildings = []  # x, z, 방향, 너비, 높이, 깊이, 생김새, 씨앗. 앞면이 +z를 본다


def footprint(x, z, turn, w, d, grow=0.0):
    u, v = np.meshgrid(np.arange(-w / 2 - grow, w / 2 + grow + 0.01, 0.5), np.arange(-d / 2 - grow, d / 2 + grow + 0.01, 0.5))
    u, v = u.ravel(), v.ravel()
    px, pz = x + u * math.cos(turn) + v * math.sin(turn), z - u * math.sin(turn) + v * math.cos(turn)
    i, j = np.floor(px - BOX[0]).astype(int), np.floor(pz - BOX[2]).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < taken.shape[0]) & (j < taken.shape[1])
    return i[ok], j[ok], ok.all()


def put(x, z, turn, w, h, d, style):
    i, j, whole = footprint(x, z, turn, w, d)
    if not whole or taken[i, j].mean() > 0.012:
        return False
    taken[i, j] = True
    buildings.append([x, z, turn, w, h, d, style, rng.integers(0, 250)])
    return True


faces = []  # 길가 건물의 앞면: x, z, 방향, 너비, 높이
for side in (1, -1):
    spot = 3.0
    while spot < LENGTH - 4:
        w = float(rng.choice([8, 9.5, 11, 13, 15, 18, 21]))
        d = rng.uniform(11, 16)
        x, z, turn = beside(spot + w / 2, side * (FRONT + d / 2))
        turn = float(turn) + (-math.pi / 2 if side > 0 else math.pi / 2)
        h = 3.9 + 3.3 * rng.integers(2, 6 if w < 12 else 11)
        style = int(rng.choice([1, 1, 2, 3])) if h < 24 else int(rng.choice([0, 0, 2, 3]))
        if put(float(x), float(z), turn, w, h, d, style):
            f = turn
            faces.append([float(x) + math.sin(f) * d / 2, float(z) + math.cos(f) * d / 2, f, w, h, style])
            spot += w + (rng.uniform(4, 7) if rng.random() < 0.16 else rng.uniform(0.15, 0.6))
        else:
            spot += 1.5
street = len(buildings)
for w0, count, tall in ((26, 260, (45, 105)), (17, 900, (18, 48))):  # 뒤쪽의 높은 건물
    for _ in range(count):
        x, z = rng.uniform(BOX[0] + 20, BOX[1] - 20), rng.uniform(BOX[2] + 20, BOX[3] - 20)
        w, d = w0 * rng.uniform(0.75, 1.25), w0 * rng.uniform(0.75, 1.15)
        i, j, whole = footprint(x, z, 0, w, d, 3)
        if whole and not taken[i, j].any() and AWAY[i, j].min() < 95:
            put(x, z, rng.integers(0, 4) * math.pi / 2, w, 3.9 + 3.3 * round(rng.uniform(*tall) / 3.3), d, int(rng.choice([0, 0, 2, 3, 4] if w0 > 20 else [0, 2, 3])))
print("물건 건물", street, len(buildings))
halos = []  # 불빛 둘레의 번짐: x, y, z, 크기, 종류(0 가로등, 1 옥상의 붉은 등, 2~4 신호등)
for x, z, turn, w, h, d, style, seed in buildings:
    if h > 58:
        halos.append([x, h + 1.2, z, 2.4, 1])

# ---- 간판. 색 번호는 src/city.js의 TONES와 같다. 불빛은 그 색이 땅에 던지는 빛
TONES = np.array([[1.0, 0.86, 0.82], [0.84, 0.92, 1.0], [0.86, 1.0, 0.88], [1.0, 0.1, 0.07], [0.1, 0.3, 1.0], [0.08, 0.72, 0.3], [1.0, 0.72, 0.08], [1.0, 0.16, 0.5], [0.1, 0.75, 1.0], [1.0, 0.48, 0.14]])
signs = []  # x, y, z, 방향, 너비, 높이, 글자 칸, 색. 칸 0~15는 세로, 16~35는 가로
glow = []  # x, y, z, 앞쪽(x, z), 세기 r g b


def shine(x, y, z, turn, tone, power, both=False):
    color = TONES[tone] * power
    for f in ([turn, turn + math.pi] if both else [turn]):
        glow.append([x, y, z, math.sin(f), math.cos(f), *color])


last = -1
for x, z, turn, w, h, style in faces:
    out, along = np.array([math.sin(turn), math.cos(turn)]), np.array([math.cos(turn), -math.sin(turn)])
    units = max(1, round(w / 5.2))
    for k in range(units):
        at = np.array([x, z]) + along * ((k + 0.5) / units - 0.5) * w + out * 0.14
        if rng.random() < 0.86:
            tone, wide = int(rng.integers(0, 10)), min(4.6, w / units - 0.5)
            word = int(rng.integers(16, 36))
            word = word if word != last else 16 + (word - 15) % 20
            last = word
            signs.append([at[0], 3.62, at[1], turn, wide, wide / 5.02, word, tone])
            shine(at[0], 3.6, at[1], turn, tone, 0.8 * (0.5 if tone > 6 else 1))
        glow.append([at[0], 1.7, at[1], *out, 1.5, 1.2, 0.86])  # 가게에서 새어 나오는 빛
    for edge in (-1, 1):
        if h > 11 and rng.random() < 0.62:
            tall = rng.uniform(2.6, min(5.6, h - 7))
            at = np.array([x, z]) + along * edge * (w / 2 - rng.uniform(0.3, 1.2)) + out * 0.85
            y = rng.uniform(5.2 + tall / 2, max(5.3 + tall / 2, min(h - 1, 12.5) - tall / 2))
            tone = int(rng.integers(0, 10))
            signs.append([at[0], y, at[1], turn + math.pi / 2, tall / 4, tall, int(rng.integers(0, 16)), tone])
            shine(at[0], y, at[1], turn + math.pi / 2, tone, 0.35 * tall / 3 * (0.5 if tone > 6 else 1), True)

# ---- 길가의 물건. 재질 번호: 0 무늬 없음, 2 쇠, 4 스스로 빛나는 것, 5 신호등
things = Solid()
POLE, DARK, CONCRETE = (0.16, 0.17, 0.18), (0.03, 0.032, 0.036), (0.34, 0.335, 0.32)
lamps = []
CROSSINGS = [58, 250, 446, 655]  # 횡단보도. src/city.js와 같다


STAND = 11  # 차를 세워 두고 둘러보는 자리. 출발선에서 이만큼은 차를 가리는 것을 세우지 않는다(m)


def clear_of(spot, points, gap):
    return all(abs((spot - p + LENGTH / 2) % LENGTH - LENGTH / 2) > gap for p in points)


count = round(LENGTH / 27)
for k in range(count):
    for side in (1, -1):
        spot = LENGTH * (k + (0.25 if side > 0 else 0.75)) / count
        if not clear_of(spot, [0], STAND):
            continue
        x, z, turn = (float(v) for v in beside(spot, side * (EDGE + 0.7)))
        turn += -math.pi / 2 if side > 0 else math.pi / 2  # 앞이 길 쪽
        things.place(x, WALK, z, turn)
        things.lathe([0, 0, 0], [[0.17, 0], [0.17, 0.5], [0.17, 0.5], [0.1, 0.62], [0.06, 8.2]], POLE, 2, 10)
        things.tube([[0, 8.0, 0], [0, 8.65, 0.7], [0, 8.8, 1.7], [0, 8.8, 2.9]], [0.055, 0.05, 0.045, 0.045], POLE, 2, 7)
        things.box([0, 8.7, 2.7], [0.3, 0.1, 1.0], POLE, 2)
        things.quad([-0.12, 8.69, 2.25], [0.12, 8.69, 2.25], [0.12, 8.69, 3.15], [-0.12, 8.69, 3.15], (1.0, 0.8, 0.55), 4)
        lamps.append([x + math.sin(turn) * 2.7, 8.7, z + math.cos(turn) * 2.7])
        halos.append([*lamps[-1], 3.4, 0])

for spot in CROSSINGS:  # 신호등
    for side, ahead in ((-1, 3.4), (1, -3.4)):
        x, z, turn = (float(v) for v in beside(spot + ahead, side * (EDGE + 0.35)))
        things.place(x, WALK, z, turn + (0 if side < 0 else math.pi))
        things.tube([[0, 0, 0], [0, 6.4, 0]], [0.12, 0.09], POLE, 2, 8)
        things.tube([[0, 6.1, 0], [4.6, 6.35, 0]], [0.07, 0.05], POLE, 2, 6)
        things.box([4.2, 5.95, 0], [1.32, 0.42, 0.24], DARK, 0)
        for j, color in enumerate(((1.0, 0.05, 0.03), (1.0, 0.5, 0.03), (0.05, 1.0, 0.45))):
            c = np.array([4.62 - j * 0.42, 6.16, -0.13])
            t = np.arange(12) * math.tau / 12
            ring = c + np.stack([np.cos(t) * 0.15, np.sin(t) * 0.15, t * 0], 1)
            face = turn + (0 if side < 0 else math.pi)
            halos.append([x + c[0] * math.cos(face) + c[2] * math.sin(face), WALK + c[1], z - c[0] * math.sin(face) + c[2] * math.cos(face), 1.5, 2 + j])
            things.mesh(np.concatenate([[c], ring]), [[0, 1 + (i + 1) % 12, 1 + i] for i in range(12)], np.tile([0, 0, -1.0], (13, 1)), color, 5 + j)
        things.box([-0.05, 2.5, -0.16], [0.3, 0.62, 0.2], DARK, 0)

for start, end, side in ((14, 48, 1), (110, 128, -1), (330, 392, -1), (470, 520, 1), (560, 620, -1), (700, 760, 1)):  # 보도 난간
    for spot in np.arange(start, end, 2.0):
        a, b = (np.array([float(v) for v in beside(s, side * (EDGE + 0.28))]) for s in (spot, spot + 1.9))
        things.place()
        for up in (0.95, 0.55, 0.3):
            things.tube([[a[0], WALK + up, a[1]], [b[0], WALK + up, b[1]]], 0.026 if up > 0.9 else 0.016, (0.4, 0.42, 0.43), 2, 5, False)
        for p in (a, b):
            things.tube([[p[0], WALK, p[1]], [p[0], WALK + 0.97, p[1]]], 0.03, (0.4, 0.42, 0.43), 2, 5)

for spot, side in ((150, -1), (372, 1), (700, -1)):  # 버스 정류장
    x, z, turn = (float(v) for v in beside(spot, side * (EDGE + 2.2)))
    turn += -math.pi / 2 if side > 0 else math.pi / 2
    things.place(x, WALK, z, turn)
    things.box([0, 2.45, 0], [5.4, 0.12, 1.7], (0.12, 0.13, 0.14), 2)
    things.quad([-2.5, 2.44, -0.6], [2.5, 2.44, -0.6], [2.5, 2.44, 0.6], [-2.5, 2.44, 0.6], (0.75, 0.86, 1.0), 4)
    for a in (-2.55, 0.8, 2.55):
        things.box([a, 0, -0.7], [0.09, 2.45, 0.09], POLE, 2)
    things.box([-0.6, 0.42, -0.35], [2.6, 0.07, 0.42], (0.2, 0.12, 0.06), 0)
    things.box([2.0, 0.25, 0.0], [0.12, 1.95, 1.2], DARK, 0)
    for s in (1, -1):
        corners = [[2.0 + s * 0.065, 0.35, -0.52 * s], [2.0 + s * 0.065, 0.35, 0.52 * s], [2.0 + s * 0.065, 2.1, 0.52 * s], [2.0 + s * 0.065, 2.1, -0.52 * s]]
        things.quad(*corners[::-1], (0.62, 0.8, 1.0), 4)
        glow.append([x + math.cos(turn) * 2.0, 1.4, z - math.sin(turn) * 2.0, math.cos(turn) * s, -math.sin(turn) * s, 0.5, 0.7, 0.95])

for k in range(14):  # 자판기
    x, z, turn, w, h, style = faces[rng.integers(len(faces))]
    a = rng.uniform(-0.4, 0.4) * w
    things.place(x + math.cos(turn) * a + math.sin(turn) * 0.42, WALK, z - math.sin(turn) * a + math.cos(turn) * 0.42, turn)
    tone = [(0.45, 0.03, 0.03), (0.04, 0.12, 0.4), (0.5, 0.5, 0.48)][k % 3]
    things.box([0, 0, 0], [1.0, 1.85, 0.74], tone, 0)
    things.quad([-0.42, 0.85, 0.376], [0.42, 0.85, 0.376], [0.42, 1.72, 0.376], [-0.42, 1.72, 0.376], (0.9, 0.95, 1.0), 4)
    glow.append([x + math.cos(turn) * a + math.sin(turn) * 0.8, 1.2, z - math.sin(turn) * a + math.cos(turn) * 0.8, math.sin(turn), math.cos(turn), 0.5, 0.52, 0.55])

# 고가 철길: 두 줄로 선 기둥 위에 콘크리트 상판
HIGH = 7.6
things.place(0, 0, RAILWAY, math.pi / 2)  # 앞이 +x
start, end = BOX[0] - 60, BOX[1] + 60
things.box([0, HIGH, (start + end) / 2], [8.6, 0.9, end - start], CONCRETE, 1, cut=6)
for side in (1, -1):
    things.box([side * 4.15, HIGH + 0.9, (start + end) / 2], [0.3, 1.0, end - start], np.array(CONCRETE) * 0.8, 1, cut=6)
    things.quad(*[[side * 4.32, HIGH + y, z] for y, z in ((0.18, start), (0.18, end), (0.34, end), (0.34, start))][::side], (0.35, 0.65, 1.0), 4, 40)
for at in np.arange(start + 8, end, 21.0):
    i, j = int(at - BOX[0]), int(RAILWAY - BOX[2])
    if 0 <= i < taken.shape[0] and AWAY[max(0, i - 2):i + 3, j - 5:j + 6].min() < HALF + 1.6:
        continue
    things.box([0, 0, at], [2.0, HIGH - 1.1, 1.7], np.array(CONCRETE) * 0.9, 1)
    things.box([0, HIGH - 1.1, at], [6.6, 1.1, 1.9], CONCRETE, 1)
things.close()

# ---- 불빛이 닿는 정도
lamps, glow = np.array(lamps), np.array(glow)
LAMP = np.array([1.0, 0.78, 0.52])


def light(p, n=None):
    """점마다 가로등과 간판과 가게에서 오는 빛(r, g, b). 고가 밑은 어둡다"""
    out = np.zeros((len(p), 3))
    for a in range(0, len(p), 4000):
        q = p[a:a + 4000]
        d = lamps[None] - q[:, None]
        far = (d ** 2).sum(-1)
        face = d[..., 1] if n is None else np.maximum(0, (d * n[a:a + 4000][:, None]).sum(-1))
        out[a:a + 4000] = ((np.maximum(0, d[..., 1]) ** 4 * face / (far + 1) ** 3.5) * 88).sum(1)[:, None] * LAMP
        d = q[:, None] - glow[None, :, :3]
        far = (d ** 2).sum(-1) + 1.2
        ahead = (d[..., 0] * glow[:, 3] + d[..., 2] * glow[:, 4]) / np.sqrt(far)
        out[a:a + 4000] += (np.maximum(0, ahead)[..., None] ** 0.7 / far[..., None] * glow[:, 5:8] * 2.6).sum(1)
    return out


SCALE = 2.6  # 그림에 적는 가장 밝은 값. src/city.js와 같다
pack = lambda c: np.sqrt(np.clip(c / SCALE, 0, 1))
x, y, z, size = land.strip()
spill = light(np.stack([x, y * 0, z], 1))
picture("light", pack(spill).reshape(*size, 3), 88)

# ---- 가로수와 화단
for k in range(round(LENGTH / 13.5)):
    for side in (1, -1):
        spot = LENGTH * (k + 0.5) / round(LENGTH / 13.5) + rng.uniform(-1, 1)
        x, z, turn = (float(v) for v in beside(spot, side * (EDGE + 1.0)))
        near_lamp = (np.hypot(lamps[:, 0] - x, lamps[:, 2] - z)).min()
        if abs(z - RAILWAY) < 7 or near_lamp < 3.0 or not clear_of(spot, CROSSINGS, 7) or not clear_of(spot, (150, 372, 700), 5) or not clear_of(spot, [0], STAND):
            continue
        land.plants.append([ELM if rng.random() < 0.5 else ZELKOVA, x, WALK - 0.02, z, rng.uniform(5.6, 7.6)])
land.trees = len(land.plants)
for start, end, side in ((60, 84, -1), (180, 236, 1), (262, 320, 1), (400, 436, -1), (530, 556, 1), (630, 650, 1), (770, 826, -1)):
    for spot in np.arange(start, end, 0.85):
        x, z, turn = (float(v) for v in beside(spot, side * (EDGE + 0.75)))
        land.plants.append([BLOOM if rng.random() < 0.3 else HEDGE, x, WALK - 0.05, z, rng.uniform(0.75, 0.95)])
print("나무", land.trees, "풀", len(land.plants) - land.trees)
P = np.array(land.plants)
bright = light(P[:, 1:4] + np.stack([P[:, 4] * 0, P[:, 4] * 0.5, P[:, 4] * 0], 1)).mean(1)
rows = np.stack([P[:, 0], P[:, 1] * 20, P[:, 2] * 20, P[:, 3] * 20, P[:, 4] * 10, np.minimum(50, pack(bright) * 50)], 1)

things.store(land, lit=lambda p, n: pack(light(p, n)).mean(1))
whole = lambda rows, unit: np.round(np.array(rows, float) * np.array(unit)).astype(int).ravel().tolist()
turned = lambda rows, k: [[*r[:k], (r[k] + math.pi) % math.tau - math.pi, *r[k + 1:]] for r in rows]
plan(plants=np.round(rows).astype(int).ravel().tolist(), buildings=whole(turned(buildings, 2), [20, 20, 1000, 20, 20, 20, 1, 1]), signs=whole(turned(signs, 3), [50, 50, 50, 1000, 50, 50, 1, 1]), halos=whole(halos, [50, 50, 50, 10, 1]), street=street)
print("물건 간판", len(signs), "가로등", len(lamps), "가장 밝은 길", round(float(spill.max()), 2), "가운데 밝기", round(float(np.median(spill)), 3))
