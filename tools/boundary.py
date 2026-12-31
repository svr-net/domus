"""The edge of the plot on the pool side: the car gate, the stone wall up the lane and along the road, the tree on the corner and the land.

It is built in metres in its own frame. The origin of that frame is the outer corner of the pool, u runs along the house towards the lane,
v runs from the road to the house, and height 0 is the road at the corner. `build` then moves everything to the frame of the house.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

FLOOR = 8.7  # finished ground floor above the road at the corner
STONES = 1.5  # height of the wall, the same everywhere
GATE, SIDE = 4.0, 7.9  # the car gate and the wall beside it
LAMPS = 16.725, 22.575  # the front posts of the parking, each with a solar lamp
rnd = random.Random(4)


def smooth(a, b, t):
    k = min(1, max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)


def mat(name, c, rough=0.9, var=0.0, bump=0.0, scale=6, metal=0.0):
    """Colour with soft patches, and a fine grain."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p, new, join = nt.nodes['Principled BSDF'], nt.nodes.new, nt.links.new
    p.inputs['Base Color'].default_value = (*c, 1)
    p.inputs['Roughness'].default_value, p.inputs['Metallic'].default_value = rough, metal
    if var:
        at, tone, ramp = new('ShaderNodeNewGeometry'), new('ShaderNodeTexNoise'), new('ShaderNodeValToRGB')
        tone.inputs['Scale'].default_value, tone.inputs['Detail'].default_value = scale, 6
        for e, position, share in zip(ramp.color_ramp.elements, (0.32, 0.68), (1 - var, 1 + var * 0.6)):
            e.position, e.color = position, (*(min(1, k * share) for k in c), 1)
        join(at.outputs['Position'], tone.inputs['Vector']); join(tone.outputs[0], ramp.inputs[0]); join(ramp.outputs[0], p.inputs['Base Color'])
        if bump:
            grain, relief = new('ShaderNodeTexNoise'), new('ShaderNodeBump')
            grain.inputs['Scale'].default_value, relief.inputs['Distance'].default_value, relief.inputs['Strength'].default_value = 60, bump, 0.5
            join(at.outputs['Position'], grain.inputs['Vector']); join(grain.outputs[0], relief.inputs['Height']); join(relief.outputs[0], p.inputs['Normal'])
    return m


def stone():
    """The grey, beige and rust stones of the plot. Every stone has its own colour."""
    m = bpy.data.materials.new('own stone')
    m.use_nodes = True
    nt = m.node_tree
    p, new, join = nt.nodes['Principled BSDF'], nt.nodes.new, nt.links.new
    each, ramp, at, rough, blend, relief = (new(f'ShaderNode{k}') for k in ('ObjectInfo', 'ValToRGB', 'NewGeometry', 'TexNoise', 'Mix', 'Bump'))
    ramp.color_ramp.interpolation = 'CONSTANT'
    for k, (position, c) in enumerate(((0, (0.21, 0.195, 0.175)), (0.2, (0.30, 0.25, 0.195)), (0.4, (0.165, 0.16, 0.155)), (0.55, (0.36, 0.31, 0.245)), (0.72, (0.27, 0.165, 0.105)), (0.82, (0.25, 0.23, 0.20)))):
        e = ramp.color_ramp.elements[k] if k < 2 else ramp.color_ramp.elements.new(position)
        e.position, e.color = position, (*c, 1)
    rough.inputs['Scale'].default_value, rough.inputs['Detail'].default_value = 9, 8
    blend.data_type, blend.blend_type, blend.inputs[0].default_value = 'RGBA', 'OVERLAY', 0.7
    relief.inputs['Strength'].default_value, relief.inputs['Distance'].default_value, p.inputs['Roughness'].default_value = 0.6, 0.02, 0.95
    join(at.outputs['Position'], rough.inputs['Vector']); join(each.outputs['Random'], ramp.inputs[0]); join(ramp.outputs[0], blend.inputs[6]); join(rough.outputs[0], blend.inputs[7])
    join(blend.outputs[2], p.inputs['Base Color']); join(rough.outputs[0], relief.inputs['Height']); join(relief.outputs[0], p.inputs['Normal'])
    return m


def to_house(r, objects):
    """From the frame of the boundary to the frame of the house: half a turn, the corner of the pool, and the height of the floor."""
    move = Matrix.Translation((514 * r.U, 175 * r.U, -FLOOR)) @ Matrix.Rotation(math.pi, 4, 'Z')
    for o in objects:
        o.matrix_basis = move @ o.matrix_basis


