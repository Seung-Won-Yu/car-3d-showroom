"""받은 glb를 쇼룸이 읽는 모양으로 바꾼다. Blender 안에서만 돈다(그늘을 굽는 데 Cycles를 쓴다).

원본의 꼭짓점과 표면 방향은 건드리지 않고 고르고 나누기만 한다. 그래야 차체 반사가 원본 그대로 남는다.
좌표는 three.js와 같다. 길이는 m, 왼쪽이 +x, 위가 +y, 앞이 +z.
"""
import json
import os
import re
import struct
import sys

import bpy
import numpy as np

SIZES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


class Part:
    def __init__(self, node, mat, pos, nrm, uv, tri, group="body"):
        self.node, self.mat, self.pos, self.nrm, self.uv, self.tri, self.group = node, mat, pos, nrm, uv, tri, group
        self.ao = None

    def keep(self, faces, group=None):
        """고른 면만 남긴 새 조각. 쓰지 않는 꼭짓점은 버린다."""
        tri = self.tri[faces]
        used, tri = np.unique(tri, return_inverse=True)
        part = Part(self.node, self.mat, self.pos[used], self.nrm[used], self.uv[used], tri.reshape(-1, 3), group or self.group)
        part.ao = None if self.ao is None else self.ao[used]
        return part

    def islands(self):
        """서로 붙어 있는 면끼리 같은 번호를 준다. 같은 자리의 꼭짓점은 붙은 것으로 본다."""
        _, spot = np.unique(np.round(self.pos * 1e5).astype(np.int64), axis=0, return_inverse=True)
        corner = spot.ravel()[self.tri]
        label = np.arange(corner.max() + 1)
        while True:
            low = label[corner].min(1)
            new = label.copy()
            np.minimum.at(new, corner.ravel(), np.repeat(low, 3))
            np.minimum.at(new, label[corner].ravel(), np.repeat(low, 3))
            new = new[new]
            if (new == label).all():
                break
            label = new
        _, face = np.unique(label[corner[:, 0]], return_inverse=True)
        return face.ravel()

    def boxes(self, face):
        """섬마다 차지하는 상자의 양 끝."""
        count = face.max() + 1
        lo, hi = np.full((count, 3), np.inf), np.full((count, 3), -np.inf)
        corners = self.pos[self.tri]
        np.minimum.at(lo, face, corners.min(1))
        np.maximum.at(hi, face, corners.max(1))
        return lo, hi


def inside(outline, points):
    """points(z, y)가 outline 다각형 안에 있는지."""
    a = np.asarray(outline, float)
    b = np.roll(a, -1, 0)
    hit = np.zeros(len(points), bool)
    for (z0, y0), (z1, y1) in zip(a, b):
        cross = (y0 > points[:, 1]) != (y1 > points[:, 1])
        at = z0 + (points[:, 1] - y0) * (z1 - z0) / (y1 - y0 if y1 != y0 else 1e-12)
        hit ^= cross & (points[:, 0] < at)
    return hit


def split(part, faces, normal, offset):
    """고른 면 가운데 평면(normal·p = offset)에 걸친 것을 평면을 따라 둘로 자른다. 자른 자리의 방향과 그림 좌표도 이어 붙인다."""
    side = part.pos @ normal - offset
    side[np.abs(side) < 1e-6] = 0
    above = side[part.tri] > 0
    count = above.sum(1)
    cut = faces & ((count == 1) | (count == 2))
    if not cut.any():
        return part, faces
    tri, above = part.tri[cut], above[cut]
    lone = np.where(above.sum(1) == 1, above.argmax(1), (~above).argmax(1))
    a, b, c = (np.take_along_axis(tri, ((lone + k) % 3)[:, None], 1)[:, 0] for k in range(3))

    def middle(i, j):
        # 이웃한 면이 같은 점을 얻도록 언제나 번호가 작은 쪽에서 잰다
        i, j = np.minimum(i, j), np.maximum(i, j)
        t = (side[i] / (side[i] - side[j]))[:, None]
        n = part.nrm[i] * (1 - t) + part.nrm[j] * t
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        return part.pos[i] * (1 - t) + part.pos[j] * t, n, (part.uv[i] * (1 - t) + part.uv[j] * t).astype(np.float32)

    p, q = middle(a, b), middle(a, c)
    at, n = len(part.pos), len(a)
    pi, qi = np.arange(at, at + n), np.arange(at + n, at + 2 * n)
    new = np.concatenate([np.stack(t, 1) for t in ((a, pi, qi), (pi, b, c), (pi, c, qi))])
    pos, nrm, uv = (np.concatenate(v) for v in zip((part.pos, part.nrm, part.uv), p, q))
    corners = pos[new]
    solid = np.linalg.norm(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]), axis=1) > 1e-12
    made = Part(part.node, part.mat, pos, nrm, uv, np.concatenate([part.tri[~cut], new[solid]]), part.group)
    return made, np.concatenate([faces[~cut], np.ones(int(solid.sum()), bool)])


