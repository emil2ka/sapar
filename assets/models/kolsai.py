"""Kolsai, the first lake: dark green water between spruce slopes, with the little landing stage on the north shore."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, box, smoothstep
from mathutils import Vector
from nature import Shore, forest, lake_ground, rock, slope, water_surface

R = 1.25
rng = random.Random(21)
ground = Elevation("kolsai-1")
model = Model("kolsai", radius=R, ao_reach=0.16, ao_strength=0.8)
model.extras = {"ground": True, "height": 0.16}
LEVEL = 0.004

# Outline read off the flat part of the elevation data, east and south of the place.
shore = Shore([(0.02, -0.56), (0.13, -0.50), (0.19, -0.36), (0.17, -0.20), (0.22, -0.06), (0.17, 0.08), (0.10, 0.18), (0.06, 0.32), (-0.02, 0.46), (-0.11, 0.44), (-0.13, 0.28), (-0.10, 0.12), (-0.13, -0.02), (-0.12, -0.18), (-0.09, -0.32), (-0.07, -0.46)])
height, patch = lake_ground(ground, shore, R, LEVEL, 46, 108, 2500)
model.add(patch)
model.add(water_surface(shore, LEVEL, "#1b4744", pale=0.22))


def trees(x, z):
    d = shore.distance(x, z)
    if d < 0.03:
        return 0.0
    steep, fx, fz = slope(height, x, z)
    north = -fz / (steep + 1e-6)
    # Dense down by the water, thinner up the slope, and on the slopes turned away from the sun.
    low = smoothstep(0.75, 0.0, height(x, z))
    return (0.35 + 0.65 * smoothstep(-0.5, 0.6, north)) * (0.25 + 0.75 * low) * smoothstep(1.6, 0.9, steep) * smoothstep(0.80, 0.70, math.hypot(x, z) / R)


model.add(forest(rng, height, trees, 230, R * 0.8, 0.088, spacing=0.034))
for _ in range(26):
    a = rng.random() * 6.28
    k = rng.randrange(len(shore.line))
    px, pz = shore.line[k]
    x, z = px + math.cos(a) * 0.03 * rng.random(), pz + math.sin(a) * 0.03 * rng.random()
    model.add(rock(rng, x, LEVEL + 0.002, z, 0.010 + 0.012 * rng.random()))

# Landing stage and two boats at the north shore, where the path comes down.
wood = "#7a6148"
for i in range(7):
    model.add(box((0.030, 0.0035, 0.0095), (0.055, LEVEL + 0.012, -0.500 + i * 0.0125), colour=wood if i % 2 else "#866b50", anchor=(0.055, LEVEL, -0.47)))
for x in (0.043, 0.067):
    for z in (-0.495, -0.43):
        model.add(box((0.004, 0.022, 0.004), (x, LEVEL + 0.004, z), colour="#57452f", anchor=(0.055, LEVEL, -0.47)))
for x, z, yaw, paint in ((0.092, -0.452, 0.5, "#b4472f"), (0.020, -0.430, -0.35, "#4c6a72")):
    hull = box((0.016, 0.012, 0.040), (0, 0.004, 0), bevel=0.005, segments=2, taper=(1.35, 1.12), colour=paint)
    boat = hull.moved((x, LEVEL, z), yaw)
    boat.anchor = Vector((x, LEVEL, z))
    model.add(boat)

model.save(samples=72)
