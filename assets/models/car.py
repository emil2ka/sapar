"""The traveller's car: a plain boxy off-roader of no particular make. Metres, nose towards -z."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Model, Part, box, lathe, outward, smoothstep
from mathutils import Vector

PAINT = "#e2ddd0"
PAINT_LOW = "#d6d0c1"
TRIM = "#23282a"
GLASS = "#12191d"
TYRE = "#181a1b"
RIM = "#9aa19f"
CHROME = "#aeb3b1"

model = Model("car", radius=2.4, ao_reach=0.9, ao_strength=0.8, flat_ground=0.0, rigid=True)


def loft(sections, colour, kind, smooth=34):
    """Closed rings of the same length → a body with caps."""
    n = len(sections[0])
    verts = [p for ring in sections for p in ring]
    faces = []
    for s in range(len(sections) - 1):
        for i in range(n):
            a, b = s * n + i, s * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.append(tuple(range(n))[::-1])
    faces.append(tuple((len(sections) - 1) * n + i for i in range(n)))
    return outward(Part(verts, faces, colour, kind, smooth=smooth))


# ---- Lower body ----
# z, half width, bottom, waist, deck height, deck half width
STATIONS = [
    (-2.29, 0.70, 0.52, 0.74, 0.90, 0.62),
    (-2.24, 0.83, 0.44, 0.76, 0.985, 0.72),
    (-2.10, 0.895, 0.40, 0.78, 1.035, 0.79),
    (-1.70, 0.925, 0.39, 0.80, 1.075, 0.825),
    (-1.05, 0.935, 0.38, 0.81, 1.105, 0.845),
    (-0.60, 0.94, 0.38, 0.81, 1.115, 0.86),
    (0.60, 0.94, 0.38, 0.81, 1.115, 0.86),
    (1.60, 0.935, 0.39, 0.81, 1.115, 0.855),
    (2.06, 0.915, 0.41, 0.80, 1.11, 0.84),
    (2.19, 0.86, 0.45, 0.79, 1.10, 0.80),
    (2.235, 0.76, 0.54, 0.78, 1.06, 0.72),
]
rings = []
for z, w, yb, yw, yd, wd in STATIONS:
    half = [(w * 0.86, yb), (w * 0.985, yb + 0.07), (w, yw), (w * 0.985, yd - 0.10), (wd + 0.02, yd - 0.018), (wd * 0.82, yd + 0.012), (0.0, yd + 0.028)]
    ring = [(x, y, z) for x, y in half] + [(-x, y, z) for x, y in reversed(half[:-1])]
    rings.append(ring)
model.add(loft(rings, lambda p, n, k: (0.885, 0.867, 0.816) if p.y > 0.5 else (0.80, 0.78, 0.72), "gloss"))

# Plastic along the bottom: sills, bumpers, plates.
model.add(box((1.90, 0.17, 2.30), (0, 0.40, -0.02), bevel=0.04, colour=TRIM))
model.add(box((1.66, 0.22, 0.30), (0, 0.50, -2.20), bevel=0.07, segments=2, colour=TRIM))
model.add(box((1.66, 0.22, 0.26), (0, 0.52, 2.14), bevel=0.07, segments=2, colour=TRIM))
model.add(box((0.92, 0.10, 0.10), (0, 0.405, -2.31), bevel=0.03, colour=CHROME))

# ---- Glass house ----
Y0, Y1 = 1.10, 1.70
BOTTOM = {"front": -0.98, "rear": 2.10, "half": 0.835}
TOP = {"front": -0.28, "rear": 1.90, "half": 0.685}


def outline(t, inset=0.0):
    front = BOTTOM["front"] + (TOP["front"] - BOTTOM["front"]) * t + inset
    rear = BOTTOM["rear"] + (TOP["rear"] - BOTTOM["rear"]) * t - inset
    half = BOTTOM["half"] + (TOP["half"] - BOTTOM["half"]) * t - inset
    return front, rear, half


def house_ring(t, inset, y, corner=0.10):
    front, rear, half = outline(t, inset)
    ring = []
    for cx, cz, start in ((half - corner, rear - corner, 0), (-(half - corner), rear - corner, 90), (-(half - corner), front + corner, 180), (half - corner, front + corner, 270)):
        for k in range(3):
            a = math.radians(start + 45 * k)
            ring.append((cx + math.cos(a) * corner, y, cz + math.sin(a) * corner))
    return ring


glass = [house_ring(t, 0.022, Y0 - 0.03 + (Y1 - Y0 + 0.03) * t) for t in (0.0, 0.5, 1.0)]
model.add(loft(glass, GLASS, "gloss", smooth=50))

roof = [
    house_ring(0.955, -0.010, Y1 - 0.055),
    house_ring(0.985, -0.004, Y1 - 0.005),
    house_ring(1.0, 0.035, Y1 + 0.035),
    house_ring(1.0, 0.14, Y1 + 0.060, corner=0.07),
]
model.add(loft(roof, PAINT, "gloss", smooth=48))


def pillar(bottom, top, width, depth=0.05, colour=PAINT):
    """Bar from a point on the belt to a point on the roof, wide along z or x."""
    b, t = Vector(bottom), Vector(top)
    out = Vector((b.x, 0, 0)).normalized() if abs(b.x) > 0.5 else Vector((0, 0, math.copysign(1, b.z)))
    along = Vector((0, 0, 1)) if abs(out.x) > 0.5 else Vector((1, 0, 0))
    verts = []
    for p, w in ((b, width), (t, width * 0.8)):
        for da, do in ((-0.5, 0.0), (0.5, 0.0), (0.5, 1.0), (-0.5, 1.0)):
            verts.append(p + along * (da * w) + out * (do * depth - depth * 0.62))
    faces = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    part = Part(verts, faces, colour, "gloss", smooth=20)
    # Consistent outside.
    centre = sum(part.verts, Vector()) / 8
    from lib import face_normal

    part.faces = [f if face_normal(part, f).dot(sum((part.verts[i] for i in f), Vector()) / 4 - centre) > 0 else tuple(reversed(f)) for f in part.faces]
    return part


def on_side(z_bottom, z_top, side):
    return (side * BOTTOM["half"], Y0 - 0.02, z_bottom), (side * TOP["half"], Y1 - 0.03, z_top)


for side in (-1, 1):
    model.add(pillar(*on_side(BOTTOM["front"] + 0.10, TOP["front"] + 0.07, side), 0.13))
    model.add(pillar(*on_side(0.30, 0.36, side), 0.10, colour=TRIM))
    model.add(pillar(*on_side(1.22, 1.20, side), 0.11))
    model.add(pillar(*on_side(BOTTOM["rear"] - 0.14, TOP["rear"] - 0.12, side), 0.24))
    # Belt line, mirrors, door seams and handles.
    model.add(box((0.03, 0.035, 2.60), (side * 0.853, 1.118, 0.60), colour=TRIM))
    model.add(box((0.20, 0.15, 0.10), (side * 0.99, 1.17, -0.70), bevel=0.035, segments=2, colour=PAINT, kind="gloss"))
    for z in (-0.72, 0.33, 1.28):
        model.add(box((0.012, 0.56, 0.014), (side * 0.937, 0.80, z), colour="#55554f"))
    for z in (0.16, 1.10):
        model.add(box((0.03, 0.035, 0.17), (side * 0.945, 0.98, z), bevel=0.01, colour=TRIM))

# ---- Face and tail ----
model.add(box((1.02, 0.17, 0.06), (0, 0.80, -2.285), bevel=0.02, colour="#1b2022"))
for k in range(5):
    model.add(box((0.05, 0.15, 0.03), (-0.40 + 0.20 * k, 0.80, -2.318), colour=CHROME))
for side in (-1, 1):
    # A dark housing, a chrome ring and a lens set back into it.
    model.add(box((0.31, 0.25, 0.10), (side * 0.635, 0.815, -2.235), bevel=0.05, segments=2, colour="#171b1d"))
    for profile, tint, kind in (
        ([(0.083, 0.0), (0.105, 0.0), (0.105, 0.022), (0.083, 0.022)], CHROME, "gloss"),
        ([(0.0, 0.0), (0.083, 0.0), (0.075, 0.012), (0.0, 0.020)], "#d9d4c4", "light"),
    ):
        head = lathe(profile, 14, tint, kind, close_top=False)
        # The lathe stands on y; turned to look ahead.
        head.verts = [Vector((v.x + side * 0.635, v.z + 0.815, -v.y - 2.282)) for v in head.verts]
        model.add(outward(head))
    model.add(box((0.11, 0.34, 0.05), (side * 0.77, 0.90, 2.215), bevel=0.025, colour="#a3261d", kind="light"))
    model.add(box((0.20, 0.07, 0.04), (side * 0.62, 0.50, -2.36), bevel=0.02, colour="#e8c792", kind="light"))
model.add(box((0.52, 0.13, 0.02), (0, 0.56, 2.28), colour="#d9d9d2"))


# ---- Wheels ----
def wheel(x, z, scale=1.0):
    side = math.copysign(1, x)
    tyre = [(0.20, -0.13), (0.30, -0.135), (0.355, -0.115), (0.372, -0.06), (0.372, 0.06), (0.355, 0.115), (0.30, 0.135), (0.225, 0.125), (0.21, 0.075)]
    part = lathe(tyre, 22, TYRE, close_top=False, smooth=38)
    rim = lathe([(0.212, 0.085), (0.205, 0.07), (0.11, 0.055), (0.075, 0.085), (0.0, 0.09)], 22, RIM, "gloss", close_top=False, smooth=30)
    spokes = []
    for k in range(6):
        a = 2 * math.pi * k / 6
        spoke = box((0.052, 0.028, 0.15), (0, 0.092, 0.135), bevel=0.008, colour=CHROME, kind="gloss")
        spoke.verts = [Vector((v.x * math.cos(a) + v.z * math.sin(a), v.y, -v.x * math.sin(a) + v.z * math.cos(a))) for v in spoke.verts]
        spokes.append(spoke)
    result = []
    for p in [outward(part), rim] + spokes:
        # Axle along x, outer face away from the car.
        p.verts = [Vector((side * v.y + x, v.z * scale + 0.372, v.x * scale * -side + z)) for v in p.verts]
        result.append(p)
    return result


ARCH = 0.455
for x, z in ((-0.84, -1.42), (0.84, -1.42), (-0.84, 1.34), (0.84, 1.34)):
    model.add(wheel(x, z))
    side = math.copysign(1, x)
    # Dark well behind the wheel and the flare around it.
    well = lathe([(0.0, 0.0), (ARCH, 0.0), (ARCH, 0.012), (0.0, 0.012)], 24, "#0d0f10", close_top=False)
    well.verts = [Vector((side * (0.925 + v.y), max(v.z + 0.40, 0.30), v.x * -side + z)) for v in well.verts]
    model.add(outward(well))
    verts, faces = [], []
    steps = 12
    for k in range(steps + 1):
        a = math.pi * k / steps
        for r, o in ((ARCH - 0.005, 0.0), (ARCH - 0.005, 0.065), (ARCH + 0.035, 0.062), (ARCH + 0.075, 0.030), (ARCH + 0.078, 0.0)):
            verts.append((side * (0.915 + o), 0.40 + math.sin(a) * r * 0.985 - (0.02 if k in (0, steps) else 0), z + math.cos(a) * r))
    for k in range(steps):
        for i in range(4):
            a, b = k * 5 + i, (k + 1) * 5 + i
            faces.append((a, a + 1, b + 1, b))
    flare = Part(verts, faces, TRIM, "matte", smooth=50)
    middle = flare.faces[len(flare.faces) // 2 + 1]
    from lib import face_normal

    if face_normal(flare, middle).x * side < 0:
        flare.faces = [tuple(reversed(f)) for f in flare.faces]
    model.add(flare)

# ---- Roof rack with the luggage of a three-day trip ----
RY = Y1 + 0.135
for side in (-1, 1):
    model.add(box((0.035, 0.035, 1.80), (side * 0.60, RY, 0.82), bevel=0.012, colour=TRIM))
    for z in (0.06, 0.82, 1.58):
        model.add(box((0.04, 0.12, 0.05), (side * 0.60, RY - 0.055, z), colour=TRIM))
for k in range(6):
    model.add(box((1.20, 0.025, 0.05), (0, RY - 0.004, 0.06 + 0.304 * k), colour=TRIM))
model.add(box((0.86, 0.25, 0.62), (-0.06, RY + 0.135, 0.42), bevel=0.085, segments=3, colour="#1f5c46", taper=(0.95, 0.93)))
model.add(box((0.90, 0.03, 0.06), (-0.06, RY + 0.25, 0.28), colour="#153d30"))
model.add(box((0.90, 0.03, 0.06), (-0.06, RY + 0.25, 0.58), colour="#153d30"))
mat = lathe([(0.0, -0.46), (0.105, -0.46), (0.115, -0.44), (0.115, 0.44), (0.105, 0.46), (0.0, 0.46)], 14, "#a8845a", close_top=False, smooth=45)
mat.verts = [Vector((v.y - 0.04, v.x + RY + 0.12, v.z + 0.95)) for v in mat.verts]
model.add(outward(mat))
model.add(box((0.64, 0.30, 0.40), (0.0, RY + 0.16, 1.36), bevel=0.03, segments=2, colour="#4b5150"))
model.add(box((0.66, 0.035, 0.42), (0.0, RY + 0.30, 1.36), bevel=0.012, colour="#3a403f"))

# Spare wheel.
spare = wheel(0.84, 0.0, scale=0.92)
for p in spare:
    p.verts = [Vector((v.z, v.y + 0.46, (v.x - 0.84) + 2.31)) for v in p.verts]
    model.add(outward(p) if p.kind == "matte" else p)

model.save(samples=96)
