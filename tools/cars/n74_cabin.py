"""현대 N 비전 74의 실내. 받은 모델은 속이 비어 있어서 공개된 실내 사진을 보고 만든다.
좌표는 쇼룸과 같다(왼쪽 +x, 위 +y, 앞 +z). carkit은 (x, -z, y)로 받으므로 at으로 바꿔 넘긴다."""
import math

import bpy
import numpy as np
from carkit import MATS, beam, loft, rbox, revolve, rounded, smooth_path, stick, tube
from mathutils import Matrix, Vector

MATS.update({
    "suede": ((0.030, 0.032, 0.037), 0.0, 0.95), "panel": ((0.070, 0.073, 0.080), 0.0, 0.85), "carbon": ((1, 1, 1), 0.0, 0.32),
    "alu": ((0.36, 0.37, 0.39), 1.0, 0.42), "alu_dark": ((0.10, 0.10, 0.108), 1.0, 0.45), "plastic": ((0.014, 0.014, 0.015), 0.0, 0.55),
    "bare": ((0.050, 0.050, 0.054), 0.5, 0.55), "cage": ((0.020, 0.020, 0.022), 0.4, 0.38), "accent": ((0.10, 0.36, 0.56), 0.0, 0.5),
    "belt": ((0.022, 0.023, 0.026), 0.0, 0.8), "red": ((0.42, 0.012, 0.010), 0.0, 0.4), "screen": ((0.006, 0.008, 0.010), 0.0, 0.1),
    "seam": ((0.010, 0.010, 0.011), 0.0, 0.9), "screen_dim": ((0.09, 0.14, 0.17), 0.0, 0.4),
})
USED = "suede panel carbon alu alu_dark plastic bare cage accent belt red screen screen_ui screen_dim seam mirror".split()

at = lambda x, y, z: (x, -z, y)
box = lambda size, p, mat, bevel=0.004, seg=2, rot=(0, 0, 0): rbox((size[0], size[2], size[1]), at(*p), mat, bevel, seg, rot)  # size: 너비, 높이, 길이


def slab(outline, x0, x1, mat, angle=30):
    """옆에서 본 (z, y) 모양을 x0에서 x1까지 민다."""
    return loft([[at(x, y, z) for z, y in outline] for x in (x0, x1)], mat, angle=angle)


def bolt(p, mat="alu_dark", r=0.0055, normal=(0, 1, 0)):
    return stick(revolve([(0.0001, 0.003), (r * 0.6, 0.003), (r, 0.0015), (r, 0)], mat, 10, axis="z"), at(*p), at(*normal), along=(0.3, 0.9, 0.2))


def word(text, size, p, mat):
    """운전자를 마주 보는 글자."""
    curve = bpy.data.curves.new("word", "FONT")
    curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = text, size, "CENTER", "CENTER", 3
    o = bpy.data.objects.new("word", curve)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    mesh.transform(Matrix.Translation(at(*p)) @ Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0))).to_4x4())
    mesh.materials.clear()
    from carkit import material
    mesh.materials.append(material(mat))
    made = bpy.data.objects.new("word", mesh)
    bpy.context.scene.collection.objects.link(made)
    return made


def ribbon(points, normals, width, mat, thick=0.003):
    """면을 따라 눕는 띠(안전벨트)."""
    rings = []
    for i, (p, n) in enumerate(zip(points, normals)):
        t = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        side = t.cross(n).normalized() * width / 2
        rings.append([p - side, p + side, p + side + n * thick, p - side + n * thick])
    return loft(rings, mat, angle=60)


# ---- 대시보드

