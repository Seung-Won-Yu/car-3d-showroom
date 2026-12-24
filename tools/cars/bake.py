"""완성한 차를 한가운데에 맞추고, 음영(AO)과 바닥 그림자를 구워 내보낸다. Blender 안에서만 돈다."""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


def select(objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def center(objs):
    """앞뒤·좌우 가운데를 원점으로, 바퀴 바닥을 높이 0으로."""
    bpy.context.view_layer.update()
    pts = np.array([o.matrix_world @ v.co for o in objs for v in o.data.vertices])
    lo, hi = pts.min(0), pts.max(0)
    move = Matrix.Translation(Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    for o in objs:
        o.matrix_world = move @ o.matrix_world
    return float(hi[1] - lo[1])


def unwrap(objs):
    for o in objs:
        # 첫 좌표는 쓰지 않는다. 기본값은 면마다 달라서 꼭짓점이 모두 쪼개지므로 0으로 채운다.
        blank = o.data.uv_layers.new(name="UVMap")
        blank.data.foreach_set("uv", np.zeros(len(blank.data) * 2, dtype=np.float32))
        o.data.uv_layers.active = o.data.uv_layers.new(name="AO")
    select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0012, area_weight=0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.0012, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def keep_faces(o, slots, inside):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.material_index in slots) != inside], context="FACES")
    bm.to_mesh(o.data)
    bm.free()


def split_glass(objs):
    """유리가 실내에 그늘을 만들지 않게 굽는 동안만 떼어 둔다."""
    pairs = []
    for o in objs:
        slots = [i for i, s in enumerate(o.material_slots) if s.material.name in ("glass", "lens")]
        if not slots:
            continue
        glass = o.copy()
        glass.data = o.data.copy()
        bpy.context.scene.collection.objects.link(glass)
        keep_faces(o, slots, False)
        keep_faces(glass, slots, True)
        glass.hide_render = True
        pairs.append((o, glass))
    return pairs


def bake_ao(objs, materials, size, distance, samples, margin):
    scene = bpy.context.scene
    image = bpy.data.images.new("ao", size, size)
    image.colorspace_settings.name = "Non-Color"
    nodes = []
    for m in materials:
        m.use_nodes = True
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = image
        m.node_tree.nodes.active = n
        nodes.append((m, n))
    scene.world.light_settings.distance = distance
    scene.cycles.samples = samples
    select(objs)
    bpy.ops.object.bake(type="AO", margin=margin, use_clear=True)
    for m, n in nodes:
        m.node_tree.nodes.remove(n)
    px = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    return px.reshape(size, size, 4)[..., 0]


def halve(a):
    n = a.shape[0] // 2
    return a.reshape(n, 2, n, 2).mean((1, 3))


def save_webp(a, path, quality):
    scene = bpy.context.scene
    scene.view_settings.view_transform = "Raw"
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = quality
    h, w = a.shape
    image = bpy.data.images.new("out", w, h)
    image.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), dtype=np.float32)
    px[..., :3] = a[..., None]
    image.pixels.foreach_set(px.ravel())
    image.save_render(path, scene=scene)


def floor_shadow(ao):
    """바닥 음영을 뒤집어 그림자로. 가장자리는 0으로 흐리고, 줄무늬가 안 보이게 잡음을 조금 섞는다."""
    a = halve(ao)
    kernel = np.array([1, 4, 6, 4, 1]) / 16
    for axis in (0, 1):
        a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 2, "edge"), kernel, "valid"), axis, a)
    g = np.linspace(-1, 1, a.shape[0])
    edge = np.clip((1 - np.hypot(*np.meshgrid(g, g))) / 0.35, 0, 1)
    dark = (1 - a) * edge * edge * (3 - 2 * edge)
    noise = (np.random.default_rng(1).random(dark.shape) - 0.5) / 255 * 1.6
    return np.clip(np.where(dark > 0.002, dark + noise, 0), 0, 1)


def publish(out):
    """raw.glb(압축 전), ao.webp, floor.webp를 out에 만든다."""
    os.makedirs(out, exist_ok=True)
    scene = bpy.context.scene
    parts = [o for o in bpy.data.objects if o.type == "MESH"]
    length = center(parts)
    shell = [o for o in parts if not o.name.startswith("wheel")]
    unwrap(shell)

    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.use_denoising = False
    scene.world = bpy.data.worlds.new("bake")

    pairs = split_glass(shell)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, -0.001))
    floor = bpy.context.object
    floor.scale = (length * 1.5, length * 1.5, 1)
    floor.data.materials.append(bpy.data.materials.new("floor"))
    used = {s.material for o in shell for s in o.material_slots}
    save_webp(halve(bake_ao(shell, used, 2048, 0.5, 96, 6)) ** 0.8, f"{out}/ao.webp", 82)
    save_webp(floor_shadow(bake_ao([floor], [floor.data.materials[0]], 1024, 2.2, 512, 0)), f"{out}/floor.webp", 97)
    bpy.data.objects.remove(floor)
    for o, glass in pairs:
        glass.hide_render = False
        select([o, glass], o)
        bpy.ops.object.join()

    # 압축이 메시 노드의 원점을 옮기므로 문과 바퀴의 회전축은 빈 부모 노드에 둔다
    for o in parts:
        if o.name == "body":
            continue
        pivot = bpy.data.objects.new("pivot", None)
        scene.collection.objects.link(pivot)
        turn = o.matrix_world.to_3x3().to_4x4()
        pivot.matrix_world = Matrix.Translation(o.matrix_world.translation)
        name, o.name = o.name, o.name + "_mesh"
        pivot.name = name
        bpy.context.view_layer.update()
        o.parent = pivot
        o.matrix_parent_inverse = Matrix.Identity(4)
        o.matrix_basis = turn
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=f"{out}/raw.glb", export_format="GLB", use_selection=True, export_yup=True, export_animations=False, export_attributes=False, export_vertex_color="NONE")
    print(f"PUBLISH length {length:.3f}", flush=True)