def read(path):
    with open(path, "rb") as f:
        assert f.read(4) == b"glTF"
        f.read(8)
        size, _ = struct.unpack("<II", f.read(8))
        doc = json.loads(f.read(size))
        f.read(8)
        blob = f.read()

    def view(i):
        v = doc["bufferViews"][i]
        at = v.get("byteOffset", 0)
        return blob[at:at + v["byteLength"]], v.get("byteStride")

    def array(i):
        a = doc["accessors"][i]
        kind, width = np.dtype(SIZES[a["componentType"]]), WIDTHS[a["type"]]
        raw, stride = view(a["bufferView"])
        stride = stride or kind.itemsize * width
        rows = np.ndarray((a["count"], width), kind, raw, a.get("byteOffset", 0), (stride, kind.itemsize))
        return rows.copy()

    parts = []

    def visit(i, parent):
        node = doc["nodes"][i]
        if "matrix" in node:
            local = np.array(node["matrix"], float).reshape(4, 4).T
        else:
            x, y, z, w = node.get("rotation", (0, 0, 0, 1))
            turn = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            local = np.eye(4)
            local[:3, :3] = turn * np.array(node.get("scale", (1, 1, 1)))
            local[:3, 3] = node.get("translation", (0, 0, 0))
        world = parent @ local
        for p in doc["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
            at = p["attributes"]
            pos = array(at["POSITION"]).astype(float) @ world[:3, :3].T + world[:3, 3]
            nrm = array(at["NORMAL"]).astype(float) @ np.linalg.inv(world[:3, :3])
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
            uv = array(at["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in at else np.zeros((len(pos), 2), np.float32)
            tri = array(p["indices"]).reshape(-1, 3).astype(np.int64)
            if np.linalg.det(world[:3, :3]) < 0:
                tri = tri[:, ::-1]
            parts.append(Part(node.get("name", ""), doc["materials"][p["material"]]["name"], pos, nrm, uv, tri))
        for child in node.get("children", []):
            visit(child, world)

    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        visit(root, np.eye(4))
    return doc, view, parts


class Car:
    """front: 원본에서 앞을 가리키는 축(three.js 좌표), scale: 원본 길이에 곱해 m로 만드는 값,
    skip: 처음부터 뺄 조각의 이름이나 재질(정규식), centred: 원본의 좌우 가운데가 이미 0인지"""

    def __init__(self, path, front="+z", scale=1.0, skip=None, centred=False):
        self.doc, self.view, self.parts = read(path)
        if skip:
            self.parts = [p for p in self.parts if not re.search(skip, p.mat) and not re.search(skip, p.node)]
        turn = {"+z": np.eye(3), "-x": np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]]), "+x": np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]]), "-z": np.diag([-1, 1, -1])}[front]
        for p in self.parts:
            p.pos, p.nrm = p.pos @ turn.T * scale, p.nrm @ turn.T
        lo, hi = self.bounds()
        self.shift(-(lo + hi) / 2 * [not centred, 0, 1] - [0, lo[1], 0])
        self.pivots, self.axes, self.looks, self.patches, self.origin, self.sheets, self.tiles = {}, {}, {}, {}, {}, {}, {}

    def shift(self, by):
        for p in self.parts:
            p.pos = p.pos + by

    def bounds(self):
        return np.min([p.pos.min(0) for p in self.parts], 0), np.max([p.pos.max(0) for p in self.parts], 0)

    def find(self, node=None, mat=None, group=None):
        return [p for p in self.parts if (not node or re.search(node, p.node)) and (not mat or re.search(mat, p.mat)) and (not group or p.group == group)]

    def source(self, mat):
        """조각의 원래 재질."""
        return next(m for m in self.doc["materials"] if m["name"] == self.origin.get(mat, mat))

    def maps(self, mat):
        """재질이 쓰는 그림: 종류 → glTF의 그림 참조."""
        m = self.source(mat)
        pbr = m.get("pbrMetallicRoughness", {})
        return {"color": pbr.get("baseColorTexture"), "rough": pbr.get("metallicRoughnessTexture"), "normal": m.get("normalTexture"), "glow": m.get("emissiveTexture")}

    def patch(self, mat, role):
        """재질의 그림 하나에 덮어 그릴 것들(slim.mjs가 읽는다)."""
        return self.patches.setdefault(self.doc["textures"][self.maps(mat)[role]["index"]]["source"], {})

    def wipe(self, mat, *boxes):
        """그림에 인쇄된 글자나 로고를 둘레 색으로 덮는다. boxes: (왼쪽, 위, 오른쪽, 아래) 0~1"""
        for role in ("color", "rough", "normal"):
            self.patch(mat, role).setdefault("wipe", []).extend([x0, y0, x1 - x0, y1 - y0] for x0, y0, x1, y1 in boxes)

    def tones(self, p):
        """면마다 색 그림에서 읽은 색(0~1)."""
        image = self.doc["textures"][self.maps(p.mat)["color"]["index"]]["source"]
        if image not in self.sheets:
            entry = self.doc["images"][image]
            path = os.path.join(bpy.app.tempdir, f"sheet{image}")
            with open(path, "wb") as f:
                f.write(self.view(entry["bufferView"])[0])
            sheet = bpy.data.images.load(path)
            sheet.colorspace_settings.name = "Non-Color"
            w, h = sheet.size
            pixels = np.empty(w * h * 4, np.float32)
            sheet.pixels.foreach_get(pixels)
            self.sheets[image] = pixels.reshape(h, w, 4)[::-1, :, :3].copy()
            bpy.data.images.remove(sheet)
        sheet = self.sheets[image]
        h, w = sheet.shape[:2]
        at = p.uv[p.tri].mean(1) % 1
        return sheet[(at[:, 1] * h).astype(int).clip(0, h - 1), (at[:, 0] * w).astype(int).clip(0, w - 1)]

    def move(self, group, node=None, mat=None, where=None, faces=None, frm=None, tone=None):
        """조각을 group으로 옮긴다. where(lo, hi)는 떨어진 덩어리마다, faces(가운데)와 tone(색)은 면마다 고른다. group이 None이면 지운다."""
        moved = 0
        for p in self.find(node, mat, frm):
            if where:
                face = p.islands()
                pick = np.broadcast_to(where(*p.boxes(face)), (face.max() + 1,))[face]
            elif faces:
                pick = faces(p.pos[p.tri].mean(1))
            else:
                pick = np.ones(len(p.tri), bool)
            if tone and pick.any():
                pick = pick & tone(self.tones(p))
            if not pick.any():
                continue
            moved += int(pick.sum())
            self.parts.remove(p)
            if not pick.all():
                self.parts.append(p.keep(~pick))
            if group:
                self.parts.append(p.keep(pick, group))
        print(f"  {'삭제' if group is None else group}: {moved}면  {node or ''} {mat or ''}")
        if not moved:
            sys.exit(f"고른 면이 없다: {group} {node} {mat}")
        return moved

    def mirror(self, frm, to):
        """frm 묶음을 좌우로 뒤집어 to 묶음을 새로 만든다."""
        flip = np.array([-1, 1, 1])
        for p in self.find(group=frm):
            self.parts.append(Part(p.node, p.mat, p.pos * flip, p.nrm * flip, p.uv.copy(), p.tri[:, ::-1].copy(), to))

    def drop(self, node=None, mat=None, where=None, faces=None):
        return self.move(None, node, mat, where, faces)

    def carve(self, group, outline, node=None, mat=None, near=0.3, far=9, pad=0.02):
        """옆에서 본 (z, y) 다각형을 따라 면을 잘라 그 안쪽을 group으로 옮긴다. near~far: 가운데에서 옆으로 떨어진 거리(m)"""
        side = 1 if group.split("_")[1] == "l" else -1
        a = np.asarray(outline, float)
        edges = list(zip(a, np.roll(a, -1, 0)))
        lo, hi = a.min(0) - pad, a.max(0) + pad
        moved = 0

        def reach(p):
            corner = p.pos[p.tri]
            x = corner[..., 0].mean(1) * side
            view = corner[..., [2, 1]]
            return (x > near) & (x < far) & (view.max(1) > lo).all(1) & (view.min(1) < hi).all(1)

        for p in self.find(node, mat, "body"):
            faces = reach(p)
            if not faces.any():
                continue
            old = p
            for (z0, y0), (z1, y1) in edges:
                normal = np.array([0, z1 - z0, y0 - y1])
                normal = normal / np.linalg.norm(normal)
                view = p.pos[p.tri][..., [2, 1]]
                box_lo, box_hi = np.minimum((z0, y0), (z1, y1)) - pad, np.maximum((z0, y0), (z1, y1)) + pad
                close = faces & (view.max(1) > box_lo).all(1) & (view.min(1) < box_hi).all(1)
                p, close = split(p, close, normal, normal @ np.array([0, y0, z0]))
                faces = reach(p)
            pick = faces & inside(outline, p.pos[p.tri].mean(1)[:, [2, 1]])
            self.parts.remove(old)
            if not pick.all():
                self.parts.append(p.keep(~pick))
            if pick.any():
                self.parts.append(p.keep(pick, group))
                moved += int(pick.sum())
        print(f"  {group}: {moved}면  {node or ''} {mat or ''}")

    def jamb(self, group, outer, inner, mat, skin, trim, steps=14, both=True):
        """carve보다 먼저 부른다. 문을 열었을 때 바깥 철판과 안쪽 내장재 사이가 비어 보이지 않게, 문과 차체의 테두리를 면으로 막는다.
        outer와 inner는 문 둘레를 같은 순서로 따라간 (z, y) 점들. skin, trim: 바깥과 안쪽 면을 찾을 재질, both: 차체 쪽에도 만들지"""
        side = 1 if group.split("_")[1] == "l" else -1

        def trace(line, mats):
            points = np.concatenate([np.linspace(a, b, steps, endpoint=False) for a, b in zip(line[:-1], line[1:])] + [np.array([line[-1]])])
            corner = np.concatenate([p.pos[p.tri] for p in self.parts if re.fullmatch(mats, p.mat) and p.group == "body"])
            corner = corner[(corner[..., 0] * side > 0.3).all(1)]
            a, b, c = (corner[:, k, [2, 1]] for k in range(3))
            area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
            flat = np.abs(area) < 1e-9
            area[flat] = 1
            x = np.full(len(points), np.nan)
            for i, (z, y) in enumerate(points):
                v = ((z - a[:, 0]) * (c[:, 1] - a[:, 1]) - (y - a[:, 1]) * (c[:, 0] - a[:, 0])) / area
                w = ((b[:, 0] - a[:, 0]) * (y - a[:, 1]) - (b[:, 1] - a[:, 1]) * (z - a[:, 0])) / area
                hit = ~flat & (v >= -1e-3) & (w >= -1e-3) & (v + w <= 1.001)
                if hit.any():
                    x[i] = ((corner[:, 0, 0] * (1 - v - w) + corner[:, 1, 0] * v + corner[:, 2, 0] * w)[hit] * side).max()
            at = np.arange(len(x))
            known = ~np.isnan(x)
            x = np.interp(at, at[known], x[known])
            x = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(x, 2, "edge"), 5), 1)
            return np.stack([x * side, points[:, 1], points[:, 0]], 1)

        out, into = trace(np.asarray(outer, float), skin), trace(np.asarray(inner, float), trim)
        print(f"  문틀 {group}: 바깥 {abs(out[:, 0]).min():.3f}~{abs(out[:, 0]).max():.3f}, 안쪽 {abs(into[:, 0]).min():.3f}~{abs(into[:, 0]).max():.3f}")
        out[:, 0] -= side * 0.003
        n = len(out)
        pos = np.concatenate([out, into])
        i = np.arange(n - 1)
        tri = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + 1 + n, i + n], 1)])
        across = np.cross(pos[tri][:, 1] - pos[tri][:, 0], pos[tri][:, 2] - pos[tri][:, 0])
        nrm = np.zeros_like(pos)
        for k in range(3):
            np.add.at(nrm, tri[:, k], across)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
        middle = pos.mean(0)
        if ((pos - middle) * nrm)[:, 1:].sum() < 0:
            tri, nrm = tri[:, ::-1], -nrm
        uv = np.zeros((len(pos), 2), np.float32)
        self.parts.append(Part("jamb", mat, pos, nrm, uv, tri, group))  # 문 쪽은 바깥을 보고
        if both:
            self.parts.append(Part("jamb", mat, pos.copy(), -nrm, uv, tri[:, ::-1], "body"))  # 차체 쪽은 문을 본다

    def spin(self, group, at=None, node=None, mat=None):
        """핸들이나 바늘처럼 납작한 묶음이 도는 축을 잰다. 가장 얇은 방향이 축이고 운전석을 향한다. node와 mat으로 잴 조각을 고른다."""
        pos = np.concatenate([p.pos[np.unique(p.tri)] for p in self.find(node, mat, group)])
        middle = (pos.min(0) + pos.max(0)) / 2
        axis = np.linalg.svd(pos - pos.mean(0), full_matrices=False)[2][2]
        axis *= -np.sign(axis[2])
        self.pivots[group], self.axes[group] = tuple(middle if at is None else at), [round(float(v), 4) for v in axis]
        print(f"  축 {group}", np.round(self.pivots[group], 3), "방향", self.axes[group])

    def recast(self, mat, node=None, old=None, where=None, faces=None, tone=None):
        """고른 면에 새 재질 이름을 붙인다. 그림은 원래 재질의 것을 쓴다."""
        self.move("recast", node, old, where, faces, "body", tone)
        for p in self.find(group="recast"):
            self.origin[mat] = self.origin.get(p.mat, p.mat)
            p.mat, p.group = mat, "body"

    def smooth(self, least=0.0004, most=0.02, rounds=2, fine=None, longest=1.0):
        """성긴 모델의 각진 곡면을 둥글게 나눈다. 표면 방향이 가리키는 대로 변을 휘고, 휜 정도가 least(m)를 넘는 변만 둘로 나눈다.
        fine에 맞는 재질은 longest(m)보다 긴 변도 나눈다. 그늘을 꼭짓점에 굽기 때문에, 면이 크면 그늘이 넓게 번진다.
        이웃한 면은 변을 같이 쓰므로 틈이 생기지 않는다. 바퀴집처럼 두 면이 꺾여 만나는 모서리는 모서리를 따라 휜다."""
        unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12)
        dot = lambda a, b: (a * b).sum(1, keepdims=True)
        before = sum(len(p.tri) for p in self.parts)
        for _ in range(rounds):
            parts = self.parts
            starts = np.cumsum([0] + [len(p.pos) for p in parts])
            pos, nrm, uv = (np.concatenate([getattr(p, k) for p in parts]) for k in ("pos", "nrm", "uv"))
            tri = np.concatenate([p.tri + s for p, s in zip(parts, starts)])
            owner = np.repeat(np.arange(len(parts)), [len(p.tri) for p in parts])
            _, spot = np.unique(np.round(pos * 1e5).astype(np.int64), axis=0, return_inverse=True)
            spot = spot.ravel()
            a, b = tri.ravel(), tri[:, [1, 2, 0]].ravel()
            lo, hi = np.where(spot[a] < spot[b], a, b), np.where(spot[a] < spot[b], b, a)
            _, first, edge = np.unique(spot[lo] * len(pos) + spot[hi], return_index=True, return_inverse=True)
            edge = edge.ravel()
            # 변을 같이 쓰는 면 가운데 방향이 가장 다른 것
            apart = dot(nrm[lo], nrm[lo[first]][edge]) + dot(nrm[hi], nrm[hi[first]][edge])
            order = np.lexsort((apart[:, 0], edge))
            last = order[np.searchsorted(edge[order], np.arange(len(first)))]
            start, end = pos[lo[first]], pos[hi[first]]
            chord = end - start
            long = np.linalg.norm(chord, axis=1, keepdims=True)

            def tangent(ends):
                n, m = nrm[ends[first]], nrm[ends[last]]
                like = dot(n, m)
                flat = unit(np.where(like < -0.99, n, n + m))
                crease = unit(np.cross(n, m))
                t = np.where(abs(like) > 0.99, chord - dot(chord, flat) * flat, dot(chord, crease) * crease)
                return np.where(np.linalg.norm(t, axis=1, keepdims=True) < 0.8 * long, chord, t)

            bulge = (tangent(lo) - tangent(hi)) / 8
            deep = np.linalg.norm(bulge, axis=1)
            round_ = (deep > least) & (deep < np.minimum(most, long[:, 0] * 0.12))
            bulge[~round_] = 0
            small = np.zeros(len(first), bool)
            if fine:
                small[edge[np.repeat([bool(re.fullmatch(fine, parts[k].mat)) for k in owner], 3)]] = True
            cut = round_ | (small & (long[:, 0] > longest))
            pick = cut[edge]
            _, one, made = np.unique(np.minimum(a, b)[pick] * len(pos) + np.maximum(a, b)[pick], return_index=True, return_inverse=True)
            chosen = np.flatnonzero(pick)[one]
            fresh = np.full(len(a), -1)
            fresh[pick] = made.ravel() + len(pos)
            i, j, e = a[chosen], b[chosen], edge[chosen]
            pos, nrm, uv = np.concatenate([pos, (start[e] + end[e]) / 2 + bulge[e]]), np.concatenate([nrm, unit(nrm[i] + nrm[j])]), np.concatenate([uv, (uv[i] + uv[j]) / 2])

            fresh = fresh.reshape(-1, 3)
            count = (fresh >= 0).sum(1)
            faces, whose = [tri[count == 0]], [owner[count == 0]]
            for many, turn in ((1, (fresh >= 0).argmax(1)), (2, ((fresh < 0).argmax(1) + 1) % 3), (3, np.zeros(len(tri), int))):
                at = count == many
                corner, mid = (np.stack([v[at][np.arange(at.sum()), (turn[at] + k) % 3] for k in range(3)]) for v in (tri, fresh))
                (p, q, r), (pq, qr, rp) = corner, mid
                shape = {1: [(p, pq, r), (pq, q, r)], 2: [(pq, q, qr), (p, pq, qr), (p, qr, r)], 3: [(p, pq, rp), (pq, q, qr), (rp, qr, r), (pq, qr, rp)]}[many]
                faces += [np.stack(f, 1) for f in shape]
                whose += [owner[at]] * len(shape)
            faces, whose = np.concatenate(faces), np.concatenate(whose)
            self.parts = [Part(p.node, p.mat, pos, nrm, uv.astype(np.float32), faces[whose == k], p.group) for k, p in enumerate(parts)]
            self.parts = [p.keep(np.ones(len(p.tri), bool)) for p in self.parts]
        print(f"둥글게 나누기: {before} -> {sum(len(p.tri) for p in self.parts)}")

    # ---- 코드로 만든 부품

    def tile(self, mat, size, **sheets):
        """반복되는 무늬를 재질에 붙인다. size: 무늬 한 장의 크기(m), sheets: color와 normal 그림(높이×너비×3, 0~1)"""
        made = {"name": mat, "pbrMetallicRoughness": {}}
        for role, pixels in sheets.items():
            h, w = pixels.shape[:2]
            sheet = bpy.data.images.new(f"{mat}_{role}", w, h, float_buffer=False)
            sheet.colorspace_settings.name = "Non-Color"
            sheet.pixels.foreach_set(np.concatenate([pixels[::-1], np.ones((h, w, 1))], 2).astype(np.float32).ravel())
            sheet.filepath_raw, sheet.file_format = os.path.join(bpy.app.tempdir, f"{mat}_{role}.png"), "PNG"
            sheet.save()
            with open(sheet.filepath_raw, "rb") as f:
                self.doc["images"].append({"data": f.read(), "mimeType": "image/png"})
            self.doc["textures"].append({"source": len(self.doc["images"]) - 1})
            ref = {"index": len(self.doc["textures"]) - 1}
            if role == "color":
                made["pbrMetallicRoughness"]["baseColorTexture"] = ref
            else:
                made["normalTexture"] = ref
        self.doc["materials"].append(made)
        self.tiles[mat] = size

    def emboss(self, mat, name, depth, size=None, flat=None):
        """재질의 색 그림에서 밝은 곳을 솟은 곳으로 보고 표면 방향 그림을 만들어, 둘을 함께 쓰는 새 재질 name을 붙인다.
        depth: 솟은 정도, size: 줄일 크기, flat(그림): 만들기 전에 그림을 고치는 함수"""
        p = self.find(mat=f"^{mat}$")[0]
        self.tones(p)
        sheet = self.sheets[self.doc["textures"][self.maps(mat)["color"]["index"]]["source"]].astype(float)
        if flat:
            sheet = flat(sheet)
        while size and sheet.shape[0] > size:
            sheet = (sheet[::2, ::2] + sheet[1::2, ::2] + sheet[::2, 1::2] + sheet[1::2, 1::2]) / 4
        high = sheet.mean(2) * depth
        n = np.stack([np.roll(high, 1, 1) - np.roll(high, -1, 1), np.roll(high, -1, 0) - np.roll(high, 1, 0), np.ones_like(high)], 2)
        self.tile(name, 1, color=sheet, normal=n / np.linalg.norm(n, axis=2, keepdims=True) / 2 + 0.5)
        for p in self.find(mat=f"^{mat}$"):
            p.mat = name

    def add(self, objects, group="body"):
        """carkit으로 만든 물체를 조각으로 바꿔 넣는다. 무늬는 면이 향한 쪽에서 똑바로 비춘다."""
        for o in objects:
            mesh = o.data
            mesh.calc_loop_triangles()
            loops, count = np.empty(len(mesh.loop_triangles) * 3, np.int32), len(mesh.loops)
            mesh.loop_triangles.foreach_get("loops", loops)
            which = np.empty(len(mesh.loop_triangles), np.int32)
            mesh.loop_triangles.foreach_get("material_index", which)
            spot, place, face = np.empty(count, np.int32), np.empty(len(mesh.vertices) * 3), np.empty(count * 3, np.float32)
            mesh.loops.foreach_get("vertex_index", spot)
            mesh.vertices.foreach_get("co", place)
            mesh.corner_normals.foreach_get("vector", face)
            turn = np.array(o.matrix_world)
            swap = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
            pos = swap(place.reshape(-1, 3) @ turn[:3, :3].T + turn[:3, 3])[spot[loops]]
            nrm = swap(face.reshape(-1, 3) @ np.linalg.inv(turn[:3, :3]))[loops]
            corner = pos.reshape(-1, 3, 3)
            flat = np.abs(np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])).argmax(1).repeat(3)
            uv = np.where((flat == 0)[:, None], pos[:, [2, 1]], np.where((flat == 1)[:, None], pos[:, [0, 2]], pos[:, [0, 1]]))
            for k, slot in enumerate(mesh.materials):
                pick = np.repeat(which == k, 3)
                if not pick.any():
                    continue
                if not any(m["name"] == slot.name for m in self.doc["materials"]):
                    self.doc["materials"].append({"name": slot.name})
                self.parts.append(Part("made", slot.name, pos[pick], nrm[pick], (uv[pick] / self.tiles.get(slot.name, 1)).astype(np.float32), np.arange(pick.sum()).reshape(-1, 3), group))
        for o in objects:
            bpy.data.objects.remove(o)

    # ---- 재질

    def look(self, mats, name, **more):
        """원본 재질(정규식)에 쇼룸에서 쓸 이름과 값을 준다.
        maps: 남길 그림과 크기, error: 면을 줄일 때 허용할 차이(mm, 0이면 그대로), shade: 구운 그늘의 세기"""
        found = [m for m in [*(m["name"] for m in self.doc["materials"]), *self.origin] if re.fullmatch(mats, m)]
        if not found:
            sys.exit(f"없는 재질: {mats}")
        for m in found:
            self.looks[m] = {"name": name, **more}

    # ---- 굽기

    def bake(self, out, seats, clear, floor=1.5, soft=None):
        """그늘과 보이는 정도를 꼭짓점에 굽고, 어디서도 안 보이는 면은 버린다. seats: 실내에서 둘러보는 눈 위치
        soft에 맞는 재질은 다른 부품에 파묻힌 꼭짓점의 그늘이 옆으로 번지지 않게 이웃과 고르게 한다."""
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        scene.cycles.device = "GPU"
        scene.cycles.use_denoising = False
        scene.render.bake.target = "VERTEX_COLORS"
        scene.world = bpy.data.worlds.new("bake")
        white = bpy.data.materials.new("white")

        def build(parts, flip=False, away=0.0):
            """조각들을 하나로 합쳐 Blender에 올린다. away만큼 문을 옆으로 떼어 놓는다."""
            pos, nrm, tri, at = [], [], [], 0
            for p in parts:
                q = p.pos.copy()
                if away and p.group.startswith("door"):
                    q[:, 0] += away * np.sign(self.pivots[p.group][0])
                pos.append(q)
                nrm.append(-p.nrm if flip else p.nrm)
                tri.append((p.tri[:, ::-1] if flip else p.tri) + at)
                at += len(q)
            pos, nrm, tri = (np.concatenate(v) for v in (pos, nrm, tri))
            up = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).astype(np.float32)
            mesh = bpy.data.meshes.new("bake")
            mesh.vertices.add(len(pos))
            mesh.vertices.foreach_set("co", up(pos).ravel())
            mesh.loops.add(tri.size)
            mesh.loops.foreach_set("vertex_index", tri.ravel().astype(np.int32))
            mesh.polygons.add(len(tri))
            mesh.polygons.foreach_set("loop_start", np.arange(0, tri.size, 3, dtype=np.int32))
            mesh.update(calc_edges=True)
            mesh.normals_split_custom_set_from_vertices(up(nrm))
            mesh.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
            mesh.materials.append(white)
            o = bpy.data.objects.new("bake", mesh)
            scene.collection.objects.link(o)
            return o

        def run(o, kind, samples, **more):
            scene.cycles.samples = samples
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.bake(type=kind, target="VERTEX_COLORS", **more)
            got = np.empty(len(o.data.vertices) * 4, np.float32)
            o.data.color_attributes["ao"].data.foreach_get("color", got)
            return got.reshape(-1, 4)[:, 0]

        def share(parts, values, name):
            at = 0
            for p in parts:
                setattr(p, name, values[at:at + len(p.pos)])
                at += len(p.pos)

        clean = lambda: [bpy.data.objects.remove(o) for o in list(bpy.data.objects)]
        solid = [p for p in self.parts if not re.fullmatch(clear, p.mat)]
        shell = [p for p in solid if not p.group.startswith("wheel")]
        turning = {g: [p for p in solid if p.group == g] for g in {p.group for p in solid} if g.startswith("wheel")}

        # 하늘과 실내의 눈 위치에 불을 켜고, 빛이 한 번에 닿는 곳만 보이는 곳으로 친다. 문은 떼어 놓고 본다.
        world = scene.world
        world.use_nodes = True
        nodes, links = world.node_tree.nodes, world.node_tree.links
        coord, split, above = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeMath")
        above.operation, above.inputs[1].default_value = "GREATER_THAN", -0.12
        links.new(coord.outputs["Generated"], split.inputs[0])
        links.new(split.outputs[2], above.inputs[0])
        links.new(above.outputs[0], nodes["Background"].inputs[0])
        nodes["Background"].inputs[1].default_value = 1

        def seen(parts, lamps, away):
            total = 0
            for flip in (False, True):
                o = build(parts, flip, away)
                for x, y, z in lamps:
                    lamp = bpy.data.lights.new("eye", "POINT")
                    lamp.energy, lamp.shadow_soft_size = 40, 0.12
                    eye = bpy.data.objects.new("eye", lamp)
                    eye.location = (x, -z, y)
                    scene.collection.objects.link(eye)
                total = np.maximum(total, run(o, "DIFFUSE", 160, pass_filter={"DIRECT"}))
                clean()
            return total

        share(shell, seen(shell, seats, 1.6), "lit")
        for parts in turning.values():
            share(parts, seen(parts, [], 0), "lit")
        before = sum(len(p.tri) for p in self.parts)
        kept = []
        for p in self.parts:
            if p in solid:
                _, spot = np.unique(np.round(p.pos * 1e5).astype(np.int64), axis=0, return_inverse=True)
                spot = spot.ravel()
                lit = np.zeros(spot.max() + 1, bool)
                np.logical_or.at(lit, spot, p.lit > 0.002)
                corner = spot[p.tri]
                for _ in range(2):  # 가장자리에서 구멍이 나지 않게 두 칸 넓힌다
                    face = lit[corner].any(1)
                    lit[corner[face].ravel()] = True
                face = lit[corner].any(1)
                if not face.any():
                    continue
                p = p.keep(face)
            kept.append(p)
        self.parts = kept
        print(f"안 보이는 면 정리: {before} -> {sum(len(p.tri) for p in kept)}")

        solid = [p for p in self.parts if not re.fullmatch(clear, p.mat)]
        shell = [p for p in solid if not p.group.startswith("wheel")]
        world.use_nodes = False
        world.light_settings.distance = 0.5
        rolling = [p for p in solid if p.group.startswith("wheel")]
        blocker = build(rolling)
        share(shell, run(build(shell), "AO", 160) ** 0.8, "ao")
        clean()
        world.light_settings.distance = 0.16
        for g in sorted({p.group for p in rolling}):
            parts = [p for p in rolling if p.group == g]
            share(parts, run(build(parts), "AO", 128) ** 0.8, "ao")
            clean()
        for p in self.parts:
            if p.ao is None:
                p.ao = np.ones(len(p.pos), np.float32)
            elif soft and re.fullmatch(soft, p.mat):
                _, spot = np.unique(np.round(p.pos * 1e5).astype(np.int64), axis=0, return_inverse=True)
                spot = spot.ravel()
                count = np.bincount(spot)
                ao = np.bincount(spot, p.ao) / count
                a, b = spot[p.tri[:, [0, 1, 2, 1, 2, 0]]].ravel(), spot[p.tri[:, [1, 2, 0, 0, 1, 2]]].ravel()
                near = np.maximum(np.bincount(a, minlength=len(ao)), 1)
                for _ in range(4):
                    ao = np.maximum(ao, 0.92 * np.bincount(a, ao[b], len(ao)) / near)
                p.ao = ao[spot].astype(np.float32)
        self.shadow(out, build(solid), floor)

    def shadow(self, out, body, reach):
        from bake import bake_ao, floor_shadow, save_webp

        lo, hi = self.bounds()
        length = float(hi[2] - lo[2])
        bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, -0.001))
        floor = bpy.context.object
        floor.scale = (length * reach, length * reach, 1)
        floor.data.materials.append(bpy.data.materials.new("floor"))
        bpy.context.scene.render.bake.target = "IMAGE_TEXTURES"
        save_webp(floor_shadow(bake_ao([floor], [floor.data.materials[0]], 1024, 2.2, 512, 0)), f"{out}/floor.webp", 97)

    # ---- 내보내기

    def write(self, out):
        """raw.glb와 slim.mjs에 넘길 값(그림 크기, 덮어 그릴 것)을 적는다."""
        blob, views, accessors, images, textures, materials = bytearray(), [], [], [], [], []

        def store(data, **more):
            while len(blob) % 4:
                blob.append(0)
            views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), **more})
            blob.extend(data)
            return len(views) - 1

        def accessor(a, kind, component, target, **more):
            accessors.append({"bufferView": store(a.tobytes(), target=target), "componentType": component, "count": len(a), "type": kind, **more})
            return len(accessors) - 1

        def texture(ref, size, key):
            source = self.doc["textures"][ref["index"]]["source"]
            tag = f"{source}:{size}"
            if tag not in texture.made:
                image = self.doc["images"][source]
                name = f"{key}{source}"
                images.append({"bufferView": store(image.get("data") or self.view(image["bufferView"])[0]), "mimeType": image["mimeType"], "name": name, "extras": {"size": size, "role": key, "patch": self.patches.get(source, {})}})
                textures.append({"source": len(images) - 1, "sampler": 0})
                texture.made[tag] = len(textures) - 1
            info = {"index": texture.made[tag]}
            if "extensions" in ref:
                info["extensions"] = ref["extensions"]
            return info
        texture.made = {}

        used, merged = {}, {}
        for p in self.parts:
            look = self.looks.get(p.mat)
            if look is None:
                sys.exit(f"이름을 정하지 않은 재질: {p.mat} ({p.node})")
            tag = json.dumps({**look, "from": p.mat if look.get("maps") else ""}, sort_keys=True, ensure_ascii=False)
            if tag not in used:
                pbr = self.source(p.mat).get("pbrMetallicRoughness", {})
                maps, made = look.get("maps", {}), self.maps(p.mat)
                refs = {k: texture(made[k], size, k) for k, size in maps.items()}
                color = look.get("color", pbr.get("baseColorFactor", [1, 1, 1, 1])[:3])
                alpha = look.get("alpha", 1)
                out_pbr = {"baseColorFactor": [*color, alpha], "metallicFactor": look.get("metal", pbr.get("metallicFactor", 1)), "roughnessFactor": look.get("rough", pbr.get("roughnessFactor", 1))}
                m = {"name": look["name"], "pbrMetallicRoughness": out_pbr, "doubleSided": look.get("double", True), "extras": {"error": look.get("error", 0.4)}}
                if "color" in refs:
                    out_pbr["baseColorTexture"] = refs["color"]
                if "rough" in refs:
                    out_pbr["metallicRoughnessTexture"] = refs["rough"]
                if "normal" in refs:
                    m["normalTexture"] = {**refs["normal"], "scale": look.get("bump", 1)}
                if "glow" in refs:
                    m["emissiveTexture"], m["emissiveFactor"] = refs["glow"], [1, 1, 1]
                if "glow" in look:
                    m["emissiveFactor"] = look["glow"]
                if alpha < 1 or look.get("blend"):
                    m["alphaMode"] = "BLEND"
                materials.append(m)
                used[tag] = len(materials) - 1
            merged.setdefault((p.group, used[tag]), []).append((p, bool(look.get("maps"))))

        def weld(columns, tri):
            """값이 모두 같은 꼭짓점을 하나로 합친다. 그래야 면을 줄일 때 이어진 면으로 본다."""
            row = np.ascontiguousarray(np.concatenate([np.round(c * k).astype(np.int32) for c, k in columns], 1))
            _, first, back = np.unique(row.view(np.dtype((np.void, row.dtype.itemsize * row.shape[1]))).ravel(), return_index=True, return_inverse=True)
            return first, back.ravel()[tri]

        groups = {}
        for (group, mat), parts in merged.items():
            origin = np.array(self.pivots.get(group, (0, 0, 0)), float)
            at, tri = 0, []
            for p, _ in parts:
                tri.append(p.tri + at)
                at += len(p.pos)
            pos = (np.concatenate([p.pos for p, _ in parts]) - origin).astype("<f4")
            nrm = np.concatenate([p.nrm for p, _ in parts]).astype("<f4")
            ao = np.concatenate([1 - (1 - p.ao) * self.looks[p.mat].get("shade", 1) for p, _ in parts]).clip(0, 1).astype("<f4")[:, None]
            uv = np.concatenate([p.uv for p, _ in parts]).astype("<f4") if parts[0][1] else np.zeros((len(pos), 2), "<f4")
            first, tri = weld([(pos, 2e5), (nrm, 500), (uv, 1e5), (ao, 255)], np.concatenate(tri))
            pos, nrm, ao, uv = pos[first], nrm[first], ao[first], uv[first]
            attributes = {
                "POSITION": accessor(pos, "VEC3", 5126, 34962, min=pos.min(0).tolist(), max=pos.max(0).tolist()),
                "NORMAL": accessor(nrm, "VEC3", 5126, 34962),
                "_AO": accessor(ao, "SCALAR", 5126, 34962),
            }
            if parts[0][1]:
                attributes["TEXCOORD_0"] = accessor(uv, "VEC2", 5126, 34962)
            index = accessor(tri.astype("<u4").reshape(-1, 1), "SCALAR", 5125, 34963)
            groups.setdefault(group, []).append({"attributes": attributes, "indices": index, "material": mat})

        nodes, meshes = [], []
        for group, primitives in groups.items():
            meshes.append({"name": group, "primitives": primitives})
            nodes.append({"name": f"{group}_mesh", "mesh": len(meshes) - 1})
            # 압축이 메시 노드의 원점을 옮기므로 회전축은 부모 노드에 둔다
            nodes.append({"name": group, "children": [len(nodes) - 1], "translation": [float(v) for v in self.pivots.get(group, (0, 0, 0))], **({"extras": {"axis": self.axes[group]}} if group in self.axes else {})})
        used_extensions = ["KHR_texture_transform"] if "KHR_texture_transform" in json.dumps(materials) else []
        doc = {
            "asset": {"version": "2.0", "extras": self.doc["asset"].get("extras", {})}, "scene": 0, "scenes": [{"nodes": list(range(1, len(nodes), 2))}],
            "nodes": nodes, "meshes": meshes, "materials": materials, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
            **({"images": images, "textures": textures, "samplers": [{"wrapS": 10497, "wrapT": 10497, "magFilter": 9729, "minFilter": 9987}]} if images else {}),
            **({"extensionsUsed": used_extensions} if used_extensions else {}),
        }
        while len(blob) % 4:
            blob.append(0)
        text = json.dumps(doc).encode()
        text += b" " * (-len(text) % 4)
        with open(f"{out}/raw.glb", "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)))
            f.write(struct.pack("<I4s", len(text), b"JSON") + text)
            f.write(struct.pack("<I4s", len(blob), b"BIN\0") + blob)
        lo, hi = self.bounds()
        print("SIZE", [round(float(v), 3) for v in (hi - lo)[[0, 1, 2]]], "면", sum(len(p.tri) for p in self.parts), "재질", len(materials), "그리기", len(merged))

    def wheels(self, tyre, node=None, mat=None, where=None):
        """바퀴에 딸린 덩어리를 네 바퀴로 나누고, 타이어(재질)로 축의 자리를 잰다."""
        for end, front in (("f", 1), ("r", -1)):
            for side, left in (("l", 1), ("r", -1)):
                self.move(f"wheel_{end}{side}", node, mat, lambda lo, hi: (lo[:, 0] * left > 0) & (hi[:, 0] * left > 0) & ((lo + hi)[:, 2] * front > 0) & (True if where is None else where(lo, hi)))
                pos = np.concatenate([p.pos for p in self.find(mat=tyre, group=f"wheel_{end}{side}")])
                lo, hi = pos.min(0), pos.max(0)
                self.pivots[f"wheel_{end}{side}"] = tuple((lo + hi) / 2)
                print(f"  축 {end}{side}", np.round((lo + hi) / 2, 3), "반지름", round(float(hi[1] - lo[1]) / 2, 3))


def paths():
    """실행 인자: 원본 glb, 결과 폴더"""
    src, out = sys.argv[sys.argv.index("--") + 1:][:2]
    os.makedirs(out, exist_ok=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    return src, out
