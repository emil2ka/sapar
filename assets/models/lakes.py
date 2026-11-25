"""The other mountain lakes, each in its real valley: Big Almaty Lake, Kaindy, Issyk and the second Kolsai.

    Blender -b -P assets/models/lakes.py
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, Part, box, lathe, mix, outward, smoothstep, srgb
from mathutils import Vector
from nature import Shore, forest, lake_ground, rock, slope, water_surface


def wooded(shore, height, radius, gap=0.022, top=0.95, upright=1.0):
    """How likely a spruce stands at a point: near the water, on slopes turned away from the sun, below the tree line."""

    def accept(x, z):
        d = shore.distance(x, z)
        if d < gap:
            return 0.0
        steep, fx, fz = slope(height, x, z)
        north = -fz / (steep + 1e-6)
        low = smoothstep(top, 0.05, height(x, z))
        # A dense wood by the water, thinner away from it.
        near = smoothstep(0.70, 0.12, d)
        return (0.16 + 0.84 * near) * (0.35 + 0.65 * smoothstep(-0.6, 0.5, north)) * (0.12 + 0.88 * low) * smoothstep(1.7, 1.0, steep) * smoothstep(0.97, 0.86, math.hypot(x, z) / radius) * upright

    return accept


def stones(model, rng, shore, level, count, size):
    for _ in range(count):
        px, pz = shore.line[rng.randrange(len(shore.line))]
        x, z = px + (rng.random() - 0.5) * 0.03, pz + (rng.random() - 0.5) * 0.03
        model.add(rock(rng, x, level + 0.001, z, size * (0.6 + 0.8 * rng.random())))


def big_almaty():
    """Turquoise reservoir under the peaks, with the long straight dam on its north side."""
    r, level = 1.6, 0.003
    rng = random.Random(33)
    ground = Elevation("big-almaty-lake")
    model = Model("big-almaty-lake", radius=r, ao_reach=0.16, ao_strength=0.8)
    model.extras = {"ground": True, "height": 0.12, "level": level}
    shore = Shore([(-0.12, -0.40), (0.04, -0.395), (0.11, -0.28), (0.24, -0.18), (0.36, -0.06), (0.40, 0.10), (0.42, 0.26), (0.44, 0.42), (0.50, 0.56), (0.42, 0.61), (0.30, 0.51), (0.16, 0.43), (0.06, 0.37), (-0.08, 0.29), (-0.20, 0.17), (-0.28, 0.02), (-0.34, -0.14), (-0.36, -0.29), (-0.25, -0.385)], n=9)
    base, patch = lake_ground(ground, shore, r, level, 56, 126, 3700, beach=0.04)

    model.add(patch)
    model.add(water_surface(shore, level, "#39787a", pale=0.28))
    # The dam: a crest with a road and the stone apron towards the valley.
    top = level + 0.016
    verts, faces = [], []
    ends = ((-0.33, -0.375), (0.10, -0.385))
    steps = 8
    for i in range(steps + 1):
        t = i / steps
        x = ends[0][0] + (ends[1][0] - ends[0][0]) * t
        z = ends[0][1] + (ends[1][1] - ends[0][1]) * t - 0.018 * math.sin(math.pi * t)
        for dz, y in ((0.030, level - 0.010), (0.010, top), (-0.010, top), (-0.085, level - 0.055)):
            verts.append((x, y, z + dz))
    for i in range(steps):
        for k in range(3):
            a, b = i * 4 + k, (i + 1) * 4 + k
            faces.append((a, a + 1, b + 1, b))
    dam = Part(verts, faces, lambda p, n, k: srgb("#77736a") if p.y > top - 0.001 else srgb("#5f5d57"), "matte", smooth=30)
    from lib import face_normal

    if face_normal(dam, dam.faces[1]).y < 0:
        dam.faces = [tuple(reversed(f)) for f in dam.faces]
    dam.anchors = [Vector((v.x, level, v.z)) for v in dam.verts]
    model.add(dam)
    hut = box((0.018, 0.012, 0.012), (0.115, level + 0.018, -0.392), bevel=0.001, colour="#b9b2a4")
    roof = box((0.021, 0.004, 0.015), (0.115, level + 0.026, -0.392), taper=(0.9, 0.2), colour="#6d3b30")
    for piece in (hut, roof):
        piece.anchor = Vector((0.115, level, -0.392))
        model.add(piece)
    model.trees = forest(rng, base, wooded(shore, base, r, gap=0.035, top=0.40), 440, r * 0.95, 0.068, spacing=0.025)
    stones(model, rng, shore, level, 22, 0.008)
    model.save(samples=72)


def kaindy():
    """The drowned forest: bare trunks stand in turquoise water under spruce slopes."""
    r, level = 1.15, 0.004
    rng = random.Random(8)
    ground = Elevation("kaindy")
    model = Model("kaindy", radius=r, ao_reach=0.12, ao_strength=0.8)
    model.extras = {"ground": True, "height": 0.10, "level": level}
    shore = Shore([(x * 1.35, z * 1.3) for x, z in ((-0.10, -0.25), (0.00, -0.265), (0.09, -0.19), (0.115, -0.04), (0.075, 0.09), (0.045, 0.21), (-0.04, 0.25), (-0.10, 0.14), (-0.115, 0.00), (-0.135, -0.13))], n=10)
    base, patch = lake_ground(ground, shore, r, level, 46, 110, 3000, beach=0.02)
    model.add(patch)
    model.add(water_surface(shore, level, "#376e66", pale=0.26))

    def trunk(x, z, tall, radius):
        sides = 5
        lean = ((rng.random() - 0.5) * 0.10, (rng.random() - 0.5) * 0.10)
        verts, faces = [], []
        broken = rng.random() < 0.4
        rings = [(-0.12, 1.0), (0.35, 0.82), (0.75, 0.58), (1.0, 0.42 if broken else 0.10)]
        for t, k in rings:
            for i in range(sides):
                a = 2 * math.pi * i / sides
                tip = (rng.random() - 0.5) * 0.05 if broken and t == 1.0 else 0.0
                verts.append((x + lean[0] * tall * t + math.cos(a) * radius * k, level + tall * (t + tip), z + lean[1] * tall * t + math.sin(a) * radius * k))
        for ring in range(len(rings) - 1):
            for i in range(sides):
                a, b = ring * sides + i, ring * sides + (i + 1) % sides
                faces.append((a, a + sides, b + sides, b))
        faces.append(tuple(3 * sides + i for i in reversed(range(sides))))
        tone = mix(srgb("#575147"), srgb("#776f62"), rng.random())
        part = Part(verts, faces, lambda p, n, k, tone=tone: mix(srgb("#3c3a34"), tone, smoothstep(level, level + tall * 0.25, p.y)), "matte", smooth=70, ao=0.5)
        part.anchors = [Vector((x, level, z))] * len(part.verts)
        return outward(part)

    placed = []
    tries = 0
    while len(placed) < 54 and tries < 4000:
        tries += 1
        x, z = (rng.random() - 0.5) * 0.36, (rng.random() - 0.5) * 0.70 - 0.01
        d = -shore.distance(x, z)
        if d < 0.010 or any(math.hypot(x - a, z - b) < 0.020 for a, b in placed):
            continue
        # Thicker along the eastern shore, open water in the west.
        if rng.random() > 0.35 + 0.65 * smoothstep(-0.06, 0.06, x):
            continue
        placed.append((x, z))
        model.add(trunk(x, z, 0.040 + 0.040 * rng.random(), 0.0036 + 0.0016 * rng.random()))
    model.trees = forest(rng, base, wooded(shore, base, r, gap=0.015, top=0.9), 420, r * 0.96, 0.068, spacing=0.023)
    stones(model, rng, shore, level, 10, 0.006)
    model.save(samples=72)


def issyk():
    """Issyk lake behind its natural dam."""
    r, level = 1.35, 0.006
    rng = random.Random(14)
    ground = Elevation("issyk-lake")
    model = Model("issyk-lake", radius=r, ao_reach=0.15, ao_strength=0.8)
    model.extras = {"ground": True, "height": 0.10, "level": level}
    shore = Shore([(-0.52, -0.09), (-0.38, -0.165), (-0.18, -0.205), (0.00, -0.20), (0.14, -0.15), (0.205, -0.065), (0.12, 0.00), (-0.04, 0.015), (-0.20, 0.00), (-0.36, -0.005), (-0.49, -0.03)], n=9)
    base, patch = lake_ground(ground, shore, r, level, 50, 118, 3400, beach=0.028)
    model.add(patch)
    model.add(water_surface(shore, level, "#24585a", pale=0.24))
    model.trees = forest(rng, base, wooded(shore, base, r, top=0.85), 505, r * 0.96, 0.068, spacing=0.024)
    stones(model, rng, shore, level, 16, 0.007)
    model.save(samples=72)


def kolsai_two():
    """The second Kolsai lake, higher up the valley: reached on foot only."""
    r, level = 1.3, 0.004
    rng = random.Random(52)
    ground = Elevation("kolsai-2")
    model = Model("kolsai-2", radius=r, ao_reach=0.16, ao_strength=0.8)
    model.extras = {"ground": True, "height": 0.10, "level": level}
    outline = level_outline(ground, 0.012, 0.42)
    shore = Shore(outline, n=7)
    base, patch = lake_ground(ground, shore, r, level, 50, 116, 3200, beach=0.028)
    model.add(patch)
    model.add(water_surface(shore, level, "#1b4d4d", pale=0.2))
    model.trees = forest(rng, base, wooded(shore, base, r, top=0.7), 515, r * 0.96, 0.070, spacing=0.024)
    stones(model, rng, shore, level, 18, 0.008)
    model.save(samples=72)


def level_outline(ground, rise, reach, rays=14):
    """Outline of the flat water in the elevation data: how far each way the ground stays within `rise` of the place."""
    points = []
    for i in range(rays):
        a = 2 * math.pi * i / rays
        d = 0.03
        while d < reach and abs(ground.real(math.cos(a) * d, math.sin(a) * d)) < rise:
            d += 0.01
        points.append(d)
    # Neighbouring rays are averaged: the elevation grid is coarser than a shore.
    smooth = [(points[i - 1] + 2 * points[i] + points[(i + 1) % rays]) / 4 for i in range(rays)]
    print("OUTLINE", [round(v, 2) for v in smooth])
    return [(math.cos(2 * math.pi * i / rays) * max(0.06, d), math.sin(2 * math.pi * i / rays) * max(0.06, d)) for i, d in enumerate(smooth)]


big_almaty()
kaindy()
issyk()
kolsai_two()
