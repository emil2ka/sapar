"""Where people live: the village of an overnight stop and a piece of Almaty.

    Blender -b -P assets/models/settlements.py

Nothing here brings its own ground: every house stands on the terrain at its own place, with a deep plinth.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Model, Part, box, lathe, outward, smoothstep
from mathutils import Vector

WINDOW = "#ffc878"


def put(part, at, yaw):
    """Moves a part built around the origin to its place on the ground."""
    c, s = math.cos(yaw), math.sin(yaw)
    part.verts = [Vector((c * v.x + s * v.z + at[0], v.y, -s * v.x + c * v.z + at[1])) for v in part.verts]
    part.anchor = Vector((at[0], 0.0, at[1]))
    return part


def pane(w, h, centre, facing, colour):
    """Window: one flat rectangle a hand in front of the wall. `facing` = "+z", "-z", "+x" or "-x"."""
    x, y, z = centre
    k = 1 if facing[0] == "+" else -1
    if facing[1] == "z":
        verts = [(x - w / 2 * k, y - h / 2, z), (x + w / 2 * k, y - h / 2, z), (x + w / 2 * k, y + h / 2, z), (x - w / 2 * k, y + h / 2, z)]
    else:
        verts = [(x, y - h / 2, z + w / 2 * k), (x, y - h / 2, z - w / 2 * k), (x, y + h / 2, z - w / 2 * k), (x, y + h / 2, z + w / 2 * k)]
    return Part(verts, [(0, 1, 2, 3)], colour, "window", smooth=10, ao=0.0)


def gable(w, d, wall, rise, over, colour):
    """Roof with two slopes and small eaves. Ridge along x."""
    hw, hd = w / 2 + over, d / 2 + over
    t = 0.0016
    verts = [(-hw, wall - 0.0012, -hd), (hw, wall - 0.0012, -hd), (hw, wall - 0.0012, hd), (-hw, wall - 0.0012, hd), (-hw, wall + rise, 0), (hw, wall + rise, 0),
             (-hw, wall - 0.0012 - t, -hd), (hw, wall - 0.0012 - t, -hd), (hw, wall - 0.0012 - t, hd), (-hw, wall - 0.0012 - t, hd)]
    faces = [(0, 4, 5, 1), (2, 5, 4, 3), (0, 3, 4), (1, 5, 2), (0, 1, 7, 6), (2, 3, 9, 8), (1, 2, 8, 7), (3, 0, 6, 9)]
    return Part(verts, faces, colour, "matte", smooth=15)


def house(rng, at, yaw, size):
    w, d = size * (0.9 + 0.35 * rng.random()), size * (0.62 + 0.2 * rng.random())
    wall = size * 0.40
    tone = rng.choice(("#b9b09c", "#a99a82", "#c2bba9", "#9aa39c", "#b5a48c"))
    roof = rng.choice(("#5a3b34", "#3f5661", "#4a4f4c", "#6a4a38", "#36505e"))
    parts = [box((w, wall + 0.03, d), (0, (wall - 0.03) / 2, 0), colour=tone), gable(w, d, wall, size * 0.30, size * 0.06, roof)]
    parts.append(box((size * 0.07, size * 0.22, size * 0.07), (w * 0.22, wall + size * 0.22, d * 0.12), colour="#7a6a5e"))
    for x in (-0.28, 0.06, 0.32):
        if rng.random() < 0.85:
            parts.append(pane(size * 0.13, size * 0.15, (w * x, wall * 0.55, d / 2 + 0.0004), "+z", WINDOW))
    for z in (-0.2, 0.2):
        parts.append(pane(size * 0.12, size * 0.15, (w / 2 + 0.0004, wall * 0.55, d * z), "+x", WINDOW))
    parts.append(box((size * 0.13, size * 0.26, size * 0.014), (w * -0.10, wall * 0.32, d / 2), colour="#5f4a38"))
    return [put(part, at, yaw) for part in parts]


def yurt(rng, at, size):
    felt = lathe([(0.98, -0.5), (1.0, 0.0), (1.02, 0.42), (0.98, 0.50), (0.60, 0.86), (0.22, 1.04), (0.0, 1.08)], 14, lambda p, n, k: (0.80, 0.77, 0.69) if p.y < size * 0.47 or p.y > size * 0.60 else (0.48, 0.30, 0.22), "matte", close_top=False, smooth=50)
    felt.verts = [v * size for v in felt.verts]
    crown = lathe([(0.24, 1.02), (0.22, 1.09), (0.0, 1.11)], 10, "#6b4a33", close_top=False, smooth=40)
    crown.verts = [v * size for v in crown.verts]
    door = box((size * 0.42, size * 0.52, size * 0.06), (0, size * 0.22, size * 0.98), colour="#7c3f2c")
    yaw = rng.random() * 6.28
    return [put(outward(felt), at, yaw), put(outward(crown), at, yaw), put(door, at, yaw)]


def sheet(x0, z0, x1, z1, colour, nx=2, nz=2, lift=0.0016):
    """Yard, street or square: a thin sheet that lies on the terrain point by point."""
    verts, anchors, faces = [], [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            x, z = x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz
            verts.append((x, lift, z))
            anchors.append(Vector((x, 0, z)))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + nx + 1, a + nx + 2, a + 1))
    return Part(verts, faces, colour, "matte", smooth=60, ao=0.8, anchors=anchors)


def fence(a, b):
    """Low board fence between two points, following the ground at both ends."""
    h, t = 0.0055, 0.0008
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    nx, nz = -(b[1] - a[1]) / length * t, (b[0] - a[0]) / length * t
    verts, anchors = [], []
    for x, z in (a, b):
        for s in (-1, 1):
            for y in (-0.006, h):
                verts.append((x + nx * s, y, z + nz * s))
                anchors.append(Vector((x, 0, z)))
    faces = [(0, 1, 5, 4), (2, 6, 7, 3), (1, 3, 7, 5)]
    part = Part(verts, faces, "#7d6f5b", "matte", smooth=20, anchors=anchors)
    return part


def poplar(rng, at, tall):
    part = lathe([(0.04, -0.15), (0.05, 0.10), (0.16, 0.22), (0.19, 0.48), (0.12, 0.80), (0.0, 1.0)], 6, "#4d5a35", "foliage", lambda a, y, r: r * (0.86 + 0.28 * rng.random()), close_top=False, smooth=70)
    part.verts = [v * tall for v in part.verts]
    tone = rng.choice(((0.30, 0.34, 0.21), (0.36, 0.37, 0.22), (0.27, 0.32, 0.22)))
    part.colour = lambda p, n, k, tone=tone: (0.36, 0.30, 0.24) if p.y < tall * 0.12 else tone
    return put(outward(part), at, rng.random() * 6)


def village():
    rng = random.Random(77)
    model = Model("village", radius=0.62, ao_reach=0.05, ao_strength=0.75, flat_ground=0.0)
    model.extras = {"height": 0.05}
    size = 0.044
    placed = []
    # The street through the village and the lane across it.
    model.add(sheet(-0.52, -0.017, 0.52, 0.017, "#57534b", 14, 1), sheet(-0.013, -0.36, 0.013, -0.017, "#5c574d", 1, 5), sheet(-0.013, 0.017, 0.013, 0.36, "#5c574d", 1, 5))
    for row, (z, n) in enumerate(((-0.082, 8), (0.082, 8), (-0.235, 6), (0.235, 6), (-0.36, 3), (0.36, 3))):
        for i in range(n):
            x = (i - (n - 1) / 2) * 0.122 + (rng.random() - 0.5) * 0.02
            if abs(x) < 0.05:
                x = math.copysign(0.066, x + 0.001)
            at = (x, z + (rng.random() - 0.5) * 0.018)
            yaw = (math.pi if z > 0 else 0.0) + (rng.random() - 0.5) * 0.14
            model.add(house(rng, at, yaw, size * (0.84 + 0.30 * rng.random())))
            placed.append(at)
            # Yard with a shed and a board fence behind the house.
            back = math.copysign(0.088, z)
            z0, z1 = sorted((at[1] - back * 0.25, at[1] + back))
            model.add(sheet(x - 0.052, z0, x + 0.052, z1, rng.choice(("#5e5a4a", "#66604f", "#585746")), 2, 2))
            if rng.random() < 0.7:
                model.add(fence((x - 0.052, at[1] + back), (x + 0.052, at[1] + back)))
            if rng.random() < 0.5:
                shed = box((0.016, 0.012 + 0.03, 0.012), (0, (0.012 - 0.03) / 2, 0), colour="#8a8071")
                lid = box((0.018, 0.0016, 0.014), (0, 0.0125, 0), colour="#5c5a56")
                for part in (shed, lid):
                    model.add(put(part, (x + 0.030, at[1] + back * 0.72), 0.0))
    for at in ((0.445, 0.11), (0.50, 0.055), (0.425, 0.175)):
        model.add(yurt(rng, at, 0.023))
    for _ in range(44):
        a = rng.random() * 6.28
        r = 0.10 + 0.45 * rng.random()
        at = (math.cos(a) * r, math.sin(a) * r * 0.82)
        if any(math.hypot(at[0] - x, at[1] - z) < 0.040 for x, z in placed) or abs(at[1]) < 0.030 or abs(at[0]) < 0.024:
            continue
        model.add(poplar(rng, at, 0.052 + 0.034 * rng.random()))
    model.save(samples=72)


def tower_block(rng, at, yaw, w, d, h):
    """Apartment house: body, parapet and bands of windows on all four sides."""
    tone = rng.choice(("#8e897e", "#9b9282", "#83838a", "#a59b89", "#7c807e", "#927a66"))
    parts = [box((w, h + 0.08, d), (0, (h - 0.08) / 2, 0), colour=tone), box((w * 0.5, 0.007, d * 0.4), (0, h + 0.002, 0), colour="#85827a")]
    floors = max(2, min(6, int(h / 0.017)))
    for f in range(floors):
        y = (f + 0.62) * h / floors
        lit = rng.random()
        tint = WINDOW if lit < 0.55 else "#8a6f4a" if lit < 0.8 else "#2b2f36"
        band = h / floors * 0.36
        parts.append(pane(w * 0.84, band, (0, y, d / 2 + 0.0006), "+z", tint))
        parts.append(pane(w * 0.84, band, (0, y, -d / 2 - 0.0006), "-z", tint))
        parts.append(pane(d * 0.82, band, (w / 2 + 0.0006, y, 0), "+x", tint))
        parts.append(pane(d * 0.82, band, (-w / 2 - 0.0006, y, 0), "-x", tint))
    return [put(part, at, yaw) for part in parts]


def low_block(rng, at, yaw, w, d, h):
    tone = rng.choice(("#8f887a", "#9a917f", "#857f76", "#a3937c", "#7f7d78"))
    floors = max(1, int(h / 0.011))
    parts = [box((w, h + 0.05, d), (0, (h - 0.05) / 2, 0), colour=tone)]
    for f in range(min(2, floors)):
        y = (f + 0.6) * h / min(2, floors)
        tint = WINDOW if rng.random() < 0.6 else "#4a4038"
        parts.append(pane(d * 0.84, 0.0062, (w / 2 + 0.0005, y, 0), "+x", tint))
        parts.append(pane(d * 0.84, 0.0062, (-w / 2 - 0.0005, y, 0), "-x", tint))
    return [put(part, at, yaw) for part in parts]


def city():
    rng = random.Random(19)
    model = Model("city", radius=1.15, ao_reach=0.09, ao_strength=0.75, flat_ground=0.0)
    model.extras = {"height": 0.16}
    # Almaty is a grid of straight streets that climb to the mountains, with a garden in every block.
    step = 0.185
    half = 0.076
    for i in range(-4, 5):
        for j in range(-4, 5):
            x, z = i * step, j * step
            d = math.hypot(x, z)
            if d > 0.83:
                continue
            model.add(sheet(x - half, z - half, x + half, z + half, rng.choice(("#4a4c42", "#51514a", "#454b40", "#565349")), 1, 1, 0.0024))
            if i == 0 and j == 0:
                continue
            for _ in range(4):
                model.trees.append((x + (rng.random() - 0.5) * 0.14, 0.0, z + (rng.random() - 0.5) * 0.14, 0.026 + 0.018 * rng.random()))
            if rng.random() < 0.10:
                for _ in range(8):
                    model.trees.append((x + (rng.random() - 0.5) * 0.13, 0.0, z + (rng.random() - 0.5) * 0.13, 0.030 + 0.02 * rng.random()))
                continue
            centre = smoothstep(0.85, 0.1, d)
            kind = rng.random()
            if kind < 0.30 + 0.25 * centre:
                tall = 0.045 + (0.03 + 0.07 * centre) * rng.random() ** 1.6
                model.add(tower_block(rng, (x - 0.034, z), 0.0, 0.034, 0.112, tall))
                model.add(tower_block(rng, (x + 0.038, z + 0.02 * (rng.random() - 0.5)), math.pi / 2, 0.034, 0.060, tall * (0.6 + 0.5 * rng.random())))
            elif kind < 0.72:
                # Four-storey blocks around a court.
                tall = 0.026 + 0.010 * rng.random()
                for at, yaw in (((x, z - 0.054), math.pi / 2), ((x, z + 0.054), math.pi / 2), ((x - 0.054, z), 0.0)):
                    model.add(low_block(rng, at, yaw, 0.024, 0.104, tall))
            else:
                for _ in range(4):
                    at = (x + rng.choice((-0.036, 0.036)) + (rng.random() - 0.5) * 0.02, z + rng.choice((-0.036, 0.036)) + (rng.random() - 0.5) * 0.02)
                    model.add(low_block(rng, at, rng.choice((0.0, math.pi / 2)), 0.026, 0.040, 0.016 + 0.016 * rng.random()))
    # The hotel with the golden crown over the main avenue: a long slightly bent slab.
    sides = []
    body = []
    for k in range(7):
        t = (k - 3) / 3
        body.append((t * 0.062, -0.012 * (1 - t * t)))
    verts, faces = [], []
    for y in (-0.05, 0.185):
        for x, z in body:
            verts += [(x, y, z - 0.013), (x, y, z + 0.013)]
    n = len(body) * 2
    for k in range(len(body) - 1):
        a = 2 * k
        faces += [(a, a + n, a + 2 + n, a + 2), (a + 1, a + 3, a + 3 + n, a + 1 + n), (a + n, a + 1 + n, a + 3 + n, a + 2 + n)]
    faces += [(0, 1, 1 + n, n), (n - 2, 2 * n - 2, 2 * n - 1, n - 1)]
    slab = outward(Part(verts, faces, "#b9ad98", "matte", smooth=30))
    crown = []
    for x, z in body:
        crown.append(box((0.006, 0.026, 0.028), (x, 0.200, z), taper=(0.5, 0.9), colour="#b08a3c", kind="gloss"))
    hotel = [slab] + crown
    for f in range(8):
        y = 0.018 + f * 0.0215
        for k in range(len(body) - 1):
            (x0, z0), (x1, z1) = body[k], body[k + 1]
            for s in (1, -1):
                hotel.append(pane((x1 - x0) * 0.84, 0.0088, ((x0 + x1) / 2, y, (z0 + z1) / 2 + s * 0.0146), "+z" if s > 0 else "-z", WINDOW if rng.random() < 0.6 else "#3a3a3c"))
    model.add([put(part, (0.0, 0.0), 0.0) for part in hotel])
    model.save(samples=64)


if __name__ == "__main__":
    village()
    city()
