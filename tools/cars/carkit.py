"""차를 코드로 모델링하는 작은 도구. Blender 안에서만 돈다.
좌표: x 오른쪽, y 뒤쪽(앞 범퍼가 음수), z 위. 단위 m."""
import math
import sys

import bmesh
import bpy
from bake import publish
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

MATS = {
    "paint": ((0.30, 0.02, 0.025), 0.3, 0.35), "paint2": ((0.03, 0.03, 0.032), 0.2, 0.4),
    "glass": ((0.02, 0.025, 0.03), 0.0, 0.02), "trim": ((0.012, 0.012, 0.013), 0.0, 0.55),
    "gap": ((0.002, 0.002, 0.002), 0.0, 0.9), "chrome": ((0.78, 0.78, 0.79), 1.0, 0.09),
    "metal": ((0.32, 0.33, 0.34), 1.0, 0.35), "rim": ((0.55, 0.56, 0.58), 1.0, 0.24),
    "rim_dark": ((0.03, 0.03, 0.032), 0.6, 0.45), "tyre": ((0.012, 0.012, 0.013), 0.0, 0.85),
    "white": ((0.62, 0.61, 0.57), 0.0, 0.7), "disc": ((0.30, 0.30, 0.31), 1.0, 0.4),
    "seat": ((0.10, 0.055, 0.03), 0.0, 0.62), "lining": ((0.055, 0.05, 0.046), 0.0, 0.85),
    "dash": ((0.018, 0.017, 0.017), 0.0, 0.6), "gauge": ((0.55, 0.56, 0.55), 0.0, 0.5),
    "wood": ((0.10, 0.035, 0.012), 0.0, 0.3), "mirror": ((0.8, 0.8, 0.82), 1.0, 0.03),
    "light_head": ((0.80, 0.82, 0.84), 0.2, 0.12), "light_tail": ((0.30, 0.008, 0.008), 0.0, 0.16),
    "lens": ((0.9, 0.92, 0.94), 0.0, 0.03), "light_signal": ((0.65, 0.17, 0.01), 0.0, 0.2), "plate": ((0.55, 0.55, 0.53), 0.0, 0.6),
    "screen": ((0.012, 0.018, 0.026), 0.0, 0.12), "screen_ui": ((0.42, 0.62, 0.74), 0.0, 0.4), "caliper": ((0.62, 0.36, 0.01), 0.0, 0.35),
}
GLOW = {"screen_ui": 0.9, "light_head": 0.35, "light_tail": 0.25}


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    color, metal, rough = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if name in GLOW:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = GLOW[name]
    if name in ("glass", "lens"):
        b.inputs["Alpha"].default_value = 0.35 if name == "glass" else 0.15
    return m


def finish(bm, name, mats, normals=None, smooth=True, angle=35):
    """bmesh를 물체로. normals가 있으면 자르기 전 곡면의 법선을 그대로 써서 반사가 일그러지지 않는다."""
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    if smooth:
        for f in bm.faces:
            f.smooth = True
        if normals is None:
            limit = math.radians(angle)
            for e in bm.edges:
                e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < limit
    bm.to_mesh(me)
    if normals is not None:
        me.normals_split_custom_set_from_vertices(normals(me))
    for m in mats:
        me.materials.append(material(m))
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def mirror(o):
    me = o.data.copy()
    me.transform(o.matrix_world)
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    n = bpy.data.objects.new(o.name + "_m", me)
    bpy.context.collection.objects.link(n)
    return n


def both(o):
    return [o, mirror(o)]


# ---- 기본 도형

def rbox(size, at, mat, bevel=0.01, seg=3, rot=(0, 0, 0), taper=None, name="box"):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        if taper:
            t = v.co.z + 0.5
            v.co.x *= 1 + (taper[0] - 1) * t
            v.co.y *= 1 + (taper[1] - 1) * t
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.49), segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X"))
    return finish(bm, name, [mat], angle=50)


def revolve(profile, mat, segs=48, at=(0, 0, 0), axis="x", name="rev", closed=False, angle=32):
    """profile: (반지름, 축 방향 위치) 목록. mat이 목록이면 구간마다 재질을 다르게."""
    names = [mat] if isinstance(mat, str) else list(dict.fromkeys(mat))
    bm = bmesh.new()
    rings = []
    for k in range(segs):
        a = 2 * math.pi * k / segs
        rings.append([bm.verts.new((u, r * math.cos(a), r * math.sin(a))) for r, u in profile])
    n = len(profile)
    for k in range(segs):
        a, b = rings[k], rings[(k + 1) % segs]
        for i in range(n if closed else n - 1):
            f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            f.material_index = 0 if isinstance(mat, str) else names.index(mat[i])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == "y":
        bm.transform(Matrix.Rotation(math.pi / 2, 4, "Z"))
    if axis == "z":
        bm.transform(Matrix.Rotation(-math.pi / 2, 4, "Y"))
    bm.transform(Matrix.Translation(at))
    return finish(bm, name, names, angle=angle)


def tube(points, radius, mat, closed=False, sides=8, name="tube", flat=1.0):
    pts = [Vector(p) for p in points]
    n = len(pts)
    bm = bmesh.new()
    rings, up = [], None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        if up is None:
            up = t.orthogonal().normalized()
        up = (up - t * up.dot(t)).normalized()
        side = t.cross(up)
        r = radius(i / max(1, n - 1)) if callable(radius) else radius
        rings.append([bm.verts.new(p + (up * math.cos(2 * math.pi * k / sides) + side * math.sin(2 * math.pi * k / sides) * flat) * r) for k in range(sides)])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    if not closed:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, name, [mat], angle=60)


