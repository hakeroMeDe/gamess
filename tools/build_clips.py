"""Turns motion capture into pose clips for the hero (src/hero/clips.json).

    python3 tools/build_clips.py <directory with CMU .bvh files> src/hero/clips.json

Each frame is the flat pose vector of src/hero/poses.js (41 numbers, measured in limb lengths, so the actor's
proportions do not matter), then the body's rotation as a quaternion and its drop below standing height in
metres. Files: 127_06, 49_04, 87_03, 88_01, 90_08, 85_01, 128_11, 82_02, 43_02 of mocap.cs.cmu.edu.
"""
import json
import sys
from pathlib import Path

import numpy as np

import bvh

LEG = 0.86  # hip to ankle of hero.glb, metres
RATE = 40
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
turned = lambda r, v: np.einsum("nji,nj->ni", r, v)  # world vector into frame r


def euler(m):
    """Angles of m = Rx·Ry·Rz, as `euler` in rig.js composes them."""
    return np.stack([np.arctan2(-m[:, 1, 2], m[:, 2, 2]), np.arcsin(np.clip(m[:, 0, 2], -1, 1)), np.arctan2(-m[:, 0, 1], m[:, 0, 0])], 1)


def quaternion(m):
    k = np.zeros((len(m), 4, 4))
    a = m
    k[:, 0, 0], k[:, 1, 1] = a[:, 0, 0] - a[:, 1, 1] - a[:, 2, 2], a[:, 1, 1] - a[:, 0, 0] - a[:, 2, 2]
    k[:, 2, 2], k[:, 3, 3] = a[:, 2, 2] - a[:, 0, 0] - a[:, 1, 1], a[:, 0, 0] + a[:, 1, 1] + a[:, 2, 2]
    for i, j, v in ((0, 1, a[:, 1, 0] + a[:, 0, 1]), (0, 2, a[:, 2, 0] + a[:, 0, 2]), (1, 2, a[:, 2, 1] + a[:, 1, 2]), (0, 3, a[:, 2, 1] - a[:, 1, 2]), (1, 3, a[:, 0, 2] - a[:, 2, 0]), (2, 3, a[:, 1, 0] - a[:, 0, 1])):
        k[:, i, j] = k[:, j, i] = v
    q = np.linalg.eigh(k)[1][:, :, -1]
    for i in range(1, len(q)):
        q[i] *= 1 if q[i] @ q[i - 1] >= 0 else -1
    return q * (1 if q[0, 3] >= 0 else -1)


def matrix(axis, angle):
    k = np.cross(np.eye(3), axis)
    return np.eye(3) + np.sin(angle)[:, None, None] * k + (1 - np.cos(angle))[:, None, None] * (k @ k)


def half(m):
    """Half of a rotation: the bend is shared between two spine joints."""
    angle = np.arccos(np.clip((np.trace(m, axis1=1, axis2=2) - 1) / 2, -1, 1))
    axis = unit(np.stack([m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1]], 1))
    return np.stack([matrix(a, np.array([t / 2]))[0] for a, t in zip(axis, angle)])


def yaw(m):
    f = m[:, :, 2]
    return np.unwrap(np.arctan2(f[:, 0], f[:, 2]))


class Take:
    """One recording cut to frames [a, b); `frame` is the reference that `hips` angles are measured from."""

    def __init__(self, folder, name, a, b):
        rot, pos, self.step = bvh.load(folder / f"{name}.bvh")
        self.floor = min(pos[f"{s}Foot"][1:, 1].min() for s in ("Left", "Right"))
        self.rot, self.pos = ({k: v[a:b] for k, v in d.items()} for d in (rot, pos))
        self.seconds = (b - a) * self.step

    def hip(self):
        return (self.pos["LeftUpLeg"] + self.pos["RightUpLeg"]) / 2

    def vector(self, frame, grip):
        r, p = self.rot, self.pos
        hips, chest = r["Hips"], r["Spine1"]
        inv = lambda x, y: np.swapaxes(x, 1, 2) @ y
        bend = half(inv(hips, chest))
        rise = ((self.hip()[:, 1] - self.floor) / self.leg - 1) * LEG
        limb = {}
        for s, side in (("Left", 1), ("Right", -1)):
            out = np.array([side, 1, 1])
            for key, pole, (a, b, c), body, rest in (("hand", "elbow", ("Arm", "ForeArm", "Hand"), chest, (0.5, 0, -1)), ("foot", "knee", ("UpLeg", "Leg", "Foot"), hips, (0.12, 0, 1))):
                a, b, c = (p[s + j] for j in (a, b, c))
                reach = np.linalg.norm(b - a, axis=1).mean() + np.linalg.norm(c - b, axis=1).mean()
                d = unit(c - a)
                off = (b - a) - ((b - a) * d).sum(1, keepdims=True) * d
                limb[key + s[0]] = turned(body, c - a) / reach * out
                limb[pole + s[0]] = unit(turned(body, off) / reach * out + np.array(rest) * 0.04)
            # How far the foot is pointed: 0 flat, 1 in line with the shin.
            shin, foot = unit(p[s + "Foot"] - p[s + "Leg"]), unit(p[s + "ToeBase"] - p[s + "Foot"])
            limb["toe" + s[0]] = np.clip((np.degrees(np.arccos((shin * foot).sum(1))) * -1 + 75) / 45, 0, 1)[:, None]
        n = len(hips)
        cols = [rise[:, None], euler(inv(frame, hips)), euler(bend), euler(bend), euler(inv(chest, r["Head"]))]
        cols += [limb[k] for k in ("handL", "handR", "elbowL", "elbowR", "footL", "footR", "kneeL", "kneeR", "toeL", "toeR")]
        return np.concatenate(cols + [np.full((n, 2), grip)], 1)

    @property
    def leg(self):
        p = self.pos
        return np.linalg.norm(p["LeftLeg"] - p["LeftUpLeg"], axis=1).mean() + np.linalg.norm(p["LeftFoot"] - p["LeftLeg"], axis=1).mean()

    def heading(self, angle):
        return matrix(np.array([0, 1.0, 0]), angle)


