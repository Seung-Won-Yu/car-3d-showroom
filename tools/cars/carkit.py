"""실내 부품을 만드는 도형들. Blender 안에서만 돈다.
좌표: x 오른쪽, y 뒤쪽(앞 범퍼가 음수), z 위. 단위 m."""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector


def finish(bm, mat, angle=35):
    """bmesh를 물체로. 이웃한 면이 angle(도)보다 크게 꺾이면 모서리를 세운다. 재질은 이름만 달고, 색은 실내 스크립트가 정한다."""
    me = bpy.data.meshes.new(mat)
    bm.normal_update()
    for f in bm.faces:
        f.smooth = True
    limit = math.radians(angle)
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < limit
    bm.to_mesh(me)
    bm.free()
    me.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat))
    o = bpy.data.objects.new(mat, me)
    bpy.context.collection.objects.link(o)
    return o


def rbox(size, at, mat, bevel=0.01, seg=3, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.49), segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X"))
    return finish(bm, mat, 50)


def revolve(profile, mat, segs=48, at=(0, 0, 0), axis="x"):
    """profile: (반지름, 축 방향 위치) 목록"""
    bm = bmesh.new()
    rings = []
    for k in range(segs):
        a = 2 * math.pi * k / segs
        rings.append([bm.verts.new((u, r * math.cos(a), r * math.sin(a))) for r, u in profile])
    for k in range(segs):
        a, b = rings[k], rings[(k + 1) % segs]
        for i in range(len(profile) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == "y":
        bm.transform(Matrix.Rotation(math.pi / 2, 4, "Z"))
    if axis == "z":
        bm.transform(Matrix.Rotation(-math.pi / 2, 4, "Y"))
    bm.transform(Matrix.Translation(at))
    return finish(bm, mat, 32)


def tube(points, radius, mat, closed=False, sides=8, flat=1.0):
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
    return finish(bm, mat, 60)


def loft(rings, mat, caps=(True, True), angle=35):
    """같은 수의 점으로 된 고리들을 이어 면을 만든다."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    m = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for k in range(m):
            bm.faces.new((a[k], a[(k + 1) % m], b[(k + 1) % m], b[k]))
    if caps[0]:
        bm.faces.new(vs[0][::-1])
    if caps[1]:
        bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return finish(bm, mat, angle)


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
    return loft(rings, mat, angle=50)


def stick(o, p, n, along=(0, 1, 0)):
    """원점에 만든 부품을 곡면 위에 세운다(z가 법선, y가 along)."""
    z = Vector(n).normalized()
    x = Vector(along).cross(z).normalized()
    y = z.cross(x)
    o.data.transform(Matrix.Translation(p) @ Matrix((x, y, z)).transposed().to_4x4())
    return o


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


def smooth_path(points, n=10):
    """점들을 지나는 매끈한 곡선(Catmull-Rom)."""
    pts = [Vector(p) for p in points]
    m = len(pts)
    out = []
    for i in range(m - 1):
        p0 = pts[i - 1] if i else pts[0] * 2 - pts[1]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[i + 2] if i + 2 < m else p2 * 2 - p1
        for k in range(n):
            t = k / n
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out
