"""Shared tools for the SAPAR models. Run inside Blender headless:

    Blender -b -P assets/models/<model>.py

Axes are those of the scene: x east, y up, z south, kilometres (the car: metres). A model is a list of parts.
Ground parts follow the real terrain at the rim of the model; rigid parts (a tree, a house, a rock) keep their shape and stand on
the ground at their anchor, so nothing floats or sinks on a slope.

Every vertex ends up with: anchor (x, y, z), offset from the anchor, normal, colour with baked ambient occlusion, and a
kind byte the shader reads (see KINDS).
"""
import json
import math
import os
import random
import struct
import sys

import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "scripts", ".cache", "models")

# Kinds share one shader; the byte goes into the alpha of the colour.
KINDS = {
    "ground": 0,    # fades into the terrain towards the rim
    "matte": 1,     # keeps its own colour
    "strata": 2,    # rock with layers drawn by the shader: red = shade, green = plateau, blue = floor
    "gloss": 3,     # car paint and glass
    "water": 4,
    "light": 5,     # lit at night
    "foliage": 6,
    "snow": 7,
    "terrain": 8,   # the terrain itself, continued over the model's ground
    "shore": 9,     # terrain that turns into gravel: red = shade, green = how much gravel
    "sand": 10,     # dune sand with ripples: red = shade, green = how much sand, the rest is terrain
    "window": 11,   # dark glass by day, lit at night
}


class Elevation:
    """Real ground around a place, scene kilometres above the place (assets/models/ground.json)."""

    SCALE = 1.5 / 1000

    def __init__(self, place, offset=(0.0, 0.0)):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ground.json")) as f:
            data = json.load(f)
        self.size, self.step = data["size"], data["stepKm"]
        self.grid = np.array(data["places"][place]["metres"], dtype=float).reshape(self.size, self.size) * self.SCALE
        self.offset = offset
        self.closed = self.grid

    def close(self, radius_cells):
        """Fills narrow valleys up to their rims: the plateau as it was before the river cut it."""
        n = 2 * radius_cells + 1
        pad = lambda g: np.pad(g, radius_cells, mode="edge")

        def extreme(g, op):
            p = pad(g)
            rows = [np.roll(p, (dy, dx), (0, 1)) for dy in range(-radius_cells, radius_cells + 1) for dx in range(-radius_cells, radius_cells + 1) if dy * dy + dx * dx <= radius_cells ** 2 + 1]
            return op(np.stack(rows), axis=0)[radius_cells:-radius_cells, radius_cells:-radius_cells]

        g = extreme(extreme(self.grid, np.max), np.min)
        for _ in range(3):
            p = np.pad(g, 1, mode="edge")
            g = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 2 * g) / 6
        self.closed = g

    def _sample(self, grid, x, z):
        u = (x + self.offset[0]) / self.step + (self.size - 1) / 2
        v = (z + self.offset[1]) / self.step + (self.size - 1) / 2
        u, v = max(0.0, min(self.size - 1.001, u)), max(0.0, min(self.size - 1.001, v))
        x0, y0 = int(u), int(v)
        fx, fy = u - x0, v - y0
        return (grid[y0, x0] * (1 - fx) + grid[y0, x0 + 1] * fx) * (1 - fy) + (grid[y0 + 1, x0] * (1 - fx) + grid[y0 + 1, x0 + 1] * fx) * fy

    def real(self, x, z):
        return self._sample(self.grid, x, z)

    def plateau(self, x, z):
        return self._sample(self.closed, x, z)


def srgb(hex_colour):
    value = int(hex_colour[1:], 16)
    return tuple(((value >> shift) & 255) / 255 for shift in (16, 8, 0))


def to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def to_srgb(c):
    c = max(0.0, min(1.0, c))
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


