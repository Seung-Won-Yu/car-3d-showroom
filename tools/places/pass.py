"""산길의 땅을 만든다: 지형(raw.glb), 길에 드리운 그림자(light.webp), 나무와 가드레일 자리(pass.json).
사용: Blender -b --factory-startup --python tools/places/pass.py -- 길.json 저장할폴더
길.json은 src/route.js에서 뽑는다(land.sh 참고). 좌표는 쇼룸과 같다: y가 위, 출발할 때 앞이 +z, 왼쪽이 +x."""
import json
import math
import os
import sys

import bpy
import numpy as np

SOURCE, OUT = sys.argv[sys.argv.index("--") + 1:]
rng = np.random.default_rng(74)
data = json.load(open(SOURCE))
HALF, LENGTH = data["half"], data["length"]
LINE = np.array(data["line"])
RX, RY, RZ, HEAD, ALONG, BEND = LINE.T[:6]
COUNT = len(LINE)
SIN, COS = np.sin(HEAD), np.cos(HEAD)

SUN = np.array([-0.77, math.tan(math.radians(26)), 0.64])  # 해가 있는 쪽. src/pass.js의 SUN과 같아야 한다
LOW = -46  # 이보다 낮은 땅은 구름에 묻혀 보이지 않는다
BOX = (-110, 245, -235, 240)  # 지형을 만드는 넓이: x, z
EDGE = HALF + 0.9  # 길과 갓길이 끝나는 자리
# 내려다보이는 구간 [시작, 끝](m). 바깥쪽 나무가 시야를 가리지 않게 한다
VIEWS = [(-60, 74), (150, 218), (330, 505), (585, 640)]


