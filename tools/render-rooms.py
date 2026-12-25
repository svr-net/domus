"""Room renders for the specification, built to scale from config/house.json.

Needs Blender's Python module (pip install bpy). Run from the repository root:
    python tools/render-rooms.py [view ...] [--draft]
Views: living kitchen bedroom bathroom box

Room, window, door and furniture positions are read off drawing HL02. The ceiling
height is taken from the 3.10 m window openings. Finishes and furniture styles are invented.
Coordinates are plan units, as in house.json, with y pointing down the drawing.
"""
import json, math, os, random, sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

house = json.load(open('config/house.json'))
U = house['plan']['metresPerUnit']
H = 3.10
draft = '--draft' in sys.argv
views = [a for a in sys.argv[1:] if not a.startswith('--')] or ['living', 'kitchen', 'bedroom', 'bathroom', 'box']
WARM = (1.0, 0.80, 0.58)
mats = {}


def P(x, y, z=0.0):
    return Vector((x * U, -y * U, z))


def mat(name, color, rough=0.6, metal=0.0, emit=0.0, tex=None):
    if name in mats:
        return mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1)
        b.inputs['Emission Strength'].default_value = emit
    if tex:
        co = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        nt.links.new(co.outputs['Object'], mp.inputs['Vector'])
        if tex in ('tile', 'plank'):
            t = nt.nodes.new('ShaderNodeTexBrick')
            t.inputs['Scale'].default_value = 1
            w, h = (1.2, 0.6) if tex == 'tile' else (1.8, 0.16)
            t.inputs['Brick Width'].default_value = w
            t.inputs['Row Height'].default_value = h
            t.inputs['Mortar Size'].default_value = 0.002 if tex == 'tile' else 0.001
            k = 0.94 if tex == 'tile' else 0.75
            t.inputs['Color1'].default_value = (*color, 1)
            t.inputs['Color2'].default_value = (*[c * k for c in color], 1)
            t.inputs['Mortar'].default_value = (*[c * 0.6 for c in color], 1)
        else:  # wood grain
            t = nt.nodes.new('ShaderNodeTexNoise')
            mp.inputs['Scale'].default_value = (1.2, 14, 14) if tex == 'grain' else (14, 14, 0.9)
            t.inputs['Scale'].default_value = 1.6
            t.inputs['Detail'].default_value = 5
            r = nt.nodes.new('ShaderNodeValToRGB')
            r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = 0.3, 0.7
            r.color_ramp.elements[0].color = (*[c * 0.72 for c in color], 1)
            r.color_ramp.elements[1].color = (*color, 1)
            nt.links.new(t.outputs['Fac'], r.inputs['Fac'])
            nt.links.new(r.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        if tex in ('tile', 'plank'):
            nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    mats[name] = m
    return m


def glass():
    if 'glass' in mats:
        return mats['glass']
    m = bpy.data.materials.new('glass')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, mix = nt.nodes.new('ShaderNodeOutputMaterial'), nt.nodes.new('ShaderNodeMixShader')
    tr, gl, lw = (nt.nodes.new(n) for n in ('ShaderNodeBsdfTransparent', 'ShaderNodeBsdfGlossy', 'ShaderNodeLayerWeight'))
    # Reflection rises towards grazing angles. Unlike a Fresnel node this is the same on both faces.
    power, fr = nt.nodes.new('ShaderNodeMath'), nt.nodes.new('ShaderNodeMath')
    power.operation, fr.operation = 'POWER', 'MULTIPLY_ADD'
    power.inputs[1].default_value = 4
    fr.inputs[1].default_value, fr.inputs[2].default_value = 0.6, 0.03
    lw.inputs['Blend'].default_value = 0.5
    nt.links.new(lw.outputs['Facing'], power.inputs[0])
    nt.links.new(power.outputs[0], fr.inputs[0])
    tr.inputs['Color'].default_value = (0.93, 0.96, 0.95, 1)
    gl.inputs['Roughness'].default_value = 0.01
    nt.links.new(fr.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(gl.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    mats['glass'] = m
    return m


def mesh_box(a, b, m, bevel=0.0):
    """Box between two corners in metres."""
    lo = Vector(map(min, a, b))
    hi = Vector(map(max, a, b))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(lo + hi) / 2)
    o = bpy.context.object
    o.scale = [max(d, 1e-4) for d in hi - lo]
    bpy.ops.object.transform_apply(location=False, scale=True)
    if bevel:
        mod = o.modifiers.new('b', 'BEVEL')
        mod.width, mod.segments = bevel, 3
        for f in o.data.polygons:
            f.use_smooth = True
        o.modifiers.new('n', 'WEIGHTED_NORMAL')
    o.data.materials.append(m)
    return o


def box(x0, y0, x1, y1, z0, z1, m, bevel=0.0):
    return mesh_box(P(x0, y0, z0), P(x1, y1, z1), m, bevel)


def cyl(at, r, h, m, axis='Z', verts=48):
    rot = {'Z': (0, 0, 0), 'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=at, rotation=rot, vertices=verts)
    o = bpy.context.object
    bpy.ops.object.shade_smooth_by_angle(angle=0.7)
    o.data.materials.append(m)
    return o


def cable(points, r, m):
    c = bpy.data.curves.new('cable', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution = '3D', r, 6
    s = c.splines.new('NURBS')
    s.points.add(len(points) - 1)
    for p, q in zip(s.points, points):
        p.co = (*q, 1)
    s.use_endpoint_u, s.order_u = True, 3
    o = bpy.data.objects.new('cable', c)
    bpy.context.collection.objects.link(o)
    c.materials.append(m)


def materials():
    global wall, ceil, white, dark, oak, walnut, stone, sofa, cushion, linen, steel, floor, plank, bathfloor, ceramic, green, opal, alu
    wall = mat('wall', (0.78, 0.76, 0.72), 0.9)
    ceil = mat('ceiling', (0.86, 0.85, 0.83), 0.95)
    white = mat('white', (0.82, 0.81, 0.79), 0.4)
    dark = mat('dark', (0.03, 0.03, 0.032), 0.35, 0.3)
    oak = mat('oak', (0.50, 0.33, 0.19), 0.45, tex='upright')
    walnut = mat('walnut', (0.27, 0.15, 0.08), 0.4, tex='grain')
    stone = mat('stone', (0.70, 0.67, 0.62), 0.25)
    sofa = mat('sofa', (0.16, 0.18, 0.19), 0.95)
    cushion = mat('cushion', (0.33, 0.13, 0.06), 0.95)
    linen = mat('linen', (0.74, 0.70, 0.63), 0.95)
    steel = mat('steel', (0.62, 0.62, 0.62), 0.22, 1.0)
    alu = mat('alu', (0.75, 0.75, 0.75), 0.35, 1.0)
    floor = mat('floor', (0.50, 0.46, 0.40), 0.32, tex='tile')
    plank = mat('plank', (0.45, 0.30, 0.18), 0.4, tex='plank')
    bathfloor = mat('bathfloor', (0.42, 0.41, 0.39), 0.35, tex='tile')
    ceramic = mat('ceramic', (0.85, 0.85, 0.84), 0.12)
    green = mat('green', (0.06, 0.14, 0.05), 0.7)


def lit(name, lumens_per_metre, width, dim):
    return mat(f'{name}{dim}', WARM, emit=lumens_per_metre * dim / (width * math.pi * 683))


def line(circuit, dim):
    """Surface profile 30 x 22 mm on the ceiling with an opal face."""
    c = next(c for c in house['circuits'] if c['id'] == circuit)
    m = lit('line' + circuit, c['wattsPerMetre'] * 65, 0.026, dim)
    for (x0, y0), (x1, y1) in c['fixtures']:
        a, b = P(x0, y0, H), P(x1, y1, H)
        side = Vector((0, 1, 0)) if y0 == y1 else Vector((1, 0, 0))
        mesh_box(a - side * 0.015, b + side * 0.015 - Vector((0, 0, 0.018)), white)
        mesh_box(a - side * 0.013 - Vector((0, 0, 0.018)), b + side * 0.013 - Vector((0, 0, 0.023)), m)
    if 'feed' in c:
        (x0, y0), (x1, y1) = c['fixtures'][0]
        f = P(*c['feed'], H)
        along, across = (Vector((1, 0, 0)), Vector((0, 1, 0))) if y0 == y1 else (Vector((0, 1, 0)), Vector((1, 0, 0)))
        mesh_box(f - along * 0.13 + across * 0.016, f + along * 0.13 + across * 0.126 - Vector((0, 0, 0.06)), white, 0.004)


def window(x0, y0, x1, y1, z0=0.0, z1=H, panes=1):
    """Frame and glass in the plane of the wall. The long side gives the direction."""
    flat = abs(x1 - x0) > abs(y1 - y0)
    t = 1.6
    for i in range(panes):
        def at(k):
            return (x0 + (x1 - x0) * k, y0) if flat else (x0, y0 + (y1 - y0) * k)
        a, b = at(i / panes), at((i + 1) / panes)
        w, d = (2.6, t) if flat else (t, 2.6)
        for p, s in ((a, 1), (b, -1)):
            box(p[0], p[1], p[0] + (w * s if flat else d), p[1] + (d if flat else w * s) if not flat else p[1] + t, z0, z1, dark)
        for z, h in ((z0, 0.055), (z1 - 0.055, 0.055)):
            box(a[0], a[1], b[0] if flat else a[0] + t, b[1] if not flat else a[1] + t, z, z + h, dark)
        g = 0.8
        if flat:
            box(a[0], a[1] + g, b[0], a[1] + g + 0.05, z0, z1, glass())
        else:
            box(a[0] + g, a[1], a[0] + g + 0.05, b[1], z0, z1, glass())


def plate(x, y, gangs, face, z=1.1):
    """Wall plate, one 71 mm module per gang. face is the plan direction it looks to."""
    p = P(x, y, z)
    n = Vector((face[0], -face[1], 0))
    along = Vector((abs(n.y), abs(n.x), 0))
    w = 0.071 * gangs / 2 + 0.005
    mesh_box(p - along * w - Vector((0, 0, 0.04)), p + along * w + Vector((0, 0, 0.04)) + n * 0.009, white, 0.002)
    for i in range(gangs):
        c = p + along * ((i - (gangs - 1) / 2) * 0.071)
        mesh_box(c - along * 0.032 - Vector((0, 0, 0.032)), c + along * 0.032 + Vector((0, 0, 0.032)) + n * 0.012, ceramic, 0.002)


def leg_table(x0, y0, x1, y1, h, top, thick=0.035, leg=2.2):
    box(x0, y0, x1, y1, h - thick, h, top, 0.004)
    for x in (x0 + 2, x1 - 2 - leg):
        for y in (y0 + 2, y1 - 2 - leg):
            box(x, y, x + leg, y + leg, 0, h - thick, dark)


def chair(x, y, face):
    """Dining chair with its back away from face."""
    s = 10.5
    box(x - s, y - s, x + s, y + s, 0.42, 0.48, linen, 0.015)
    fx, fy = face
    if fx:
        bx = x - fx * s
        box(bx, y - s, bx + fx * 2, y + s, 0.52, 0.82, linen, 0.015)
    else:
        by = y - fy * s
        box(x - s, by, x + s, by + fy * 2, 0.52, 0.82, linen, 0.015)
    for i in (-1, 1):
        for j in (-1, 1):
            tall = 0.6 if (fx and i == -fx) or (fy and j == -fy) else 0.42
            cyl(P(x + i * 9.3, y + j * 9.3, tall / 2), 0.012, tall, dark)


def plant(x, y, h=1.5):
    cyl(P(x, y, 0.19), 0.17, 0.38, stone)
    rnd = random.Random(4)
    for _ in range(34):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(0.12, 0.42)
        top = P(x, y, rnd.uniform(0.75, h)) + Vector((math.cos(a) * r, math.sin(a) * r, 0))
        cable([P(x, y, 0.38), P(x, y, 0.38).lerp(top, 0.6) + Vector((0, 0, 0.12)), top], 0.004, green)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=16, ring_count=8, location=top, rotation=(rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), a))
        o = bpy.context.object
        o.scale = (0.13, 0.05, 0.006)
        o.data.materials.append(green)


def shell(x0, y0, x1, y1, fl):
    box(x0 - 14, y0 - 14, x1 + 14, y1 + 14, -0.05, 0, fl)
    box(x0 - 14, y0 - 14, x1 + 14, y1 + 14, H, H + 0.1, ceil)
    box(x0 - 900, y0 - 900, x1 + 900, y1 + 900, -0.4, -0.12, mat('ground', (0.10, 0.11, 0.08), 1))


def living_kitchen():
    shell(835, 433, 1197, 812, floor)
    T = 8
    # North wall with the 5.60 m opening
    box(820, 433 - T, 869, 433, 0, H, wall)
    box(1134, 433 - T, 1176, 433, 0, H, wall)
    window(869, 426, 1134, 426, panes=2)
    # West: picture window, wall, corridor opening, cabinet
    box(835 - T, 520, 835, 547, 0, H, wall)
    window(829, 433, 829, 520)
    box(835 - T, 655, 838, 662, 0, H, wall)
    box(810, 662, 838, 746, 0, H, oak)
    box(835 - T, 746, 835, 796, 0, H, wall)
    box(700, 547, 835, 547 + 2, 0, H, wall)
    box(700, 655, 835, 657, 0, H, wall)
    box(698, 547, 700, 657, 0, H, wall)
    box(700, 540, 835, 660, -0.05, 0, floor)
    box(700, 540, 835, 660, H, H + 0.1, ceil)
    # South: entrance glazing, column, kitchen wall with window over the worktop
    window(835, 788, 942, 788, panes=2)
    box(942, 760, 959, 820, 0, H, wall)
    box(959, 812, 1017, 820, 0, H, wall)
    box(1112, 812, 1205, 820, 0, H, wall)
    box(1017, 812, 1112, 820, 0, 1.38, wall)
    box(1017, 812, 1112, 820, 2.35, H, wall)
    window(1017, 814, 1112, 814, 1.38, 2.35, panes=2)
    # East
    box(1168, 433, 1176, 532, 0, H, wall)
    box(1168, 570, 1176, 606, 0, H, wall)
    window(1172, 532, 1172, 570)
    box(1168, 655, 1205, 672, 0, H, wall)
    box(1197, 672, 1205, 820, 0, H, wall)
    box(1255, 600, 1262, 660, 0, H, wall)
    box(1168, 600, 1260, 606, 0, H, wall)
    # Kitchen
    for i in range(5):
        box(1169, 672 + i * 28 + 0.15, 1197, 672 + (i + 1) * 28 - 0.15, 0.08, H - 0.12, oak)
    box(1169.5, 672, 1197, 812, 0, H, dark)
    box(1168.6, 742, 1169.2, 766, 0.95, 1.5, dark, 0.004)
    box(959.5, 783, 986.5, 812, 0.05, 2.35, oak, 0.003)
    box(959, 785, 986, 812, 2.35, H, wall)
    for i in range(6):
        w = (1168.5 - 987) / 6
        box(987 + i * w + 0.12, 785.5, 987 + (i + 1) * w - 0.12, 812, 0.1, 0.87, oak, 0.002)
    box(987, 788, 1168.5, 812, 0, 0.87, dark)
    box(987, 784.5, 1168.5, 812, 0.88, 0.91, stone, 0.002)
    box(987, 811.4, 1168.5, 812, 0.91, 1.36, stone)
    box(987, 805.5, 1121, 812, 1.36, 1.39, oak)
    box(986.9, 807, 1120.1, 808, 1.352, 1.36, lit('worktop', 1290, 0.021, 0.7))
    for i in range(2):
        box(1121 + i * 23.9 + 0.1, 795, 1121 + (i + 1) * 23.9 - 0.1, 812, 1.39, 2.35, oak, 0.002)
    cable([P(1066, 806, 0.91), P(1066, 806, 1.25), P(1066, 801, 1.30), P(1066, 797, 1.24), P(1066, 797, 1.18)], 0.011, steel)
    box(1048, 788, 1084, 803, 0.9, 0.913, steel, 0.003)
    # Island: 3.0 x 1.3 m, strip under the top on all sides
    box(1000, 681, 1128, 727, 0, 0.86, oak, 0.003)
    box(994.7, 670, 1133, 730, 0.88, 0.92, stone, 0.004)
    box(998, 673, 1130, 727.2, 0.86, 0.88, dark)
    m = lit('island', 936, 0.02, 0.45)
    for a in ((996.5, 671.6, 1131.2, 672.6), (996.5, 727.4, 1131.2, 728.4), (996.5, 671.6, 997.5, 728.4), (1130.2, 671.6, 1131.2, 728.4)):
        box(*a, 0.868, 0.879, m)
    box(1044, 703, 1084, 725, 0.92, 0.924, dark, 0.002)
    for x in (1022.5, 1050.5, 1077.5, 1105):
        cyl(P(x, 660, 0.66), 0.18, 0.05, cushion)
        cyl(P(x, 660, 0.33), 0.018, 0.64, dark)
        cyl(P(x, 660, 0.01), 0.17, 0.02, dark)
    cyl(P(1018, 712, 0.97), 0.15, 0.09, walnut)
    # Dining
    leg_table(1061, 491, 1103, 605, 0.75, walnut)
    for y in (516, 548, 580):
        chair(1052, y, (1, 0))
        chair(1112, y, (-1, 0))
    chair(1082, 482, (0, 1))
    chair(1082, 614, (0, -1))
    cyl(P(1082, 535, 0.82), 0.09, 0.14, ceramic)
    cyl(P(1082, 562, 0.77), 0.16, 0.035, stone)
    # Lounge
    box(872, 500, 1006, 628, 0, 0.012, mat('rug', (0.42, 0.38, 0.32), 1))
    for a in ((883, 585, 923, 624), (923, 585, 963.5, 624), (964, 585, 1004, 624), (964, 550, 1004, 585), (964, 489, 1004, 550)):
        box(*a, 0.12, 0.42, sofa, 0.04)
    box(883, 614, 1004, 625, 0.12, 0.74, sofa, 0.05)
    box(994, 489, 1005, 620, 0.12, 0.74, sofa, 0.05)
    box(905, 603, 925, 612, 0.43, 0.76, cushion, 0.05)
    box(984, 510, 993, 531, 0.43, 0.76, cushion, 0.05)
    leg_table(900, 519, 947, 566, 0.36, walnut)
    cyl(P(915, 535, 0.39), 0.13, 0.05, ceramic)
    box(835, 434, 849, 565, 0.12, 0.45, oak, 0.004)
    for x in (883, 915):
        cyl(P(x, 477, 0.2), 0.26, 0.4, linen)
    box(1150, 434, 1168, 527, 0.12, 0.8, oak, 0.004)
    cyl(P(1159, 500, 0.95), 0.08, 0.3, ceramic)
    plant(858, 580)
    # Buttons
    plate(951, 760, 3, (0, -1))
    plate(1182, 655, 3, (0, -1))
    plate(942, 772, 4, (-1, 0))
    for c, d in (('52.1', 0.8), ('52.2', 0.8), ('52.3', 0.8), ('51.1', 0.8), ('53.1', 0.5)):
        line(c, d)


def bed_bath(door_open):
    shell(107, 431, 333, 822, plank)
    T = 7
    box(100, 431 - T, 158, 431, 0, H, wall)
    box(309, 431 - T, 340, 431, 0, H, wall)
    window(158, 425, 309, 425, panes=2)
    # Wardrobe wall
    for i in range(8):
        w = 225 / 8
        box(107, 431 + i * w + 0.15, 134.5, 431 + (i + 1) * w - 0.15, 0.06, H - 0.1, oak)
    box(107, 431, 134, 656, 0, H, dark)
    # East wall with window and the room door
    box(333, 431, 340, 452, 0, H, wall)
    window(336, 452, 336, 489)
    box(333, 489, 340, 822, 0, H, wall)
    box(332.4, 612, 333, 655, 0, 2.35, white, 0.003)
    # Wall to the bathroom, door 0.90 x 2.35 standing open
    box(134, 656, 212, 662, 0, H, wall)
    box(255, 656, 334, 662, 0, H, wall)
    box(212, 656, 255, 662, 2.35, H, wall)
    if door_open:
        box(252.6, 662, 254.4, 703, 0, 2.34, white, 0.003)
    else:
        box(212, 659, 255, 661, 0, 2.34, white, 0.003)
        cyl(P(217, 664, 1.0), 0.01, 0.13, steel, 'X')
    # Bed
    box(191, 505, 276, 597, 0.1, 0.32, walnut, 0.01)
    box(192, 506, 275, 596, 0.32, 0.55, white, 0.05)
    box(189.5, 503.5, 277.5, 570, 0.36, 0.6, linen, 0.05)
    box(189.3, 503.3, 277.7, 525, 0.37, 0.62, cushion, 0.05)
    for x in (197, 236):
        box(x, 574, x + 34, 594, 0.56, 0.74, white, 0.07)
    box(167, 597, 300, 601, 0, 1.1, oak, 0.004)
    for x in (168, 278):
        box(x, 578, x + 21, 597, 0.3, 0.52, walnut, 0.004)
    cyl(P(178, 588, 0.60), 0.05, 0.16, ceramic)
    plate(182, 597, 3, (0, -1), 0.8)
    plate(285, 597, 3, (0, -1), 0.8)
    plate(204, 656, 3, (0, -1))
    # Bathroom
    box(134, 662, 333, 822, 0, 0.004, bathfloor)
    box(127, 656, 134, 697, 0, H, wall)
    box(127, 726, 134, 829, 0, H, wall)
    window(130, 697, 130, 726)
    tile = mat('walltile', (0.60, 0.56, 0.50), 0.3, tex='tile')
    box(134, 822, 160, 829, 0, H, wall)
    box(179, 822, 289, 829, 0, H, tile)
    box(306, 822, 334, 829, 0, H, wall)
    window(160, 824, 179, 824)
    window(289, 824, 306, 824)
    for a, b in ((134, 151), (316, 333)):
        box(a, 770, b, 775, 0, H, wall)
        box(a if a == 134 else a + 1, 775, b if a != 134 else b - 1, 821, 0.05, H - 0.1, oak, 0.003)
    box(189, 772, 279, 772.6, 0.0, 2.1, glass())
    box(189, 771.7, 279, 772.9, 2.09, 2.11, dark)
    for x in (211, 256):
        cable([P(x, 822, 2.15), P(x, 805, 2.17)], 0.011, steel)
        cyl(P(x, 804, 2.14), 0.12, 0.012, steel)
        box(x - 4, 819, x + 4, 822, 1.05, 1.09, steel, 0.006)
    # Bath: outer block with the inside cut out
    tub = box(194, 735, 274, 770, 0, 0.58, ceramic, 0.02)
    cut = box(197, 738, 271, 767, 0.16, 0.9, ceramic, 0.05)
    mod = tub.modifiers.new('c', 'BOOLEAN')
    mod.object, mod.operation = cut, 'DIFFERENCE'
    cut.hide_render = True
    cable([P(234, 770.5, 0.58), P(234, 770.5, 0.85), P(234, 766, 0.9), P(234, 760, 0.84)], 0.012, steel)
    for c, x0, x1 in (('55.3', 144, 200), ('55.7', 267, 323)):
        box(x0, 663, x1, 684, 0.45, 0.85, oak, 0.004)
        box(x0, 663, x1, 684.5, 0.85, 0.88, stone, 0.002)
        cyl(P((x0 + x1) / 2, 674, 0.93), 0.2, 0.11, ceramic)
        box(x0, 662, x1, 663.4, 1.1, 2.1, mat('mirror', (0.9, 0.9, 0.9), 0.02, 1.0))
        box(x0, 662, x1, 663.2, 2.10, 2.125, lit('mirrorstrip', 1290, 0.025, 0.8))
    for x in (134.4, 331.7):
        for i in range(9):
            cyl(P(x + 0.7, 751.5, 0.9 + i * 0.07), 0.011, 0.4, steel, 'Y')
    plate(262, 656, 2, (0, -1), 1.1)
    for c, d in (('55.1', 0.8), ('55.4', 0.9), ('55.5', 0.9)):
        line(c, d)


def open_box():
    """Close-up of one ceiling box, seen from below, with its cover off."""
    W = Vector((0, 0, 1))
    grey = mat('driver', (0.55, 0.56, 0.58), 0.35, 0.8)
    yellow = mat('yellow', (0.9, 0.62, 0.02), 0.4)
    grn = mat('terminal', (0.02, 0.30, 0.06), 0.4)
    blk = mat('cable', (0.015, 0.015, 0.015), 0.5)
    red = mat('red', (0.5, 0.02, 0.02), 0.5)
    label = mat('label', (0.8, 0.8, 0.8), 0.5)
    mesh_box((-2, -2, 0), (2, 2, 0.02), ceil)
    m = lit('detail', 1290, 0.026, 0.05)
    mesh_box((-2, -0.103, 0), (2, -0.073, -0.018), white)
    mesh_box((-2, -0.101, -0.018), (2, -0.075, -0.023), m)
    # Tray, 260 x 110 x 60 mm
    t = 0.0025
    mesh_box((-0.13, -0.055, 0), (0.13, 0.055, -t), white)
    for a, b in (((-0.13, -0.055, 0), (0.13, -0.055 + t, -0.057)), ((-0.13, 0.055 - t, 0), (0.13, 0.055, -0.057)),
                 ((-0.13, -0.055, 0), (-0.13 + t, 0.055, -0.057)), ((0.13 - t, -0.055, 0), (0.13, 0.055, -0.057))):
        mesh_box(a, b, white)
    # Existing light point, with its cable
    cyl((-0.110, 0.034, -0.0035), 0.013, 0.003, mat('hole', (0.02, 0.02, 0.02), 0.9))
    cable([(-0.110, 0.034, 0), (-0.110, 0.034, -0.02), (-0.112, 0.01, -0.026), (-0.100, 0.0, -0.022), (-0.082, 0.0, -0.020)], 0.0035, blk)
    # Driver, 140 x 63 x 32 mm
    mesh_box((-0.085, -0.038, -0.003), (0.055, 0.025, -0.035), grey, 0.003)
    mesh_box((-0.072, -0.030, -0.035), (0.042, 0.017, -0.0354), label)
    mesh_box((-0.070, -0.028, -0.0354), (-0.052, 0.015, -0.0357), dark)
    mesh_box((0.022, -0.028, -0.0354), (0.040, 0.015, -0.0357), dark)
    # Controller, 42 x 37 x 12 mm
    mesh_box((0.076, -0.024, -0.010), (0.118, 0.013, -0.022), yellow, 0.002)
    mesh_box((0.079, -0.029, -0.010), (0.115, -0.020, -0.020), grn, 0.001)
    for i, k in enumerate((red, blk)):
        d = i * 0.005
        cable([(0.055, 0.002 - d, -0.018), (0.064, 0.002 - d, -0.020), (0.069, -0.030 - d / 2, -0.020), (0.082 + d, -0.040, -0.018), (0.083 + d, -0.028, -0.016)], 0.0014, k)
        cable([(0.106 + d, -0.028, -0.016), (0.106 + d, -0.040, -0.018), (0.108 + d, -0.052, -0.014), (0.108 + d, -0.075, -0.010)], 0.0014, k)
    bpy.ops.object.light_add(type='AREA', location=(-0.5, 0.7, -0.8), rotation=(math.radians(-140), 0, math.radians(35)))
    k = bpy.context.object.data
    k.energy, k.size, k.color = 1.1, 0.8, (1, 0.95, 0.88)
    return {
        'light point': (-0.110, 0.034, -0.01), 'driver': (-0.015, 0.0, -0.036), 'controller': (0.097, 0.0, -0.023),
        'line': (-0.13, -0.088, -0.023),
    }


CAMERAS = {  # position, target (plan units and metres), lens
    'living': ((1160, 652, 1.55), (935, 455, 1.55), 17),
    'kitchen': ((862, 590, 1.6), (1095, 765, 1.45), 18),
    'bedroom': ((327, 437, 1.55), (185, 615, 1.5), 17),
    'bathroom': ((325, 764, 1.6), (178, 672, 1.42), 15),
}


def setup(view):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats.clear()
    materials()
    sc = bpy.context.scene
    points = {}
    cam = bpy.data.cameras.new('cam')
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    if view == 'box':
        points = open_box()
        pos, aim, cam.lens = Vector((-0.03, 0.20, -0.52)), Vector((-0.005, -0.018, -0.02)), 48
        sky, power = (0.9, 0.95, 1), 0.06
        sc.view_settings.exposure = 2.2
    else:
        living_kitchen() if view in ('living', 'kitchen') else bed_bath(view == 'bedroom')
        a, b, cam.lens = CAMERAS[view]
        pos, aim = P(*a), P(*b)
        sky, power = (0.10, 0.20, 0.45), 0.018
        sc.view_settings.exposure = 3.4 if view == 'bathroom' else 3.9
    cam.clip_start = 0.02
    co.location = pos
    co.rotation_euler = (aim - pos).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*sky, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = power
    sc.world = w
    r = sc.render
    r.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24 if draft else 72
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    r.resolution_x, r.resolution_y = (640, 400) if draft else (1440, 900)
    r.image_settings.file_format = 'JPEG'
    r.image_settings.quality = 88
    r.filepath = f'/tmp/draft-{view}.jpg' if draft else os.path.abspath(f'docs/images/render-{view}.jpg')
    bpy.context.view_layer.update()
    if points:
        spots = {k: [round(v, 4) for v in (lambda c: (c.x, 1 - c.y))(world_to_camera_view(sc, co, Vector(p)))] for k, p in points.items()}
        print('POINTS', json.dumps(spots))
    bpy.ops.render.render(write_still=True)


for v in views:
    setup(v)
