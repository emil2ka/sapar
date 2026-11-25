"""Tien Shan spruce: a narrow dark spire. One unit tall; drawn many times, see Model.trees."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Model, Part, mix, smoothstep, srgb
from mathutils import Vector

rng = random.Random(4)
model = Model("spruce", radius=1.0, ao_reach=0.35, ao_strength=0.5, rigid=True)
model.extras = {"part": True}

SIDES = 5
verts, faces = [], []
for low, high, r in ((-0.06, 0.48, 0.190), (0.26, 0.76, 0.140), (0.56, 1.0, 0.086)):
    base = len(verts)
    for i in range(SIDES):
        a = 2 * math.pi * i / SIDES + low * 3
        # Branches hang: every second point is lower and further out.
        out = r * (1.0 if i % 2 else 0.82) * (0.94 + 0.12 * rng.random())
        verts.append((math.cos(a) * out, low - (0.028 if i % 2 else 0.0), math.sin(a) * out))
    verts.append((0.0, high, 0.0))
    for i in range(SIDES):
        faces.append((base + i, base + SIDES, base + (i + 1) % SIDES))


def colour(p, n, k):
    # Dark inside and below, lighter at the tips of the branches: the tone of a tree is added by the shader.
    t = smoothstep(0.02, 0.19, math.hypot(p.x, p.z) / (1.05 - 0.8 * max(0.0, p.y)))
    v = mix((0.30, 0.30, 0.30), (0.62, 0.62, 0.62), 0.55 * t + 0.45 * smoothstep(0.0, 1.0, p.y))
    return v


model.add(Part(verts, faces, colour, "foliage", smooth=75))
model.save(samples=64)
