"""Builds the hero (hero.glb) from the CC0 MakeHuman base mesh.

    blender -b --python tools/build_hero.py -- <makehuman/data dir> <output dir>

An athletic body with a wide chest, long legs, large hands and a large head wears clothes grown from its own
surface: a fitted top, gauntlets, boots, belts with cable reels, a scarf, goggles and locks of hair.
Every garment is one glTF material; src/hero/look.js paints them by name. Fingers, toes and spine bones are
merged into the compact rig that src/hero/rig.js drives. Vertex colour: red is sway, 0 at the root of a lock
and 1 at its tip; green runs from 0 at the elbow to 1 at the wrist; blue is relief, below 0.5 in the valleys
between muscles and above it on their crests.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.kdtree import KDTree

data, out = (Path(p) for p in sys.argv[sys.argv.index("--") + 1:])
HEIGHT = 1.8
MORPHS = {
    "caucasian-male-young": 1,
    "universal-male-young-averagemuscle-minweight": 0.1,
    "universal-male-young-maxmuscle-minweight": 0.9,
    "proportions/male-young-averagemuscle-minweight-idealproportions": 1,
}
MATERIALS = ["suit", "jacket", "skin", "glove", "shoe", "sole", "gear", "lens", "scarf", "hair"]
SUIT, JACKET, SKIN, GLOVE, SHOE, SOLE, GEAR, LENS, SCARF, HAIR = range(len(MATERIALS))
random.seed(7)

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
verts, faces, group = [], [], None
for line in open(data / "3dobjs/base.obj"):
    k, *v = line.split() or [""]
    if k == "v":
        verts.append([float(x) for x in v])
    elif k == "g":
        group = v[0]
    elif k == "f" and group == "body":
        faces.append([int(p.split("/")[0]) - 1 for p in v])
co = np.array(verts)
for name, weight in MORPHS.items():
    for line in open(data / f"targets/macrodetails/{name}.target"):
        if line[0] not in "#\n":
            i, *d = line.split()
            co[int(i)] += weight * np.array([float(x) for x in d])

rig = json.load(open(data / "rigs/default.mhskel"))
weights = json.load(open(data / "rigs/default_weights.mhw"))["weights"]
used = sorted({v for f in faces for v in f})
joint = lambda bone, end="head": co[rig["joints"][rig["bones"][bone][end]]].mean(0)
ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def swell(centre, k, amount):
    """Scales the part of the figure selected by `amount` (0..1 per vertex) about `centre`."""
    global co
    co = co + (co - centre) * (k * amount)[:, None]


# Animation proportions: a tenth more head and hand, longer legs.
head, crotch = joint("head"), joint("upperleg01.L")[1]
swell(head, 0.1, ease(-0.35, 0.25, co[:, 1] - head[1]) * (np.abs(co[:, 0]) < 1.6))
for s in "LR":
    wrist, elbow = joint(f"wrist.{s}"), joint(f"lowerarm01.{s}")
    axis = (wrist - elbow) / np.linalg.norm(wrist - elbow)
    swell(wrist, 0.14, ease(-0.15, 0.25, (co - wrist) @ axis) * (np.linalg.norm(co - wrist, axis=1) < 3))
# A wide chest over a narrow waist; the arms move out with the shoulders.
waist, shoulder = joint("spine04"), joint("upperarm01.L")
co[:, 0] += np.sign(co[:, 0]) * np.minimum(np.abs(co[:, 0]), shoulder[0]) * (0.1 * ease(waist[1] + 0.6, shoulder[1] - 0.3, co[:, 1]) * ease(joint("neck01")[1] + 0.7, joint("neck01")[1] - 0.2, co[:, 1]) - 0.05 * np.exp(-((co[:, 1] - waist[1]) / 0.8) ** 2) * (np.abs(co[:, 0]) < 2))
co[:, 1] = np.where(co[:, 1] < crotch, crotch + (co[:, 1] - crotch) * 1.07, co[:, 1])

base, scale = co[used][:, 1].min(), HEIGHT / np.ptp(co[used][:, 1])
co = (co - [0, base, 0]) * scale
# Blender is Z-up; the glTF exporter turns (x, -z, y) back into (x, y, z).
to_blender = lambda p: (p[0], -p[2], p[1])

index = {v: i for i, v in enumerate(used)}
mesh = bpy.data.meshes.new("body")
mesh.from_pydata([to_blender(co[v]) for v in used], [], [[index[v] for v in f] for f in faces])
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
for name in MATERIALS:
    mesh.materials.append(bpy.data.materials.new(name))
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

J = lambda bone, end="head": Vector(to_blender(joint(bone, end)))
tree = KDTree(len(mesh.vertices))
for v in mesh.vertices:
    tree.insert(v.co, v.index)
tree.balance()
BONE = [names[max(v.groups, key=lambda g: g.weight).group] for v in mesh.vertices]
parts = []

# Relief: how far the skin stands out from a smoothed copy of itself. It is exaggerated in the mesh and kept for the paint.
skin = np.empty(len(mesh.vertices) * 3)
mesh.vertices.foreach_get("co", skin)
skin = skin.reshape(-1, 3)
normals = np.array([v.normal for v in mesh.vertices])
ends = np.array([e.vertices for e in mesh.edges])
degree = np.bincount(ends.ravel(), minlength=len(skin))[:, None]
smooth = skin.copy()
for _ in range(22):
    total = np.zeros_like(smooth)
    np.add.at(total, ends[:, 0], smooth[ends[:, 1]])
    np.add.at(total, ends[:, 1], smooth[ends[:, 0]])
    smooth = (smooth + total / degree) / 2
relief = ((skin - smooth) * normals).sum(1)
limb = np.array([b.startswith(("chest", "spine", "hips", "clavicle", "upperArm", "foreArm", "thigh", "shin")) for b in BONE])
for (x, y, z), v, d, n, on in zip(skin, mesh.vertices, relief, normals, limb):
    if on:
        v.co += Vector(n * float(np.clip(d, -0.006, 0.006)) * 1.3)
# The fold of the armpit is no muscle.
pits = [J(f"upperarm01.{s}") for s in "LR"]
limb &= np.array([min((v.co - p - Vector((0, 0, -0.06))).length for p in pits) > 0.075 for v in mesh.vertices])
RELIEF = np.where(limb, np.clip(0.5 + relief / 0.012, 0, 1), 0.5)
mesh.update()

HEAD, NECK, WAIST = J("head"), J("neck01"), J("spine04").z - 0.035
HEM = WAIST - 0.02
ARMS = {s: [J(f"{b}.{s}") for b in ("upperarm01", "lowerarm01", "wrist")] for s in "LR"}
LEGS = {s: [J(f"{b}.{s}") for b in ("upperleg01", "lowerleg01", "foot")] for s in "LR"}
side = lambda p: "L" if p.x > 0 else "R"


def along(p, a, b):
    d = b - a
    return (p - a).dot(d) / d.length_squared


def forearm(p):
    """Position along the forearm: 0 at the elbow, 1 at the wrist, 2 past any reach for other body parts."""
    s, e, w = ARMS[side(p)]
    return along(p, e, w) if abs(p.x) > 0.2 else -2


def tint(data, relief=None):
    """Vertex colour of a mesh that has none yet; the layout is in the module docstring."""
    if "sway" not in data.color_attributes:
        relief = np.full(len(data.vertices), 0.5) if relief is None else relief
        data.color_attributes.new("sway", "FLOAT_COLOR", "POINT").data.foreach_set("color", [c for v, r in zip(data.vertices, relief) for c in (0, float(np.clip(forearm(v.co), 0, 1)), r, 1)])
    data.color_attributes.active_color = data.color_attributes["sway"]


tint(mesh, RELIEF)


def finish(ob, material, modifiers=()):
    """Applies modifiers, paints the object and queues it for the final join."""
    bpy.context.view_layer.objects.active = ob
    for kind, conf in modifiers:
        m = ob.modifiers.new(kind, kind)
        for k, v in conf.items():
            setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier=m.name)
    if material is not None:
        for f in ob.data.polygons:
            f.material_index = material
    parts.append(ob)
    return ob


def garment(name, inside, puff, material, smoothing=0, thickness=0.006):
    """Cloth grown from the skin where `inside(centre, normal, bone)`; `puff(point)` is its distance from the body.
    Thick cloth gets a lining, thin cloth is a single layer whose edges tuck under other garments."""
    ob = body.copy()
    ob.data, ob.name = body.data.copy(), name
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not inside(f.calc_center_median(), f.normal, BONE[f.verts[0].index])], context="FACES")
    for _ in range(4):
        rim = [v for v in bm.verts if v.is_boundary]
        moves = [(v, [e.other_vert(v).co for e in v.link_edges if e.is_boundary]) for v in rim]
        for v, c in [(v, sum(c, Vector()) / len(c)) for v, c in moves if c]:
            v.co = v.co.lerp(c, 0.6)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smoothing):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v, n in [(v, v.normal.copy()) for v in bm.verts]:
        v.co += n * puff(v.co)
    for f in bm.faces:
        f.material_index = material
    bm.to_mesh(ob.data)
    bm.free()
    return finish(ob, None, [("SOLIDIFY", dict(thickness=thickness, offset=1, use_rim=True))] if thickness else [])


def solid(name, build, material, modifiers=(), bone=None):
    """A free-standing mesh; follows `bone`, or the nearest skin when none is given."""
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new()
    build(bm)
    bm.to_mesh(me)
    bm.free()
    for m in MATERIALS:
        me.materials.append(bpy.data.materials[m])
    finish(ob, material, modifiers)
    for g in body.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    for v in ob.data.vertices:
        if bone:
            ob.vertex_groups[bone].add([v.index], 1, "REPLACE")
        else:
            for g in body.data.vertices[tree.find(v.co)[1]].groups:
                ob.vertex_groups[g.group].add([v.index], g.weight, "REPLACE")
    return ob


def hull(*clouds):
    def build(bm):
        for cloud in clouds:
            h = bmesh.ops.convex_hull(bm, input=[bm.verts.new(c) for c in cloud])
            bmesh.ops.delete(bm, geom=[g for g in {*h["geom_interior"], *h["geom_unused"]} if isinstance(g, bmesh.types.BMVert)], context="VERTS")
    return build


inflate = lambda by, voxel, smoothing: [("REMESH", dict(mode="VOXEL", voxel_size=voxel)), ("SMOOTH", dict(factor=0.6, iterations=smoothing)), ("DISPLACE", dict(strength=by, mid_level=0))]

# --- top and gauntlets --------------------------------------------------------------------------------
TORSO = {"hips", "spine", "chest", "neck", "clavicleL", "clavicleR"}
CUFF = 0.45


def wears(p, bone, grow=0.0):
    if bone.startswith(("upperArm", "clavicle")):
        return p.z < NECK.z + 0.03
    if bone.startswith("foreArm"):
        return forearm(p) < CUFF + 0.12 - grow
    return bone in TORSO and HEM - 0.03 + grow < p.z < NECK.z + 0.045 + 0.35 * p.y - grow


garment("jacket", lambda p, n, b: wears(p, b), lambda p: 0.004, JACKET, 1, 0)
garment("gauntlets", lambda p, n, b: b.startswith(("foreArm", "hand")) and CUFF < forearm(p) < 1.02, lambda p: 0.006 + 0.012 * float(ease(CUFF + 0.2, CUFF, forearm(p))), GEAR, 4, 0.004)

# --- gloves, belts, pads --------------------------------------------------------------------------
garment("gloves", lambda p, n, b: b.startswith(("hand", "fingers", "tips", "thumb")) and forearm(p) > 0.98, lambda p: 0.0025, GLOVE, 2, 0)


def band(name, centre, axis, half, lift, thick, material, bone=None, front=None):
    """A strap round the body: skin radius sampled by rays from `centre`, square profile, even edges."""
    axis = axis.normalized()
    u = axis.orthogonal().normalized()
    w = axis.cross(u)
    dirs = [u * math.cos(a) + w * math.sin(a) for a in (i / 64 * math.tau for i in range(64))]
    radius = np.array([max(((body.ray_cast(centre + axis * h, d)[1] - centre).dot(d) for h in (-half, 0, half)), default=0) for d in dirs])
    for _ in range(3):
        radius = np.maximum(radius, (np.roll(radius, 1) + np.roll(radius, -1)) / 2)
    for _ in range(4):
        radius = (np.roll(radius, 1) + 2 * radius + np.roll(radius, -1)) / 4

    def build(bm):
        rings = [[bm.verts.new(centre + d * (radius[i] + lift + o) + axis * h) for o, h in ((0, -half), (thick, -half * 0.85), (thick, half * 0.85), (0, half))] for i, d in enumerate(dirs)]
        for i, a in enumerate(rings):
            b = rings[(i + 1) % 64]
            for k in range(3):
                bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))

    return solid(name, build, material, (), bone)


pelvis = Vector((0, J("root").y, WAIST - 0.022))
band("belt", pelvis, Vector((0, -0.06, 1)), 0.021, 0.007, 0.009, GEAR)
for s in "LR":
    hip, knee, ankle = LEGS[s]
    elbow, wrist = ARMS[s][1:]
    band(f"cuff{s}", elbow.lerp(wrist, 0.97), wrist - elbow, 0.014, 0.007, 0.007, GEAR, f"hand{s}")
    band(f"strap{s}", hip.lerp(knee, 0.4), knee - hip, 0.014, 0.001, 0.006, GEAR)
    cap = [v.co.copy() for v in mesh.vertices if side(v.co) == s and -0.1 < along(v.co, knee, ankle) < 0.14 and v.co.y < knee.y - 0.012]
    solid(f"knee{s}", hull(cap), GEAR, inflate(0.005, 0.005, 5))
    m = 1 if s == "L" else -1
    axle = Matrix.Translation((m * 0.182, 0.02, WAIST - 0.06)) @ Matrix.Rotation(math.pi / 2, 4, "Y")

    def reel(bm):
        for r, d in ((0.046, 0.012), (0.034, 0.04), (0.046, 0.012)):
            at = {0: -0.02, 1: 0, 2: 0.02}[reel.i]
            bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=r, radius2=r, depth=d, matrix=axle @ Matrix.Translation((0, 0, at)))
            reel.i += 1

    reel.i = 0
    solid(f"reel{s}", reel, GEAR, [("BEVEL", dict(width=0.004, segments=2, limit_method="ANGLE"))], "hips")

    # --- boots: a tight shaft, a slim upper with a pinched arch and a sole with a heel
    foot = [v.co.copy() for v in mesh.vertices if v.co.x * m > 0 and v.co.z < ankle.z + 0.03 - 0.5 * max(0, ankle.y - 0.05 - v.co.y)]
    ball = min(c.y for c in foot) + 0.075
    solid(f"shoe{s}", hull([c for c in foot if c.y > ankle.y - 0.07], [c for c in foot if ball - 0.02 < c.y < ankle.y - 0.02], [c for c in foot if c.y < ball + 0.02]), SHOE, inflate(0.006, 0.005, 5))
    low = [c for c in foot if c.z < 0.045]
    mid = Vector((sum(c.x for c in low) / len(low), sum(c.y for c in low) / len(low), 0))
    ring = lambda cs, k, z: [Vector((mid.x + (c.x - mid.x) * k, mid.y + (c.y - mid.y) * (k - 0.04), z + max(0, ball - c.y) * 0.2)) for c in cs]
    heel, toe = [c for c in low if c.y > ankle.y - 0.045], [c for c in low if c.y < ball + 0.05]
    solid(f"sole{s}", hull(*(ring(cs, 1.06, -0.02) + ring(cs, 1.16, 0.0) + ring(cs, 1.12, 0.022) for cs in (heel, toe)), ring(low, 1.06, 0.0) + ring(low, 1.1, 0.022)), SOLE, inflate(0.002, 0.004, 2))
SHAFT = 0.31
garment("shafts", lambda p, n, b: b.startswith(("shin", "foot")) and 0.07 < p.z < SHAFT - 0.35 * (p.y - LEGS["L"][2].y), lambda p: 0.006 + 0.006 * float(ease(SHAFT - 0.06, SHAFT, p.z)), SHOE, 5, 0.004)

# --- head -----------------------------------------------------------------------------------------
eyes = (J("eye.L") + J("eye.R")) / 2
skull = [v.co.copy() for v in mesh.vertices if BONE[v.index] == "head"]
crown = max(c.z for c in skull)
centre = Vector((0, (min(c.y for c in skull) + max(c.y for c in skull)) / 2 + 0.012, eyes.z + 0.022))
band("strap", Vector((0, centre.y, eyes.z + 0.012)), Vector((0, -0.12, 1)), 0.014, 0.003, 0.005, GEAR, "head")
for s, m in (("L", 1), ("R", -1)):
    at = Vector((m * abs(J("eye.L").x) * 1.08, eyes.y - 0.022, eyes.z + 0.002))
    turned = Matrix.Translation(at) @ Matrix.Rotation(m * 0.3, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    solid(f"rim{s}", lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=0.039, radius2=0.035, depth=0.03, matrix=turned @ Matrix.Diagonal((1.12, 0.92, 1, 1))), GEAR, [("BEVEL", dict(width=0.006, segments=2, limit_method="ANGLE"))], "head")
    solid(f"lens{s}", lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.03, matrix=turned @ Matrix.Translation((0, 0, 0.012)) @ Matrix.Diagonal((1.12, 0.92, 0.36, 1))), LENS, (), "head")
# The scarf is pulled up over the nose and wound round the neck.
nose = eyes.z - 0.03
garment("mask", lambda p, n, b: b in ("head", "neck") and NECK.z + 0.02 < p.z < nose + 0.5 * max(0, eyes.y + 0.03 - p.y) - 0.25 * max(0, p.y - eyes.y - 0.03) and p.y < HEAD.y + 0.035, lambda p: 0.007 + 0.003 * math.sin(p.z * 190 + p.x * 40), SCARF, 14, 0.004)


def coil(bm):
    for turn, (z, r, thick) in enumerate(((0.012, 0.079, 0.03), (0.048, 0.074, 0.026))):
        rings = []
        for i in range(48):
            a = i / 48 * math.tau
            c = Vector((math.cos(a) * r, NECK.y - 0.012 + math.sin(a) * r * 1.08, NECK.z + z + 0.03 * math.sin(a) + 0.008 * math.sin(a * 2 + turn * 2)))
            loop = []
            for j in range(14):
                b = j / 14 * math.tau
                fold = 1 + 0.13 * math.sin(b * 4 + a * 3 + turn) + 0.12 * noise.noise(Vector((a * 2, b, turn)))
                loop.append(bm.verts.new(c + Vector((math.cos(a), math.sin(a), 0)) * math.cos(b) * thick * fold + Vector((0, 0, 1)) * math.sin(b) * thick * 0.95 * fold))
            rings.append(loop)
        for i in range(48):
            for j in range(14):
                bm.faces.new((rings[i][j], rings[(i + 1) % 48][j], rings[(i + 1) % 48][(j + 1) % 14], rings[i][(j + 1) % 14]))


solid("coil", coil, SCARF, (), "neck")

# --- hair: thick pointed locks swept back by the wind ------------------------------------------------
hairline = lambda p: p.z > eyes.z + 0.062 - 0.95 * max(0, p.y - eyes.y - 0.045) and (p.y > eyes.y + 0.085 or p.z > eyes.z + 0.05) and p.z > eyes.z - 0.055
garment("cap", lambda p, n, b: b == "head" and hairline(p), lambda p: 0.012, HAIR, 10, 0.002)


def lock(bm, root, start, sweep, length, width, sway):
    side_, p, d, rings = start.cross(sweep).normalized(), root.copy(), start.normalized(), []
    N = 7
    for i in range(N + 1):
        t = i / N
        w = width * (1 - t ** 1.7) * (0.75 + 0.6 * t * (1 - t) * 2) + 0.0004
        up = side_.cross(d).normalized()
        rings.append([bm.verts.new(p + side_ * math.cos(a) * w + up * math.sin(a) * w * 0.52) for a in (k / 6 * math.tau for k in range(6))])
        for v in rings[-1]:
            v[sway] = (t ** 1.5, 0, 0, 1)
        d = d.lerp(sweep, 0.2 + 0.12 * t).normalized()
        p += d * length / N
    for a, b in zip(rings, rings[1:]):
        for k in range(6):
            bm.faces.new((a[k], a[(k + 1) % 6], b[(k + 1) % 6], b[k]))
    bm.faces.new(rings[-1])


def hair(bm):
    sway = bm.verts.layers.float_color.new("sway")
    placed = 0
    for k in range(400):
        # Fibonacci sphere over the scalp.
        z, a = 1 - 2 * (k + 0.5) / 400, k * 2.39996
        n = Vector((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z))
        hit, p, normal, _ = body.ray_cast(centre + n * 0.3, -n)
        if not hit or not hairline(p) or BONE[tree.find(p)[1]] != "head":
            continue
        front, top = max(0, min(1, (centre.y - p.y) / 0.09)), max(0, min(1, (p.z - eyes.z - 0.03) / 0.08))
        jitter = Vector([random.uniform(-1, 1) for _ in range(3)])
        start = normal * 0.8 + Vector((0.25 * top, 0.35, 0.25 * top)) + jitter * 0.16
        sweep = Vector((p.x * 2 + 0.35 * top, 1, 0.12 * top - 0.75 * (1 - top))) + jitter * 0.2
        lock(bm, p - normal * 0.004, start, sweep.normalized(), (0.062 + 0.055 * top + 0.03 * front) * random.uniform(0.8, 1.3), 0.021 * random.uniform(0.8, 1.2), sway)
        placed += 1
    print("locks", placed)


solid("hair", hair, HAIR, (), "head")

# --- skin and suit: drop what the clothes hide, paint the rest -------------------------------------------
bm = bmesh.new()
bm.from_mesh(mesh)
hidden = lambda p, b: wears(p, b, 0.03) or p.z < 0.24 or (b.startswith("foreArm") and forearm(p) > CUFF + 0.1) or (b.startswith(("hand", "fingers", "tips", "thumb")) and forearm(p) > 1.02)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if hidden(f.calc_center_median(), BONE[f.verts[0].index])], context="FACES")
for f in bm.faces:
    f.material_index = SKIN if f.calc_center_median().z > NECK.z + 0.03 and abs(f.calc_center_median().x) < 0.2 else SUIT
bm.to_mesh(mesh)
bm.free()
for ob in [body, *parts]:
    tint(ob.data)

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

bpy.ops.object.select_all(action="DESELECT")
for ob in [*parts, body]:
    ob.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
bpy.ops.object.shade_smooth()
body.data.use_auto_smooth = True
body.data.auto_smooth_angle = math.radians(70)
body.parent = rig_ob
body.modifiers.new("rig", "ARMATURE").object = rig_ob
print("hero verts", len(body.data.vertices), "materials", [m.name for m in body.data.materials])
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=str(out / "hero.glb"), export_format="GLB", export_colors=True, export_texcoords=False, export_materials="EXPORT", export_animations=False)
