"""Builds the hero (hero.glb and hero_suit.rgb) from the CC0 MakeHuman base mesh.

    blender -b --python tools/build_hero.py -- <makehuman/data dir> <output dir>
    convert -size 2048x2048 -depth 8 rgb:<output dir>/hero_suit.rgb public/hero_suit.webp

The body is a morph mix of an athletic adult male. Fingers, toes and spine bones are merged into the
compact rig that src/hero/rig.js drives. Suit relief is baked into a UV map:
R = cord (accent) mask, G = panel mask, B = relief height. The `_ARMOR` vertex attribute is 0 on fabric,
1 on armour plates and 2 on the helmet.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

data, out = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:])
HEIGHT = 1.84
SIZE = 2048
MORPHS = {
    "caucasian-male-young": 1,
    "universal-male-young-maxmuscle-averageweight": 0.55,
    "universal-male-young-maxmuscle-minweight": 0.35,
    "universal-male-young-averagemuscle-averageweight": 0.1,
    "proportions/male-young-maxmuscle-averageweight-idealproportions": 0.8,
}
# Merged rig: bone -> (parent, head joint, tail joint, source bones whose weights it absorbs).
RIG = {
    "hips": (None, "root", "spine05", ["root", "pelvis.L", "pelvis.R", "spine05"]),
    "spine": ("hips", "spine04", "spine03", ["spine04", "spine03"]),
    "chest": ("spine", "spine02", "neck01", ["spine02", "spine01", "breast.L", "breast.R"]),
    "neck": ("chest", "neck01", "head", ["neck01", "neck02", "neck03"]),
    "head": ("neck", "head", None, ["head"]),
}
for s in "LR":
    RIG |= {
        f"clavicle{s}": ("chest", f"clavicle.{s}", f"shoulder01.{s}", [f"clavicle.{s}", f"shoulder01.{s}"]),
        f"upperArm{s}": (f"clavicle{s}", f"upperarm01.{s}", f"lowerarm01.{s}", [f"upperarm01.{s}", f"upperarm02.{s}"]),
        f"foreArm{s}": (f"upperArm{s}", f"lowerarm01.{s}", f"wrist.{s}", [f"lowerarm01.{s}", f"lowerarm02.{s}"]),
        f"hand{s}": (f"foreArm{s}", f"wrist.{s}", f"finger3-1.{s}", [f"wrist.{s}"] + [f"metacarpal{i}.{s}" for i in range(1, 5)]),
        f"thumb{s}": (f"hand{s}", f"finger1-1.{s}", f"finger1-3.{s}", [f"finger1-{i}.{s}" for i in (1, 2, 3)]),
        f"fingers{s}": (f"hand{s}", f"finger3-1.{s}", f"finger3-2.{s}", [f"finger{i}-1.{s}" for i in range(2, 6)]),
        f"tips{s}": (f"fingers{s}", f"finger3-2.{s}", None, [f"finger{i}-{j}.{s}" for i in range(2, 6) for j in (2, 3)]),
        f"thigh{s}": ("hips", f"upperleg01.{s}", f"lowerleg01.{s}", [f"upperleg01.{s}", f"upperleg02.{s}"]),
        f"shin{s}": (f"thigh{s}", f"lowerleg01.{s}", f"foot.{s}", [f"lowerleg01.{s}", f"lowerleg02.{s}"]),
        f"foot{s}": (f"shin{s}", f"foot.{s}", f"toe2-1.{s}", [f"foot.{s}"]),
        f"toes{s}": (f"foot{s}", f"toe2-1.{s}", None, [f"toe{i}-{j}.{s}" for i in range(1, 6) for j in (1, 2, 3)]),
    }

# --- body -------------------------------------------------------------------------------------
verts, uvs, faces, group = [], [], [], None
for line in open(data / "3dobjs/base.obj"):
    k, *v = line.split() or [""]
    if k == "v":
        verts.append([float(x) for x in v])
    elif k == "vt":
        uvs.append([float(x) for x in v[:2]])
    elif k == "g":
        group = v[0]
    elif k == "f" and group == "body":
        faces.append([[int(i) - 1 for i in p.split("/")[:2]] for p in v])
co = np.array(verts)
for name, weight in MORPHS.items():
    for line in open(data / f"targets/macrodetails/{name}.target"):
        if line[0] not in "#\n":
            i, *d = line.split()
            co[int(i)] += weight * np.array([float(x) for x in d])

rig = json.load(open(data / "rigs/default.mhskel"))
weights = json.load(open(data / "rigs/default_weights.mhw"))["weights"]
used = sorted({v for f in faces for v, _ in f})
base, scale = co[used][:, 1].min(), HEIGHT / np.ptp(co[used][:, 1])
co = (co - [0, base, 0]) * scale
# Blender is Z-up; the glTF exporter turns (x, -z, y) back into (x, y, z).
to_blender = lambda p: (p[0], -p[2], p[1])
joint = lambda bone, end="head": co[rig["joints"][rig["bones"][bone][end]]].mean(0)

index = {v: i for i, v in enumerate(used)}
mesh = bpy.data.meshes.new("body")
mesh.from_pydata([to_blender(co[v]) for v in used], [], [[index[v] for v, _ in f] for f in faces])
layer = mesh.uv_layers.new(name="UVMap")
for poly, f in zip(mesh.polygons, faces):
    for loop, (_, t) in zip(poly.loop_indices, f):
        layer.data[loop].uv = uvs[t]
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
body = bpy.data.objects.new("Hero", mesh)
bpy.context.collection.objects.link(body)
bpy.context.view_layer.objects.active = body

# Face bones and anything unmapped fall back to the head.
owner = {src: name for name, (_, _, _, srcs) in RIG.items() for src in srcs}
for name in RIG:
    body.vertex_groups.new(name=name)
total = np.zeros((len(used), len(RIG)))
names = list(RIG)
for src, pairs in weights.items():
    b = names.index(owner.get(src, "head"))
    for v, w in pairs:
        if v in index:
            total[index[v], b] += w


for i, row in enumerate(total):
    top = np.argsort(row)[-4:]
    for b in top:
        if row[b] > 0.004:
            body.vertex_groups[int(b)].add([i], row[b] / row[top].sum(), "REPLACE")

sub = body.modifiers.new("sub", "SUBSURF")
sub.levels = 1
bpy.ops.object.modifier_apply(modifier="sub")
mesh = body.data

# --- armour shells lifted off the body surface ---------------------------------------------------
J = lambda bone, end="head": Vector(to_blender(joint(bone, end)))


def shell(name, inside, thickness, offset=0.002):
    ob = body.copy()
    ob.data = body.data.copy()
    ob.name = name
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not inside(f.calc_center_median(), f.normal)], context="FACES")
    for _ in range(3):
        rim = [v for v in bm.verts if v.is_boundary]
        edges = {v: [e.other_vert(v).co for e in v.link_edges if e.is_boundary] for v in rim}
        moves = {v: sum(c, Vector()) / len(c) for v, c in edges.items()}
        for v, c in moves.items():
            v.co = v.co.lerp(c, 0.6)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * offset
    bm.to_mesh(ob.data)
    bm.free()
    bpy.context.view_layer.objects.active = ob
    solid = ob.modifiers.new("solid", "SOLIDIFY")
    solid.thickness, solid.offset = thickness, 1
    bpy.ops.object.modifier_apply(modifier="solid")
    bevel = ob.modifiers.new("bevel", "BEVEL")
    bevel.width, bevel.segments, bevel.limit_method, bevel.angle_limit = thickness * 0.45, 2, "ANGLE", math.radians(50)
    bpy.ops.object.modifier_apply(modifier="bevel")
    return ob


def span(p, a, b):
    d = b - a
    t = (p - a).dot(d) / d.length_squared
    return t, (p - a - d * t)


def wrap(name, clouds, thickness, voxel, smoothing):
    """A smoothed convex wrap of point clouds, weighted from the nearest skin: boots and helmet."""
    ob = body.copy()
    ob.data = body.data.copy()
    ob.name = name
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new()
    for cloud in clouds:
        hull = bmesh.ops.convex_hull(bm, input=[bm.verts.new(c) for c in cloud])
        inner = {*hull["geom_interior"], *hull["geom_unused"]}
        bmesh.ops.delete(bm, geom=[g for g in inner if isinstance(g, bmesh.types.BMVert)], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()
    bpy.context.view_layer.objects.active = ob
    ob.vertex_groups.clear()
    for kind, conf in (("REMESH", dict(mode="VOXEL", voxel_size=voxel)), ("SMOOTH", dict(factor=0.6, iterations=smoothing)), ("DISPLACE", dict(strength=thickness, mid_level=0))):
        m = ob.modifiers.new(kind, kind)
        for k, v in conf.items():
            setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier=m.name)
    for g in body.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    for v in ob.data.vertices:
        v.co.z = max(v.co.z, 0.004)
        for g in body.data.vertices[tree.find(v.co)[1]].groups:
            ob.vertex_groups[g.group].add([v.index], g.weight, "REPLACE")
    if not ob.data.uv_layers:
        ob.data.uv_layers.new(name="UVMap")
    for l in ob.data.uv_layers[0].data:
        l.uv = (0.001, 0.001)
    return ob


def boot(s, ankle):
    foot = [v.co for v in body.data.vertices if v.co.x * ankle.x > 0 and v.co.z < ankle.z + 0.02 - 0.55 * max(0, ankle.y - 0.05 - v.co.y)]
    return wrap(f"boot{s}", [[c for c in foot if c.y > ankle.y - 0.085], [c for c in foot if c.y < ankle.y - 0.03]], 0.006, 0.007, 9)


tree = KDTree(len(mesh.vertices))
for v in mesh.vertices:
    tree.insert(v.co, v.index)
tree.balance()

shells = []
for s in "LR":
    elbow, wrist, knee, ankle, shoulder, hip = (J(f"{b}.{s}") for b in ("lowerarm01", "wrist", "lowerleg01", "foot", "upperarm01", "upperleg01"))
    near = lambda t, r, lo, hi, rad: lo < t < hi and r.length < rad
    shells.append(shell(f"gauntlet{s}", lambda p, n: near(*span(p, elbow, wrist), 0.58, 0.93, 0.07), 0.008))
    shells.append(shell(f"elbow{s}", lambda p, n: near(*span(p, elbow, wrist), -0.13, 0.15, 0.075) and n.y > 0.25, 0.005))
    shells.append(shell(f"shin{s}", lambda p, n: near(*span(p, knee, ankle), 0.16, 0.86, 0.12) and n.y < -0.3, 0.006))
    shells.append(shell(f"knee{s}", lambda p, n: near(*span(p, knee, ankle), -0.09, 0.12, 0.12) and n.y < -0.35, 0.009))
    shells.append(boot(s, ankle))
jaw = lambda c: c.z - J("head").z + 0.015 + 0.8 * (J("head").y - c.y)
helmet = wrap("helmet", [[v.co for v in body.data.vertices if jaw(v.co) > 0 and abs(v.co.x) < 0.079]], 0.006, 0.006, 24)
waist = J("spine04").z - 0.035
shells.append(shell("belt", lambda p, n: abs(p.z - waist) < 0.022 and abs(p.x) < 0.2, 0.008))

# --- suit map --------------------------------------------------------------------------------------
def on_skin(points, steps=40):
    """Catmull-Rom curve through landmarks, snapped to the body surface."""
    pts = [Vector(p) for p in points]
    pts = [2 * pts[0] - pts[1], *pts, 2 * pts[-1] - pts[-2]]
    curve = []
    for i in range(1, len(pts) - 2):
        a, b, c, d = pts[i - 1:i + 3]
        for k in range(steps):
            t = k / steps
            q = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
            curve.append(q)
    for k in range(80):
        if k % 20 == 0:
            curve = [body.closest_point_on_mesh(c)[1] for c in curve]
        curve = [curve[0], *[(curve[i - 1] + curve[i] * 2 + curve[i + 1]) / 4 for i in range(1, len(curve) - 1)], curve[-1]]
    return np.array([body.closest_point_on_mesh(c)[1] for c in curve])


cords = []
chest, neck, pelvis = J("spine02"), J("neck01"), J("root")
for s, m in (("L", 1), ("R", -1)):
    sh, el, wr, hp, kn, an = (J(f"{b}.{s}") for b in ("upperarm01", "lowerarm01", "wrist", "upperleg01", "lowerleg01", "foot"))
    at = lambda x, y, z: (m * x, y, z)
    cords += [
        # Front: shoulder -> sternum -> outer hip -> down the outside of the leg.
        on_skin([at(0.085, -0.02, neck.z + 0.005), at(0.075, -0.16, chest.z + 0.10), at(0.022, -0.18, chest.z - 0.01), at(0.06, -0.16, waist + 0.1), at(0.17, -0.05, waist - 0.06),
                 kn.lerp(hp, 0.62) + Vector((m * 0.12, 0, 0)), kn + Vector((m * 0.08, 0, 0.05)), an.lerp(kn, 0.5) + Vector((m * 0.08, 0.01, 0)), an + Vector((m * 0.06, 0, 0.06))]),
        # Back: shoulder -> between the blades -> hip.
        on_skin([at(0.085, 0.04, neck.z), at(0.06, 0.16, chest.z + 0.09), at(0.018, 0.17, chest.z - 0.02), at(0.05, 0.14, waist + 0.08), at(0.16, 0.05, waist - 0.05)]),
        # Arm: over the deltoid and along the outside to the gauntlet.
        on_skin([at(0.10, 0, neck.z - 0.01), sh + Vector((m * 0.05, -0.02, 0.07)), sh.lerp(el, 0.5) + Vector((m * 0.06, 0.02, 0.03)), el + Vector((m * 0.05, 0.03, 0.02)), wr.lerp(el, 0.4) + Vector((m * 0.04, 0.03, 0.02))]),
    ]
seams = [on_skin([(m * 0.12, 0.03, chest.z + 0.03), (m * 0.17, 0.0, chest.z - 0.1), (m * 0.14, 0.0, waist + 0.03)]) for m in (1, -1)]


def distance(p, curve):
    a, b = curve[:-1], curve[1:]
    d = b - a
    t = np.clip(((p[:, None] - a) * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-12), 0, 1)
    return np.sqrt((((a + d * t[..., None]) - p[:, None]) ** 2).sum(-1).min(1))


mesh.calc_normals_split()
mesh.calc_loop_triangles()
uv = np.array([l.uv for l in mesh.uv_layers[0].data])
V = np.array([v.co for v in mesh.vertices])
N = np.array([v.normal for v in mesh.vertices])
pos = np.zeros((SIZE, SIZE, 3), np.float32)
nor = np.zeros((SIZE, SIZE, 3), np.float32)
hitmap = np.zeros((SIZE, SIZE), bool)
for tri in mesh.loop_triangles:
    t = uv[list(tri.loops)] * SIZE - 0.5
    lo, hi = np.floor(t.min(0)).astype(int) - 2, np.ceil(t.max(0)).astype(int) + 2
    lo, hi = np.clip(lo, 0, SIZE - 1), np.clip(hi, 0, SIZE - 1)
    X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    (ax, ay), (bx, by), (cx, cy) = t
    den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(den) < 1e-9:
        continue
    u = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / den
    w = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / den
    q = 1 - u - w
    pad = 2.5 / max(np.ptp(t, 0).max(), 1)
    ok = (u > -pad) & (w > -pad) & (q > -pad) & (~hitmap[Y, X] | ((u >= 0) & (w >= 0) & (q >= 0)))
    vi = list(tri.vertices)
    b = np.stack([u, w, q], -1)[ok]
    pos[Y[ok], X[ok]] = b @ V[vi]
    nor[Y[ok], X[ok]] = b @ N[vi]
    hitmap[Y[ok], X[ok]] = True

ys, xs = np.nonzero(hitmap)
p, n = pos[ys, xs], nor[ys, xs]
cord, seam = np.full(len(p), 9.0), np.full(len(p), 9.0)
for start in range(0, len(p), 20000):
    c = slice(start, start + 20000)
    cord[c] = np.min([distance(p[c], k) for k in cords], 0)
    seam[c] = np.min([distance(p[c], k) for k in seams], 0)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
torso = (np.abs(p[:, 0]) < 0.24) & (p[:, 2] > waist) & (p[:, 2] < neck.z)
side = step(0.105, 0.125, np.abs(p[:, 0]) + 0.35 * (chest.z - p[:, 2])) * torso * (p[:, 2] < chest.z + 0.06)
panel = np.maximum(side, step(0.02, 0.012, np.abs(cord - 0.022)) * 0.6)
rib = 0.5 + 0.5 * np.cos(p[:, 2] / 0.0085 * 2 * np.pi)
cord_mask = step(0.0052, 0.0036, cord)
height = 0.45 + 0.38 * np.sqrt(np.clip(1 - (cord / 0.0062) ** 2, 0, 1)) - 0.3 * step(0.0035, 0.0012, seam) - 0.25 * step(0.0028, 0.001, np.abs(cord - 0.012)) + 0.14 * rib * side
img = np.zeros((SIZE, SIZE, 3), np.float32)
img[..., 2] = 0.45
img[ys, xs] = np.stack([cord_mask, np.clip(panel, 0, 1), np.clip(height, 0, 1)], -1)
(img[::-1] * 255).astype(np.uint8).tofile(out / "hero_suit.rgb")

# Shells use a flat patch of the map: full panel, neutral height.
shells.append(helmet)
for ob in [*shells, body]:
    tag = ob.data.attributes.new("_armor", "FLOAT", "POINT")
    tag.data.foreach_set("value", [0.0 if ob is body else 2.0 if ob is helmet else 1.0] * len(ob.data.vertices))

# --- armature --------------------------------------------------------------------------------------
arm = bpy.data.armatures.new("Rig")
rig_ob = bpy.data.objects.new("Rig", arm)
bpy.context.collection.objects.link(rig_ob)
bpy.context.view_layer.objects.active = rig_ob
bpy.ops.object.mode_set(mode="EDIT")
for name, (parent, head, tail, srcs) in RIG.items():
    b = arm.edit_bones.new(name)
    b.head = J(head)
    b.tail = J(tail) if tail else J(srcs[-1], "tail")
    if (b.tail - b.head).length < 0.01:
        b.tail = b.head + Vector((0, 0, 0.05))
    if parent:
        b.parent = arm.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")

# Boots and helmet replace the feet and head they cover.
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < 0.055 or jaw(f.calc_center_median()) > 0.035], context="FACES")
bm.to_mesh(body.data)
bm.free()

bpy.ops.object.select_all(action="DESELECT")
for ob in [*shells, body]:
    ob.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
bpy.ops.object.shade_smooth()
body.data.use_auto_smooth = True
body.data.auto_smooth_angle = math.radians(60)
body.parent = rig_ob
body.modifiers.new("rig", "ARMATURE").object = rig_ob
print("hero verts", len(body.data.vertices), "attributes", [a.name for a in body.data.attributes])
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=str(out / "hero.glb"), export_format="GLB", export_attributes=True, export_materials="NONE", export_animations=False, export_tangents=False)