def dashboard():
    pad = smooth_path([(1.04, 0.70, 0), (1.04, 0.886, 0), (0.90, 0.892, 0), (0.70, 0.882, 0), (0.62, 0.866, 0), (0.594, 0.846, 0), (0.600, 0.822, 0), (0.70, 0.812, 0)], 5)
    face = smooth_path([(0.82, 0.808, 0), (0.625, 0.808, 0), (0.590, 0.775, 0), (0.584, 0.725, 0), (0.602, 0.665, 0), (0.640, 0.618, 0), (0.72, 0.600, 0), (0.82, 0.598, 0)], 5)
    flat = lambda path: [(p[0], p[1]) for p in path]
    parts = [slab(flat(pad), -0.765, 0.765, "suede"), slab(flat(face), -0.795, 0.09, "carbon"), slab([(0.68, 0.82), (0.70, 0.72), (0.76, 0.64), (0.90, 0.60), (0.90, 0.82)], 0.09, 0.795, "plastic")]
    parts.append(slab([(0.80, 0.605), (0.80, 0.590), (1.03, 0.500), (1.03, 0.60)], -0.80, 0.80, "plastic"))
    parts.append(tube([at(-0.765, 0.8145, 0.612), at(0.09, 0.8145, 0.612)], 0.0022, "seam", sides=6))

    # 계기판 상자: 뒤가 트인 은색 상자. 운전석에서 가운데를 지나 조수석 쪽까지 이어진다
    x0, x1, y0, y1 = -0.135, 0.635, 0.846, 0.966
    ring = lambda d, z, drop=0.0: [at(x, y - drop, z) for x, y in rounded([(x0 + d, y0 + d), (x1 - d, y0 + d), (x1 - d, y1 - d), (x0 + d, y1 - d)], 0.020 - d * 0.6, 5)]
    parts.append(loft([ring(0.013, 0.640), ring(0.011, 0.562), ring(0.006, 0.556), ring(0.001, 0.558), ring(0, 0.564), ring(0.004, 0.76, 0.004), ring(0.016, 0.81, 0.008)], "alu", angle=40))
    parts.append(loft([ring(0.0135, 0.639), ring(0.0125, 0.568)], "plastic", caps=(True, False), angle=30))
    parts.append(box((0.004, 0.007, 0.225), (x0 - 0.0005, 0.916, 0.672), "accent", 0.001, 1))
    for y, z in ((0.945, 0.60), (0.945, 0.74), (0.872, 0.60), (0.872, 0.74)):
        parts.append(bolt((x0, y, z), normal=(-1, 0, 0)))

    # 화면: 속도와 막대만 있는 자체 디자인
    parts += [box((0.505, 0.090, 0.006), (0.366, 0.906, 0.634), "screen", 0.002, 1), box((0.012, 0.094, 0.055), (0.098, 0.906, 0.612), "plastic", 0.003, 1)]
    z = 0.6295
    parts += [word("0", 0.040, (0.37, 0.925, z), "screen_ui"), word("km/h", 0.010, (0.335, 0.917, z), "screen_dim"), word("P", 0.026, (0.255, 0.916, z), "screen_ui"), word("R  N  D", 0.010, (0.255, 0.890, z), "screen_dim")]
    parts += [word("100%", 0.013, (0.490, 0.928, z), "screen_ui"), word("H2", 0.010, (0.560, 0.928, z), "screen_dim"), word("20°", 0.013, (0.160, 0.928, z), "screen_ui")]
    for k in range(12):
        parts.append(box((0.0060, 0.012 + 0.0015 * k, 0.0006), (0.573 - 0.0095 * k, 0.878 + 0.00075 * k, z), "screen_ui" if k < 9 else "screen_dim", 0, 1))
        parts.append(box((0.0042, 0.0085, 0.0006), (0.200 - 0.0068 * k, 0.880, z), "red" if k > 9 else "screen_dim", 0, 1))
    for x in (0.305, 0.435):
        parts.append(box((0.0010, 0.066, 0.0006), (x, 0.906, z), "screen_dim", 0, 1))

    # 송풍구: 얇은 원판을 겹친 원통 두 개
    for x in (0.045, -0.062):
        parts.append(revolve([(0.0001, -0.046), (0.031, -0.046), (0.031, 0.046), (0.0001, 0.046)], "seam", 24, at(x, 0.906, 0.618)))
        for k in range(9):
            parts.append(revolve([(0.0001, -0.0011), (0.0375, -0.0009), (0.0375, 0.0009), (0.0001, 0.0011)], "plastic", 28, at(x - 0.040 + 0.010 * k, 0.906, 0.618)))
        parts.append(box((0.012, 0.010, 0.014), (x, 0.906, 0.578), "alu", 0.003))
    return parts