class Noise:
    """Seeded value noise, the same on every machine."""

    def __init__(self, seed):
        rng = np.random.default_rng(seed)
        self.table = rng.random((256, 256))

    def __call__(self, x, y):
        xi, yi = math.floor(x), math.floor(y)
        fx, fy = x - xi, y - yi
        fx = fx * fx * (3 - 2 * fx)
        fy = fy * fy * (3 - 2 * fy)
        t = self.table
        a = t[yi & 255, xi & 255]
        b = t[yi & 255, (xi + 1) & 255]
        c = t[(yi + 1) & 255, xi & 255]
        d = t[(yi + 1) & 255, (xi + 1) & 255]
        return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy

    def fbm(self, x, y, octaves=4, gain=0.5):
        total, amplitude, norm = 0.0, 1.0, 0.0
        for octave in range(octaves):
            total += self(x * 2 ** octave + 17.3 * octave, y * 2 ** octave - 9.1 * octave) * amplitude
            norm += amplitude
            amplitude *= gain
        return total / norm

    def ridged(self, x, y, octaves=4):
        total, amplitude, norm = 0.0, 1.0, 0.0
        for octave in range(octaves):
            v = 1 - abs(self(x * 2 ** octave + 5.7 * octave, y * 2 ** octave + 3.3 * octave) * 2 - 1)
            total += v * v * amplitude
            norm += amplitude
            amplitude *= 0.5
        return total / norm


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Part:
    def __init__(self, verts, faces, colour, kind="matte", anchor=None, smooth=40.0, ao=1.0, anchors=None):
        """`colour`: hex, or a function (position, normal, kind byte) -> srgb triple. `kind`: name, or a function (position,
        normal) -> name for the middle of a face. `anchor`: None = every vertex is its own; `anchors`: one per vertex."""
        self.verts = [Vector(v) for v in verts]
        self.faces = [tuple(f) for f in faces]
        self.colour = colour
        self.kind = kind
        self.anchor = None if anchor is None else Vector(anchor)
        self.smooth = smooth
        self.ao = ao
        self.anchors = anchors
        # The shade goes into red only; the other channels carry weights for the shader.
        self.shade_only = False

    def moved(self, offset=(0, 0, 0), yaw=0.0, scale=1.0):
        c, s = math.cos(yaw), math.sin(yaw)
        o = Vector(offset)
        scale = Vector((scale, scale, scale)) if isinstance(scale, (int, float)) else Vector(scale)
        verts = [Vector((c * v.x * scale.x + s * v.z * scale.z, v.y * scale.y, -s * v.x * scale.x + c * v.z * scale.z)) + o for v in self.verts]
        return Part(verts, self.faces, self.colour, self.kind, self.anchor, self.smooth, self.ao, self.anchors)


def from_bmesh(bm, colour, kind="matte", **options):
    bm.verts.index_update()
    part = Part([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], colour, kind, **options)
    bm.free()
    return part


