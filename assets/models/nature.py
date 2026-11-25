"""Shared pieces of the landscape models: lakes in their real valleys, Tien Shan spruces, rocks."""
import math
import random

from lib import KINDS, Noise, Part, decimate, face_normal, heightfield, lathe, mix, outward, skirt, smoothstep, srgb
from mathutils import Vector


def closed_curve(points, n):
    """Smooth closed line through the points, n samples per span."""
    result = []
    count = len(points)
    for i in range(count):
        p0, p1, p2, p3 = (Vector(points[(i + k) % count]) for k in (-1, 0, 1, 2))
        for k in range(n):
            t = k / n
            result.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return result


class Shore:
    """Outline of a lake with a signed distance: negative inside."""

    def __init__(self, points, n=8):
        self.line = [(p[0], p[1]) for p in closed_curve(points, n)]

    def distance(self, x, z):
        best, inside = 1e9, False
        count = len(self.line)
        for i in range(count):
            (ax, az), (bx, bz) = self.line[i], self.line[(i + 1) % count]
            dx, dz = bx - ax, bz - az
            t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz + 1e-12)))
            best = min(best, math.hypot(x - ax - dx * t, z - az - dz * t))
            if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
                inside = not inside
        return -best if inside else best


def lake_ground(ground, shore, radius, level, rings, sectors, faces, beach=0.03):
    """Patch of the real valley with the lake bed pressed in and a strip of shore above the water."""
    noise = Noise(3)

    def height(x, z):
        real = ground.real(x, z)
        d = shore.distance(x, z)
        if d < 0:
            return min(real, level - 0.012 - min(0.05, -d * 0.35))
        # The elevation grid is coarse: the shore comes down to the water everywhere.
        rise = level + 0.004 + d * 0.10 + 0.006 * noise.fbm(x * 9, z * 9, 2)
        t = smoothstep(0.0, beach * 3.2, d)
        return rise + (max(real, level + 0.006) - rise) * t

    def freedom(p):
        near = abs(shore.distance(p.x, p.z))
        r = math.hypot(p.x, p.z) / radius
        return (0.30 if near < beach * 2 else 1.0) * (1 - 0.45 * smoothstep(0.66, 0.78, r))

    def colour(p, n, kind):
        return (1.0, smoothstep(beach * 1.5, beach * 0.3, shore.distance(p.x, p.z)), 0.5)

    field = heightfield(radius, rings, sectors, height, colour, "shore", smooth=60)
    field = decimate(field, faces, freedom)
    field.kind, field.colour, field.smooth, field.shade_only = "shore", colour, 60, True
    return height, [field, skirt(radius * 0.999, 64, 0.05, "#808080", height, "terrain")]


def water_surface(shore, level, colour, pale=0.30):
    """Flat water: deep in the middle, paler in a ring along the shore."""
    count = len(shore.line)
    cx = sum(x for x, _ in shore.line) / count
    cz = sum(z for _, z in shore.line) / count
    deep = srgb(colour)
    edge = mix(deep, srgb("#8fb7ad"), pale)
    verts, faces = [], []
    for k in (1.0, 0.80, 0.45):
        verts += [(cx + (x - cx) * k, level, cz + (z - cz) * k) for x, z in shore.line]
    verts.append((cx, level, cz))
    for ring in range(2):
        for i in range(count):
            a, b = ring * count + i, ring * count + (i + 1) % count
            faces.append((a, b, b + count, a + count))
    for i in range(count):
        faces.append((2 * count + i, 2 * count + (i + 1) % count, 3 * count))

    def tint(p, n, k):
        share = math.hypot(p.x - cx, p.z - cz)
        rim = min(math.hypot(x - cx, z - cz) for x, z in shore.line if abs(math.atan2(z - cz, x - cx) - math.atan2(p.z - cz, p.x - cx)) < 0.25) if share > 1e-6 else 1.0
        return mix(deep, edge, smoothstep(0.72, 1.0, share / max(rim, 1e-6)))

    part = Part(verts, faces, tint, "water", smooth=80, ao=0.3)
    up = sum(1 for f in part.faces if face_normal(part, f).y > 0)
    if up < len(part.faces) / 2:
        part.faces = [tuple(reversed(f)) for f in part.faces]
    return part


def forest(rng, height, accept, count, radius, size, spacing=0.028, tries_per_tree=90):
    """Trees (x, y, z, size) where `accept(x, z)` says how likely one stands there. Big ones keep their distance."""
    placed = []
    cell = spacing * 1.6
    buckets = {}
    tries = 0
    while len(placed) < count and tries < count * tries_per_tree:
        tries += 1
        a, r = rng.random() * 2 * math.pi, math.sqrt(rng.random()) * radius
        x, z = math.cos(a) * r, math.sin(a) * r
        if rng.random() > accept(x, z):
            continue
        # A few old giants, many of middle height, some young ones.
        s = size * (0.55 + 0.75 * rng.random() ** 1.6)
        keep = spacing * (0.55 + 0.5 * s / size)
        bx, bz = int(x // cell), int(z // cell)
        near = (p for i in (-1, 0, 1) for j in (-1, 0, 1) for p in buckets.get((bx + i, bz + j), ()))
        if any((x - px) ** 2 + (z - pz) ** 2 < keep * keep for px, pz in near):
            continue
        placed.append((x, height(x, z), z, s))
        buckets.setdefault((bx, bz), []).append((x, z))
    return placed


def rock(rng, x, y, z, size, colour="#6b6760"):
    """A faceted boulder sunk into the ground."""
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    squash = 0.55 + 0.25 * rng.random()
    for v in bm.verts:
        k = 0.78 + 0.4 * rng.random()
        v.co = Vector((v.co.x * k, v.co.y * k * squash, v.co.z * k))
    bm.verts.index_update()
    verts = [(v.co.x * size + x, v.co.y * size + y + size * 0.12, v.co.z * size + z) for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    part = Part(verts, faces, colour, "matte", smooth=20)
    part.anchors = [Vector((x, y, z))] * len(part.verts)
    return outward(part)


def slope(height, x, z, d=0.04):
    """Steepness and the direction the slope falls to."""
    gx = (height(x + d, z) - height(x - d, z)) / (2 * d)
    gz = (height(x, z + d) - height(x, z - d)) / (2 * d)
    return math.hypot(gx, gz), -gx, -gz
