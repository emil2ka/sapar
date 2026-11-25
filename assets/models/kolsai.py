"""Kolsai, the first lake: dark green water between spruce slopes, with the little landing stage on the north shore."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, box, smoothstep
from mathutils import Vector
from nature import Shore, forest, lake_ground, rock, slope, water_surface

R = 1.15
LEVEL = 0.004
rng = random.Random(21)
ground = Elevation("kolsai-1")
model = Model("kolsai", radius=R, ao_reach=0.16, ao_strength=0.8)
model.extras = {"ground": True, "height": 0.10, "level": LEVEL}

# Outline read off the flat part of the elevation data, east and south of the place.
shore = Shore([(0.02, -0.56), (0.12, -0.51), (0.18, -0.38), (0.17, -0.22), (0.21, -0.07), (0.17, 0.08), (0.10, 0.19), (0.06, 0.33), (-0.02, 0.46), (-0.10, 0.43), (-0.12, 0.28), (-0.10, 0.12), (-0.13, -0.02), (-0.12, -0.18), (-0.09, -0.33), (-0.07, -0.47)], n=10)
height, patch = lake_ground(ground, shore, R, LEVEL, 46, 108, 1700)
model.add(patch)
model.add(water_surface(shore, LEVEL, "#173d3b", pale=0.16))


def trees(x, z):
    d = shore.distance(x, z)
    if d < 0.018:
        return 0.0
    steep, fx, fz = slope(height, x, z)
    north = -fz / (steep + 1e-6)
    # A dense wood by the water, thinner higher up; open meadow only where the road comes in from the north.
    near = smoothstep(0.62, 0.10, d)
    meadow = smoothstep(0.10, 0.26, math.hypot(x + 0.02, (z + 0.80) * 0.5)) if z < -0.56 else 1.0
    return (0.10 + 0.90 * near) * (0.45 + 0.55 * smoothstep(-0.7, 0.4, north)) * smoothstep(1.8, 1.1, steep) * smoothstep(0.97, 0.80, math.hypot(x, z) / R) * meadow


model.trees = forest(rng, height, trees, 575, R * 0.97, 0.070, spacing=0.0215)
for _ in range(16):
    k = rng.randrange(len(shore.line))
    px, pz = shore.line[k]
    x, z = px + (rng.random() - 0.5) * 0.02, pz + (rng.random() - 0.5) * 0.02
    model.add(rock(rng, x, LEVEL + 0.001, z, 0.005 + 0.007 * rng.random()))

# Landing stage and two boats at the north shore, where the path comes down. Twice their real size, like the trees.
at = Vector((0.050, LEVEL, -0.505))
wood = ("#6f5a43", "#7b654b")
for i in range(6):
    plank = box((0.0135, 0.0016, 0.0042), (0.050, LEVEL + 0.0046, -0.5160 + i * 0.0052), colour=wood[i % 2])
    plank.anchor = at
    model.add(plank)
for x in (0.045, 0.055):
    for z in (-0.514, -0.492):
        post = box((0.0016, 0.0105, 0.0016), (x, LEVEL + 0.0018, z), colour="#4d3e2c")
        post.anchor = at
        model.add(post)
for x, z, yaw, paint in ((0.066, -0.496, 0.5, "#8a3d2b"), (0.037, -0.486, -0.35, "#39535a")):
    hull = box((0.0062, 0.0042, 0.0160), (0, 0.0012, 0), bevel=0.0018, segments=2, taper=(1.35, 1.12), colour=paint)
    bench = box((0.0056, 0.0008, 0.0030), (0, 0.0036, 0.0015), colour="#b59f7c")
    for piece in (hull, bench):
        boat = piece.moved((x, LEVEL, z), yaw)
        boat.anchor = Vector((x, LEVEL, z))
        model.add(boat)

model.save(samples=72)
