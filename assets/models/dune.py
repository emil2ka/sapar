"""The Singing Dune: one long sharp crest between the two Kalkan hills, gentle to the wind and steep behind it."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from canyon import curve, nearest
from lib import Elevation, Model, Noise, decimate, heightfield, skirt, smoothstep

R = 1.95
OFFSET = (0.25, -0.05)
noise = Noise(88)
ground = Elevation("singing-dune", OFFSET)
model = Model("singing-dune", radius=R, ao_reach=0.22, ao_strength=0.5)
model.extras = {"offset": OFFSET, "ground": True, "height": 0.36}

# x, z, height of the crest above the plain. The line follows the dune in the elevation data.
CREST = curve([(-0.95, -1.30, 0.02), (-0.55, -1.02, 0.14), (-0.18, -0.66, 0.27), (0.08, -0.22, 0.345), (0.26, 0.18, 0.31), (0.52, 0.52, 0.34), (0.74, 0.88, 0.21), (0.92, 1.28, 0.02)], 16)


def dune(x, z):
    d, along, side, crest = nearest(CREST, x, z)
    # side > 0 is the lee: sand slides down at its steepest; the windward side is long and soft.
    reach = crest * (1.75 if side > 0 else 4.1)
    if reach < 0.02 or d > reach:
        return 0.0
    t = 1 - max(0.0, d) / reach
    return crest * (t if side > 0 else t ** 1.45)


def small(x, z):
    """Low dunes on the plain around."""
    v = noise.ridged(x * 2.2 + z * 0.8, z * 1.1 + 5, 2)
    return 0.016 * v * smoothstep(0.96, 0.62, math.hypot(x, z) / R)


def height(x, z):
    real = ground.real(x, z)
    r = math.hypot(x, z) / R
    own = dune(x, z) * smoothstep(0.95, 0.78, r)
    plain = min(real, ground.real(0, 0) + 0.05) if own > 0 else real
    base = real + (plain - real) * smoothstep(0.0, 0.06, own) * 0.85
    return base + max(own, small(x, z) * smoothstep(0.10, 0.0, own))


def colour(p, n, k):
    d, _, _, crest = nearest(CREST, p.x, p.z)
    r = math.hypot(p.x, p.z) / R
    near = smoothstep(1.35, 0.75, d / max(0.25, crest * 4.1))
    return (1.0, near * smoothstep(0.96, 0.80, r), 0.5)


def freedom(p):
    d = nearest(CREST, p.x, p.z)[0]
    return 0.02 if d < 0.012 else 0.3 if d < 0.08 else 0.45 if d < 0.5 else 1.0


def on_crest(x, z):
    """Nearest point of the crest line."""
    best = None
    for i in range(len(CREST) - 1):
        a, b = CREST[i], CREST[i + 1]
        dx, dz = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
        px, pz = a[0] + dx * t, a[1] + dz * t
        d = math.hypot(x - px, z - pz)
        if best is None or d < best[0]:
            best = (d, px, pz)
    return best


field = heightfield(R, 84, 200, height, colour, "sand", smooth=24)
# Points next to the crest go onto it, so that the edge is a line and not a row of teeth.
for v in field.verts:
    d, px, pz = on_crest(v.x, v.z)
    if d < 0.0165 and math.hypot(px, pz) < R * 0.8:
        v.x, v.z = px, pz
        v.y = height(px, pz)
field = decimate(field, 4800, freedom)
field.kind, field.colour, field.smooth, field.shade_only = "sand", colour, 28, True
model.add(field, skirt(R * 0.999, 72, 0.05, "#808080", height, "terrain"))
model.save(samples=64)