# ---- 가운데 콘솔

def console():
    """납작한 알루미늄 판이 앞에서 위로 꺾여 계기판 상자까지 올라간다."""
    path = smooth_path([(-0.10, 0.378, 0.225), (0.10, 0.380, 0.225), (0.28, 0.386, 0.222), (0.385, 0.404, 0.208), (0.445, 0.465, 0.176), (0.490, 0.565, 0.146), (0.545, 0.705, 0.134), (0.600, 0.850, 0.130)], 6)
    frame = []
    for i, p in enumerate(path):
        t = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        l = math.hypot(t.x, t.y)
        frame.append((p.x, p.y, -t.y / l, t.x / l, p.z))  # z, y, 바깥 방향(z, y), 너비
    thick, r = 0.040, 0.009
    rings = []
    for z, y, nz, ny, w in frame:
        section = rounded([(-w / 2, 0), (w / 2, 0), (w / 2, -thick), (-w / 2, -thick)], r, 3)
        rings.append([at(x, y + ny * d, z + nz * d) for x, d in section])
    parts = [loft(rings, "alu", angle=40)]

    def on(s, x=0.0, up=0.0):
        """길을 따라 s(0~1)만큼 간 자리와 그곳의 바깥 방향."""
        k = min(int(s * (len(frame) - 1)), len(frame) - 2)
        f = s * (len(frame) - 1) - k
        z, y, nz, ny, _ = (a + (b - a) * f for a, b in zip(frame[k], frame[k + 1]))
        return (x, y + ny * up, z + nz * up), (0, ny, nz)

    def chip(s, x, size, mat, h=0.006):
        p, n = on(s, x, h / 2)
        return stick(rbox((size[0], size[1], h), (0, 0, 0), mat, min(0.002, h * 0.4), 2), at(*p), at(*n))

    def knob(s, x, r, h, mat):
        p, n = on(s, x)
        return stick(revolve([(0.0001, h), (r * 0.86, h), (r * 0.94, h - 0.0015), (r, 0)], mat, 28, axis="z"), at(*p), at(*n))

    parts += [chip(0.80, 0, (0.044, 0.235), "alu_dark", 0.003)]
    for k in range(6):
        parts.append(chip(0.725 + 0.030 * k, 0, (0.032, 0.021), "plastic", 0.0075))
        parts.append(chip(0.725 + 0.030 * k, 0, (0.010, 0.0022), "accent" if k == 2 else "screen_dim", 0.0082))
    parts += [knob(0.665, 0, 0.019, 0.020, "plastic"), knob(0.665, 0, 0.0125, 0.026, "alu"), knob(0.935, 0, 0.019, 0.020, "plastic"), knob(0.935, 0, 0.0125, 0.026, "alu")]
    # 평평한 자리: 큰 다이얼과 스위치 판
    parts += [knob(0.395, 0, 0.052, 0.004, "plastic"), knob(0.395, 0, 0.044, 0.012, "alu_dark"), knob(0.395, 0, 0.031, 0.024, "plastic"), knob(0.395, 0, 0.026, 0.0265, "alu")]
    parts.append(chip(0.225, 0, (0.150, 0.075), "plastic", 0.004))
    for x in (-0.050, -0.018, 0.018, 0.050):
        parts += [chip(0.225, x, (0.024, 0.044), "alu_dark", 0.009), chip(0.245, x, (0.010, 0.003), "red" if x == 0.050 else "screen_dim", 0.0096)]
    for s in (0.03, 0.115, 0.50):
        parts += [bolt(on(s, x)[0]) for x in (-0.098, 0.098)]
    # 콘솔 옆 가죽 판과 팔걸이, 바닥 터널
    for x in (-1, 1):
        parts.append(box((0.016, 0.070, 0.52), (x * 0.121, 0.300, 0.15), "suede", 0.006, 3))
        parts += [bolt((x * 0.129, 0.300, z), "alu", normal=(x, 0, 0)) for z in (-0.08, 0.15, 0.38)]
    parts.append(box((0.205, 0.075, 0.44), (0, 0.366, -0.335), "suede", 0.024, 4))
    parts.append(slab([(-0.70, 0.13), (-0.70, 0.335), (0.44, 0.345), (0.62, 0.40), (1.02, 0.46), (1.02, 0.13)], -0.112, 0.112, "bare"))
    return parts


