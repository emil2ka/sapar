"""The Singing Dune: one long sharp crest, gentle to the wind and steep behind it.

A strip along the crest, so that its edge is a line of the mesh. It lies on the terrain: the dune is added to the real ground.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from canyon import curve
from lib import Model, Noise, Part, face_normal, smoothstep
from mathutils import Vector

OFFSET = (0.25, -0.05)
noise = Noise(88)
model = Model("singing-dune", radius=1.95, ao_reach=0.25, ao_strength=0.45)
model.extras = {"offset": OFFSET, "height": 0.34}

# x, z, height of the crest over the ground; the line follows the dune in the elevation data.
CREST = curve([(-0.98, -1.34, 0.00), (-0.62, -1.10, 0.10), (-0.22, -0.70, 0.215), (0.02, -0.24, 0.265), (0.16, 0.16, 0.235), (0.44, 0.50, 0.26), (0.70, 0.86, 0.16), (0.96, 1.30, 0.00)], 11)
# Across: where the points are (share of the reach of that side) and how high. Denser at the crest and at the foot.
WIND = (1.0, 0.86, 0.70, 0.55, 0.41, 0.29, 0.18, 0.09, 0.03)
LEE = (0.03, 0.10, 0.22, 0.38, 0.56, 0.76, 1.0)

verts, faces = [], []
blend = []
columns = len(WIND) + 1 + len(LEE)
for i, p in enumerate(CREST):
    a, b = CREST[max(0, i - 1)], CREST[min(len(CREST) - 1, i + 1)]
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dz)
    nx, nz = -dz / length, dx / length
    t = i / (len(CREST) - 1)
    ends = smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.90, t)
    h = p[2] + 0.010 * math.sin(i * 0.55) * ends
    wind = (0.30 + h * 2.9) * (0.5 + 0.5 * ends)
    lee = (0.10 + h * 1.65) * (0.5 + 0.5 * ends)
    for share, side in [(s, -1) for s in WIND] + [(0.0, 0)] + [(s, 1) for s in LEE]:
        reach = wind if side < 0 else lee
        d = share * reach
        x, z = p[0] + nx * d * side, p[1] + nz * d * side
        k = 1 - share
        rise = h * (k ** 1.5 if side < 0 else k ** 0.96)
        # Low waves of sand on the windward side.
        if side < 0:
            rise += 0.012 * ends * noise.fbm(x * 4.2 + 3, z * 4.2, 2) * smoothstep(0.0, 0.25, share) * smoothstep(1.0, 0.7, share)
        verts.append(Vector((x, rise, z)))
        blend.append(smoothstep(1.0, 0.62 if side < 0 else 0.80, share) * ends)
for i in range(len(CREST) - 1):
    for k in range(columns - 1):
        a = i * columns + k
        faces.append((a, a + 1, a + 1 + columns, a + columns))
part = Part(verts, faces, "#808080", "sand", smooth=30)
if face_normal(part, part.faces[columns // 3]).y < 0:
    part.faces = [tuple(reversed(f)) for f in part.faces]
share_at = {tuple(round(c, 6) for c in v): b for v, b in zip(verts, blend)}
part.colour = lambda p, n, k: (1.0, share_at[tuple(round(c, 6) for c in p)], 0.5)
part.shade_only = True
model.add(part)
model.save(samples=64)
