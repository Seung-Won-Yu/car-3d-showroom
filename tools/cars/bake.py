"""바닥 그림자를 구워 그림으로 저장한다. Blender 안에서만 돈다."""
import bpy
import numpy as np


def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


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