def parking(r):
    """The parking for two cars, 6.1 x 5.5 m as in the approved plan: steel posts, a solid roof, screens that roll down on all four sides, and the charger."""
    made, grey = [], mat('parking frame', (0.075, 0.08, 0.088), 0.42, metal=0.2)

    def put(mesh):
        made.append(bpy.data.objects.new('parking', mesh))
        bpy.context.collection.objects.link(made[-1])
        return made[-1]

    def box(u0, v0, u1, v1, z0, z1, m=grey):
        me = bpy.data.meshes.new('parking')
        me.from_pydata([(u, v, z) for u in (u0, u1) for v in (v0, v1) for z in (z0, z1)], [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        me.materials.append(m)
        put(me)
    top, under, floor = FLOOR + 2.55, FLOOR + 2.37, FLOOR - 0.06
    white, lid, cloth = mat('roof panel', (0.72, 0.72, 0.70), 0.5), mat('roof top', (0.16, 0.17, 0.18), 0.5), mat('screen', (0.36, 0.33, 0.29), 0.9)
    for u in (16.65, 22.50):
        for v in (20.4, 25.0):
            box(u, v, u + 0.15, v + 0.15, floor - 0.3, top)
    for v in (19.75, 20.4, 25.0):
        box(16.65, v, 22.65, v + 0.15, under, top)
    for u in (16.65, 19.58, 22.50):
        box(u, 19.75, u + 0.15, 25.15, under, top)
    for v in (22.0, 23.5):
        box(16.75, v, 22.55, v + 0.08, top - 0.08, top)
    box(16.60, 19.78, 22.70, 25.2, top, top + 0.05, white)
    box(16.60, 19.78, 22.70, 25.2, top + 0.05, top + 0.09, lid)
    box(16.60, 19.70, 22.70, 19.78, top - 0.06, top + 0.09, lid)  # gutter
    for v in (20.42, 25.02):
        box(19.59, v, 19.71, v + 0.12, floor - 0.3, under)

    def screen(u0, v0, u1, v1, low):
        box(u0 - 0.055, v0 - 0.055, u1 + 0.055, v1 + 0.055, under - 0.13, under)
        box(u0, v0, u1, v1, low + 0.04, under - 0.1, cloth)
        box(u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, low, low + 0.05)
    for u in (16.71, 22.56):
        screen(u, 20.55, u + 0.03, 25.0, floor + 0.02)
    for v, low in ((20.46, 1.45), (25.06, 0.02)):  # one screen at the front is up
        screen(16.8, v, 19.59, v + 0.03, floor + 0.02)
        screen(19.71, v, 22.5, v + 0.03, floor + low)
    box(16.62, 20.2, 16.82, 20.4, FLOOR + 1.02, FLOOR + 1.42, mat('charger', (0.80, 0.80, 0.78), 0.4))
    box(16.66, 20.185, 16.78, 20.2, FLOOR + 1.20, FLOOR + 1.36, mat('charger light', (0.02, 0.35, 0.16), 0.3))
    if os.environ.get('DOMUS_CAR'):  # a car from the model, which is not in the repository
        with bpy.data.libraries.load(os.environ['DOMUS_CAR']) as (_, wanted):
            wanted.objects = ['car', 'car 2']
        for o, u in zip(wanted.objects, (18.2, 21.1)):
            put(o.data).location = (u, 22.85, floor)
    for u in LAMPS:  # two solar lamps, shining down
        box(u - 0.06, 20.33, u + 0.06, 20.40, FLOOR + 1.80, FLOOR + 1.86, mat('solar lamp', (0.03, 0.03, 0.032), 0.4))
    to_house(r, made)


def build(r):
    rnd.seed(4)
    made = []

    def put(mesh, name='edge'):
        o = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(o)
        made.append(o)
        return o

    own, earth = stone(), mat('earth', (0.31, 0.215, 0.15), 1, 0.35, 0.02, 0.9)
    asphalt, paint, core = mat('asphalt', (0.105, 0.10, 0.095), 0.95, 0.10, 0.004, 3), mat('road line', (0.75, 0.75, 0.72), 0.7), mat('gaps', (0.05, 0.045, 0.04), 1)
    grey, track = mat('gate leaf', (0.075, 0.08, 0.088), 0.42, metal=0.2), mat('lane', (0.37, 0.29, 0.21), 1, 0.25, 0.01, 1.2)
    scrub, field, plaster = mat('scrub', (0.20, 0.19, 0.10), 1, 0.5, 0.05, 0.35), mat('field', (0.24, 0.20, 0.11), 1, 0.5, 0.05, 0.5), mat('meter box', (0.42, 0.32, 0.22), 0.95, 0.12, 0.006, 1.1)
    leaf = [mat(f'leaf {k}', c, 0.7) for k, c in enumerate(((0.07, 0.10, 0.035), (0.11, 0.14, 0.06), (0.05, 0.075, 0.03)))]
    shapes = []
    for k in range(14):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=3, use_grid_fill=True)
        for v in bm.verts:
            v.co = v.co.lerp(v.co.normalized() * 0.62, 0.38) + noise.noise_vector(v.co * 1.7 + Vector((k * 9.1, 0, 0))) * 0.13
        me = bpy.data.meshes.new(f'stone {k}')
        bm.to_mesh(me)
        bm.free()
        me.materials.append(own)
        shapes.append(me)

    def rock(at, z, size, turn=0.0):
        o = put(rnd.choice(shapes))
        o.location, o.scale = (at.x, at.y, z), size
        o.rotation_euler = (rnd.uniform(-0.09, 0.09), rnd.uniform(-0.09, 0.09), rnd.uniform(-0.09, 0.09) + rnd.choice((0, math.pi)) + turn)

    def block(a, b, off0, off1, z0, z1, m):
        """A straight piece between two points, from off0 to off1 behind its outer face."""
        d = (b - a).normalized()
        w, c = (b - a).length / 2, (a + b) / 2 + Vector((d.y, -d.x)) * (off0 + off1) / 2
        t, h = abs(off1 - off0) / 2, (z1 - z0) / 2
        me = bpy.data.meshes.new('block')
        me.from_pydata([(x * w, y * t, z * h) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        me.materials.append(m)
        o = put(me)
        o.location, o.rotation_euler = (c.x, c.y, (z0 + z1) / 2), (0, 0, math.atan2(d.y, d.x))

    def sheet(rows, m, soft=False):
        """A surface through rows of points."""
        n = len(rows[0])
        me = bpy.data.meshes.new('sheet')
        me.from_pydata([p for row in rows for p in row], [], [(i * n + k, (i + 1) * n + k, (i + 1) * n + k + 1, i * n + k + 1) for i in range(len(rows) - 1) for k in range(n - 1)])
        me.materials.append(m)
        me.polygons.foreach_set('use_smooth', [soft] * len(me.polygons))
        return put(me)

    def bush(at, z, size, seed, share=1.0):
        q = random.Random(seed)
        V, F, M = [], [], []
        for _ in range(int(2600 * share)):
            d = Vector((q.gauss(0, 1), q.gauss(0, 1), q.gauss(0, 1))).normalized()
            k = size * (0.72 + 0.42 * noise.noise(d * 2.1 + Vector((seed, 0, 0)))) * q.uniform(0.55, 1.05) ** 0.5
            p, s = Vector((at.x + d.x * k, at.y + d.y * k, z + size * 0.62 + d.z * k * 0.82)), size * q.uniform(0.045, 0.085)
            a = Vector((q.gauss(0, 1), q.gauss(0, 1), q.gauss(0, 1))).normalized() * s
            b = a.cross(Vector((q.gauss(0, 1), q.gauss(0, 1), q.gauss(0, 1)))).normalized() * s * 0.45
            F.append(tuple(range(len(V), len(V) + 4)))
            V += [p - a, p + b, p + a, p - b]
            M.append(q.randrange(3))
        me = bpy.data.meshes.new('bush')
        me.from_pydata(V, [], F)
        for m in leaf:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', M)
        put(me)

    # The line of the wall: down the lane from the gate, round the corner, and along the road
    raw = [Vector(p) for p in ((26.94, 9.55), (27.57, 5.01), (28.50, -2.72), (29.24, -8.91), (30.46, -16.40), (30.89, -22.36), (30.13, -24.21), (25.66, -22.56), (17.22, -18.10), (9.06, -15.22), (6.31, -14.24), (-0.13, -13.04),
                                  (-4.4, -12.7), (-9.7, -12.45), (-15.2, -12.4), (-23.8, -12.75), (-31.0, -13.5))]
    turn, back, bow = (raw[5] - raw[4]).normalized(), (raw[7] - raw[6]).normalized(), 1.66  # the point of the plot becomes a curve
    p0, p1 = raw[5] - turn * bow * math.tan(math.radians(13.25)), raw[6] + back * bow * math.tan(math.radians(44))
    middle = p0 + Vector((turn.y, -turn.x)) * bow
    a0, a1 = (math.atan2(p.y - middle.y, p.x - middle.x) for p in (p0, p1))
    arc = [middle + Vector((math.cos(a0 + (a1 - a0) * k / 14), math.sin(a0 + (a1 - a0) * k / 14))) * bow for k in range(15)]
    path = raw[:5] + arc + raw[7:]
    along = [0]
    for a, b in zip(path, path[1:]):
        along.append(along[-1] + (b - a).length)
    corner, end = along[5 + 7], along[-1]
    heights = [(0, 8.4), (along[1], 6.7), (along[2], 4.5), (along[3], 2.7), (along[4], 0.8), (along[4] + 5.5, 0.06), (corner + 1.5, 0), (corner + 32, 2.2), (end, 2.7)]

    def level(t):
        for (a, za), (b, zb) in zip(heights, heights[1:]):
            if t <= b:
                return za + (zb - za) * max(0, t - a) / (b - a)
        return heights[-1][1]

    def at(t):
        k = next((k for k in range(len(path) - 1) if t <= along[k + 1]), len(path) - 2)
        d = (path[k + 1] - path[k]).normalized()
        return path[k] + d * (t - along[k]), d

    def wall(length, where, base, close=lambda t: False):
        """Two rows of stones on a dark core, without cement."""
        t = 0
        while t < length - 0.1:
            p, d = where(t)
            block(p, p + d * 0.32, 0.15, 0.5, base(t) - 0.5, base(t) + STONES - 0.14, core)
            t += 0.3
        z, full = 0, STONES
        while z < full - 0.01:
            h, t = rnd.uniform(0.14, 0.23), rnd.uniform(0, 0.2)
            h = h if full - z - h > 0.12 else full - z  # an even top
            while t < length:
                w = rnd.uniform(0.18, 0.46) * (0.75 if close(t) else 1)
                p, d = where(t + w / 2)
                inside, angle = Vector((d.y, -d.x)), math.atan2(d.y, d.x)
                rock(p + inside * 0.13, base(t) + z + h / 2, (w * 1.13, 0.34, h * 1.17), angle)
                if z + h > 0.45:  # below that, the land hides the garden side
                    rock(p + inside * 0.44, base(t) + z + h / 2, (w * 1.13, 0.34, h * 1.12), angle)
                t += w
            z += h

    wall(end, at, level, lambda t: abs(t - corner) < 2)
    # The gate with a wall of the same stones beside it, at the top of the lane
    d = (path[0] - path[1]).normalized()
    inside = Vector((-d.y, d.x))
    ground = 8.55  # the yard is level with the house, as in the approved plan and the drone photos

    def beside(t):
        return path[0] + d * (SIDE - t), -d
    wall(SIDE, beside, lambda t: ground - 0.03)
    spot = lambda t: path[0] + d * t
    for t in (SIDE + 0.02, SIDE + GATE + 0.18):  # the two posts
        block(spot(t + 0.14), spot(t), 0.12, 0.32, ground - 0.4, ground + 1.75, grey)
    a, b = SIDE + 0.1, SIDE + GATE + 0.25
    for z0, z1 in ((0.06, 0.16), (1.62, 1.70)):
        block(spot(b), spot(a), 0.36, 0.42, ground + z0, ground + z1, grey)
    block(spot(b), spot(a), 0.40, 0.41, ground + 0.1, ground + 1.68, grey)  # closed: nothing shows between the boards
    for k in range(12):
        block(spot(b), spot(a), 0.375, 0.405, ground + 0.165 + k * 0.1215, ground + 0.2805 + k * 0.1215, grey)
    block(spot(SIDE + GATE + 2.05), spot(SIDE + GATE + 0.65), -0.35, 1.05, ground - 0.4, ground + 1.95, plaster)
    block(spot(SIDE + GATE + 1.70), spot(SIDE + GATE + 1.0), -0.365, -0.35, ground + 0.75, ground + 1.55, grey)

    parking(r)

    # The road, the lane, and the land on both sides
    def strip(points, near, far, m, lift=0.0, steps=8):
        rows = []
        for k, (p, z) in enumerate(points):
            d = (points[min(k + 1, len(points) - 1)][0] - points[max(k - 1, 0)][0]).normalized()
            out = Vector((-d.y, d.x))
            rows.append([(*(p + out * (near + (far - near) * j / steps)), z + lift) for j in range(steps + 1)])
        sheet(rows, m)
    road = [(raw[6] - back * k, 0) for k in (60, 8, 1)] + [(p, level(along[20 + k])) for k, p in enumerate(raw[7:])]
    road += [(raw[-1] + (raw[-1] - raw[-2]).normalized() * k, level(end) + 0.02 * k) for k in (15, 60)]
    lane = [(path[0] + d * 25, 9.0), (path[0] + d * 8, 8.55)] + [(p, level(along[k])) for k, p in enumerate(raw[:5])] + [(raw[5], 0.06), (raw[5] + turn * 2.9, 0)]
    for near, far, m, lift in ((-0.4, 1.1, earth, 0), (0.9, 7.2, asphalt, 0.02), (1.15, 1.27, paint, 0.025), (6.6, 6.72, paint, 0.025), (7.2, 40, field, -0.05)):
        strip(road, near, far, m, lift)
    sheet([[(u, v, -0.03) for v in (-32, -20)] for u in (29.6, 52)], earth)  # where the lane meets the road
    strip(lane, -0.4, 5.2, track, 0.012, 12)
    strip(lane, 5.1, 40, field)

    def nearest(p):
        best = None
        for k, (a, b) in enumerate(zip(path, path[1:])):
            s = b - a
            f = min(1, max(0, (p - a).dot(s) / s.length_squared))
            far = (p - a - s * f).length
            if best is None or far < best[0]:
                best = far, k, f, s.x * (p.y - a.y) - s.y * (p.x - a.x)
        return best

    def land(x, y):
        """Height of the garden. It rises from the wall to the terraces, and stays under the floors."""
        far, k, f, side = nearest(Vector((x, y)))
        base = level(along[k] + f * (along[k + 1] - along[k]))
        if side > 0 or far < 0.25:
            return base - 1.5
        z = base + 0.75 + 0.12 * min(far, 30) + 0.1 * noise.noise((x * 0.6, y * 0.6, 0))
        if -25.4 < x < 13.7 and 0.2 < y < 25:
            return -1
        return min(z, FLOOR - 2.35 + 2.2 * smooth(15, 22, x) if y < 12.3 else FLOOR - 0.12 + 1.9 * smooth(25, 26, y) - 0.1 * smooth(18, 26, x))
    step = 0.6
    sheet([[(-75 + i * step, -23 + k * step, land(-75 + i * step, -23 + k * step)) for k in range(125)] for i in range(180)], earth, True)
    sheet([[(u, v, FLOOR - 0.05 - 0.1 * smooth(18, 26, u)) for v in (12.5, 25.5)] for u in (9, 18, 20, 22, 24, 26)], r.mat('yard', (0.42, 0.42, 0.41), 0.9))
    # Walls under the pool and the terrace down to the land
    for u0, v0, u1, v1, z0, z1 in ((-25.6, 0.05, 0, 10, 0, FLOOR - 3.3), (0, 0.85, 13.75, 12.3, 0, FLOOR - 4.2), (0, 0.1, 0.21, 1, 0, FLOOR - 3.35), (0, 0.8, 6.8, 1.6, 0, FLOOR - 3.35),
                                   (-24.25, 1.02, -19.3, 10, 0, FLOOR - 1.04), (-25.53, 2.12, -24.25, 10, 0, FLOOR - 1.04)):
        block(Vector((u1, v0)), Vector((u0, v0)), 0, v1 - v0, z0, z1, r.mats['plaster'])
    bush(Vector((22.5, -14.7)), land(22.5, -14.7) - 0.3, 2.9, 72, 2.2)  # the tree on the corner stays
    for u, v, size, seed in ((-22, -8.5, 1.6, 71), (12, -10.5, 1.5, 73), (24, -3, 1.4, 74)):
        bush(Vector((u, v)), land(u, v) - 0.1, size, seed)
    # The old wall and the trees on the other side of the lane, and the hills behind the house
    for z in (0.12, 0.32, 0.52, 0.72):
        t = 0
        while t < corner - 3:
            w = rnd.uniform(0.25, 0.5)
            p, e = at(t + w / 2)
            rock(p + Vector((-e.y, e.x)) * 5.4, level(t) + z, (w * 1.15, 0.45, 0.25), math.atan2(e.y, e.x))
            t += w
    q = random.Random(4)
    for k in range(16):
        t = q.uniform(0, corner - 4)
        p, e = at(t)
        bush(p + Vector((-e.y, e.x)) * q.uniform(8.5, 24), level(t) + 0.1, q.uniform(1.2, 2.0), 300 + k, 0.5)

    def hill(u, v):
        return 10.6 + (v - 45) * 0.28 + 12 * noise.noise((u * 0.012, v * 0.012, 3)) * smooth(0, 60, v - 45) + 2 * noise.noise((u * 0.07, v * 0.07, 1))
    sheet([[(u, v, hill(u, v)) for v in range(45, 240, 3)] for u in range(-160, 200, 3)], scrub, True)
    for i in range(150):
        u, v = q.uniform(-90, 90), q.uniform(48, 150)
        bush(Vector((u, v)), hill(u, v) - 0.3, q.uniform(1.3, 2.7), i, 0.22)
    to_house(r, made)