# ---- 핸들과 페달

def steering(x, y, z, tilt=22):
    """아래가 평평한 핸들. 가운데 판은 탄소섬유이고 위에 파란 띠가 있다."""
    R, low = 0.178, -0.126
    arc = [math.radians(a) for a in np.linspace(-45, 225, 46)]
    rim = [(R * math.cos(a), R * math.sin(a)) for a in arc]
    rim = rounded([p for p in rim if p[1] > low + 0.02] + [(-0.112, low), (0.112, low)], [0.0] * sum(p[1] > low + 0.02 for p in rim) + [0.05, 0.05], 6)
    parts = [tube([(a, 0, b) for a, b in rim], 0.0165, "suede", closed=True, sides=14, flat=1.12)]
    parts.append(tube([(R * math.cos(math.radians(a)), 0, R * math.sin(math.radians(a))) for a in range(84, 97, 2)], 0.0171, "accent", sides=14, flat=1.12))
    plate = rounded([(-0.074, 0.050), (0.074, 0.050), (0.040, -0.062), (-0.040, -0.062)], 0.020, 5)
    parts += [loft([[(a * k, d, b * k) for a, b in plate] for k, d in ((0.94, -0.012), (1, -0.009), (1, 0.010))], "carbon", angle=40)]
    for a, b, w in (((0.060, 0.022), (0.172, 0.010), 0.050), ((-0.060, 0.022), (-0.172, 0.010), 0.050), ((0.020, -0.050), (0.058, low + 0.004), 0.030), ((-0.020, -0.050), (-0.058, low + 0.004), 0.030)):
        parts.append(loft([[(p[0] + s * u * w / 2, 0.004 + d, p[1] + c * u * w / 2) for u, d in ((-1, 0), (-0.8, -0.006), (0.8, -0.006), (1, 0), (0.8, 0.006), (-0.8, 0.006))]
                           for p in (a, b) for s, c in [((b[1] - a[1]) / math.dist(a, b), -(b[0] - a[0]) / math.dist(a, b))]], "suede", angle=50))
    for a, b, r, mat in ((-0.050, 0.030, 0.0085, "accent"), (0.050, 0.030, 0.0085, "alu"), (-0.027, 0.002, 0.0075, "alu"), (0.027, 0.002, 0.0075, "red"), (-0.020, -0.038, 0.0095, "accent"), (0.020, -0.038, 0.0095, "accent")):
        parts.append(revolve([(0.0001, -0.0175), (r * 0.8, -0.0175), (r, -0.0155), (r, -0.008)], mat, 18, (a, 0, b), axis="y"))
    for s in (-1, 1):
        parts.append(rbox((0.045, 0.003, 0.085), (s * 0.098, 0.030, 0.030), "alu_dark", 0.0012, 1, rot=(0, s * 0.15, 0)))
    parts.append(revolve([(0.0001, 0.010), (0.034, 0.010), (0.034, 0.030), (0.026, 0.034), (0.026, 0.050), (0.032, 0.054), (0.032, 0.090), (0.024, 0.10), (0.024, 0.42), (0.0001, 0.42)], "alu_dark", 28, axis="y"))
    parts += [tube([(s * 0.03, 0.105, 0.0), (s * 0.155, 0.090, 0.020 - s * 0.012)], lambda t: 0.0085 - 0.002 * t, "plastic", sides=10) for s in (-1, 1)]
    turn = Matrix.Translation(at(x, y, z)) @ Matrix.Rotation(math.radians(tilt), 4, "X") @ Matrix.Rotation(math.pi, 4, "Z")
    for p in parts:
        p.data.transform(turn)
    return parts


