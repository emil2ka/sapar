"""Charyn: the Valley of Castles and the river canyon under the viewpoint. Scene kilometres (heights × 1.5).

The canyon follows the real line of the river in the elevation data and its plateau is the real plateau, so at the rim of the
model everything continues in the terrain. The viewpoint with the road stays on the plateau between the river and the side valley.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import KINDS, Elevation, Model, Noise, Part, decimate, face_normal, heightfield, lathe, mix, outward, skirt, smoothstep, srgb
from mathutils import Vector

R = 1.95
# The middle of the model relative to the place in the pack, east and south.
OFFSET = (0.55, 0.30)
noise = Noise(11)
rng = random.Random(5)
ground = Elevation("charyn", OFFSET)
ground.close(6)
model = Model("charyn", radius=R, ao_reach=0.36, ao_strength=0.86)
model.extras = {"offset": OFFSET, "ground": True, "digs": True, "height": 0.12}


def curve(points, n):
    """Catmull-Rom through the points, n samples per span."""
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


# x, z, half width. The line of the river is read off the elevation data.
RIVER = curve([(-1.27, 2.70, 0.30), (-1.10, 2.05, 0.31), (-0.80, 1.55, 0.34), (-0.60, 0.98, 0.36), (-0.44, 0.54, 0.35), (-0.04, 0.22, 0.33), (0.30, -0.14, 0.35), (0.70, -0.46, 0.36), (1.02, -0.84, 0.35), (1.46, -1.04, 0.32), (1.95, -1.26, 0.30)], 14)
VALLEY = curve([(-1.22, -1.16, 0.05), (-0.95, -1.10, 0.15), (-0.58, -0.92, 0.20), (-0.18, -0.98, 0.23), (0.24, -0.84, 0.25), (0.62, -0.62, 0.26)], 12)
FLOOR = -0.36


def nearest(line, x, z):
    best = None
    along = 0.0
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        dx, dz = b[0] - a[0], b[1] - a[1]
        length2 = dx * dx + dz * dz
        t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / length2))
        px, pz = a[0] + dx * t, a[1] + dz * t
        d = math.hypot(x - px, z - pz)
        length = math.sqrt(length2)
        if best is None or d < best[0]:
            side = math.copysign(1, dx * (z - pz) - dz * (x - px))
            best = (d, along + length * t, side, a[2] + (b[2] - a[2]) * t)
        along += length
    return best


# Share of the wall height at a share of the half width: floor, talus, two cliffs with a ledge between them, a worn edge.
PROFILE = [(0.0, 0.0), (0.13, 0.0), (0.20, 0.04), (0.44, 0.27), (0.50, 0.55), (0.585, 0.60), (0.64, 0.87), (0.74, 0.915), (0.90, 0.975), (1.06, 1.0)]


def profile(t):
    for (t0, v0), (t1, v1) in zip(PROFILE, PROFILE[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0)
            return v0 + (v1 - v0) * k
    return 1.0


def wall(line, x, z, seed):
    """0 on the floor .. 1 on the plateau."""
    d, along, side, half = nearest(line, x, z)
    if d > half * 2.2:
        return 1.0, along
    # Buttresses: the wall steps out into towers and back into gullies, finer ones on the big ones.
    fins = noise.ridged(along * 2.1 + seed, side * 3.1 + seed, 2)
    fine = noise.ridged(along * 6.5 + seed * 2, side * 7.7 + 1.3, 2)
    width = half * (0.62 + 0.56 * fins + 0.30 * fine)
    return profile(d / width), along


def height(x, z):
    river, _ = wall(RIVER, x, z, 3.0)
    valley, along = wall(VALLEY, x, z, 41.0)
    valley_floor = FLOOR * smoothstep(-0.1, 1.5, along) * 0.96
    plain = ground.plateau(x, z)
    real = ground.real(x, z)
    near = min(nearest(RIVER, x, z)[0] / 0.75, nearest(VALLEY, x, z)[0] / 0.55)
    # Away from the canyons this is exactly the terrain; next to them the plateau is closed up to the edge.
    top = real + (plain - real) * smoothstep(1.35, 0.8, near)
    h = min(FLOOR + (top - FLOOR) * river, valley_floor + (top - valley_floor) * valley)
    wash = -0.016 * noise.ridged(x * 1.9 + 2, z * 1.9 + 8, 3) ** 2
    return h + wash * smoothstep(1.3, 0.7, near) * min(river, valley) ** 6


def shares(p):
    river, _ = wall(RIVER, p.x, p.z, 3.0)
    valley, _ = wall(VALLEY, p.x, p.z, 41.0)
    return river, valley


def colour(p, n, kind):
    """Rock is coloured by the shader: red = shade, green = how much it is plateau, blue = how much it is canyon floor."""
    share = min(shares(p))
    floor = smoothstep(0.30, 0.10, share) * smoothstep(0.45, 0.8, n.y)
    return (1.0, smoothstep(0.90, 0.985, share) * smoothstep(0.3, 0.7, n.y), floor)


def freedom(p):
    r = math.hypot(p.x, p.z) / R
    share = min(wall(RIVER, p.x, p.z, 3.0)[0], wall(VALLEY, p.x, p.z, 41.0)[0])
    near = min(nearest(RIVER, p.x, p.z)[0] / 0.8, nearest(VALLEY, p.x, p.z)[0] / 0.6)
    inside = (0.5 if near < 1.0 else 1.0) if share > 0.99 else 0.8 if share < 0.02 else 0.42
    return inside * (1 - 0.5 * smoothstep(0.66, 0.76, r))


field = heightfield(R, 92, 208, height, colour, "strata", smooth=40)
# The outer rings lie on the terrain and need no more detail than the terrain has.
field = decimate(field, 4100, freedom)
print('MODEL rim verts', sum(1 for v in field.verts if math.hypot(v.x, v.z) > R * 0.76), 'of', len(field.verts))
field.kind, field.colour, field.smooth, field.shade_only = "strata", colour, 46, True
model.add(field)
model.add(skirt(R * 0.999, 80, 0.06, "#808080", height, "terrain"))


# ---- Castles: groups of pinnacles in front of the walls ----
def pinnacle(x, z, base, top, radius, direction, stretch, seed):
    """Layered rock worn into a tooth: flutes down the sides, hard layers that stick out, a broken crown."""
    sides = 7
    t_noise = Noise(seed)
    local = random.Random(seed)
    levels = [-0.34, -0.02, 0.10, 0.31, 0.355, 0.50, 0.62, 0.67, 0.84, 1.0]
    flute = [0.80 + 0.36 * local.random() for _ in range(sides)]
    lean = (local.random() - 0.5) * 0.16, (local.random() - 0.5) * 0.16
    crown = [0.90 + 0.12 * local.random() for _ in range(sides)]
    verts, faces = [], []
    c, s = math.cos(direction), math.sin(direction)
    tall = top - base
    for level, t in enumerate(levels):
        taper = 1.45 - 0.98 * max(0.0, t) ** 0.72
        # A fan of rubble around the foot.
        if level == 0:
            taper = 2.0
        elif level == 1:
            taper = 1.62
        ledge = 1.0 + (0.11 if level in (4, 7) else -0.07 if level in (3, 6) else 0.0)
        for i in range(sides):
            a = 2 * math.pi * (i + 0.28 * (local.random() - 0.5 if level == 0 else 0)) / sides
            r = radius * taper * ledge * (flute[i] * (0.86 + 0.28 * t_noise(i * 1.7, t * 4.3)))
            u, v = math.cos(a) * r * stretch, math.sin(a) * r
            y = base + tall * (t if t < 0.95 else crown[i])
            verts.append((x + c * u - s * v + lean[0] * radius * t * 2, y, z + s * u + c * v + lean[1] * radius * t * 2))
    for level in range(len(levels) - 1):
        for i in range(sides):
            a, b = level * sides + i, level * sides + (i + 1) % sides
            faces.append((a, a + sides, b + sides, b))
    last = (len(levels) - 1) * sides
    middle = len(verts)
    verts.append((x + lean[0] * radius * 2, base + tall * 0.985, z + lean[1] * radius * 2))
    for i in range(sides):
        faces.append((last + i, middle, last + (i + 1) % sides))

    part = Part(verts, faces, lambda p, n, k: (1.0, 0.0, smoothstep(0.10, -0.06, (p.y - base) / tall)), "strata", smooth=58)
    part.shade_only = True
    part.anchors = [Vector((x, base, z))] * len(part.verts)
    return outward(part)


placed = []
pinnacles = 0


def castle(line, i, side, t_target, size, count, seed):
    global pinnacles
    a, b = line[i], line[i + 1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz)
    nx, nz = -dz / length * side, dx / length * side
    x, z = a[0] + nx * a[2] * t_target, a[1] + nz * a[2] * t_target
    if math.hypot(x, z) > R * 0.70:
        return
    if any(math.hypot(x - px, z - pz) < (size * 1.2 + pr) for px, pz, pr in placed):
        return
    top_here = ground.plateau(x, z)
    if height(x, z) > top_here - 0.10:
        return
    placed.append((x, z, size * 1.2))
    direction = math.atan2(nz, nx)
    for k in range(count):
        along = (k - (count - 1) / 2) * size * 1.25
        px = x - nz * along + nx * (rng.random() - 0.5) * size * 0.9
        pz = z + nx * along + nz * (rng.random() - 0.5) * size * 0.9
        base = height(px, pz)
        crest = top_here - 0.012 - rng.random() * 0.06
        tall = (crest - base) * (1.0 if k == count // 2 else 0.62 + 0.30 * rng.random())
        if tall < 0.08:
            continue
        r = size * (0.78 + 0.34 * rng.random()) * (1.0 if k == count // 2 else 0.84)
        model.add(pinnacle(px, pz, base, base + tall, r, direction + (rng.random() - 0.5) * 0.7, 1.15 + 0.45 * rng.random(), seed + k))
        pinnacles += 1


seed = 100
for line, first, step, limit in ((RIVER, 20, 5, 30), (VALLEY, 14, 3, 43)):
    order = list(range(first, len(line) - 3, step))
    rng.shuffle(order)
    for i in order:
        for side in (-1, 1):
            if pinnacles >= limit:
                continue
            castle(line, i, side, (0.32 if line is RIVER else 0.40) + rng.random() * 0.22, 0.036 + rng.random() * 0.018, rng.choice((1, 2, 3, 3)), seed)
            seed += 11

# ---- The river and the ash grove on its bank ----
verts, faces = [], []
shown = [p for p in RIVER if math.hypot(p[0], p[1]) < R * 0.80]
for i, p in enumerate(shown):
    a, b = shown[max(0, i - 1)], shown[min(len(shown) - 1, i + 1)]
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz)
    w = 0.011 + 0.0035 * math.sin(i * 0.61) + 0.003 * math.sin(i * 0.23 + 1.0)
    wander = 0.020 * math.sin(i * 0.36) + 0.006 * math.sin(i * 0.9)
    for s in (-1, 1):
        x, z = p[0] - dz / length * (w * s + wander), p[1] + dx / length * (w * s + wander)
        verts.append((x, FLOOR + 0.008, z))
for i in range(len(shown) - 1):
    faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
river = Part(verts, faces, lambda p, n, k: mix(srgb("#2f3d36"), srgb("#5a6352"), noise.fbm(p.x * 7, p.z * 7, 2) ** 1.5), "water", smooth=80, ao=0.5)
if face_normal(river, river.faces[0]).y < 0:
    river.faces = [tuple(reversed(f)) for f in river.faces]
model.add(river)


def bush(x, z, size):
    y = height(x, z)
    tone = mix(srgb("#434f33"), srgb("#6b6c3f"), rng.random())
    part = lathe([(0.55, 0.0), (0.98, 0.38), (0.72, 0.85), (0.0, 1.15)], 5, "#556b3c", "foliage", lambda a, yy, r: r * (0.86 + 0.28 * rng.random()), (0, 0, 0), rng.random() * 6, close_top=False, smooth=70)
    part.verts = [Vector((v.x * size + x, v.y * size * 1.2 + y - 0.003, v.z * size + z)) for v in part.verts]
    part.anchors = [Vector((x, y, z))] * len(part.verts)
    part.colour = lambda p, n, k, tone=tone: tone
    return outward(part)


bushes = 0
for i in range(4, len(shown) - 3):
    for _ in range(2):
        p = shown[i]
        a = rng.random() * 6.28
        d = 0.030 + rng.random() * 0.030
        x, z = p[0] + math.cos(a) * d, p[1] + math.sin(a) * d
        if rng.random() < 0.5 and bushes < 46:
            model.add(bush(x, z, 0.010 + rng.random() * 0.009))
            bushes += 1

print("MODEL pinnacles", pinnacles, "bushes", bushes)
model.save(samples=80)
