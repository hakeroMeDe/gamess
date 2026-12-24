"""Minimal BVH reader: `load(path)` returns world rotations and positions of every joint for every frame."""
import numpy as np


def _axis(i, deg):
    a, m = np.radians(deg), np.zeros((len(deg), 3, 3))
    j, k = (i + 1) % 3, (i + 2) % 3
    m[:, i, i], m[:, j, j], m[:, k, k], m[:, j, k], m[:, k, j] = 1, np.cos(a), np.cos(a), -np.sin(a), np.sin(a)
    return m


def load(path):
    """-> (rotations {joint: (n,3,3)}, positions {joint: (n,3)}, seconds per frame); x = left, y = up, z = forward at rest."""
    head, motion = open(path).read().split("MOTION")
    stack, joints, node = [], [], None
    for w in (line.split() for line in head.splitlines() if line.strip()):
        if w[0] in ("ROOT", "JOINT", "End"):
            node = {"name": w[1] if w[0] != "End" else f"{stack[-1]['name']}End", "parent": stack[-1]["name"] if stack else None, "channels": []}
            joints.append(node)
        elif w[0] == "{":
            stack.append(node)
        elif w[0] == "}":
            stack.pop()
        elif w[0] == "OFFSET":
            node["offset"] = np.array(w[1:4], float)
        elif w[0] == "CHANNELS":
            node["channels"] = w[2:]
    _, step, *rows = motion.strip().splitlines()[0:]
    data = np.array([r.split() for r in rows if r.strip()], float)
    n, at, rot, pos = len(data), 0, {}, {}
    for j in joints:
        r, move = np.repeat(np.eye(3)[None], n, 0), np.repeat(j["offset"][None], n, 0)
        for c in j["channels"]:
            i = "XYZ".index(c[0])
            if c.endswith("position"):
                move[:, i] = data[:, at]
            else:
                r = r @ _axis(i, data[:, at])
            at += 1
        p = j["parent"]
        rot[j["name"]] = rot[p] @ r if p else r
        pos[j["name"]] = pos[p] + np.einsum("nij,nj->ni", rot[p], move) if p else move
    return rot, pos, float(step.split(":")[1])
