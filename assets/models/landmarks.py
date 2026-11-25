"""Places with one thing everybody knows: the Medeu rink, the tower on Kok-Tobe, the Shymbulak gondola.

    Blender -b -P assets/models/landmarks.py
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, Noise, Part, box, decimate, heightfield, lathe, mix, outward, skirt, smoothstep, srgb
from mathutils import Vector
from nature import forest, slope
from settlements import WINDOW, gable, pane, put


def medeu():
    """The rink in its gorge, with the stands around it."""
    r, level = 1.15, 0.006
    rng = random.Random(41)
    ground = Elevation("medeu")
    model = Model("medeu", radius=r, ao_reach=0.10, ao_strength=0.8)
    model.extras = {"ground": True, "height": 0.08, "level": level - 0.5}
    # Half axes of the ice and of the levelled yard around it.
    ax, az, yard = 0.205, 0.125, 1.75

    def oval(x, z):
        return math.hypot(x / ax, z / az)

    def height(x, z):
        real = ground.real(x, z)
        t = smoothstep(yard * 1.02, yard * 2.5, oval(x, z))
        return level + (real - level) * t

    def colour(p, n, k):
        return (1.0, smoothstep(yard * 1.12, yard * 0.9, oval(p.x, p.z)), 0.5)

    def freedom(p):
        o = oval(p.x, p.z)
        return (0.35 if o < yard * 1.5 else 1.0) * (1 - 0.45 * smoothstep(0.66, 0.78, math.hypot(p.x, p.z) / r))

    field = decimate(heightfield(r, 44, 104, height, colour, "shore", smooth=60), 2600, freedom)
    field.kind, field.colour, field.smooth, field.shade_only = "terrain", lambda p, n, k: (0.5, 0.5, 0.5), 60, False
    model.add(field, skirt(r * 0.999, 64, 0.05, "#808080", height, "terrain"))

    def ring(inner, outer, y0, y1, colour, kind="matte", n=44, start=0.0, end=2 * math.pi, smooth=20):
        """Band between two ovals; `inner` and `outer` are shares of the ice oval."""
        verts, faces = [], []
        closed = end - start > 6.28
        for i in range(n + (0 if closed else 1)):
            a = start + (end - start) * i / n
            verts.append((math.cos(a) * ax * inner, y0, math.sin(a) * az * inner))
            verts.append((math.cos(a) * ax * outer, y1, math.sin(a) * az * outer))
        count = len(verts) // 2
        for i in range(n):
            a, b = 2 * i, 2 * ((i + 1) % count)
            faces.append((a, b, b + 1, a + 1))
        part = Part(verts, faces, colour, kind, smooth=smooth)
        from lib import face_normal

        if face_normal(part, part.faces[0]).y < 0:
            part.faces = [tuple(reversed(f)) for f in part.faces]
        part.anchor = Vector((0, level, 0))
        return part

    # Ice with the lighter speed-skating lane, the kerb, the paved yard.
    ice = [(0.0, 0.0)]
    verts = [(0.0, level + 0.004, 0.0)] + [(math.cos(2 * math.pi * i / 44) * ax, level + 0.004, math.sin(2 * math.pi * i / 44) * az) for i in range(44)]
    disc = Part(verts, [(0, 1 + (i + 1) % 44, 1 + i) for i in range(44)], "#c8d6da", "gloss", smooth=60, ao=0.2)
    disc.anchor = Vector((0, level, 0))
    model.add(disc)
    model.add(ring(0.80, 0.815, level + 0.0046, level + 0.0046, "#7d97a3"))
    model.add(ring(1.0, 1.03, level + 0.004, level + 0.008, "#8f938f"))
    model.add(ring(1.03, yard * 0.985, level + 0.0032, level + 0.0032, "#5d5f5c", n=52))
    # The terrace the rink stands on: where the gorge falls away, its wall shows.
    wall = ring(yard * 0.985, yard * 1.02, level + 0.0032, level - 0.085, "#6b675f", n=52)
    model.add(wall)
    # Stands: five steps along the long sides and around the western end.
    for step in range(5):
        a, b = 1.14 + step * 0.075, 1.14 + (step + 1) * 0.075
        y = level + 0.008 + step * 0.008
        tone = "#8d8a82" if step % 2 else "#a19d93"
        model.add(ring(a, a, y - 0.008, y, "#6f6d67", n=40, start=math.radians(-20), end=math.radians(200)))
        model.add(ring(a, b, y, y, tone, n=40, start=math.radians(-20), end=math.radians(200)))
    back = ring(1.515, 1.515, level + 0.048, level - 0.02, "#7a776f", n=40, start=math.radians(-20), end=math.radians(200))
    back.faces = [tuple(reversed(f)) for f in back.faces]
    model.add(back, ring(1.515, 1.515, level + 0.048, level - 0.02, "#7a776f", n=40, start=math.radians(-20), end=math.radians(200)))
    # The long building on the north side with its row of arches.
    for k in range(9):
        a = math.radians(-160 + k * 17.5)
        x, z = math.cos(a) * ax * 1.42, math.sin(a) * az * 1.42
        yaw = math.atan2(math.cos(a) / ax, math.sin(a) / az)
        tall = 0.034 if 2 <= k <= 6 else 0.024
        for part in (box((0.052, tall + 0.03, 0.026), (0, (tall - 0.03) / 2, 0), colour="#b7b0a1"), box((0.056, 0.0035, 0.030), (0, tall + 0.001, 0), colour="#6b4b3a"), pane(0.044, tall * 0.5, (0, tall * 0.5, 0.0136), "+z", WINDOW)):
            put(part, (x, z), yaw)
            part.verts = [v + Vector((0, level, 0)) for v in part.verts]
            part.anchor = Vector((0, level, 0))
            model.add(part)
    # Light masts.
    for a in (38, 142, 218, 322):
        x, z = math.cos(math.radians(a)) * ax * 1.60, math.sin(math.radians(a)) * az * 1.72
        mast = lathe([(0.0030, -0.02), (0.0018, 0.105)], 6, "#8c9092", close_top=True)
        lamps = box((0.020, 0.010, 0.004), (0, 0.108, 0), colour="#ffe9c4", kind="light")
        for part in (outward(mast), lamps):
            put(part, (x, z), math.atan2(-x, -z))
            part.verts = [v + Vector((0, level, 0)) for v in part.verts]
            part.anchor = Vector((0, level, 0))
            model.add(part)

    def trees(x, z):
        if oval(x, z) < yard * 1.15:
            return 0.0
        steep, fx, fz = slope(height, x, z)
        north = -fz / (steep + 1e-6)
        return (0.25 + 0.75 * smoothstep(-0.5, 0.5, north)) * smoothstep(1.7, 1.0, steep) * smoothstep(0.97, 0.86, math.hypot(x, z) / r)

    model.trees = forest(rng, height, trees, 490, r * 0.96, 0.062, spacing=0.024)
    model.save(samples=72)


def kok_tobe():
    """The television tower on the hill over the city, the wheel and the houses at its foot."""
    rng = random.Random(6)
    model = Model("kok-tobe", radius=0.85, ao_reach=0.09, ao_strength=0.7, flat_ground=0.0)
    model.extras = {"height": 0.60}
    at = (0.0, 0.0)
    # 372 m, heights stretched like the terrain. Two pods and a red and white mast.
    body = lathe([(0.027, -0.06), (0.024, 0.0), (0.0165, 0.10), (0.0125, 0.215), (0.0105, 0.29), (0.0090, 0.375), (0.0072, 0.40)], 10, "#aeb3b4", smooth=40, close_top=True)
    pods = []
    for y, r, h in ((0.205, 0.026, 0.026), (0.350, 0.020, 0.020)):
        pods.append(lathe([(0.010, y - h * 0.5), (r, y - h * 0.15), (r * 1.04, y + h * 0.30), (r * 0.8, y + h * 0.5), (0.008, y + h * 0.62)], 14, "#8b9294", smooth=35))
        pods.append(lathe([(r * 1.05, y - h * 0.02), (r * 1.06, y + h * 0.20)], 14, WINDOW, "window", smooth=60, close_top=False))
    mast = []
    levels = [0.40, 0.43, 0.46, 0.49, 0.52, 0.56]
    for k in range(5):
        r0, r1 = 0.0048 - k * 0.0008, 0.0046 - (k + 1) * 0.0008
        mast.append(lathe([(r0, levels[k]), (max(r1, 0.0007), levels[k + 1])], 6, "#9c3a30" if k % 2 == 0 else "#d4d2cb", smooth=40))
    beacon = lathe([(0.0, 0.558), (0.0032, 0.561), (0.0, 0.565)], 6, "#e0452f", "light", smooth=60, close_top=False)
    # Four legs that run into the shaft.
    legs = []
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        verts = []
        for y, r, w in ((-0.06, 0.056, 0.0075), (0.090, 0.015, 0.0045)):
            for da, dr in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                verts.append((math.cos(a) * (r + dr * w * 0.5) - math.sin(a) * da * w, y, math.sin(a) * (r + dr * w * 0.5) + math.cos(a) * da * w))
        legs.append(outward(Part(verts, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], "#9aa0a1", "matte", smooth=20)))
    for part in [outward(body)] + [outward(p) for p in pods] + [outward(m) for m in mast] + [outward(beacon)] + legs:
        model.add(put(part, at, 0.0))

    # The wheel.
    wheel_at = (-0.15, 0.10)
    hub = 0.046
    rim, parts = 0.038, []
    n = 20
    verts, faces = [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        for r, z in ((rim, -0.003), (rim, 0.003), (rim - 0.003, 0.003), (rim - 0.003, -0.003)):
            verts.append((math.cos(a) * r, hub + math.sin(a) * r, z))
    for i in range(n):
        for k in range(4):
            a, b = i * 4 + k, i * 4 + (k + 1) % 4
            c, d = ((i + 1) % n) * 4 + k, ((i + 1) % n) * 4 + (k + 1) % 4
            faces.append((a, b, d, c))
    parts.append(Part(verts, faces, "#c9c5ba", "matte", smooth=40))
    for i in range(10):
        a = 2 * math.pi * i / 10
        spoke = box((rim * 0.96, 0.0009, 0.0012), (rim * 0.48, 0, 0), colour="#a5a39b")
        spoke.verts = [Vector((v.x * math.cos(a) - v.y * math.sin(a), hub + v.x * math.sin(a) + v.y * math.cos(a), v.z)) for v in spoke.verts]
        parts.append(spoke)
        parts.append(box((0.005, 0.006, 0.006), (math.cos(a) * rim, hub + math.sin(a) * rim - 0.004, 0), bevel=0.001, colour=rng.choice(("#a3452f", "#c39a3f", "#3f6d78"))))
    for s in (-1, 1):
        for lx in (-0.022, 0.022):
            leg = box((0.0022, hub * 1.12, 0.0022), (0, 0, 0), colour="#8b8a84")
            tilt = math.atan2(-lx, hub)
            leg.verts = [Vector((v.x * math.cos(tilt) - v.y * math.sin(tilt) + lx / 2, v.x * math.sin(tilt) + v.y * math.cos(tilt) + hub / 2, v.z + s * 0.008)) for v in leg.verts]
            parts.append(leg)
    for part in parts:
        model.add(put(part, wheel_at, 0.5))
    for k, (x, z, yaw, w) in enumerate(((0.12, 0.10, 0.3, 0.050), (0.16, -0.04, 1.2, 0.040), (-0.05, 0.17, -0.2, 0.060), (-0.16, -0.08, 0.9, 0.044))):
        wall = 0.014
        for part in (box((w, wall + 0.04, w * 0.5), (0, (wall - 0.04) / 2, 0), colour="#b3a992"), gable(w, w * 0.5, wall, 0.012, 0.003, "#4d5a5c"), pane(w * 0.7, 0.006, (0, wall * 0.6, w * 0.25 + 0.0005), "+z", WINDOW)):
            model.add(put(part, (x, z), yaw))

    def leafy(x, z):
        d = math.hypot(x, z)
        if d < 0.09 or math.hypot(x - wheel_at[0], z - wheel_at[1]) < 0.07 or any(math.hypot(x - hx, z - hz) < 0.05 for hx, hz in ((0.12, 0.10), (0.16, -0.04), (-0.05, 0.17), (-0.16, -0.08))):
            return 0.0
        return 0.8 * smoothstep(0.85, 0.5, d)

    model.trees = forest(rng, lambda x, z: 0.0, leafy, 150, 0.78, 0.044, spacing=0.030)
    model.save(samples=72)


def shymbulak():
    """The gondola up the slope, the hotel at its foot."""
    rng = random.Random(12)
    model = Model("shymbulak", radius=0.95, ao_reach=0.07, ao_strength=0.7, flat_ground=0.0)
    model.extras = {"height": 0.10}
    # Pylons stand on the terrain; cables hang from one to the next, so each end follows its own pylon.
    line = [(-0.62 + 0.31 * k, 0.40 - 0.20 * k) for k in range(5)]
    tall = 0.090
    run = math.atan2(line[1][0] - line[0][0], line[1][1] - line[0][1])
    arms = []
    for at in line:
        post = lathe([(0.0062, -0.06), (0.0048, 0.0), (0.0032, tall)], 8, "#9aa1a3", smooth=40)
        arm = box((0.030, 0.0030, 0.0040), (0, tall, 0), colour="#7f8688")
        for part in (outward(post), arm):
            model.add(put(part, at, run))
    c, s = math.cos(run), math.sin(run)
    for side in (-1, 1):
        for k in range(len(line) - 1):
            verts, anchors = [], []
            a, b = line[k], line[k + 1]
            for t in (0.0, 0.5, 1.0):
                x, z = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
                ox, oz = c * 0.014 * side, -s * 0.014 * side
                sag = -0.010 if t == 0.5 else 0.0
                for d in (-0.0007, 0.0007):
                    verts.append((x + ox, tall + sag + d, z + oz))
                    anchors.append(Vector((x, 0, z)))
            rope = Part(verts, [(0, 2, 3, 1), (2, 4, 5, 3), (1, 3, 2, 0), (3, 5, 4, 2)], "#3a3d3e", "matte", smooth=20, anchors=anchors)
            model.add(rope)
            x, z = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            for shift in (-0.06, 0.07):
                px, pz = x + s * shift, z + c * shift
                cabin = box((0.011, 0.014, 0.011), (0, tall - 0.022, 0), bevel=0.003, segments=2, colour="#b9402f" if side > 0 else "#c9c4b8", kind="gloss")
                hook = box((0.0012, 0.016, 0.0012), (0, tall - 0.008, 0), colour="#555a5b")
                for part in (cabin, hook):
                    model.add(put(part, (px + c * 0.014 * side, pz - s * 0.014 * side), run))
    # Hotel and chalets.
    for x, z, yaw, w, wall in ((-0.50, 0.14, 0.5, 0.13, 0.042), (-0.36, 0.30, -0.3, 0.07, 0.026), (-0.70, 0.22, 1.0, 0.06, 0.024), (-0.46, 0.46, 0.2, 0.055, 0.022), (-0.26, 0.14, 0.8, 0.055, 0.022)):
        d = w * 0.48
        for part in (box((w, wall + 0.06, d), (0, (wall - 0.06) / 2, 0), colour="#8a7257"), gable(w, d, wall, d * 0.55, 0.004, "#3d4345"), pane(w * 0.8, wall * 0.22, (0, wall * 0.36, d / 2 + 0.0005), "+z", WINDOW), pane(w * 0.8, wall * 0.22, (0, wall * 0.74, d / 2 + 0.0005), "+z", WINDOW), pane(d * 0.7, wall * 0.22, (w / 2 + 0.0005, wall * 0.5, 0), "+x", WINDOW)):
            model.add(put(part, (x, z), yaw))
    houses = [(-0.50, 0.14), (-0.36, 0.30), (-0.70, 0.22), (-0.46, 0.46), (-0.26, 0.14)]

    def woods(x, z):
        d = min(abs((x + 0.62) * math.cos(run) - (z - 0.40) * math.sin(run)), 9)
        if d < 0.05 or any(math.hypot(x - hx, z - hz) < 0.09 for hx, hz in houses):
            return 0.0
        return 0.75 * smoothstep(0.95, 0.6, math.hypot(x, z)) * smoothstep(0.75, 0.2, x + 0.4)

    model.trees = forest(rng, lambda x, z: 0.0, woods, 190, 0.88, 0.060, spacing=0.032)
    model.save(samples=72)


medeu()
kok_tobe()
shymbulak()