def pedals(x):
    parts = []
    for dx, w, h, y in ((-0.075, 0.055, 0.170, 0.285), (0.035, 0.085, 0.080, 0.315), (0.155, 0.060, 0.170, 0.280)):
        parts.append(box((w, h, 0.007), (x + dx, y, 0.812), "alu", 0.002, 1, rot=(math.radians(28), 0, 0)))
        parts += [box((w * 0.8, 0.005, 0.004), (x + dx, y + k * h, 0.8065 + k * h * 0.53), "seam", 0.001, 1, rot=(math.radians(28), 0, 0)) for k in (-0.3, -0.1, 0.1, 0.3)]
        parts.append(tube([at(x + dx, y, 0.82), at(x + dx, y + 0.20, 0.93)], 0.008, "alu_dark", sides=8))
    return parts


# ---- 버킷 시트

SPINE = [  # z, y, 너비, 옆 날개 높이. 방석 앞에서 등받이를 지나 머리까지
    (0.225, 0.318, 0.440, 0.020), (0.170, 0.330, 0.465, 0.048), (0.030, 0.304, 0.475, 0.085), (-0.110, 0.282, 0.475, 0.115), (-0.215, 0.296, 0.470, 0.135), (-0.285, 0.372, 0.462, 0.140), (-0.322, 0.480, 0.452, 0.128),
    (-0.352, 0.600, 0.466, 0.122), (-0.386, 0.720, 0.505, 0.120), (-0.420, 0.840, 0.530, 0.100), (-0.446, 0.925, 0.470, 0.062), (-0.462, 0.985, 0.335, 0.044), (-0.475, 1.045, 0.300, 0.056), (-0.488, 1.105, 0.290, 0.050), (-0.497, 1.146, 0.240, 0.018),
]