def smooth(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


# ---- 잔무늬: 격자에 놓은 난수를 부드럽게 이은 것을 겹친다
GRID = rng.random((256, 256))


def value(x, z):
    i, j = np.floor(x).astype(int), np.floor(z).astype(int)
    u, v = x - i, z - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    g = lambda a, b: GRID[(i + a) % 256, (j + b) % 256]
    return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v - 0.5


def fbm(x, z, size, octaves=4):
    return sum(value(x / size * 2 ** k + k * 17.3, z / size * 2 ** k + k * 9.1) * 0.5 ** k for k in range(octaves))


# ---- 땅의 높이

# 점마다 길까지의 거리, 길 가운데에서 왼쪽으로 떨어진 거리, 가장 가까운 자리, 다른 굽이까지의 거리, 길 높이를 이은 면
def survey(x, z):
    n = len(x)
    away, across, spot, other, base = (np.empty(n) for _ in range(5))
    for a in range(0, n, 4000):
        s = slice(a, a + 4000)
        dx, dz = x[s, None] - RX, z[s, None] - RZ
        far = dx * dx + dz * dz
        i = far.argmin(1)
        row = np.arange(len(i))
        ahead = dx[row, i] * SIN[i] + dz[row, i] * COS[i]
        across[s] = dx[row, i] * COS[i] - dz[row, i] * SIN[i]
        away[s] = np.sqrt(far[row, i])
        spot[s] = ALONG[i] + ahead
        gap = np.abs(ALONG[None] - ALONG[i][:, None])
        gap = np.minimum(gap, LENGTH - gap)
        other[s] = np.sqrt(np.where(gap > 62, far, 1e9).min(1))
        weight = 1 / (far + 6) ** 2
        base[s] = (weight * RY).sum(1) / weight.sum(1)
    return away, across, spot, other, base


def road_height(spot):
    return np.interp(spot, np.append(ALONG, LENGTH), np.append(RY, RY[0]), period=LENGTH)


def height(x, z):
    x, z = np.asarray(x, float), np.asarray(z, float)
    away, across, spot, other, base = survey(x, z)
    road = road_height(spot)
    base = road + (base - road) * smooth(away, 5, 17)
    inside = across > 0
    open_side = smooth(other, 21, 46)  # 굽이와 굽이 사이에서는 두 길을 곧게 잇는다
    past = np.maximum(0, away - EDGE)
    steep = 0.75 + 0.75 * np.clip(fbm(spot, across * 0, 34, 2) * 2 + 0.5, 0, 1)
    rise = 3.6 * steep * smooth(past, 0.4, 5) + 0.38 * np.maximum(0, past - 4)
    fall = 0.3 * past + 0.24 * np.maximum(0, past - 3) + 0.0016 * past ** 2
    shape = np.where(inside, rise, -fall) * open_side
    rough = fbm(x, z, 46) * 12 * smooth(away, 9, 34) + fbm(x + 90, z, 9, 3) * 1.5 * smooth(away, EDGE + 0.6, EDGE + 5)
    ditch = -0.2 * np.exp(-((past - 0.55) / 0.35) ** 2) * inside
    return base + shape + rough + ditch, away, across, spot


# 1m 간격의 높이 그림. 기울기와 그림자는 여기서 읽는다.
X0, X1, Z0, Z1 = BOX
xs, zs = np.arange(X0, X1 + 1.0), np.arange(Z0, Z1 + 1.0)
RASTER = height(*(m.ravel() for m in np.meshgrid(xs, zs, indexing="ij")))[0].reshape(len(xs), len(zs))
SLOPE = np.gradient(RASTER)


def read(field, x, z):
    u, v = np.clip(x - X0, 0, len(xs) - 1.001), np.clip(z - Z0, 0, len(zs) - 1.001)
    i, j = u.astype(int), v.astype(int)
    u, v = u - i, v - j
    return (field[i, j] * (1 - u) + field[i + 1, j] * u) * (1 - v) + (field[i, j + 1] * (1 - u) + field[i + 1, j + 1] * u) * v


def normals(x, z):
    n = np.stack([-read(SLOPE[0], x, z), np.ones(len(x)), -read(SLOPE[1], x, z)], 1)
    return n / np.linalg.norm(n, axis=1, keepdims=True)


# ---- 가드레일: 산 쪽 비탈이 막아 주지 않는 곳에 세운다
def rails(side):
    at = 9.5 * side
    bank = read(RASTER, RX + COS * at, RZ - SIN * at) - RY
    need = bank < 1.3
    # 짧게 끊긴 곳은 잇고, 짧은 토막은 없앤다
    for keep, span in ((True, 26), (False, 16)):
        runs = np.flatnonzero(need != np.roll(need, 1))
        for a, b in zip(runs, np.append(runs[1:], runs[0] + COUNT) if len(runs) else []):
            if need[a] != keep and b - a < span:
                need[np.arange(a, b) % COUNT] = keep
    runs = np.flatnonzero(need != np.roll(need, 1))
    if not len(runs):
        return [[0, COUNT]] if need[0] else []
    ends = np.append(runs[1:], runs[0] + COUNT)
    return [[int(a), int(b)] for a, b in zip(runs, ends) if need[a]]


RAILS = {"left": rails(1), "right": rails(-1)}

# ---- 나무와 풀: [종류, x, y, z, 키, 해가 드는 정도]
FIR, PINE, LARCH, MAPLE, REED, SCRUB = range(6)
plants = []


def in_view(spot):
    spot = (spot + LENGTH / 2) % LENGTH - LENGTH / 2
    return np.any([(spot > a) & (spot < b) | (spot + LENGTH > a) & (spot + LENGTH < b) for a, b in VIEWS], axis=0)


def scatter(count, gap, make):
    """서로 gap보다 가깝지 않게 뿌린다. make는 (x, z)에서 (남길지, 종류, 키, gap 배수)를 정한다."""
    x, z = rng.uniform(X0 + 12, X1 - 12, count), rng.uniform(Z0 + 12, Z1 - 12, count)
    keep, kind, tall = make(x, z)
    x, z, kind, tall = x[keep], z[keep], kind[keep], tall[keep]
    cells = {}
    for i in range(len(x)):
        c = (int(x[i] // gap), int(z[i] // gap))
        close = [j for a in (-1, 0, 1) for b in (-1, 0, 1) for j in cells.get((c[0] + a, c[1] + b), [])]
        if any((x[i] - x[j]) ** 2 + (z[i] - z[j]) ** 2 < gap ** 2 for j in close):
            continue
        cells.setdefault(c, []).append(i)
        plants.append([kind[i], x[i], read(RASTER, x[i:i + 1], z[i:i + 1])[0] - 0.25, z[i], tall[i]])


def forest(x, z):
    ground, away, across, spot = height(x, z)
    n = len(x)
    patch = fbm(x, z, 60, 3)
    kind = np.where(patch + rng.normal(0, 0.12, n) > 0.13, LARCH, np.where(rng.random(n) < 0.6, FIR, PINE))
    kind = np.where((rng.random(n) < 0.34) & (away < 30), MAPLE, kind)
    tall = np.where(kind == MAPLE, rng.uniform(5.5, 9.5, n), rng.uniform(9, 17, n))
    # 길에 가까울수록 작은 나무가 선다. 내려다보이는 곳에서는 꼭대기가 길보다 낮은 나무만 남긴다
    tall *= 0.7 + 0.3 * smooth(away, 8, 22)
    clear = ~in_view(spot) | (across > 0) | (ground + tall < road_height(spot) + 0.2) | (rng.random(n) < 0.07)
    keep = (away > 6.6 + tall * 0.08) & (ground > LOW + 12) & clear & (rng.random(n) < 0.35 + 0.65 * smooth(away, 60, 24))
    return keep, kind, tall


def verge(x, z):
    ground, away, across, spot = height(x, z)
    n = len(x)
    reeds = fbm(x + 40, z + 11, 22, 2) + 0.12 * in_view(spot) + rng.normal(0, 0.07, n) > 0.04
    kind = np.where(reeds, REED, SCRUB)
    tall = np.where(reeds, rng.uniform(1.25, 2.1, n), rng.uniform(0.7, 1.35, n))
    # 가파른 바위에는 드문드문 난다
    room = 0.25 + 0.75 * smooth(normals(x, z)[:, 1], 0.68, 0.86)
    keep = (away > EDGE + 0.6 + 0.2 * tall) & (rng.random(n) < smooth(away, 17, 7) * room) & (away < 17)
    return keep, kind, tall


scatter(15000, 4.1, forest)
trees = len(plants)
scatter(60000, 1.15, verge)
PLANTS = np.array(plants)
print("나무", trees, "풀", len(plants) - trees, [int((PLANTS[:, 0] == k).sum()) for k in range(6)])

# ---- 햇빛: 해 쪽으로 가다가 산이나 나무에 막히는지 본다
ROUND = {FIR: 0.17, PINE: 0.15, LARCH: 0.15, MAPLE: 0.21}
flat = math.hypot(SUN[0], SUN[2])
TO = np.array([SUN[0], SUN[2]]) / flat
CLIMB = SUN[1] / flat


def sunlight(x, y, z):
    level = np.ones(len(x))
    for t in np.arange(2, 150, 3.0):
        over = read(RASTER, x + TO[0] * t, z + TO[1] * t) - (y + 0.15 + CLIMB * t)
        inside = (x + TO[0] * t > X0) & (x + TO[0] * t < X1) & (z + TO[1] * t > Z0) & (z + TO[1] * t < Z1)
        level = np.minimum(level, np.where(inside, 1 - smooth(over, -0.25 - t * 0.012, 0.2 + t * 0.012), 1))
    clear = np.zeros(len(x))
    order = np.argsort(x)
    sorted_x = x[order]
    for kind, px, py, pz, tall in PLANTS[:trees]:
        reach = tall / CLIMB + 3
        wide = ROUND[int(kind)] * tall
        ends = sorted((px, px - TO[0] * reach))
        i = order[np.searchsorted(sorted_x, ends[0] - wide):np.searchsorted(sorted_x, ends[1] + wide)]
        dx, dz = px - x[i], pz - z[i]
        t = dx * TO[0] + dz * TO[1]
        side = np.abs(dx * TO[1] - dz * TO[0])
        up = (y[i] + CLIMB * t - py) / tall
        if kind == MAPLE:
            crown = 1 - ((up - 0.6) / 0.4) ** 2
            girth = wide * np.sqrt(np.clip(crown, 0, 1))
        else:
            girth = wide * np.clip((1 - up) / 0.86, 0, 1) * (up > 0.12)
        chord = np.sqrt(np.clip(girth ** 2 - side ** 2, 0, None))
        # 잎 사이로 새는 빛
        leak = 0.6 + 0.9 * (value((x[i] + px) * 2.3, (z[i] + pz) * 2.3 + up * 9) + 0.5)
        trunk = 1.5 * (side < 0.012 * tall) * (up > 0) * (up < 0.3)
        clear[i] += np.where(t > 0.3, chord * leak * 1.15 + trunk, 0)
    return level * np.exp(-clear)


# 길을 펼친 그림: 가로가 길을 따라간 거리, 세로가 가운데에서 떨어진 거리(왼쪽이 위)
WIDE, TALL, REACH = 2048, 64, 9.6
u = (np.arange(WIDE) + 0.5) / WIDE * LENGTH
v = ((np.arange(TALL) + 0.5) / TALL * 2 - 1) * REACH
i = np.round(u / LENGTH * COUNT).astype(int) % COUNT
ahead = (u - ALONG[i] + LENGTH / 2) % LENGTH - LENGTH / 2
cx, cz = RX[i] + SIN[i] * ahead, RZ[i] + COS[i] * ahead
gx, gz = (cx + COS[i] * v[:, None]).ravel(), (cz - SIN[i] * v[:, None]).ravel()
light = sunlight(gx, np.maximum(read(RASTER, gx, gz), road_height(np.tile(u, TALL)) - 0.3), gz).reshape(TALL, WIDE)
image = bpy.data.images.new("light", WIDE, TALL)
image.colorspace_settings.name = "Non-Color"
image.pixels.foreach_set(np.repeat(light[..., None], 4, 2).astype(np.float32).ravel())
image.filepath_raw = os.path.join(OUT, "light.webp")
image.file_format = "WEBP"
image.save(quality=84)

middle = PLANTS[:, 2] + PLANTS[:, 4] * 0.55
lit = np.minimum(1, sunlight(PLANTS[:, 1] + TO[0] * 3, middle, PLANTS[:, 3] + TO[1] * 3))

# ---- 지형: 길을 따라 촘촘한 띠와, 그 바깥을 덮는 성긴 그물
OFFSETS = [EDGE - 0.05, 4.95, 5.4, 6.0, 6.9, 8.1, 9.7, 12, 15, 19]
bend = np.convolve(np.concatenate([BEND[-12:], BEND, BEND[:12]]), np.ones(25) / 25, "valid")
points, faces = [], []
rows = np.arange(0, COUNT, 2)
for side in (1, -1):
    start = sum(len(p) for p in points)
    # 굽은 길 안쪽에서는 띠가 겹치지 않게 굽이의 가운데까지만 편다
    room = np.where(BEND[rows] * side > 1e-4, 0.97 / np.maximum(np.abs(bend[rows]), 1e-4), 1e9)
    for offset in OFFSETS:
        at = (EDGE - 0.05 + (offset - OFFSETS[0]) * np.minimum(1, (room - OFFSETS[0]) / (OFFSETS[-1] - OFFSETS[0]))) * side
        points.append(np.stack([RX[rows] + COS[rows] * at, RZ[rows] - SIN[rows] * at], 1))
    n = len(rows)
    for k in range(len(OFFSETS) - 1):
        a = start + k * n + np.arange(n)
        b = start + k * n + (np.arange(n) + 1) % n
        quad = [np.stack([a, b, b + n], 1), np.stack([a, b + n, a + n], 1)]
        faces += quad if side > 0 else [q[:, ::-1] for q in quad]
band = sum(len(p) for p in points)
STEP = 5.0
gx, gz = np.arange(X0, X1 + 1, STEP), np.arange(Z0, Z1 + 1, STEP)
mx, mz = (m.ravel() for m in np.meshgrid(gx, gz, indexing="ij"))
points.append(np.stack([mx, mz], 1))
cell = band + (np.arange(len(gx) - 1)[:, None] * len(gz) + np.arange(len(gz) - 1)).ravel()
faces += [np.stack([cell, cell + 1, cell + len(gz) + 1], 1), np.stack([cell, cell + len(gz) + 1, cell + len(gz)], 1)]
points, faces = np.concatenate(points), np.concatenate(faces)
x, z = points.T
ground, away, across, spot = height(x, z)
ground[:band] = np.where(away[:band] < EDGE + 0.02, road_height(spot[:band]) - 0.03, ground[:band])
y = ground.copy()
y[band:] -= 2.4 * (1 - smooth(away[band:], 11, 17.5)) + 0.12
faces = faces[(y[faces] > LOW).any(1)]
faces = faces[~((faces >= band).all(1) & (away[faces] < 9).all(1))]  # 띠 아래에 숨는 면
used, faces = np.unique(faces, return_inverse=True)
faces = faces.reshape(-1, 3)
x, y, z, ground, away = (a[used] for a in (x, y, z, ground, away))
normal = normals(x, z)
# 길가의 띠는 실제 면에서 기울기를 잰다. 1m 그림에서 읽으면 뭉툭해서 무늬가 엉뚱한 쪽으로 입혀진다
facing = np.zeros((len(x), 3))
corner = np.stack([x, y, z], 1)
inner = faces[(used[faces] < band).all(1)]
flat_ = np.cross(corner[inner[:, 1]] - corner[inner[:, 0]], corner[inner[:, 2]] - corner[inner[:, 0]])
for k in range(3):
    np.add.at(facing, inner[:, k], flat_)
flip = np.sign(facing[:, 1:2])
strip = used < band
normal[strip] = (facing * flip / np.maximum(np.linalg.norm(facing, axis=1, keepdims=True), 1e-9))[strip]
sun = sunlight(x, ground, z)
crowd = np.zeros(len(x))
for kind, px, py, pz, tall in PLANTS[:trees]:
    crowd += np.exp(-((x - px) ** 2 + (z - pz) ** 2) / (0.2 * tall) ** 2 / 2)
shade = np.exp(-0.42 * crowd) * (1 - 0.4 * np.clip((read(RASTER, x + normal[:, 0] * 3, z + normal[:, 2] * 3) - ground) / 3 + 0.2, 0, 1) * (away > EDGE + 0.4))
near = 1 - smooth(away, EDGE + 0.2, EDGE + 3.2)

mesh = bpy.data.meshes.new("land")
mesh.from_pydata(np.stack([x, -z, y], 1).tolist(), [], faces.tolist())
mesh.normals_split_custom_set_from_vertices(np.stack([normal[:, 0], -normal[:, 2], normal[:, 1]], 1).tolist())
layer = mesh.attributes.new("_LAND", "FLOAT_VECTOR", "POINT")
layer.data.foreach_set("vector", np.stack([sun, shade, near], 1).astype(np.float32).ravel())
thing = bpy.data.objects.new("land", mesh)
for o in list(bpy.data.objects):
    if o is not thing:
        bpy.data.objects.remove(o)
bpy.context.scene.collection.objects.link(thing)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "raw.glb"), export_format="GLB", export_attributes=True, export_materials="NONE", export_texcoords=False, export_animations=False)

# 나무는 [종류, x, y, z, 키, 해]를 정수로 적는다: 자리는 5cm, 키는 10cm, 해는 1/50 단위
order = np.argsort(PLANTS[:, 0], kind="stable")
rows = np.stack([PLANTS[:, 0], PLANTS[:, 1] * 20, PLANTS[:, 2] * 20, PLANTS[:, 3] * 20, PLANTS[:, 4] * 10, lit * 50], 1)[order]
json.dump({"rails": RAILS, "plants": np.round(rows).astype(int).ravel().tolist()}, open(os.path.join(OUT, "pass.json"), "w"), separators=(",", ":"))
print("땅", len(x), "점", len(faces), "면, 높이", round(y.min(), 1), round(ground.max(), 1), "가드레일", RAILS, "그늘", round(float(light[24:40].mean()), 2))
if os.environ.get("SHOW"):  # 위에서 본 그림
    tone = np.clip((RASTER + 30) / 90, 0, 1) * (0.55 + 0.45 * np.clip(1 - SLOPE[0] * TO[0] - SLOPE[1] * TO[1], 0, 1.6) / 1.6)
    np.save(os.path.join(OUT, "top.npy"), tone[::-1, ::-1].T.astype(np.float32))
    np.save(os.path.join(OUT, "plants.npy"), PLANTS)
