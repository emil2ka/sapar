"""Hills worn into ridges and gullies: the layered Aktau mountains and the pale Moon canyon.

    Blender -b -P assets/models/badlands.py
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import Elevation, Model, Noise, decimate, heightfield, skirt, smoothstep


def badlands(name, place, radius, offset, rock, seed, lift, cut, frequency, faces, mask):
    noise = Noise(seed)
    ground = Elevation(place, offset)
    model = Model(name, radius=radius, ao_reach=0.22, ao_strength=0.85)
    model.extras = {"offset": offset, "ground": True, "rock": rock, "height": 0.16}

    def worn(x, z):
        """0 on the plain, 1 in the hills: where the real ground is steep, inside the mask."""
        d = 0.10
        gx = (ground.real(x + d, z) - ground.real(x - d, z)) / (2 * d)
        gz = (ground.real(x, z + d) - ground.real(x, z - d)) / (2 * d)
        return smoothstep(0.04, 0.24, math.hypot(gx, gz)) * mask(x, z)

    def height(x, z):
        real = ground.real(x, z)
        w = worn(x, z)
        if w <= 0.001:
            return real
        # Ridges run down from the crests; the warp keeps them from lining up.
        wx = noise.fbm(x * 1.3 + 3, z * 1.3, 2) - 0.5
        wz = noise.fbm(x * 1.3 + 31, z * 1.3 + 7, 2) - 0.5
        big = noise.ridged((x + wx * 0.45) * frequency, (z + wz * 0.45) * frequency, 1)
        small = noise.ridged((x + wx * 0.2) * frequency * 1.9 + 9, (z + wz * 0.2) * frequency * 1.9, 1)
        return real + w * (lift * (big ** 1.4 - 0.30) - cut * (1 - small) ** 2)

    def colour(p, n, k):
        w = worn(p.x, p.z)
        rim = smoothstep(0.94, 0.80, math.hypot(p.x, p.z) / radius)
        return (1.0, 1.0 - smoothstep(0.08, 0.34, w) * rim, 0.0)

    def freedom(p):
        return 0.45 + 0.55 * smoothstep(0.3, 0.05, worn(p.x, p.z))

    field = heightfield(radius, 100, 232, height, colour, "strata", smooth=30)
    field = decimate(field, faces, freedom)
    field.kind, field.colour, field.smooth, field.shade_only = "strata", colour, 58, True
    model.add(field, skirt(radius * 0.999, 72, 0.06, "#808080", height, "terrain"))
    model.save(samples=72)


def fade(radius):
    return lambda x, z: smoothstep(0.92, 0.70, math.hypot(x, z) / radius)


AKTAU_R, MOON_R = 2.1, 1.35
badlands("aktau", "aktau-mountains", AKTAU_R, (0.55, -0.85), 1, 71, 0.26, 0.060, 2.3, 6800, fade(AKTAU_R))
badlands("moon-canyon", "moon-canyon", MOON_R, (0.55, 0.15), 2, 29, 0.17, 0.045, 3.1, 4600, fade(MOON_R))