def bucket(x):
    line = [Vector((*a, h)) for *a, h in SPINE]
    path = []
    for i in range(len(line) - 1):
        a, b, c, d = line[max(i - 1, 0)], line[i], line[i + 1], line[min(i + 2, len(line) - 1)]
        path += [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for t in (0, 0.25, 0.5, 0.75)]
    path.append(line[-1])

    def spot(s, u, up=0.0):
        """s: 방석 앞 0 ~ 머리 위 1, u: 왼쪽 끝 -1 ~ 오른쪽 끝 1, up: 면에서 떨어진 거리"""
        k = min(int(s * (len(path) - 1)), len(path) - 2)
        f = s * (len(path) - 1) - k
        z, y, w, h = path[k].lerp(path[k + 1], f)
        t = path[min(k + 2, len(path) - 1)] - path[max(k - 1, 0)]
        l = math.hypot(t[0], t[1])
        nz, ny = t[1] / l, -t[0] / l
        side = 1 - (1 - abs(u)) ** 1.75
        rise = h * abs(u) ** 3.2
        lean = min(1.0, abs(u) ** 6 * 1.1) * min(1, h / 0.08)  # 날개 끝에서는 면의 방향이 옆으로 눕는다
        inward = -math.copysign(1, u) if u else 0
        o = up * (1 - lean * 0.75)
        return Vector(at(x + math.copysign(w / 2 * side, u) + inward * up * lean, y + ny * (rise + o), z + nz * (rise + o))), Vector(at(0, ny, nz))

    across = [math.copysign(abs(v) ** 0.8, v) for v in np.linspace(-1, 1, 19)]
    rows = np.linspace(0, 1, len(path))
    shell = [[spot(s, u, 0.002)[0] for u in across] + [spot(s, u, -0.020)[0] for u in reversed(across)] for s in rows]
    puff = lambda u: 0.003 + 0.026 * (1 - abs(u) ** 5)
    pad = [[spot(s, u * 0.955, puff(u))[0] for u in across] + [spot(s, u * 0.94, 0.0)[0] for u in reversed(across)] for s in np.linspace(0.012, 0.985, len(path))]
    parts = [loft(shell, "carbon", angle=50), loft(pad, "suede", angle=50)]
    on = lambda s, u, more=0.0: spot(s, u * 0.955, puff(u) + more)
    for s in (0.10, 0.19, 0.44, 0.51, 0.58, 0.65):
        parts.append(tube([on(s, u, -0.0004)[0] for u in np.linspace(-0.62, 0.62, 13)], 0.0021, "seam", sides=6))
    for u in (-0.64, 0.64):
        parts.append(tube([on(s, u, -0.0004)[0] for s in np.linspace(0.06, 0.70, 30)], 0.0021, "seam", sides=6))
    # 어깨 구멍과 네 갈래 벨트
    for side in (-1, 1):
        hole, normal = on(0.725, side * 0.24, 0.0002)
        rim = rounded([(-0.036, -0.013), (0.036, -0.013), (0.036, 0.013), (-0.036, 0.013)], 0.012, 4)
        parts += [stick(loft([[(a * k, b * k, d) for a, b in rim] for k, d in ((1.12, 0), (1.10, 0.004), (0.86, 0.004))], "accent", caps=(True, False), angle=40), hole, normal), stick(loft([[(a * 0.88, b * 0.88, d) for a, b in rim] for d in (0, 0.0035)], "seam", angle=40), hole, normal)]
        drop = [on(s, side * u, 0.004) for s, u in zip(np.linspace(0.718, 0.315, 26), np.linspace(0.24, 0.045, 26))]
        parts.append(ribbon([p for p, _ in drop], [n for _, n in drop], 0.048, "belt"))
        lap = [on(s, side * u, 0.004) for s, u in zip(np.linspace(0.335, 0.300, 14), np.linspace(0.93, 0.05, 14))]
        parts.append(ribbon([p for p, _ in lap], [n for _, n in lap], 0.044, "belt"))
        for s, t in ((0.56, 0.17), (0.40, 0.09)):
            p, n = on(s, side * t, 0.006)
            parts.append(stick(rbox((0.058, 0.026, 0.007), (0, 0, 0.002), "alu_dark", 0.002, 1), p, n, along=(0, 0, 1)))
        parts.append(slab([(0.16, 0.13), (0.14, 0.300), (-0.18, 0.270), (-0.22, 0.13)], x + side * 0.216, x + side * 0.221, "alu_dark"))
    p, n = on(0.312, 0, 0.006)
    parts.append(stick(revolve([(0.0001, 0.018), (0.020, 0.018), (0.028, 0.013), (0.030, 0.002), (0.030, 0)], "alu", 28, axis="z"), p, n))
    parts.append(stick(revolve([(0.0001, 0.0205), (0.011, 0.0205), (0.012, 0.016)], "red", 20, axis="z"), p, n))
    return parts


# ---- 롤케이지, 바닥, 천장, 뒤

