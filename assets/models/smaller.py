"""Smaller places: a mountain waterfall, the rock of Tamgaly-Tas, and the cairn that marks any other place.

    Blender -b -P assets/models/smaller.py

The models face +z; the scene turns them down the slope.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Model, Part, box, lathe, outward, smoothstep
from mathutils import Vector
from nature import forest, rock


def block(rng, at, size, colour, lean=0.0):
    """Angular boulder: the hull of points scattered in a box, sunk into the ground."""
    import bmesh

    bm = bmesh.new()
    for _ in range(15):
        # Points near the faces of the box, so that the hull has broad flat sides.
        p = [rng.random() - 0.5 for _ in range(3)]
        k = 0.5 / max(abs(c) for c in p)
        k *= 0.82 + 0.18 * rng.random()
        bm.verts.new((p[0] * k * size[0], p[1] * k * size[1], p[2] * k * size[2]))
    bmesh.ops.convex_hull(bm, input=bm.verts[:])
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    yaw = (rng.random() - 0.5) * 0.9
    c, s = math.cos(yaw), math.sin(yaw)
    bm.verts.index_update()
    verts = []
    for v in bm.verts:
        x = v.co.x + v.co.y * lean
        verts.append(Vector((c * x + s * v.co.z + at[0], v.co.y + at[1], -s * x + c * v.co.z + at[2])))
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return outward(Part(verts, faces, colour, "matte", smooth=16))


def waterfall():
    """Wet cliff in a narrow gully, the fall in two steps and its pool, spruces on both sides."""
    rng = random.Random(64)
    model = Model("waterfall", radius=0.42, ao_reach=0.07, ao_strength=0.85, flat_ground=0.0)
    model.extras = {"height": 0.16}
    anchor = Vector((0, 0, 0))
    cliff = []
    for row, (y, depth, width, n) in enumerate(((0.000, -0.012, 0.24, 8), (0.046, -0.034, 0.21, 7), (0.090, -0.056, 0.17, 6), (0.122, -0.080, 0.12, 4))):
        for i in range(n):
            x = (i - (n - 1) / 2) * width / n * 1.12
            # A notch in the middle where the water runs.
            back = -0.030 if abs(x) < 0.020 else 0.0
            cliff.append(block(rng, (x, y, depth + back - 0.020 * rng.random()), (0.058, 0.094 + 0.03 * rng.random(), 0.078), rng.choice(("#3d3b36", "#45423c", "#37362f", "#4a463d")), lean=(rng.random() - 0.5) * 0.1))
    for part in cliff:
        part.anchor = anchor
        model.add(part)

    def fall(points, w0, w1):
        verts, faces = [], []
        n = len(points)
        for i, (y, z) in enumerate(points):
            t = i / (n - 1)
            w = w0 + (w1 - w0) * t
            for s in (-1, -0.35, 0.35, 1):
                verts.append((s * w + 0.0015 * math.sin(i * 2.1 + s * 3), y, z + 0.003 * (1 - s * s)))
        for i in range(n - 1):
            for k in range(3):
                a = i * 4 + k
                faces.append((a, a + 4, a + 5, a + 1))
        return Part(verts, faces, lambda p, n, k: (0.52, 0.58, 0.60), "matte", smooth=70, ao=0.25, anchor=anchor)

    model.add(fall([(0.146, -0.072), (0.140, -0.056), (0.122, -0.047), (0.098, -0.043), (0.078, -0.040)], 0.0050, 0.0070))
    model.add(fall([(0.078, -0.040), (0.072, -0.026), (0.052, -0.016), (0.028, -0.011), (0.008, -0.008)], 0.0070, 0.0100))
    # Pool and the stream that leaves it.
    ring = []
    for i in range(20):
        a = 2 * math.pi * i / 20
        ring.append((math.cos(a) * 0.044 * (1 + 0.12 * math.sin(3 * a)), 0.0062, 0.028 + math.sin(a) * 0.034))
    pool = Part(ring + [(0, 0.0062, 0.028)], [(20, (i + 1) % 20, i) for i in range(20)], "#33504e", "water", smooth=60, ao=0.3, anchor=anchor)
    model.add(pool)
    verts, anchors = [], []
    for i in range(9):
        z = 0.058 + i * 0.034
        x = 0.020 * math.sin(i * 0.9)
        w = 0.0085 - i * 0.0004
        for s in (-1, 1):
            verts.append((x + s * w, 0.0042, z))
            anchors.append(Vector((x, 0, z)))
    stream = Part(verts, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(8)], "#3a5552", "water", smooth=60, ao=0.2, anchors=anchors)
    from lib import face_normal

    if face_normal(stream, stream.faces[0]).y < 0:
        stream.faces = [tuple(reversed(f)) for f in stream.faces]
    model.add(stream)
    for _ in range(26):
        a = rng.random() * math.pi * 2
        x, z = 0.020 * math.sin(rng.random() * 8) + (rng.random() - 0.5) * 0.09, 0.02 + rng.random() * 0.30
        if abs(x) < 0.016 and z > 0.06:
            x += math.copysign(0.02, x + 1e-6)
        model.add(rock(rng, x, 0.0, z, 0.005 + 0.009 * rng.random(), "#45433d"))

    def woods(x, z):
        if abs(x) < 0.055 and z > -0.02 or (abs(x) < 0.15 and -0.14 < z < 0.02):
            return 0.0
        return smoothstep(0.42, 0.25, math.hypot(x, z))

    model.trees = forest(rng, lambda x, z: 0.0, woods, 150, 0.40, 0.072, spacing=0.026)
    model.save(samples=72)


def tamgaly():
    """Dark rocks over the Ili with the figures cut into the flat face."""
    rng = random.Random(31)
    model = Model("tamgaly-tas", radius=0.5, ao_reach=0.08, ao_strength=0.85, flat_ground=0.0)
    model.extras = {"height": 0.13}
    anchor = Vector((0, 0, 0))
    main = box((0.150, 0.150, 0.060), (0, 0.030, -0.030), bevel=0.012, segments=1, taper=(0.82, 0.66), colour="#4b413a")
    main.anchor = anchor
    model.add(main)
    for _ in range(15):
        x = (rng.random() - 0.5) * 0.36
        z = -0.07 - 0.07 * rng.random() if abs(x) < 0.12 else -0.05 + 0.07 * rng.random()
        h = 0.05 + 0.08 * rng.random() * (1 - abs(x) * 1.6)
        part = block(rng, (x, h * 0.22, z), (0.055 + 0.045 * rng.random(), h * 1.15, 0.048 + 0.035 * rng.random()), rng.choice(("#453c36", "#54483f", "#3e3733")), lean=(rng.random() - 0.5) * 0.25)
        part.anchor = Vector((x, 0, z))
        model.add(part)
    for _ in range(22):
        a, d = rng.random() * 6.28, 0.10 + 0.30 * rng.random()
        model.add(rock(rng, math.cos(a) * d, 0.0, math.sin(a) * d * 0.8 + 0.03, 0.006 + 0.016 * rng.random(), rng.choice(("#4d443d", "#5c5147"))))

    # Seated figure: pale cut lines a hand deep on the leaning face.
    def line(points, w=0.0016):
        verts, faces = [], []
        for i, (x, y) in enumerate(points):
            a = points[max(0, i - 1)]
            b = points[min(len(points) - 1, i + 1)]
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy) or 1.0
            # The face leans back: its depth follows the taper of the block.
            t = (y + 0.045) / 0.150
            z = 0.0 - 0.030 * (1 - (1 - 0.34 * t)) + 0.0009
            for s in (-1, 1):
                verts.append((x - dy / length * w * s, y + dx / length * w * s, z))
        for i in range(len(points) - 1):
            faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
        part = Part(verts, faces, "#b9a68d", "matte", smooth=20, ao=0.1, anchor=anchor)
        from lib import face_normal

        if face_normal(part, part.faces[0]).z < 0:
            part.faces = [tuple(reversed(f)) for f in part.faces]
        return part

    def arc(cx, cy, rx, ry, a0, a1, n=12):
        return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

    for cx, k in ((0.0, 1.0), (-0.042, 0.62), (0.042, 0.62)):
        cy = 0.040 if k == 1.0 else 0.030
        model.add(line(arc(cx, cy + 0.031 * k, 0.0085 * k, 0.0100 * k, 0, 360, 16), 0.0011))
        model.add(line(arc(cx, cy + 0.030 * k, 0.0165 * k, 0.0185 * k, -35, 215, 16), 0.0009))
        model.add(line([(cx - 0.0135 * k, cy - 0.004 * k), (cx - 0.0150 * k, cy + 0.010 * k), (cx - 0.0075 * k, cy + 0.0195 * k), (cx + 0.0075 * k, cy + 0.0195 * k), (cx + 0.0150 * k, cy + 0.010 * k), (cx + 0.0135 * k, cy - 0.004 * k)], 0.0011))
        model.add(line(arc(cx, cy - 0.006 * k, 0.0240 * k, 0.0085 * k, 180, 360, 12), 0.0012))
        model.add(line(arc(cx, cy - 0.004 * k, 0.0150 * k, 0.0050 * k, 180, 360, 10), 0.0009))
    model.save(samples=72)


def cairn():
    """Stones piled by travellers: the mark of any place without a form of its own."""
    rng = random.Random(3)
    model = Model("cairn", radius=0.2, ao_reach=0.04, ao_strength=0.8, flat_ground=0.0)
    model.extras = {"height": 0.11}
    anchor = Vector((0, 0, 0))
    y = -0.006
    for k in range(7):
        r = 0.046 * (1 - k * 0.112)
        h = 0.017 - k * 0.0010
        stone = lathe([(r * 0.72, 0.0), (r, h * 0.30), (r * 0.97, h * 0.66), (r * 0.70, h), (0.0, h * 1.02)], 9, rng.choice(("#6d675d", "#7a7367", "#615c54", "#857c6d")), "matte", lambda a, yy, rr: rr * (0.86 + 0.28 * rng.random()), close_top=False, smooth=32, phase=rng.random() * 6)
        dx, dz = (rng.random() - 0.5) * 0.008, (rng.random() - 0.5) * 0.008
        stone.verts = [Vector((v.x + dx, v.y + y, v.z * (0.78 + 0.1 * (k % 2)) + dz)) for v in stone.verts]
        stone.anchor = anchor
        model.add(outward(stone))
        y += h * 0.95
    for i in range(13):
        a = 2 * math.pi * i / 13
        d = 0.075 + 0.012 * rng.random()
        model.add(rock(rng, math.cos(a) * d, 0.0, math.sin(a) * d, 0.009 + 0.006 * rng.random(), rng.choice(("#6a645a", "#777064"))))
    model.save(samples=72)


waterfall()
tamgaly()
cairn()
