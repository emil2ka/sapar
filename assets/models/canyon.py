"""Tools for canyons cut into the real plateau, and the Black Canyon of the Charyn river.

    Blender -b -P assets/models/canyon.py
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, Noise, Part, decimate, face_normal, heightfield, mix, outward, skirt, smoothstep, srgb
from mathutils import Vector

PROFILE = [(0.0, 0.0), (0.13, 0.0), (0.20, 0.04), (0.44, 0.27), (0.50, 0.55), (0.585, 0.60), (0.64, 0.87), (0.74, 0.915), (0.90, 0.975), (1.06, 1.0)]


def curve(points, n):
    result = []
    for i in range(len(points) - 1):
        p0 = Vector(points[max(0, i - 1)])
        p1, p2 = Vector(points[i]), Vector(points[i + 1])
        p3 = Vector(points[min(len(points) - 1, i + 2)])
        for k in range(n):
            t = k / n
            result.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    result.append(Vector(points[-1]))
    return result


def nearest(line, x, z):
    best, along = None, 0.0
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        dx, dz = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
        d = math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
        length = math.hypot(dx, dz)
        if best is None or d < best[0]:
            side = math.copysign(1, dx * (z - a[1]) - dz * (x - a[0]))
            best = (d, along + length * t, side, a[2] + (b[2] - a[2]) * t)
        along += length
    return best


def profile(t):
    for (t0, v0), (t1, v1) in zip(PROFILE, PROFILE[1:]):
        if t <= t1:
            return v0 + (v1 - v0) * (t - t0) / (t1 - t0)
    return 1.0


def black_canyon():
    """Dark gorge under the viewpoint, narrow and steep."""
    r, floor = 1.6, -0.33
    offset = (0.15, 0.12)
    noise, rng = Noise(61), random.Random(9)
    ground = Elevation("black-canyon", offset)
    ground.close(6)
    model = Model("black-canyon", radius=r, ao_reach=0.32, ao_strength=0.86)
    model.extras = {"offset": offset, "ground": True, "digs": True, "rock": 3, "height": 0.10}
    river = curve([(-2.4, 1.30, 0.30), (-1.5, 0.85, 0.31), (-0.75, 0.57, 0.33), (-0.22, 0.26, 0.32), (0.14, -0.06, 0.30), (0.38, -0.44, 0.33), (0.90, -0.52, 0.32), (1.50, -0.66, 0.31), (2.3, -1.0, 0.30)], 12)

    def wall(x, z):
        d, along, side, half = nearest(river, x, z)
        if d > half * 2.3:
            return 1.0
        fins = noise.ridged(along * 2.6 + 4, side * 3.1 + 2, 2)
        fine = noise.ridged(along * 8.0 + 1, side * 7.7 + 1.3, 2)
        return profile(d / (half * (0.60 + 0.55 * fins + 0.34 * fine)))

    def height(x, z):
        near = nearest(river, x, z)[0] / 0.6
        real = ground.real(x, z)
        top = real + (ground.plateau(x, z) - real) * smoothstep(1.35, 0.8, near)
        w = wall(x, z)
        return floor + (top - floor) * w - 0.014 * noise.ridged(x * 2.1, z * 2.1 + 8, 3) ** 2 * smoothstep(1.3, 0.7, near) * w ** 6

    def colour(p, n, k):
        share = wall(p.x, p.z)
        return (1.0, smoothstep(0.90, 0.985, share) * smoothstep(0.3, 0.7, n.y), smoothstep(0.26, 0.08, share) * smoothstep(0.45, 0.8, n.y))

    def freedom(p):
        share = wall(p.x, p.z)
        near = nearest(river, p.x, p.z)[0] / 0.6
        inside = (0.5 if near < 1.0 else 1.0) if share > 0.99 else 0.8 if share < 0.02 else 0.40
        return inside * (1 - 0.5 * smoothstep(0.66, 0.76, math.hypot(p.x, p.z) / r))

    field = decimate(heightfield(r, 84, 196, height, colour, "strata", smooth=40), 5200, freedom)
    field.kind, field.colour, field.smooth, field.shade_only = "strata", colour, 44, True
    model.add(field, skirt(r * 0.999, 72, 0.06, "#808080", height, "terrain"))

    # The river fills most of the narrow floor.
    shown = [p for p in river if math.hypot(p[0], p[1]) < r * 0.84]
    verts, faces = [], []
    for i, p in enumerate(shown):
        a, b = shown[max(0, i - 1)], shown[min(len(shown) - 1, i + 1)]
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        w = 0.014 + 0.003 * math.sin(i * 0.5)
        wander = 0.010 * math.sin(i * 0.31)
        for s in (-1, 1):
            verts.append((p[0] - dz / length * (w * s + wander), floor + 0.008, p[1] + dx / length * (w * s + wander)))
    for i in range(len(shown) - 1):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    water = Part(verts, faces, lambda p, n, k: mix(srgb("#26363a"), srgb("#4b5a58"), noise.fbm(p.x * 7, p.z * 7, 2) ** 1.5), "water", smooth=80, ao=0.5)
    if face_normal(water, water.faces[0]).y < 0:
        water.faces = [tuple(reversed(f)) for f in water.faces]
    model.add(water)
    model.save(samples=72)


if __name__ == "__main__":
    black_canyon()