def loft(rings, mat, closed=True, caps=(True, True), name="loft", angle=35):
    """같은 수의 점으로 된 고리들을 이어 면을 만든다."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    m = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for k in range(m if closed else m - 1):
            bm.faces.new((a[k], a[(k + 1) % m], b[(k + 1) % m], b[k]))
    if closed and caps[0]:
        bm.faces.new(vs[0][::-1])
    if closed and caps[1]:
        bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return finish(bm, name, [mat], angle=angle)


def beam(path, w, h, mat, bevel=0.008):
    """세로 단면이 네모난 긴 보(프레임, 판스프링)."""
    pts = [Vector(p) for p in path]
    rings = []
    b = min(bevel, w * 0.45, h * 0.45)
    sec = [(-w / 2 + b, -h / 2), (w / 2 - b, -h / 2), (w / 2, -h / 2 + b), (w / 2, h / 2 - b), (w / 2 - b, h / 2), (-w / 2 + b, h / 2), (-w / 2, h / 2 - b), (-w / 2, -h / 2 + b)]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(Vector((0, 0, 1))).normalized()
        up = side.cross(t)
        rings.append([p + side * a + up * c for a, c in sec])
    return loft(rings, mat, name="beam", angle=50)


def stick(o, p, n, along=(0, 1, 0)):
    """원점에 만든 부품을 곡면 위에 세운다(z가 법선, y가 along)."""
    z = Vector(n).normalized()
    x = Vector(along).cross(z).normalized()
    y = z.cross(x)
    o.data.transform(Matrix.Translation(p) @ Matrix((x, y, z)).transposed().to_4x4())
    return o


def inset(poly, d):
    """볼록 다각형을 안쪽으로 d만큼 줄인다."""
    area = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(poly, poly[1:] + poly[:1]))
    lines = []
    for p, q in zip(poly, poly[1:] + poly[:1]):
        l = math.dist(p, q)
        n = (-(q[1] - p[1]) / l, (q[0] - p[0]) / l) if area > 0 else ((q[1] - p[1]) / l, -(q[0] - p[0]) / l)
        lines.append((n, n[0] * p[0] + n[1] * p[1] + d))
    out = []
    for (n, c), (m, e) in zip(lines[-1:] + lines[:-1], lines):
        det = n[0] * m[1] - n[1] * m[0]
        out.append(((c * m[1] - e * n[1]) / det, (n[0] * e - m[0] * c) / det))
    return out


def rounded(poly, r, n=5):
    """볼록 다각형의 모서리를 둥글린다. r은 하나이거나 모서리마다 하나씩."""
    out = []
    for i, p in enumerate(poly):
        k = r[i] if isinstance(r, (list, tuple)) else r
        a, b = Vector(poly[i - 1]), Vector(poly[(i + 1) % len(poly)])
        p = Vector(p)
        u, v = (a - p), (b - p)
        half = u.angle(v) / 2
        d = min(k / math.tan(half), u.length * 0.49, v.length * 0.49)
        if d < 1e-4:
            out.append(tuple(p))
            continue
        s, e = p + u.normalized() * d, p + v.normalized() * d
        for j in range(n + 1):
            t = j / n
            out.append(tuple(s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t * t))
    return out


def circle(c, r, n=40):
    return [(c[0] + r * math.cos(2 * math.pi * k / n), c[1] + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def wrap(points):
    """오른쪽 옆에서 가운데(x=0)까지의 길을 좌우로 이어 붙인다."""
    return list(points) + [(-p[0], *p[1:]) for p in reversed(points) if abs(p[0]) > 1e-6]


def sweep(path, profile, mat, name="sweep", closed=True, angle=35):
    """수평으로 도는 길을 따라 단면(바깥쪽 거리, 높이)을 민다. 범퍼와 몰딩에 쓴다."""
    names = [mat] if isinstance(mat, str) else list(dict.fromkeys(mat))
    pts = [Vector(p) for p in path]
    mid = sum(pts, Vector()) / len(pts)
    bm = bmesh.new()
    rings, sign = [], None
    for i, p in enumerate(pts):
        t = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        n = Vector((t.y, -t.x, 0)).normalized()
        if sign is None:
            k = len(pts) // 2
            u = pts[k + 1] - pts[k - 1]
            sign = 1 if Vector((u.y, -u.x, 0)).dot(pts[k] - mid) > 0 else -1
        rings.append([bm.verts.new(p + n * sign * d + Vector((0, 0, z))) for d, z in profile])
    m = len(profile)
    for a, b in zip(rings, rings[1:]):
        for k in range(m if closed else m - 1):
            f = bm.faces.new((a[k], a[(k + 1) % m], b[(k + 1) % m], b[k]))
            f.material_index = 0 if isinstance(mat, str) else names.index(mat[k])
    if closed:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, name, names, angle=angle)


def smooth_path(points, n=10, closed=False):
    """점들을 지나는 매끈한 곡선(Catmull-Rom)."""
    pts = [Vector(p) for p in points]
    m = len(pts)
    out = []
    for i in range(m if closed else m - 1):
        p0 = pts[(i - 1) % m] if closed or i else pts[0] * 2 - pts[1]
        p1, p2 = pts[i], pts[(i + 1) % m]
        p3 = pts[(i + 2) % m] if closed or i + 2 < m else p2 * 2 - p1
        for k in range(n):
            t = k / n
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    if not closed:
        out.append(pts[-1])
    return out


# ---- 차체 곡면

class Skin:
    """행(앞→뒤) x 줄(문턱→지붕 가운데) 격자를 세분화한 차체. 반쪽만 적으면 좌우 대칭으로 만든다."""

    def __init__(self, rows, cells=None, crease_lines=None, crease_rows=None, levels=3, default="paint", front=None, rear=None, top=4, crease_caps=None):
        cells = cells or {}
        names = list(dict.fromkeys([default, *cells.values()]))
        bm = bmesh.new()
        crease = bm.edges.layers.float.new("crease_edge")
        m = len(rows[0])
        grid = []
        for row in rows:
            right = [bm.verts.new(p) for p in row]
            left = [right[j] if abs(row[j][0]) < 1e-6 else bm.verts.new((-row[j][0], row[j][1], row[j][2])) for j in range(m)]
            grid.append((right, left))
        for i in range(len(rows) - 1):
            for s in (0, 1):
                for j in range(m - 1):
                    q = [grid[i][s][j], grid[i + 1][s][j], grid[i + 1][s][j + 1], grid[i][s][j + 1]]
                    q = list(dict.fromkeys(q if s == 0 else q[::-1]))
                    if len(q) < 3:
                        continue
                    f = bm.faces.new(q)
                    f.material_index = names.index(cells.get((i, j), default))
        # 앞뒤 면: 옆 줄 0..top은 모서리를 타고 돌고, 보닛 줄 top..은 위쪽 가장자리에서 만난다
        for end, cap in ((0, front), (len(rows) - 1, rear)):
            if not cap:
                continue
            for s in (0, 1):
                side = grid[end][s]
                patch = []
                for k in range(top + 1):
                    if k == top:
                        patch.append(side[top:])
                    else:
                        patch.append([side[k]] + [None] * (m - 1 - top))
                grid_cap = patch
                for k in range(top):
                    for c, q in enumerate(cap[k], 1):
                        if abs(q[0]) < 1e-6 and s == 1:
                            grid_cap[k][c] = center[k]
                        else:
                            v = bm.verts.new((q[0] if s == 0 else -q[0], q[1], q[2]))
                            grid_cap[k][c] = v
                            if abs(q[0]) < 1e-6:
                                center = center if k else {}
                                center[k] = v
                for k in range(top):
                    for c in range(m - 1 - top):
                        q = [patch[k][c], patch[k + 1][c], patch[k + 1][c + 1], patch[k][c + 1]]
                        if (s == 0) == (end != 0):
                            q = q[::-1]
                        bm.faces.new(q)
                    v = (crease_caps or {}).get((end != 0, k), 0)
                    if v:
                        for c in range(m - 1 - top):
                            bm.edges.get((patch[k][c], patch[k][c + 1]))[crease] = v
        for j, value in (crease_lines or {}).items():
            for i in range(len(rows) - 1):
                v = value(i) if callable(value) else value
                for s in (0, 1):
                    e = bm.edges.get((grid[i][s][j], grid[i + 1][s][j]))
                    if e:
                        e[crease] = v
        for i, spec in (crease_rows or {}).items():
            for j in range(m - 1):
                v = spec(j) if callable(spec) else spec
                for s in (0, 1):
                    a, b = grid[i][s][j], grid[i][s][j + 1]
                    e = bm.edges.get((a, b)) if a != b else None
                    if e:
                        e[crease] = v
        o = finish(bm, "cage", names, smooth=True)
        mod = o.modifiers.new("s", "SUBSURF")
        mod.levels = mod.render_levels = levels
        mod.use_limit_surface = True
        ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        self.names = names
        self.bm = bmesh.new()
        self.bm.from_mesh(ev.to_mesh())
        bpy.data.objects.remove(o)
        self.bm.normal_update()
        self.ref = self.bm.copy()
        bmesh.ops.triangulate(self.ref, faces=self.ref.faces)
        self.ref.normal_update()
        self.ref.faces.ensure_lookup_table()
        self.bvh = BVHTree.FromBMesh(self.ref)
        # 이후 작업은 오른쪽 반만 하고 done()에서 뒤집어 붙인다
        geom = [*self.bm.verts, *self.bm.edges, *self.bm.faces]
        bmesh.ops.bisect_plane(self.bm, geom=geom, dist=1e-6, plane_co=(0, 0, 0), plane_no=(-1, 0, 0), clear_outer=True)
        self.bm.normal_update()

    def normal_at(self, p):
        loc, nor, idx, _ = self.bvh.find_nearest(p)
        if idx is None:
            return Vector((0, 0, 1))
        vs = self.ref.faces[idx].verts
        w = [max(1e-9, (loc - v.co).length) for v in vs]
        area = (vs[1].co - vs[0].co).cross(vs[2].co - vs[0].co)
        den = area.dot(area)
        if den > 1e-16:
            u = (vs[2].co - vs[1].co).cross(loc - vs[1].co).dot(area) / den
            v = (vs[0].co - vs[2].co).cross(loc - vs[2].co).dot(area) / den
            w = [u, v, 1 - u - v]
        else:
            w = [1 / x for x in w]
        return (vs[0].normal * w[0] + vs[1].normal * w[1] + vs[2].normal * w[2]).normalized()

    def index(self, mat):
        if mat not in self.names:
            self.names.append(mat)
        return self.names.index(mat)

    # view: "side"면 (y, z), "front"/"rear"면 (x, z), "top"이면 (x, y)로 본다
    @staticmethod
    def flat(view, p):
        return (p.y, p.z) if view == "side" else (p.x, p.y) if view == "top" else (p.x, p.z)

    def facing(self, view, f):
        if self.all_round:
            return True
        n = f.normal
        return {"side": n.x > 0.25, "front": n.y < -0.25, "rear": n.y > 0.25, "top": n.z > 0.35}[view]

    def cut(self, poly, view, where=None):
        """볼록 다각형으로 정확히 자르고 안쪽 면을 돌려준다."""
        bm = self.bm
        where = where or (lambda c: True)
        cx = sum(p[0] for p in poly) / len(poly)
        cy = sum(p[1] for p in poly) / len(poly)
        lift = {"side": lambda a, b: Vector((0, a, b)), "top": lambda a, b: Vector((a, b, 0))}.get(view, lambda a, b: Vector((a, 0, b)))
        for k, p in enumerate(poly):
            q = poly[(k + 1) % len(poly)]
            lo = (min(p[0], q[0]) - 0.004, min(p[1], q[1]) - 0.004)
            hi = (max(p[0], q[0]) + 0.004, max(p[1], q[1]) + 0.004)
            faces = []
            for f in bm.faces:
                if not self.facing(view, f):
                    continue
                pts = [self.flat(view, v.co) for v in f.verts]
                if max(a for a, _ in pts) < lo[0] or min(a for a, _ in pts) > hi[0] or max(b for _, b in pts) < lo[1] or min(b for _, b in pts) > hi[1]:
                    continue
                if where(f.calc_center_median()):
                    faces.append(f)
            if not faces:
                continue
            n = (-(q[1] - p[1]), q[0] - p[0])
            geom = list({x for f in faces for x in (*f.verts, *f.edges)}) + faces
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=lift(*p), plane_no=lift(*n))
        bm.normal_update()

        return self.pick(poly, view, where)

    def pick(self, poly, view, where=None):
        where = where or (lambda c: True)

        def inside(c):
            sign = 0
            for k, p in enumerate(poly):
                q = poly[(k + 1) % len(poly)]
                d = (q[0] - p[0]) * (c[1] - p[1]) - (q[1] - p[1]) * (c[0] - p[0])
                if abs(d) < 1e-9:
                    continue
                if sign and (d > 0) != (sign > 0):
                    return False
                sign = d
            return True

        return [f for f in self.bm.faces if self.facing(view, f) and inside(self.flat(view, f.calc_center_median())) and where(f.calc_center_median())]

    all_round = False

    def fill(self, poly, view, mat, where=None, all_round=False):
        """all_round면 그 방향을 보지 않는 면(지붕 윗면 등)까지 같은 선으로 자른다."""
        self.all_round = all_round
        for f in self.cut(poly, view, where):
            f.material_index = self.index(mat)
        self.all_round = False

    def shell(self, faces, depth, mat="lining", wall="trim", skip=("glass",), outside=False):
        """면 묶음의 안쪽 판과 둘레 두께. outside면 둘레 두께만(문이 빠진 자리의 문틀)."""
        drop = {self.names.index(n) for n in skip if n in self.names}
        keep = set(faces) if outside else {f for f in faces if f.material_index not in drop}
        bm = bmesh.new()
        near, mid, far = {}, {}, {}
        for f in keep:
            for v in f.verts:
                if v not in near:
                    n = self.normal_at(v.co)
                    near[v] = bm.verts.new(v.co - n * 0.0005)
                    mid[v] = bm.verts.new(v.co - n * depth * 0.4)
                    far[v] = bm.verts.new(v.co - n * depth)
            if not outside:
                bm.faces.new([far[v] for v in reversed(f.verts)]).material_index = 0
        for f in keep:
            for loop in f.loops:
                e = loop.edge
                if sum(x in keep for x in e.link_faces) == 2 or all(abs(v.co.x) < 1e-5 for v in e.verts):
                    continue
                a, b = loop.vert, loop.link_loop_next.vert
                # 창 둘레와 안쪽 절반은 고무 몰딩이라, 실내에서 차체색이 비치지 않는다.
                window = any(x.material_index in drop for x in e.link_faces)
                for q, slot in (((near[b], near[a], mid[a], mid[b]), 2 if window else 1), ((mid[b], mid[a], far[a], far[b]), 2)):
                    bm.faces.new(q[::-1] if outside else q).material_index = slot
        for v in [v for v in bm.verts if not v.link_faces]:
            bm.verts.remove(v)
        return finish(bm, "shell", [mat, wall, "trim"], angle=40)

    def door(self, poly, gap=0.005, depth=0.05, jamb=0.07):
        """문을 실제로 떼어 낸다. (문 부품 {1: 왼쪽, -1: 오른쪽}, 문틀)"""
        self.cut(poly, "side")
        self.cut(inset(poly, gap), "side")
        hole = self.pick(poly, "side")
        faces = self.pick(inset(poly, gap), "side")
        frame = self.shell(hole, jamb, wall="paint", outside=True)
        inner = self.shell(faces, depth, wall="paint")
        parts = {}
        for sign in (1, -1):
            bm, seen = bmesh.new(), {}
            for f in faces:
                vs = [seen.setdefault(v, None) or seen.update({v: bm.verts.new((v.co.x * sign, v.co.y, v.co.z))}) or seen[v] for v in f.verts]
                bm.faces.new(vs if sign == 1 else vs[::-1]).material_index = f.material_index
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
            parts[sign] = [finish(bm, "door", self.names, normals=lambda me: [self.normal_at(v.co) for v in me.vertices])]
        parts[1].append(inner)
        parts[-1].append(mirror(inner))
        self.remove(hole)
        return parts, frame

    def remove(self, faces):
        bmesh.ops.delete(self.bm, geom=faces, context="FACES")

    def recess(self, faces, push, mat, wall="gap"):
        """잘라 낸 면을 안으로 밀어 넣어 등화류나 그릴 자리를 만든다."""
        bm = bmesh.new()
        push = Vector(push)
        near, far = {}, {}
        for f in faces:
            for v in f.verts:
                if v not in near:
                    near[v] = bm.verts.new(v.co)
                    far[v] = bm.verts.new(v.co + push)
            bm.faces.new([far[v] for v in f.verts]).material_index = 0
        inside = set(faces)
        for f in faces:
            for loop in f.loops:
                e = loop.edge
                if all(x in inside for x in e.link_faces) and len(e.link_faces) == 2 or all(abs(v.co.x) < 1e-5 for v in e.verts):
                    continue
                a, b = loop.vert, loop.link_loop_next.vert
                bm.faces.new((near[a], near[b], far[b], far[a])).material_index = 1
        for v in [v for v in bm.verts if not v.link_faces]:
            bm.verts.remove(v)
        self.remove(faces)
        return finish(bm, "recess", [mat, wall], angle=30)

    def well(self, y, z, r, inner, mat="gap", low=0.2, n=64):
        """바퀴 안쪽 덮개. 바깥 가장자리를 차체 곡면 바로 안쪽에 맞춘다."""
        bm = bmesh.new()
        rings = []
        for k in range(n + 1):
            a = math.radians(-50 + 280 * k / n)
            py, pz = y + r * math.cos(a), z + r * math.sin(a)
            hit = self.drop("side", py, pz) if pz > low else None
            if hit:
                rings.append([bm.verts.new((hit[0].x - 0.010, py, pz)), bm.verts.new((inner, py, pz))])
        hub = bm.verts.new((inner, y, z))
        for a, b in zip(rings, rings[1:]):
            bm.faces.new((a[0], b[0], b[1], a[1]))
            bm.faces.new((a[1], b[1], hub))
        bm.normal_update()
        for f in bm.faces:  # 바퀴 쪽을 보게
            c = f.calc_center_median()
            want = Vector((1, 0, 0)) if len(f.verts) == 3 else Vector((0, y - c.y, z - c.z))
            if f.normal.dot(want) < 0:
                f.normal_flip()
        return finish(bm, "well", [mat])

    def cover(self, faces, mat, lift=0.0):
        """잘라 낸 면과 같은 곡면의 덮개(전조등 유리). recess보다 먼저 부른다."""
        bm, seen = bmesh.new(), {}
        for f in faces:
            for v in f.verts:
                if v not in seen:
                    seen[v] = bm.verts.new(v.co + self.normal_at(v.co) * lift)
            bm.faces.new([seen[v] for v in f.verts])
        return finish(bm, "cover", [mat], normals=lambda me: [self.normal_at(v.co) for v in me.vertices])

    def drop(self, view, a, b, start=3.0):
        """2D 점을 곡면에 붙인다. (위치, 법선)"""
        if isinstance(view, tuple):  # ("turn", 안쪽 x, 안쪽 y): 모서리를 돌아가며 비춘다. a는 뒤(0)나 앞(180)에서 옆(90)으로 도는 각도
            u = Vector((math.sin(math.radians(a)), math.cos(math.radians(a)), 0))
            loc, _, _, _ = self.bvh.ray_cast(Vector((view[1], view[2], b)) + u * start, -u)
            return (loc, self.normal_at(loc)) if loc else None
        o, d = {"side": ((start, a, b), (-1, 0, 0)), "front": ((a, -start, b), (0, 1, 0)), "rear": ((a, start, b), (0, -1, 0)), "top": ((a, b, start), (0, 0, -1))}[view]
        loc, _, _, _ = self.bvh.ray_cast(Vector(o), Vector(d))
        if loc is None:
            return None
        return loc, self.normal_at(loc)

    def trace(self, view, path, step=0.02):
        out = []
        for p, q in zip(path, path[1:]):
            n = max(1, int(math.dist(p, q) / step))
            for k in range(n):
                t = k / n
                hit = self.drop(view, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
                if hit:
                    out.append(hit)
        hit = self.drop(view, *path[-1])
        return out + [hit] if hit else out

    def ribbon(self, view, path, width=0.005, mat="gap", lift=0.0006, step=0.02):
        """곡면을 따라가는 얇은 띠. 문틈과 몰딩에 쓴다."""
        pts = self.trace(view, path, step)
        bm = bmesh.new()
        prev = None
        for i, (p, n) in enumerate(pts):
            a, b = pts[max(0, i - 1)][0], pts[min(len(pts) - 1, i + 1)][0]
            side = (b - a).cross(n).normalized() * width / 2
            pair = (bm.verts.new(p + n * lift - side), bm.verts.new(p + n * lift + side))
            if prev:
                f = bm.faces.new((prev[0], prev[1], pair[1], pair[0]))
                f.normal_update()
                if f.normal.dot(n) < 0:
                    f.normal_flip()
            prev = pair
        return finish(bm, "ribbon", [mat])

    def strip(self, marks, zs, mats, lift=0.004, frame=None):
        """차체 뒤나 앞을 돌아 옆까지 이어지는 등. marks: (보는 방향, 가로 자리) 목록, mats: 구간마다 재질."""
        names = list(dict.fromkeys(mats))
        bm = bmesh.new()
        cols, edge = [], []
        for view, a in marks:
            hits = [self.drop(view, a, z) for z in zs]
            cols.append([bm.verts.new(p + n * lift) for p, n in hits])
            edge.append([p + n * lift for p, n in hits])
        flip = None
        for i, (a, b) in enumerate(zip(cols, cols[1:])):
            for k in range(len(zs) - 1):
                f = bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
                f.material_index = names.index(mats[i])
                if flip is None:
                    f.normal_update()
                    flip = f.normal.dot(self.normal_at(f.calc_center_median())) < 0
        if flip:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        out = [finish(bm, "strip", names, angle=60)]
        if frame:
            loop = [c[0] for c in edge] + edge[-1][1:-1] + [c[-1] for c in reversed(edge)]
            out.append(tube(loop, frame[0], frame[1], sides=6))
        return out

    def rail(self, view, path, radius, mat, step=0.03, out=0.0, flat=1.0, closed=False):
        """곡면에 붙은 둥근 몰딩."""
        pts = [p + n * out for p, n in self.trace(view, path, step)]
        return tube(pts, radius, mat, closed=closed, flat=flat)

    def border(self, mat, radius, trim, keep=None):
        """어떤 재질 영역의 둘레를 따라 고무나 크롬 테두리를 두른다."""
        idx = self.index(mat)
        edges = [e for e in self.bm.edges if len({f.material_index == idx for f in e.link_faces}) == 2 or (len(e.link_faces) == 1 and e.link_faces[0].material_index == idx)]
        edges = [e for e in edges if any(abs(v.co.x) > 1e-5 for v in e.verts)]
        link = {}
        for e in edges:
            for v in e.verts:
                link.setdefault(v, []).append(e)
        out, seen = [], set()
        for e in edges:
            if e in seen:
                continue
            seen.add(e)
            chain = [e.verts[0], e.verts[1]]
            for end in (1, 0):
                while True:
                    v = chain[-1] if end else chain[0]
                    nxt = [x for x in link[v] if x not in seen]
                    if not nxt:
                        break
                    seen.add(nxt[0])
                    w = nxt[0].other_vert(v)
                    chain.append(w) if end else chain.insert(0, w)
            # 자를 때 생긴 아주 짧은 토막은 건너뛰어 테두리가 울지 않게 한다
            pts = []
            for v in chain:
                p = v.co + self.normal_at(v.co) * radius * 0.25
                if not pts or (p - pts[-1]).length > radius * 0.7:
                    pts.append(p)
            if len(pts) > 3 and (chain[0].co - chain[-1].co).length < 1e-4:
                pts[-1] = pts[0].copy()
            if len(pts) < 4 or (keep and not keep(sum(pts, Vector()) / len(pts))):
                continue
            loop = (pts[0] - pts[-1]).length < 1e-4
            out.append(tube(pts[:-1] if loop else pts, radius, trim, closed=loop, sides=6))
        return out

    def done(self, name="skin"):
        bm = self.bm
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        copy = bmesh.ops.duplicate(bm, geom=[*bm.verts, *bm.edges, *bm.faces])["geom"]
        for v in copy:
            if isinstance(v, bmesh.types.BMVert):
                v.co.x *= -1
        bmesh.ops.reverse_faces(bm, faces=[f for f in copy if isinstance(f, bmesh.types.BMFace)])
        bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if abs(v.co.x) < 1e-5], dist=1e-5)
        return finish(bm, name, self.names, normals=lambda me: [self.normal_at(v.co) for v in me.vertices])


# ---- 바퀴

def tyre(R, r, w, mat="tyre", band=None):
    h = w / 2
    prof = [(r - 0.004, -h * 0.72), (r + 0.012, -h * 0.86), (r + (R - r) * 0.45, -h * 1.0), (R - 0.022, -h * 0.93), (R - 0.007, -h * 0.82), (R, -h * 0.70)]
    n = 4
    for k in range(n):
        c = -h * 0.70 + (k + 0.5) * (h * 1.4 / n)
        if k:
            g = -h * 0.70 + k * (h * 1.4 / n)
            prof += [(R + 0.001, g - 0.0045), (R - 0.008, g - 0.003), (R - 0.008, g + 0.003), (R + 0.001, g + 0.0045)]
        prof += [(R + 0.0015, c)]
    prof += [(R, h * 0.70), (R - 0.007, h * 0.82), (R - 0.022, h * 0.93), (r + (R - r) * 0.45, h * 1.0), (r + 0.012, h * 0.86), (r - 0.004, h * 0.72)]
    mats = [mat] * (len(prof) - 1)
    out = [revolve(prof, mats, 72, name="tyre", angle=40)]
    if band:
        a, b, m = band
        z = lambda q: h * (0.86 + 0.14 * min(1, (q - r - 0.012) / ((R - r) * 0.45 - 0.012))) if q < r + (R - r) * 0.45 else h * (1.0 - 0.07 * (q - r - (R - r) * 0.45) / (R - 0.022 - r - (R - r) * 0.45))
        qs = [r + (R - r) * (a + (b - a) * k / 6) for k in range(7)]
        out.append(revolve([(q, z(q) + 0.0012) for q in qs], m, 72, name="band"))
    return out


def barrel(r, w, mat="rim", lip=0.012):
    h = w / 2
    return revolve([(r - 0.03, -h * 0.72), (r, -h * 0.78), (r + 0.006, -h * 0.72), (r - 0.012, -h * 0.62), (r - 0.03, -h * 0.2), (r - 0.03, h * 0.35), (r - 0.012, h * 0.62), (r + 0.004, h * 0.74), (r + 0.007, h * 0.80), (r, h * 0.86), (r - lip, h * 0.80), (r - lip - 0.004, h * 0.66), (r - 0.036, h * 0.34), (r - 0.036, -h * 0.2)], mat, 72, name="barrel", angle=40)


def spokes(n, r0, r1, w0, w1, x0, x1, thick, mat="rim", twist=0.0, bevel=0.006, phase=0.0):
    out = []
    for k in range(n):
        bm = bmesh.new()
        vs = []
        for t, r, w, x in ((0, r0, w0, x0), (0.5, (r0 + r1) / 2, (w0 + w1) / 2 * 0.94, x0 + (x1 - x0) * 0.42), (1, r1, w1, x1)):
            vs.append([bm.verts.new((x + dx, sy * w / 2 * tp + twist * t, r)) for dx, sy, tp in ((0, -1, 0.74), (0, 1, 0.74), (-thick, 1, 1), (-thick, -1, 1))])
        for a, b in zip(vs, vs[1:]):
            for i in range(4):
                bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
        bm.faces.new(vs[0][::-1])
        bm.faces.new(vs[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-4], offset=bevel, segments=3, profile=0.5, affect="EDGES", clamp_overlap=True)
        bm.transform(Matrix.Rotation(2 * math.pi * k / n + phase, 4, "X"))
        out.append(finish(bm, "spoke", [mat], angle=45))
    return out


def hub(x, r, mat="rim", bolts=5, bolt_r=0.055, bolt_mat="chrome", cap=None):
    out = [revolve([(0.0001, x + 0.004), (r * 0.35, x + 0.004), (r * 0.42, x), (r, x - 0.004), (r + 0.004, x - 0.03)], mat, 48, name="hub")]
    if cap:
        out.append(revolve([(0.0001, x + 0.016), (cap * 0.6, x + 0.015), (cap * 0.94, x + 0.009), (cap, x)], bolt_mat, 32, name="cap"))
    for k in range(bolts):
        a = 2 * math.pi * k / bolts + 0.3
        out.append(revolve([(0.0001, 0.012), (0.006, 0.012), (0.0085, 0.008), (0.0085, -0.004)], bolt_mat, 6, at=(x, bolt_r * math.cos(a), bolt_r * math.sin(a)), name="bolt", angle=20))
    return out


def brake(r, x=-0.03, caliper=None):
    out = [revolve([(0.05, x), (r, x), (r, x - 0.018), (0.05, x - 0.018)], "disc", 48, name="disc", closed=True)]
    if caliper:
        out.append(rbox((0.05, 0.10, 0.055), (x - 0.008, 0, r - 0.012), caliper, 0.012))
    return out


# ---- 실내

def seat(at, w=0.48, mat="seat", back=0.60, lean=14, head=True, side="seat", bolster=0.05):
    x, y, z = at
    a = math.radians(lean)
    parts = [rbox((w - 2 * bolster, 0.46, 0.13), (x, y, z), mat, 0.045, 4, rot=(math.radians(6), 0, 0))]
    for s in (-1, 1):
        parts.append(rbox((bolster * 1.7, 0.48, 0.17), (x + s * (w / 2 - bolster * 0.7), y, z + 0.012), side, 0.036, 4, rot=(math.radians(6), 0, 0)))
    by, bz = y + 0.25, z + 0.05
    pos = lambda up, fwd=0.0: (x, by + math.sin(a) * up - math.cos(a) * fwd, bz + math.cos(a) * up + math.sin(a) * fwd)
    parts.append(rbox((w - 2 * bolster, 0.12, back), pos(back / 2), mat, 0.045, 4, rot=(-a, 0, 0)))
    for s in (-1, 1):
        p = pos(back * 0.46, 0.012)
        parts.append(rbox((bolster * 1.7, 0.165, back * 0.88), (p[0] + s * (w / 2 - bolster * 0.7), p[1], p[2]), side, 0.036, 4, rot=(-a, 0, 0)))
    for k in range(1, 5):
        p = pos(back * (0.14 + 0.16 * k), 0.0585)
        parts.append(rbox((w - 2.6 * bolster, 0.004, 0.005), p, "gap", 0, rot=(-a, 0, 0)))
    if head:
        parts.append(rbox((w * 0.52, 0.09, 0.15), pos(back + 0.11), mat, 0.04, 4, rot=(-a, 0, 0)))
        for s in (-1, 1):
            p = pos(back + 0.02)
            parts.append(tube([(p[0] + s * 0.06, p[1], p[2] - 0.02), (p[0] + s * 0.06, p[1] + 0.012, p[2] + 0.06)], 0.006, "chrome"))
    return parts


def wheel_steering(at, R=0.185, tilt=24, grip="trim", spoke="trim", n=2, thick=0.013):
    x, y, z = at
    ring = [(R * math.cos(2 * math.pi * k / 56), 0, R * math.sin(2 * math.pi * k / 56)) for k in range(56)]
    parts = [tube(ring, thick, grip, closed=True, sides=12)]
    angles = {2: (-12, 192), 3: (0, 180, 270), 4: (-18, 18, 162, 198)}[n]
    for d in angles:
        a = math.radians(d)
        parts.append(tube([(0.03 * math.cos(a), 0.016, 0.03 * math.sin(a)), (R * 0.6 * math.cos(a), 0.012, R * 0.6 * math.sin(a)), (R * math.cos(a), 0, R * math.sin(a))], lambda t: 0.015 - 0.005 * t, spoke, sides=8, flat=0.6))
    parts.append(revolve([(0.0001, -0.004), (0.035, -0.002), (0.05, 0.01), (0.052, 0.05)], spoke, 32, axis="y", name="boss"))
    parts.append(tube([(0, 0.03, 0), (0, 0.42, 0)], 0.022, "trim"))
    m = Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt), 4, "X") @ Matrix.Rotation(math.pi, 4, "Z")
    for p in parts:
        p.data.transform(m)
    return parts


def dial(at, r, tilt=0, face="gap", ring="chrome", needle=40):
    x, y, z = at
    parts = [revolve([(0.0001, 0.0), (r, 0.0)], face, 40, axis="y"), revolve([(r, 0.002), (r, -0.008), (r + 0.005, -0.008), (r + 0.007, 0.004)], ring, 40, axis="y")]
    for k in range(11):
        a = math.radians(225 - 27 * k)
        parts.append(rbox((0.0022, 0.001, r * 0.17), (r * 0.80 * math.cos(a), -0.0015, r * 0.80 * math.sin(a)), "gauge", 0, rot=(0, math.pi / 2 - a, 0)))
    a = math.radians(225 - needle)
    parts.append(rbox((0.0026, 0.001, r * 0.68), (r * 0.32 * math.cos(a), -0.003, r * 0.32 * math.sin(a)), "light_signal", 0, rot=(0, math.pi / 2 - a, 0)))
    m = Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt), 4, "X") @ Matrix.Rotation(math.pi, 4, "Z")
    for p in parts:
        p.data.transform(m)
    return parts


# ---- 묶기, 미리보기, 내보내기

class Car:
    """차체와 두 문에 부품을 나눠 담는다. 모든 부품은 오른쪽(x>0)만 만들고 뒤집어 붙인다.
    명령 끝의 `-- <출력 폴더> [미리보기 이름,...]`을 읽고 빈 장면에서 시작한다."""

    def __init__(self, name):
        self.name = name
        self.out, *shots = sys.argv[sys.argv.index("--") + 1:]
        self.shots = shots[0].split(",") if shots else []
        self.body, self.doors = [], {1: [], -1: []}
        bpy.ops.wm.read_factory_settings(use_empty=True)

    def add(self, *parts):
        """가운데에 있거나 이미 좌우가 다 있는 부품."""
        for p in parts:
            self.body.extend(p if isinstance(p, (list, tuple)) else [p])

    def pair(self, *parts, door=False):
        """좌우 한 쌍. door면 문에 붙어 함께 움직인다."""
        for p in parts:
            for o in p if isinstance(p, (list, tuple)) else [p]:
                a, b = both(o)
                if door:
                    self.doors[1].append(a)
                    self.doors[-1].append(b)
                else:
                    self.body += [a, b]

    def open_door(self, skin, poly, **options):
        parts, frame = skin.door(poly, **options)
        for s in (1, -1):
            self.doors[s] += parts[s]
        self.pair(frame)

    def finish(self, hinge, views):
        """hinge: 오른쪽 문 경첩 자리. views: 미리보기 이름 → (카메라 자리, 보는 곳, 렌즈)."""
        join(self.body, "body")
        join(self.doors[1], "door_l", hinge)
        join(self.doors[-1], "door_r", (-hinge[0], *hinge[1:]))
        bpy.context.view_layer.update()
        parts = [o for o in bpy.data.objects if o.type == "MESH"]
        tris = sum(len(p.vertices) - 2 for o in parts for p in o.data.polygons)
        pts = [o.matrix_world @ v.co for o in parts for v in o.data.vertices]
        size = [max(p[i] for p in pts) - min(p[i] for p in pts) for i in (1, 0, 2)]
        print(f"MODEL {self.name} tris {tris} size {size[0]:.3f} x {size[1]:.3f} x {size[2]:.3f}", flush=True)
        if self.shots:
            preview(f"{self.out}/{self.name}", {k: views[k] for k in self.shots})
        else:
            publish(self.out)


def join(objs, name, origin=None):
    objs = [o for o in objs if o]
    vl = bpy.context.view_layer
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    vl.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = vl.objects.active
    o.name = o.data.name = name
    if origin:
        o.data.transform(Matrix.Translation(-Vector(origin)))
        o.matrix_world = Matrix.Translation(origin)
    return o


def place_wheels(make, front, rear, same=False):
    """front/rear: (x, y, z, 크기 배율). 바퀴 하나를 만들어 좌우가 같이 쓴다. 앞뒤 크기도 같으면 same."""
    out, base = [], None
    for tag, (x, y, z, k) in (("f", front), ("r", rear)):
        if base and same:
            base = bpy.data.objects.new(f"wheel_{tag}l", base.data)
            bpy.context.collection.objects.link(base)
        else:
            base = join(make(tag), f"wheel_{tag}l")
            base.data.transform(Matrix.Scale(k, 4))
        base.matrix_world = Matrix.Translation((x, y, z))
        other = bpy.data.objects.new(f"wheel_{tag}r", base.data)
        bpy.context.collection.objects.link(other)
        other.matrix_world = Matrix.Translation((-x, y, z)) @ Matrix.Rotation(math.pi, 4, "Z")
        out += [base, other]
    return out


def preview(path, shots, size=(900, 520), samples=48):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"
    pr.refresh_devices()
    for d in pr.devices:
        d.use = d.type == "METAL"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.51, 0.52, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    sc.world = w
    keep = []
    for loc, rot, sx, sy, e in (((0, 0, 6), (0, 0, 0), 3.2, 9, 420), ((-7, 0, 3.2), (0, math.radians(-70), 0), 2.6, 9, 160), ((7, -2, 3), (0, math.radians(72), 0), 2.4, 8, 140)):
        l = bpy.data.lights.new("a", "AREA")
        l.shape, l.size, l.size_y, l.energy = "RECTANGLE", sx, sy, e
        o = bpy.data.objects.new("a", l)
        o.location, o.rotation_euler = loc, rot
        sc.collection.objects.link(o)
        keep.append(o)
    bpy.ops.mesh.primitive_plane_add(size=40)
    floor = bpy.context.object
    MATS["floor"] = ((0.55, 0.55, 0.53), 0.0, 0.6)
    floor.data.materials.append(material("floor"))
    keep.append(floor)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.clip_start = 0.02
    keep.append(cam)
    sc.render.resolution_x, sc.render.resolution_y = size
    for name, (pos, target, lens) in shots.items():
        cam.location = pos
        cam.data.lens = lens
        cam.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{path}-{name}.png"
        bpy.ops.render.render(write_still=True)
    for o in keep:
        bpy.data.objects.remove(o)

