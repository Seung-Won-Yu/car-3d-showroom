"""길이 지나는 땅을 만드는 데 네 곳이 같이 쓰는 것: 길까지의 거리, 땅의 높이 그림, 나무 뿌리기, 햇빛과 그늘, 지형과 물건 저장.
좌표는 쇼룸과 같다: y가 위, 출발할 때 앞이 +z, 왼쪽이 +x. 길.json은 src/route.js에서 뽑는다(land.sh 참고)."""
import json
import math
import os
import sys

import bpy
import numpy as np

SOURCE, OUT = sys.argv[sys.argv.index("--") + 1:][:2]
data = json.load(open(SOURCE))
HALF, LENGTH = data["half"], data["length"]
LINE = np.array(data["line"])
RX, RY, RZ, HEAD, ALONG, BEND = LINE.T[:6]
COUNT = len(LINE)
SIN, COS = np.sin(HEAD), np.cos(HEAD)
EDGE = HALF + 0.9  # 길과 갓길이 끝나는 자리


def smooth(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def road_height(spot):
    return np.interp(spot, np.append(ALONG, LENGTH), np.append(RY, RY[0]), period=LENGTH)


def beside(spot, across):
    """길을 따라 spot만큼 가서 왼쪽으로 across만큼 떨어진 자리의 x, z, 길의 방향"""
    spot = np.asarray(spot, float) % LENGTH
    i = np.round(spot / LENGTH * COUNT).astype(int) % COUNT
    ahead = (spot - ALONG[i] + LENGTH / 2) % LENGTH - LENGTH / 2
    return RX[i] + SIN[i] * ahead + COS[i] * across, RZ[i] + COS[i] * ahead - SIN[i] * across, HEAD[i]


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


class Ground:
    # sun은 해가 있는 쪽(src의 그 길 파일에 있는 SUN과 같아야 한다), box는 지형을 만드는 넓이 [x, x, z, z], crowns는 나무 종류마다 (모양, 키에 견준 너비)
    def __init__(self, seed, sun, box, crowns):
        self.rng = np.random.default_rng(seed)
        self.grid = self.rng.random((256, 256))
        self.box, self.crowns = box, crowns
        flat = math.hypot(sun[0], sun[2])
        self.to, self.climb = np.array([sun[0], sun[2]]) / flat, sun[1] / flat
        self.plants, self.trees = [], 0
        self.wall = None  # 그늘을 드리우는 물건
        self.room = lambda spot, across: 0  # 갓길이 넓어진 만큼(m)

    # ---- 잔무늬: 격자에 놓은 난수를 부드럽게 이은 것을 겹친다
    def value(self, x, z):
        i, j = np.floor(x).astype(int), np.floor(z).astype(int)
        u, v = x - i, z - j
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        g = lambda a, b: self.grid[(i + a) % 256, (j + b) % 256]
        return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v - 0.5

    def fbm(self, x, z, size, octaves=4):
        return sum(self.value(x / size * 2 ** k + k * 17.3, z / size * 2 ** k + k * 9.1) * 0.5 ** k for k in range(octaves))

    # ---- 땅의 높이. shape(x, z, away, across, spot, other, base)가 높이를 정한다
    def lay(self, shape):
        self.shape = shape
        X0, X1, Z0, Z1 = self.box
        self.xs, self.zs = np.arange(X0, X1 + 1.0), np.arange(Z0, Z1 + 1.0)
        # 1m 간격의 높이 그림. 기울기와 그림자는 여기서 읽는다
        self.raster = self.height(*(m.ravel() for m in np.meshgrid(self.xs, self.zs, indexing="ij")))[0].reshape(len(self.xs), len(self.zs))
        self.slope = np.gradient(self.raster)

    def height(self, x, z):
        x, z = np.asarray(x, float), np.asarray(z, float)
        away, across, spot, other, base = survey(x, z)
        return self.shape(x, z, away, across, spot, other, base), away, across, spot

    def read(self, field, x, z):
        u, v = np.clip(x - self.box[0], 0, len(self.xs) - 1.001), np.clip(z - self.box[2], 0, len(self.zs) - 1.001)
        i, j = u.astype(int), v.astype(int)
        u, v = u - i, v - j
        return (field[i, j] * (1 - u) + field[i + 1, j] * u) * (1 - v) + (field[i, j + 1] * (1 - u) + field[i + 1, j + 1] * u) * v

    def level(self, x, z):
        return self.read(self.raster, np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float)))

    def normals(self, x, z):
        n = np.stack([-self.read(self.slope[0], x, z), np.ones(len(x)), -self.read(self.slope[1], x, z)], 1)
        return n / np.linalg.norm(n, axis=1, keepdims=True)

    # ---- 나무와 풀: [종류, x, y, z, 키]
    def scatter(self, count, gap, make, root=None):
        """서로 gap보다 가깝지 않게 뿌린다. make는 (x, z)에서 (남길지, 종류, 키)를 정한다. root는 땅에 묻는 깊이를 키에 견준 값(없으면 25cm)"""
        X0, X1, Z0, Z1 = self.box
        x, z = self.rng.uniform(X0 + 12, X1 - 12, count), self.rng.uniform(Z0 + 12, Z1 - 12, count)
        keep, kind, tall = make(x, z)
        x, z, kind, tall = x[keep], z[keep], kind[keep], tall[keep]
        cells = {}
        for i in range(len(x)):
            c = (int(x[i] // gap), int(z[i] // gap))
            close = [j for a in (-1, 0, 1) for b in (-1, 0, 1) for j in cells.get((c[0] + a, c[1] + b), [])]
            if any((x[i] - x[j]) ** 2 + (z[i] - z[j]) ** 2 < gap ** 2 for j in close):
                continue
            cells.setdefault(c, []).append(i)
            self.plants.append([kind[i], x[i], self.level(x[i], z[i])[0] - (0.25 if root is None else root * tall[i]), z[i], tall[i]])

    # ---- 햇빛: 해 쪽으로 가다가 산이나 나무나 물건에 막히는지 본다
    def sunlight(self, x, y, z):
        to, climb = self.to, self.climb
        X0, X1, Z0, Z1 = self.box
        level = np.ones(len(x))
        for t in np.arange(2, 150, 3.0):
            over = self.read(self.raster, x + to[0] * t, z + to[1] * t) - (y + 0.15 + climb * t)
            inside = (x + to[0] * t > X0) & (x + to[0] * t < X1) & (z + to[1] * t > Z0) & (z + to[1] * t < Z1)
            level = np.minimum(level, np.where(inside, 1 - smooth(over, -0.25 - t * 0.012, 0.2 + t * 0.012), 1))
        clear = np.zeros(len(x))
        order = np.argsort(x)
        sorted_x = x[order]
        for kind, px, py, pz, tall in np.array(self.plants[:self.trees]).reshape(-1, 5):
            form, girth_ = self.crowns[int(kind)]
            reach = tall / climb + 3
            wide = girth_ * tall
            ends = sorted((px, px - to[0] * reach))
            i = order[np.searchsorted(sorted_x, ends[0] - wide):np.searchsorted(sorted_x, ends[1] + wide)]
            dx, dz = px - x[i], pz - z[i]
            t = dx * to[0] + dz * to[1]
            side = np.abs(dx * to[1] - dz * to[0])
            up = (y[i] + climb * t - py) / tall
            if form != "cone":
                crown = 1 - ((up - 0.6) / 0.4) ** 2
                girth = wide * np.sqrt(np.clip(crown, 0, 1))
            else:
                girth = wide * np.clip((1 - up) / 0.86, 0, 1) * (up > 0.12)
            chord = np.sqrt(np.clip(girth ** 2 - side ** 2, 0, None))
            # 잎 사이로 새는 빛
            leak = 0.6 + 0.9 * (self.value((x[i] + px) * 2.3, (z[i] + pz) * 2.3 + up * 9) + 0.5)
            if form == "bare":  # 잎이 없는 가지
                chord = chord * 0.3
            trunk = 1.5 * (side < 0.012 * tall) * (up > 0) * (up < 0.3)
            clear[i] += np.where(t > 0.3, chord * leak * 1.15 + trunk, 0)
        level *= np.exp(-clear)
        if self.wall:
            level *= self.wall.sunlight(x, y, z, self.to, self.climb)
        return level

    # 길을 펼친 그림의 점들: 가로가 길을 따라간 거리, 세로가 가운데에서 떨어진 거리(왼쪽이 위)
    def strip(self, wide=2048, tall=64, reach=9.6):
        u = (np.arange(wide) + 0.5) / wide * LENGTH
        v = ((np.arange(tall) + 0.5) / tall * 2 - 1) * reach
        i = np.round(u / LENGTH * COUNT).astype(int) % COUNT
        ahead = (u - ALONG[i] + LENGTH / 2) % LENGTH - LENGTH / 2
        cx, cz = RX[i] + SIN[i] * ahead, RZ[i] + COS[i] * ahead
        x, z = (cx + COS[i] * v[:, None]).ravel(), (cz - SIN[i] * v[:, None]).ravel()
        return x, np.maximum(self.level(x, z), road_height(np.tile(u, tall)) - 0.3), z, (tall, wide)

    def shadow(self):
        x, y, z, size = self.strip()
        light = self.sunlight(x, y, z).reshape(size)
        picture("light", np.repeat(light[..., None] ** 2, 3, 2))  # 제곱해서 그늘을 또렷하게 한다
        return light

    def shine(self, plants):
        """나무마다 해가 드는 정도"""
        middle = plants[:, 2] + plants[:, 4] * 0.55
        return np.minimum(1, self.sunlight(plants[:, 1] + self.to[0] * 3, middle, plants[:, 3] + self.to[1] * 3))

    # ---- 지형: 길을 따라 촘촘한 띠와, 그 바깥을 덮는 성긴 그물
    # low보다 낮은 땅은 만들지 않는다. step은 그물 한 칸(m)
    def terrain(self, offsets, low, step=5.0):
        X0, X1, Z0, Z1 = self.box
        bend = np.convolve(np.concatenate([BEND[-12:], BEND, BEND[:12]]), np.ones(25) / 25, "valid")
        points, faces = [], []
        rows = np.arange(0, COUNT, 2)
        for side in (1, -1):
            start = sum(len(p) for p in points)
            # 굽은 길 안쪽에서는 띠가 겹치지 않게 굽이의 가운데까지만 편다
            room = np.where(BEND[rows] * side > 1e-4, 0.97 / np.maximum(np.abs(bend[rows]), 1e-4), 1e9)
            for offset in offsets:
                at = (EDGE - 0.05 + (offset - offsets[0]) * np.minimum(1, (room - offsets[0]) / (offsets[-1] - offsets[0]))) * side
                points.append(np.stack([RX[rows] + COS[rows] * at, RZ[rows] - SIN[rows] * at], 1))
            n = len(rows)
            for k in range(len(offsets) - 1):
                a = start + k * n + np.arange(n)
                b = start + k * n + (np.arange(n) + 1) % n
                quad = [np.stack([a, b, b + n], 1), np.stack([a, b + n, a + n], 1)]
                faces += quad if side > 0 else [q[:, ::-1] for q in quad]
        band = sum(len(p) for p in points)
        gx, gz = np.arange(X0, X1 + 1, step), np.arange(Z0, Z1 + 1, step)
        mx, mz = (m.ravel() for m in np.meshgrid(gx, gz, indexing="ij"))
        points.append(np.stack([mx, mz], 1))
        cell = band + (np.arange(len(gx) - 1)[:, None] * len(gz) + np.arange(len(gz) - 1)).ravel()
        faces += [np.stack([cell, cell + 1, cell + len(gz) + 1], 1), np.stack([cell, cell + len(gz) + 1, cell + len(gz)], 1)]
        points, faces = np.concatenate(points), np.concatenate(faces)
        x, z = points.T
        ground, away, across, spot = self.height(x, z)
        room = self.room(spot, across) + away * 0
        ground[:band] = np.where(away[:band] < EDGE + 0.02, road_height(spot[:band]) - 0.03, ground[:band])
        y = ground.copy()
        last = offsets[-1]
        y[band:] -= 2.4 * (1 - smooth(away[band:], last - 8, last - 1.5)) + 0.12
        faces = faces[(y[faces] > low).any(1)]
        faces = faces[~((faces >= band).all(1) & (away[faces] < last - 10).all(1))]  # 띠 아래에 숨는 면
        used, faces = np.unique(faces, return_inverse=True)
        faces = faces.reshape(-1, 3)
        x, y, z, ground, away, room = (a[used] for a in (x, y, z, ground, away, room))
        normal = self.normals(x, z)
        # 길가의 띠는 실제 면에서 기울기를 잰다. 1m 그림에서 읽으면 뭉툭해서 무늬가 엉뚱한 쪽으로 입혀진다
        facing = np.zeros((len(x), 3))
        corner = np.stack([x, y, z], 1)
        inner = faces[(used[faces] < band).all(1)]
        flat = np.cross(corner[inner[:, 1]] - corner[inner[:, 0]], corner[inner[:, 2]] - corner[inner[:, 0]])
        for k in range(3):
            np.add.at(facing, inner[:, k], flat)
        flip = np.sign(facing[:, 1:2])
        strip = used < band
        normal[strip] = (facing * flip / np.maximum(np.linalg.norm(facing, axis=1, keepdims=True), 1e-9))[strip]
        sun = self.sunlight(x, ground, z)
        crowd = np.zeros(len(x))
        for kind, px, py, pz, tall in np.array(self.plants[:self.trees]).reshape(-1, 5):
            crowd += np.exp(-((x - px) ** 2 + (z - pz) ** 2) / (0.2 * tall) ** 2 / 2)
        hollow = np.clip((self.level(x + normal[:, 0] * 3, z + normal[:, 2] * 3) - ground) / 3 + 0.2, 0, 1)
        shade = np.exp(-0.42 * crowd) * (1 - 0.4 * hollow * (away - room > EDGE + 0.4))
        if self.wall:
            shade *= self.wall.open(np.stack([x, ground + 0.05, z], 1), normal)
        near = 1 - smooth(away - room, EDGE + 0.2, EDGE + 3.2)
        save("raw", corner, faces, normal, {"_LAND": np.stack([sun, shade, near], 1)})
        print("땅", len(x), "점", len(faces), "면, 높이", round(y.min(), 1), round(ground.max(), 1))

    def rows(self):
        """나무는 [종류, x, y, z, 키, 해]를 정수로 적는다: 자리는 5cm, 키는 10cm, 해는 1/50 단위"""
        plants = np.array(self.plants)
        lit = self.shine(plants)
        order = np.argsort(plants[:, 0], kind="stable")
        rows = np.stack([plants[:, 0], plants[:, 1] * 20, plants[:, 2] * 20, plants[:, 3] * 20, plants[:, 4] * 10, lit * 50], 1)[order]
        return np.round(rows).astype(int).ravel().tolist()

    def top(self):
        """SHOW=1이면 위에서 본 그림을 남긴다"""
        if os.environ.get("SHOW"):
            low, high = np.percentile(self.raster, [1, 99])
            tone = np.clip((self.raster - low) / (high - low + 1e-6), 0, 1) * (0.55 + 0.45 * np.clip(1 - self.slope[0] * self.to[0] - self.slope[1] * self.to[1], 0, 1.6) / 1.6)
            np.save(os.path.join(OUT, "top.npy"), tone[::-1, ::-1].T.astype(np.float32))
            np.save(os.path.join(OUT, "plants.npy"), np.array(self.plants))


# ---- 저장

def picture(name, pixels, quality=84):
    tall, wide = pixels.shape[:2]
    image = bpy.data.images.new(name, wide, tall)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.concatenate([pixels, np.ones((tall, wide, 1))], 2).astype(np.float32).ravel())
    image.filepath_raw = os.path.join(OUT, name + ".webp")
    image.file_format = "WEBP"
    image.save(quality=quality)


def save(name, corner, faces, normal, layers):
    """점과 면과 결을 name.glb로 적는다. layers는 점마다 붙는 세 값"""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.stack([corner[:, 0], -corner[:, 2], corner[:, 1]], 1).tolist(), [], np.asarray(faces).tolist())
    mesh.normals_split_custom_set_from_vertices(np.stack([normal[:, 0], -normal[:, 2], normal[:, 1]], 1).tolist())
    for key, values in layers.items():
        layer = mesh.attributes.new(key, "FLOAT_VECTOR", "POINT")
        layer.data.foreach_set("vector", values.astype(np.float32).ravel())
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    thing = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(thing)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", export_attributes=True, export_materials="NONE", export_texcoords=False, export_animations=False)


def plan(**values):
    json.dump(values, open(os.path.join(OUT, "plan.json"), "w"), separators=(",", ":"))
