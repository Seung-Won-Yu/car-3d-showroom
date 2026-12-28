"""길가에 세우는 물건: 상자, 지붕, 기둥, 바위를 한 덩어리로 모으고 햇빛과 그늘을 점마다 적어 둔다.
색은 빛의 세기(0~1), kind는 0~15로 셰이더가 재질을 알아보는 번호다. 자리는 쇼룸과 같다: y가 위."""
import math

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from ground import save

UP = np.array([0.0, 1.0, 0.0])


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


class Solid:
    def __init__(self):
        self.points, self.normals, self.paints, self.kinds, self.faces = [], [], [], [], []
        self.count = 0
        self.place()

    # 이제부터 만드는 것을 놓을 자리. turn은 길의 방향과 같은 각도(0이면 앞이 +z)
    def place(self, x=0.0, y=0.0, z=0.0, turn=0.0, scale=1.0, tilt=(0.0, 0.0)):
        s, c = math.sin(turn), math.cos(turn)
        yaw = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        a, b = tilt
        pitch = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
        roll = np.array([[math.cos(b), -math.sin(b), 0], [math.sin(b), math.cos(b), 0], [0, 0, 1]])
        self.spin, self.at, self.scale = yaw @ pitch @ roll, np.array([x, y, z], float), scale
        return self

    # 점과 면을 그대로 더한다
    def mesh(self, points, faces, normals, paint, kind=0):
        points = np.asarray(points, float)
        n = len(points)
        self.points.append(points * self.scale @ self.spin.T + self.at)
        self.normals.append(unit(np.asarray(normals, float) @ self.spin.T))
        self.paints.append(np.broadcast_to(np.asarray(paint, float), (n, 3)).copy())
        self.kinds.append(np.full(n, kind / 15))
        self.faces.append(np.asarray(faces, int) + self.count)
        self.count += n

    # 네모 한 장. 네 귀퉁이는 바깥에서 보아 반시계 방향. cut보다 크면 잘라서 그늘이 고르게 적히게 한다
    def quad(self, a, b, c, d, paint, kind=0, cut=2.2):
        a, b, c, d = (np.asarray(p, float) for p in (a, b, c, d))
        long = lambda p, q: np.linalg.norm(q - p) * self.scale
        nu = max(1, round(max(long(a, b), long(d, c)) / cut))
        nv = max(1, round(max(long(a, d), long(b, c)) / cut))
        u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
        u, v = u.ravel()[:, None], v.ravel()[:, None]
        points = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
        i = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)).ravel()
        faces = np.concatenate([np.stack([i, i + 1, i + nu + 2], 1), np.stack([i, i + nu + 2, i + nu + 1], 1)])
        normal = np.cross(b - a, d - a) + np.cross(c - b, a - b) + 1e-12
        self.mesh(points, faces, np.repeat(normal[None], len(points), 0), paint, kind)

    # 상자. at은 바닥 가운데, size는 너비 높이 길이. skip은 만들지 않을 면
    def box(self, at, size, paint, kind=0, skip="", cut=2.2, taper=1.0):
        (x, y, z), (w, h, l) = at, np.asarray(size, float) / [2, 1, 2]
        low = [[x + a * w, y, z + b * l] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        high = [[x + a * w * taper, y + h, z + b * l * taper] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        sides = {"b": (1, 0), "l": (2, 1), "f": (3, 2), "r": (0, 3)}  # 뒤, 왼쪽(+x), 앞, 오른쪽
        for name, (i, j) in sides.items():
            if name not in skip:
                self.quad(low[i], low[j], high[j], high[i], paint, kind, cut)
        if "t" not in skip:
            self.quad(high[3], high[2], high[1], high[0], paint, kind, cut)
        if "u" not in skip:
            self.quad(low[0], low[1], low[2], low[3], paint, kind, cut)

    # 길을 따라 늘인 둥근 막대
    def tube(self, path, radius, paint, kind=0, sides=8, cap=True):
        path = np.asarray(path, float)
        radius = np.broadcast_to(np.asarray(radius, float), len(path))
        way = unit(np.gradient(path, axis=0))
        x = unit(np.cross(way, np.where(np.abs(way[:, 1:2]) > 0.9, [[0.0, 0.0, 1.0]], [[0.0, 1.0, 0.0]])))
        y = np.cross(way, x)
        t = np.arange(sides) * math.tau / sides
        ring = np.cos(t)[None, :, None] * x[:, None] + np.sin(t)[None, :, None] * y[:, None]
        points = (path[:, None] + ring * radius[:, None, None]).reshape(-1, 3)
        faces = []
        for k in range(len(path) - 1):
            i = np.arange(sides)
            a, b = k * sides + i, k * sides + (i + 1) % sides
            faces += [np.stack([a, b, b + sides], 1), np.stack([a, b + sides, a + sides], 1)]
        self.mesh(points, np.concatenate(faces), ring.reshape(-1, 3), paint, kind)
        if cap:
            for end, sign in ((0, -1), (len(path) - 1, 1)):
                disk = np.concatenate([path[end][None], path[end] + ring[end] * radius[end]])
                i = np.arange(sides)
                fan = np.stack([np.zeros(sides, int), 1 + i, 1 + (i + 1) % sides], 1)
                self.mesh(disk, fan if sign > 0 else fan[:, ::-1], np.repeat(way[end][None] * sign, sides + 1, 0), paint, kind)

    # 돌려 깎은 모양. rows는 [반지름, 높이]. 꺾인 자리는 두 번 적는다. paints는 줄마다의 색
    def lathe(self, at, rows, paint, kind=0, sides=16):
        rows = np.asarray(rows, float)
        t = np.arange(sides + 1) * math.tau / sides
        r, h = rows.T
        slope = np.stack([np.gradient(h), -np.gradient(r)], 1)
        for k in range(1, len(rows)):  # 같은 자리를 두 번 적은 곳은 양쪽 면의 결을 따로 쓴다
            if np.allclose(rows[k], rows[k - 1]):
                if k > 1:
                    slope[k - 1] = [h[k - 1] - h[k - 2], r[k - 2] - r[k - 1]]
                if k + 1 < len(rows):
                    slope[k] = [h[k + 1] - h[k], r[k] - r[k + 1]]
        points = np.stack([np.outer(r, np.sin(t)), np.repeat(h[:, None], sides + 1, 1), np.outer(r, np.cos(t))], -1).reshape(-1, 3) + at
        normals = np.stack([np.outer(slope[:, 0], np.sin(t)), np.repeat(slope[:, 1:2], sides + 1, 1), np.outer(slope[:, 0], np.cos(t))], -1).reshape(-1, 3)
        faces = []
        for k in range(len(rows) - 1):
            if np.allclose(rows[k], rows[k + 1]):
                continue
            i = k * (sides + 1) + np.arange(sides)
            faces += [np.stack([i, i + 1, i + sides + 2], 1), np.stack([i, i + sides + 2, i + sides + 1], 1)]
        paint = np.asarray(paint, float)
        self.mesh(points, np.concatenate(faces), normals, np.repeat(paint, sides + 1, 0) if paint.ndim > 1 else paint, kind)

    # 격자로 놓인 점들(세로 n × 가로 m)을 이은 매끈한 면. ring이면 가로가 한 바퀴 이어진다
    def sheet(self, grid, paint, kind=0, ring=False):
        n, m = grid.shape[:2]
        j = np.arange(m if ring else m - 1)
        faces = []
        for k in range(n - 1):
            a, b = k * m + j, k * m + (j + 1) % m
            faces += [np.stack([a, b, b + m], 1), np.stack([a, b + m, a + m], 1)]
        faces = np.concatenate(faces)
        points = grid.reshape(-1, 3)
        flat = np.cross(points[faces[:, 1]] - points[faces[:, 0]], points[faces[:, 2]] - points[faces[:, 0]])
        normals = np.zeros_like(points)
        for k in range(3):
            np.add.at(normals, faces[:, k], flat)
        self.mesh(points, faces, normals, paint, kind)

    # ---- 빛

    def close(self):
        """다 만들었으면 하나로 모으고, 빛이 막히는지 물어볼 수 있게 한다"""
        self.points, self.normals, self.paints = (np.concatenate(a) for a in (self.points, self.normals, self.paints))
        self.kinds, self.faces = np.concatenate(self.kinds), np.concatenate(self.faces)
        self.tree = BVHTree.FromPolygons(self.points.tolist(), self.faces.tolist())
        self.reach = self.points[:, 1].max()
        return self

    def sunlight(self, x, y, z, to, climb, soft=0.018, rays=4):
        way = unit([to[0], climb, to[1]])
        side = unit(np.cross(way, UP))
        over = np.cross(side, way)
        jitter = [Vector(unit(way + side * math.cos(a) * soft + over * math.sin(a) * soft)) for a in np.arange(rays) * math.tau / rays + 0.4]
        cast = self.tree.ray_cast
        level = np.ones(len(x))
        for i, p in enumerate(zip(x.tolist(), (y + 0.04).tolist(), z.tolist())):
            if p[1] < self.reach:
                level[i] = sum(cast(p, ray, 160)[0] is None for ray in jitter) / rays
        return level

    # 둘레가 얼마나 트였는지(0~1)
    def open(self, points, normals, reach=5.0, rays=20):
        k = np.arange(rays) + 0.5
        r, t = np.sqrt(k / rays), k * 2.39996
        cone = np.stack([r * np.cos(t), r * np.sin(t), np.sqrt(1 - r * r)], 1)
        side = unit(np.cross(normals, np.where(np.abs(normals[:, 1:2]) > 0.9, [[1.0, 0.0, 0.0]], [[0.0, 1.0, 0.0]])))
        over = np.cross(normals, side)
        cast = self.tree.ray_cast
        level = np.ones(len(points))
        for i, p in enumerate((points + normals * 0.03).tolist()):
            total = 0.0
            for way in (cone[:, :1] * side[i] + cone[:, 1:2] * over[i] + cone[:, 2:] * normals[i]).tolist():
                far = cast(p, way, reach)[3]
                total += 1 if far is None else (far / reach) ** 0.7
            level[i] = total / rays
        return level

    def store(self, land, lit=None, bright=0.0):
        """things.glb로 적는다: _PAINT 색, _LIT 햇빛과 트인 정도와 재질 번호. lit(점, 결)을 주면 해 대신 그 빛을 적는다.
        bright는 아무리 막힌 곳에도 드는 빛. 둘레의 밝은 땅과 물에서 되비치는 몫이다"""
        p, n = self.points, self.normals
        q = p + n * 0.05
        if lit:
            sun = lit(q, n)
        else:
            facing = n @ unit([land.to[0], land.climb, land.to[1]]) > -0.05
            sun = np.zeros(len(p))
            sun[facing] = land.sunlight(q[facing, 0], q[facing, 1] - 0.04, q[facing, 2])
        shade = self.open(p, n)
        # 땅에 가까운 곳은 땅이 빛을 막는다
        shade *= 1 - 0.45 * np.exp(-np.maximum(0, p[:, 1] - land.level(p[:, 0], p[:, 2])) / 0.7) * (n[:, 1] < 0.6)
        shade = bright + (1 - bright) * shade
        save("things", p, self.faces, n, {"_PAINT": np.clip(self.paints, 0, 1), "_LIT": np.stack([sun, shade, self.kinds], 1)})
        print("물건", len(p), "점", len(self.faces), "면")