def resample(x, seconds):
    n = max(2, round(seconds * RATE) + 1)
    t = np.linspace(0, len(x) - 1, n)
    return np.stack([np.interp(t, np.arange(len(x)), c) for c in x.T], 1)


def smooth(x, k=2):
    pad = np.pad(x, ((k, k), (0, 0)), "edge")
    return np.mean([pad[i:len(x) + i] for i in range(2 * k + 1)], 0)


STILL = np.array([0, 0, 0, 1, 0.0])


def loop(take, grip):
    """A run cycle that starts with the left foot furthest forward and closes on itself."""
    travel = take.pos["Hips"][-1] - take.pos["Hips"][0]
    frame = take.heading(np.full(len(take.pos["Hips"]), np.arctan2(travel[0], travel[2])))
    x = smooth(take.vector(frame, grip), 1)
    foot = x[:, 27]
    first = np.argmax(foot[:85])
    period = min(range(60, 100), key=lambda k: np.abs(x[first:first + 12] - x[first + k:first + k + 12]).mean() if first + k + 12 <= len(x) else 9)
    w = np.linspace(0, 1, period)[:, None]
    # Spread the mismatch between the two ends over the cycle.
    cycle = x[first:first + period] - (x[first + period] - x[first]) * w
    metres = np.linalg.norm((take.pos["Hips"][first + period] - take.pos["Hips"][first]) * [1, 0, 1]) / take.leg * LEG
    seconds = period * take.step
    return dict(seconds=seconds, metres=float(metres), frames=np.c_[resample(cycle, seconds)[:-1], np.tile(STILL, (round(seconds * RATE), 1))])


def trick(take, grip, seconds, reverse=False, ground=False):
    """A move whose whole-body rotation is kept; it starts and ends facing the way of travel."""
    hips = take.rot["Hips"]
    if reverse:
        for d in (take.rot, take.pos):
            for k in d:
                d[k] = d[k][::-1]
        hips = take.rot["Hips"]
    n = len(hips)
    if ground:
        go = take.pos["Hips"][-1] - take.pos["Hips"][0]
        a = b = np.arctan2(go[0], go[2])
    else:
        a, b = (yaw(hips[i:i + 1])[0] for i in (0, n - 1))
    drift = (b - a + np.pi) % (2 * np.pi) - np.pi
    body = np.swapaxes(take.heading(a + drift * np.linspace(0, 1, n)), 1, 2) @ hips
    x = take.vector(hips, grip)
    drop = x[:, :1] * ground
    x[:, 0] = 0
    q = quaternion(body)
    out = resample(smooth(np.c_[x, q, drop], 1), seconds)
    out[:, 41:45] = unit(out[:, 41:45])
    print("   turn", np.degrees(2 * np.arccos(np.clip(np.abs(out[[0, len(out) // 2, -1], 44]), 0, 1))).round())
    return dict(seconds=seconds, frames=out)


def swing(take, seconds):
    """Forward half of a swing on a bar: legs trail, tuck through the bottom and whip up in front. Measured from the line hips-hands."""
    p = take.pos
    up = unit((p["LeftHand"] + p["RightHand"]) / 2 - take.hip())
    left = take.rot["Hips"][:, :, 0]
    left = unit(left - (left * up).sum(1, keepdims=True) * up)
    frame = np.stack([left, up, np.cross(left, up)], 2)
    x = take.vector(frame, 0.1)
    x[:, 0] = 0
    out = resample(smooth(x, 3), seconds)
    return dict(seconds=seconds, frames=np.c_[out, np.tile(STILL, (len(out), 1))])


def still(take, grip, seconds):
    """A move on the spot, without a whole-body turn."""
    f = take.heading(np.full(len(take.pos["Hips"]), np.median(yaw(take.rot["Hips"]))))
    out = resample(smooth(take.vector(f, grip), 2), seconds)
    return dict(seconds=seconds, frames=np.c_[out, np.tile(STILL, (len(out), 1))])


if __name__ == "__main__":
    folder, target = map(Path, sys.argv[1:3])
    take = lambda *a: Take(folder, *a)
    clips = {
        "sprint": loop(take("127_06", 1, 174), 0.9),
        "jog": loop(take("49_04", 1, 150), 0.8),
        "back": trick(take("88_01", 46, 84), 0.5, 0.85),
        "front": trick(take("87_03", 142, 180), 0.5, 0.85, reverse=True),
        "side": trick(take("90_08", 192, 246), 0.2, 0.95),
        "corkscrew": trick(take("85_01", 520, 636), 0.2, 1.15),
        "roll": trick(take("128_11", 72, 250), 0.4, 1.2, ground=True),
        "land": still(take("82_02", 1262, 1420), 0.2, 1.2),
        "leap": still(take("49_04", 152, 214), 0.1, 0.6),
        "swing": swing(take("43_02", 432, 618), 1.2),
    }
    for name, c in clips.items():
        print(name, c["frames"].shape, {k: round(v, 2) for k, v in c.items() if k != "frames"}, "lift", c["frames"][:, 0].min().round(2), c["frames"][:, 0].max().round(2), "drop", c["frames"][:, 45].min().round(2))
        c["frames"] = c["frames"].round(3).tolist()
    target.write_text(json.dumps(clips, separators=(",", ":")))