def cage():
    run = lambda points, r=0.019, closed=False: tube(smooth_path([at(*p) for p in points], 6), r, "cage", sides=12)
    bar = lambda a, b, r=0.016: tube([at(*a), at(*b)], r, "cage", sides=12)
    parts = []
    for s in (-1, 1):
        parts.append(run([(s * 0.735, 0.14, 0.92), (s * 0.742, 0.60, 0.89), (s * 0.722, 0.885, 0.76), (s * 0.640, 1.060, 0.46), (s * 0.545, 1.180, 0.185), (s * 0.520, 1.216, 0.05), (s * 0.505, 1.224, -0.25), (s * 0.500, 1.222, -0.58)]))
        parts.append(bar((s * 0.505, 1.205, -0.60), (s * 0.530, 0.92, -1.42)))
        parts.append(bar((s * 0.520, 1.214, 0.06), (-s * 0.485, 1.214, -0.55), 0.014))
        parts.append(bar((s * 0.645, 0.26, -0.60), (-s * 0.560, 1.150, -0.60), 0.015))
        parts.append(bar((s * 0.722, 0.885, 0.76), (s * 0.742, 0.40, 0.60), 0.013))
    hoop = [(0.655, 0.14, -0.60), (0.668, 0.60, -0.60), (0.672, 0.90, -0.60), (0.622, 1.070, -0.60), (0.520, 1.190, -0.60), (0.36, 1.228, -0.60), (0, 1.234, -0.60)]
    parts.append(run(hoop + [(-x, y, z) for x, y, z in hoop[-2::-1]]))
    parts += [bar((-0.672, 0.875, -0.60), (0.672, 0.875, -0.60)), bar((-0.545, 1.180, 0.185), (0.545, 1.180, 0.185))]
    return parts


def room():
    parts = [box((1.60, 0.016, 1.86), (0, 0.130, 0.15), "bare", 0), slab([(0.79, 0.135), (1.00, 0.400), (1.00, 0.62), (1.03, 0.62), (1.03, 0.12), (0.79, 0.12)], -0.80, 0.80, "bare")]
    # 눌러 찍은 철판의 골과 마개
    for side in (-1, 1):
        for x in (0.22, 0.34, 0.46, 0.58, 0.70):
            parts.append(beam([at(side * x, 0.170, 0.813), at(side * x, 0.385, 0.984)], 0.026, 0.012, "bare", 0.004))
            parts.append(beam([at(side * x, 0.139, 0.76), at(side * x, 0.139, 0.34)], 0.026, 0.010, "bare", 0.004))
        for x, y, z in ((0.28, 0.255, 0.885), (0.52, 0.300, 0.921)):
            parts.append(stick(revolve([(0.0001, 0.005), (0.020, 0.005), (0.024, 0.008), (0.028, 0.006), (0.029, 0)], "seam", 20, axis="z"), at(side * x, y, z), at(0, 0.62, -0.78)))
        parts.append(box((0.42, 0.012, 0.30), (side * 0.40, 0.143, 0.58), "seam", 0.004))
        # 문턱: 차체의 옆 보를 덮는다
        sill = [(1.02, 0.13), (1.02, 0.256), (-0.225, 0.256), (-0.500, 0.384), (-0.70, 0.386), (-0.70, 0.13)]
        parts += [slab(sill, side * 0.602, side * 0.784, "bare"), slab([(z, y + 0.056) for z, y in sill[1:5]] + [(z, y - 0.01) for z, y in sill[4:0:-1]], side * 0.762, side * 0.7845, "seam")]
        parts.append(box((0.022, 0.62, 0.235), (side * 0.774, 0.56, 0.915), "panel", 0.004))
        parts.append(box((0.120, 0.005, 0.84), (side * 0.682, 0.257, 0.27), "carbon", 0.002, 1))
        parts += [bolt((side * x, 0.2595, z)) for x in (0.632, 0.732) for z in (-0.13, 0.67)]
    # 뒤 칸막이와 선반
    parts += [box((1.52, 0.78, 0.018), (0, 0.515, -0.70), "bare", 0.002, 1), box((1.55, 0.016, 0.95), (0, 0.905, -1.17), "suede", 0.002, 1)]
    for y in (0.36, 0.50, 0.64, 0.78):
        parts.append(box((1.06, 0.020, 0.012), (0, y, -0.688), "bare", 0.005))
    # 천장
    zs, ys = [-0.62, -0.40, -0.20, 0.0, 0.10, 0.165], [1.272, 1.276, 1.276, 1.264, 1.254, 1.244]
    arch = lambda y, z, side: [at(x, y - 0.036 * abs(x / 0.55) ** 2.2, z) for x in np.linspace(-0.56 * side, 0.56 * side, 13)]
    parts.append(loft([arch(y, z, 1) + arch(y + 0.003, z, -1) for z, y in zip(zs, ys)], "suede", angle=60))
    # 뒷거울
    parts += [box((0.235, 0.055, 0.020), (0, 1.128, 0.235), "plastic", 0.009, 3), box((0.222, 0.044, 0.002), (0, 1.128, 0.2245), "mirror", 0.0008, 1), tube([at(0, 1.135, 0.245), at(0, 1.175, 0.21)], 0.007, "plastic", sides=8)]
    return parts