def box(size, centre=(0, 0, 0), bevel=0.0, segments=1, taper=None, colour="#808080", kind="matte", **options):
    """Box with rounded edges. `taper` = (x, z) scale of the top face."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if taper and v.co.y > 0:
            v.co.x *= taper[0]
            v.co.z *= taper[1]
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, profile=0.6, affect="EDGES", clamp_overlap=True)
    for v in bm.verts:
        v.co += Vector(centre)
    return from_bmesh(bm, colour, kind, **options)


def lathe(profile, sides, colour, kind="matte", wobble=None, centre=(0, 0, 0), phase=0.0, close_top=True, **options):
    """Solid of revolution around y. `profile` = [(radius, y), ...] from the bottom. `wobble(angle, y, r)` -> radius."""
    verts, faces = [], []
    cx, cy, cz = centre
    for radius, y in profile:
        for i in range(sides):
            a = 2 * math.pi * i / sides + phase
            r = wobble(a, y, radius) if wobble else radius
            verts.append((cx + math.cos(a) * r, cy + y, cz + math.sin(a) * r))
    for ring in range(len(profile) - 1):
        for i in range(sides):
            a = ring * sides + i
            b = ring * sides + (i + 1) % sides
            faces.append((a, a + sides, b + sides, b))
    if close_top:
        top = (len(profile) - 1) * sides
        faces.append(tuple(top + i for i in reversed(range(sides))))
    return Part(verts, faces, colour, kind, **options)


def heightfield(radius, rings, sectors, height, colour, kind="ground", **options):
    """Round patch of ground: `height(x, z)`."""
    verts = [(0.0, height(0.0, 0.0), 0.0)]
    faces = []
    for ring in range(1, rings + 1):
        # A little denser in the middle, where the model is looked at.
        r = radius * (ring / rings) ** 0.92
        for i in range(sectors):
            a = 2 * math.pi * (i + 0.5 * (ring % 2)) / sectors
            x, z = math.cos(a) * r, math.sin(a) * r
            verts.append((x, height(x, z), z))
    for i in range(sectors):
        faces.append((0, 1 + (i + 1) % sectors, 1 + i))
    for ring in range(rings - 1):
        a0 = 1 + ring * sectors
        b0 = a0 + sectors
        odd = (ring + 1) % 2 == 1
        for i in range(sectors):
            a, a1 = a0 + i, a0 + (i + 1) % sectors
            b, b1 = b0 + i, b0 + (i + 1) % sectors
            if odd:
                faces.append((a, b1, b))
                faces.append((a, a1, b1))
            else:
                faces.append((a, a1, b))
                faces.append((a1, b1, b))
    return Part(verts, faces, colour, kind, **options)


def skirt(radius, sectors, depth, colour, height=lambda x, z: 0.0, kind="ground"):
    """Wall under the rim of a patch: the top follows the ground, the bottom hangs under it."""
    verts, anchors, faces = [], [], []
    for i in range(sectors):
        a = 2 * math.pi * i / sectors
        x, z = math.cos(a) * radius, math.sin(a) * radius
        rim = Vector((x, height(x, z), z))
        verts += [rim, rim - Vector((0, depth, 0))]
        anchors += [rim, rim]
    for i in range(sectors):
        a, b = i * 2, ((i + 1) % sectors) * 2
        faces.append((a, b, b + 1, a + 1))
    return Part(verts, faces, colour, kind, anchors=anchors)


def decimate(part, target_faces, freedom=None):
    """Collapse decimation. `freedom(position)` 0..1 = how readily a point may go; 0 keeps it."""
    import bpy

    mesh = bpy.data.meshes.new("tmp")
    mesh.from_pydata([tuple(v) for v in part.verts], [], part.faces)
    mesh.update()
    obj = bpy.data.objects.new("tmp", mesh)
    bpy.context.scene.collection.objects.link(obj)
    tri = obj.modifiers.new("tri", "TRIANGULATE")
    tri.quad_method = "BEAUTY"
    mod = obj.modifiers.new("dec", "DECIMATE")
    total = sum(len(f) - 2 for f in part.faces)
    mod.ratio = min(1.0, target_faces / total)
    mod.use_collapse_triangulate = True
    if freedom is not None:
        group = obj.vertex_groups.new(name="free")
        for i, v in enumerate(part.verts):
            group.add([i], freedom(v), "REPLACE")
        mod.vertex_group = "free"
        mod.vertex_group_factor = 1.0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    result = obj.evaluated_get(depsgraph).to_mesh()
    verts = [v.co.copy() for v in result.vertices]
    faces = [tuple(p.vertices) for p in result.polygons]
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    return Part(verts, faces, part.colour, part.kind, part.anchor, part.smooth, part.ao)


class Model:
    def __init__(self, name, radius, ao_reach, ao_strength=0.75, flat_ground=None, rigid=False):
        self.name = name
        self.radius = radius
        self.ao_reach = ao_reach
        self.ao_strength = ao_strength
        self.flat_ground = flat_ground
        # One solid thing: everything hangs on the middle of the model.
        self.rigid = rigid
        self.parts = []
        # Trees: (x, ground y, z, size). One tree mesh is drawn for all of them, so a forest costs a few bytes per tree.
        self.trees = []
        self.extras = {}

    def add(self, *parts):
        for part in parts:
            if isinstance(part, (list, tuple)):
                self.add(*part)
            else:
                self.parts.append(part)

    def bake(self, samples=72):
        # One tree for everything: parts shade each other.
        verts, faces = [], []
        for part in self.parts:
            base = len(verts)
            verts.extend(part.verts)
            faces.extend(tuple(base + i for i in f) for f in part.faces)
        if self.flat_ground is not None:
            y = self.flat_ground
            s = self.radius * 4
            base = len(verts)
            verts.extend([Vector((-s, y, -s)), Vector((s, y, -s)), Vector((s, y, s)), Vector((-s, y, s))])
            faces.append((base, base + 3, base + 2, base + 1))
        tree = BVHTree.FromPolygons(verts, faces, epsilon=0.0)
        rng = random.Random(7)
        rays = []
        for i in range(samples):
            u = (i + 0.5) / samples
            phi = 2 * math.pi * ((i * 0.61803398875) % 1.0)
            r = math.sqrt(u)
            rays.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(1 - u)))

        corners = {}
        out = {k: [] for k in ("anchor", "offset", "normal", "colour")}
        indices = []
        cache = {}

        def occlusion(p, n):
            key = (round(p.x, 5), round(p.y, 5), round(p.z, 5), round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key in cache:
                return cache[key]
            t = n.orthogonal().normalized()
            b = n.cross(t)
            spin = rng.random() * 2 * math.pi
            c, s = math.cos(spin), math.sin(spin)
            origin = p + n * (self.ao_reach * 0.012)
            open_share = 0.0
            for rx, ry, rz in rays:
                d = t * (rx * c - ry * s) + b * (rx * s + ry * c) + n * rz
                hit = tree.ray_cast(origin, d, self.ao_reach)
                if hit[0] is None:
                    open_share += 1
                else:
                    open_share += (hit[3] / self.ao_reach) ** 1.4 * 0.85
            value = open_share / samples
            cache[key] = value
            return value

        for part in self.parts:
            normals = [face_normal(part, f) for f in part.faces]
            around = {}
            for fi, f in enumerate(part.faces):
                for vi in f:
                    around.setdefault(vi, []).append(fi)
            limit = math.cos(math.radians(part.smooth))
            areas = [face_area(part, f) for f in part.faces]
            for fi, f in enumerate(part.faces):
                if callable(part.kind):
                    middle = sum((part.verts[i] for i in f), Vector((0, 0, 0))) / len(f)
                    kind = KINDS[part.kind(middle, normals[fi])]
                else:
                    kind = KINDS[part.kind]
                ring = []
                for vi in f:
                    n = Vector((0, 0, 0))
                    for other in around[vi]:
                        if normals[other].dot(normals[fi]) >= limit:
                            n += normals[other] * areas[other]
                    n = n.normalized() if n.length > 0 else normals[fi]
                    p = part.verts[vi]
                    colour = part.colour(p, n, kind) if callable(part.colour) else srgb(part.colour)
                    shade = 1 - (1 - occlusion(p, n)) * self.ao_strength * part.ao
                    if part.shade_only:
                        colour = (to_srgb(shade), colour[1], colour[2])
                    else:
                        colour = tuple(to_srgb(to_linear(c) * shade) for c in colour)
                    anchor = Vector((0, 0, 0)) if self.rigid else part.anchors[vi] if part.anchors else p if part.anchor is None else part.anchor
                    offset = p - anchor
                    key = (
                        tuple(round(c, 6) for c in anchor),
                        tuple(round(c, 6) for c in offset),
                        tuple(round(c * 127) for c in n),
                        tuple(round(c * 255) for c in colour),
                        kind,
                    )
                    index = corners.get(key)
                    if index is None:
                        index = len(corners)
                        corners[key] = index
                        out["anchor"].append(key[0])
                        out["offset"].append(key[1])
                        out["normal"].append(key[2])
                        out["colour"].append(key[3] + (kind,))
                    ring.append(index)
                for i in range(1, len(ring) - 1):
                    if len({ring[0], ring[i], ring[i + 1]}) == 3:
                        indices.append((ring[0], ring[i], ring[i + 1]))
        return out, indices

    def save(self, samples=72):
        os.makedirs(OUT, exist_ok=True)
        data, indices = self.bake(samples)
        raw = {
            "name": self.name,
            "radius": self.radius,
            "extras": self.extras,
            "vertices": len(data["anchor"]),
            "triangles": len(indices),
            "trees": [[round(v, 5) for v in tree] for tree in self.trees],
        }
        with open(os.path.join(OUT, f"{self.name}.json"), "w") as f:
            json.dump(raw, f)
        with open(os.path.join(OUT, f"{self.name}.bin"), "wb") as f:
            for anchor, offset, normal, colour in zip(data["anchor"], data["offset"], data["normal"], data["colour"]):
                f.write(struct.pack("<6f3b4Bx", *anchor, *offset, *normal, *colour))
            for tri in indices:
                f.write(struct.pack("<3I", *tri))
        print(f"MODEL {self.name}: {raw['triangles']} triangles, {raw['vertices']} vertices, {len(self.trees)} trees")


def face_normal(part, f):
    n = Vector((0, 0, 0))
    for i in range(len(f)):
        a, b = part.verts[f[i]], part.verts[f[(i + 1) % len(f)]]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n.normalized() if n.length > 1e-14 else Vector((0, 1, 0))


def face_area(part, f):
    n = Vector((0, 0, 0))
    for i in range(1, len(f) - 1):
        a, b, c = part.verts[f[0]], part.verts[f[i]], part.verts[f[i + 1]]
        n += (b - a).cross(c - a)
    return n.length / 2


def check_winding(part):
    """True when most faces of a closed part point away from its middle."""
    centre = sum(part.verts, Vector((0, 0, 0))) / len(part.verts)
    good = sum(1 for f in part.faces if face_normal(part, f).dot(sum((part.verts[i] for i in f), Vector((0, 0, 0))) / len(f) - centre) > 0)
    return good >= len(part.faces) / 2


def outward(part):
    """Flips a closed part when it is inside out."""
    if not check_winding(part):
        part.faces = [tuple(reversed(f)) for f in part.faces]
    return part