# ---- 문

def door(left):
    """문 안쪽 판. 문과 함께 움직인다."""
    x = lambda v: left * v
    trim = [(0.80, 0.850), (0.80, 0.302), (-0.215, 0.302), (-0.475, 0.425), (-0.475, 0.850)]
    parts = [slab(trim, x(0.786), x(0.802), "panel"), slab([(0.79, 0.500), (0.79, 0.345), (-0.18, 0.345), (-0.40, 0.465), (-0.405, 0.500)], x(0.777), x(0.788), "carbon")]
    parts += [box((0.003, 0.330, 0.0035), (x(0.7855), 0.680, z), "seam", 0, 1) for z in (0.58, 0.32, 0.06, -0.20)]
    parts.append(box((0.046, 0.070, 0.66), (x(0.768), 0.545, 0.02), "suede", 0.020, 4))
    parts.append(tube(smooth_path([at(x(0.786), 0.640, 0.36), at(x(0.756), 0.646, 0.34), at(x(0.752), 0.660, 0.22), at(x(0.756), 0.674, 0.10), at(x(0.786), 0.680, 0.08)], 5), 0.0095, "alu", sides=10))
    parts.append(box((0.012, 0.022, 0.070), (x(0.781), 0.765, 0.42), "alu", 0.004))
    parts += [bolt((x(0.786), y, z), "alu", normal=(-left, 0, 0)) for y, z in ((0.82, 0.74), (0.82, -0.43), (0.37, 0.74), (0.40, -0.24))]
    return parts


# ---- 무늬

def weave(cells=8, px=16):
    """탄소섬유의 능직."""
    n = cells * px
    i, j = np.mgrid[0:n, 0:n]
    over = ((i // px - j // px) % 4) < 2
    across = np.where(over, (i % px + 0.5) / px, (j % px + 0.5) / px)
    along = np.where(over, j / px, i / px)
    tone = np.where(over, 0.215, 0.120) * (0.62 + 0.38 * np.sin(across * math.pi)) + 0.012 * np.sin(along * math.pi * 6)
    return np.repeat(tone.clip(0, 1)[..., None], 3, 2)


def nap(n=128, strength=1.5):
    """스웨이드의 잔결."""
    rng = np.random.default_rng(74)
    f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.fftfreq(n)[None])
    height = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * np.exp(-((f - 0.13) / 0.09) ** 2)).real
    height /= height.std()
    slope = np.stack([np.roll(height, 1, 1) - np.roll(height, -1, 1), np.roll(height, -1, 0) - np.roll(height, 1, 0), np.full((n, n), 8 / strength)], 2)
    return slope / np.linalg.norm(slope, axis=2, keepdims=True) * 0.5 + 0.5


def build(car):
    car.tile("carbon", 0.040, color=weave())
    car.tile("suede", 0.055, normal=nap())
    car.add([*dashboard(), *console(), *steering(0.37, 0.752, 0.385), *pedals(0.37), *bucket(0.37), *bucket(-0.37), *cage(), *room()])
    car.add(door(1), "door_l")
    car.add(door(-1), "door_r")
    for name in USED:
        color, metal, rough = MATS[name]
        more = {"carbon": {"maps": {"color": 128}}, "suede": {"maps": {"normal": 128}}, "screen_ui": {"glow": [0.42, 0.62, 0.74]}, "screen_dim": {"glow": [0.05, 0.08, 0.10]}}.get(name, {})
        car.look(name, name, color=list(color), metal=metal, rough=rough, error=0, **more)
