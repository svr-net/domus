"""The timber pergola on the terrace at bedroom 1, in plan units (metres for heights).

The back beam is in two pieces: one between the two concrete pillars, tight under the concrete beam, and one from the corner pillar to the
outer end at the same height. The roof slopes down from there to one deep beam in front, which needs no post in the middle. The rafters hang
in steel shoes between the two beams. The two in line with the pillars end on them.
"""
import math

import bpy

X0, X1 = -72, 345  # outer ends. The end wall is at -85 in the drone photos
PILLARS = (123.6, 136), (333.8, 346.2)
FACE = 316  # front of the pillars
FRONT, BACK = 92, 322.1  # middle of the two lines of beams
OUTER, RIGHT = -64.5, 340  # middle of the posts at both ends
CLEAR = 2.50  # height to walk under in front, level with the top of the sliding doors
TOP = 3.415  # of the back beam. The concrete beam above it starts at 3.42
LOW = TOP - 0.24  # underside of the back beam
START, END = FRONT + 3.3, BACK - 3.3  # the rafters run between the beams
RAFTERS = [OUTER + (129.8 - OUTER) / 7 * k for k in range(7)] + [129.8 + (RIGHT - 129.8) / 7 * k for k in range(8)]
RAFTERS[0] -= 3.5
STRIPS, WIDE = 6, 34.3  # cloth strips, 73 cm wide


def wood(r, axis):
    m = r.mat(f'pergola {axis}', (0.155, 0.074, 0.038), 0.6, tex='upright')
    for n in m.node_tree.nodes:
        if n.type == 'MAPPING':
            n.inputs['Scale'].default_value = tuple(1.1 if a == axis else 18 for a in 'xyz')
        if n.type == 'VALTORGB':
            n.color_ramp.elements[0].color, n.color_ramp.elements[1].color = (0.045, 0.020, 0.010, 1), (0.155, 0.074, 0.038, 1)
    return m


def cloth():
    m = bpy.data.materials.new('woven cloth')
    m.use_nodes = True
    nt = m.node_tree
    b, colour = nt.nodes['Principled BSDF'], (0.90, 0.87, 0.80, 1)
    b.inputs['Base Color'].default_value, b.inputs['Roughness'].default_value = colour, 0.95
    through, mix = nt.nodes.new('ShaderNodeBsdfTranslucent'), nt.nodes.new('ShaderNodeMixShader')
    through.inputs['Color'].default_value, mix.inputs[0].default_value = colour, 0.16
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    for a, k in ((b, 1), (through, 2)):
        nt.links.new(a.outputs[0], mix.inputs[k])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


def mesh(r, name, v, f, m, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(r.P(*p)) for p in v], [], f)
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    bpy.context.collection.objects.link(bpy.data.objects.new(name, me))


def high(y):
    """Top of the rafters: from just under the top of the front beam to just under the top of the back beam."""
    return CLEAR + 0.355 + (TOP - 0.005 - CLEAR - 0.355) * (y - START) / (END - START)


def rod(r, a, b, radius, m):
    a, b = r.P(*a), r.P(*b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=radius, depth=(b - a).length, location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    o.data.materials.append(m)


def build(r, seats=False):
    along, across, up = (wood(r, a) for a in 'xyz')
    box, plate = r.box, r.mat('pergola steel', (0.02, 0.018, 0.016), 0.5, 0.6)
    half = 1.65  # rafters 7 x 14.5 cm
    for x, y, z in ((OUTER, FRONT, CLEAR), (RIGHT, FRONT, CLEAR), (OUTER, BACK, LOW)):
        box(x - 3.3, y - 3.3, x + 3.3, y + 3.3, 0.012, z, up, 0.008)
        box(x - 5.5, y - 5.5, x + 5.5, y + 5.5, 0, 0.012, plate)
    box(X0, FRONT - 3.3, X1, FRONT + 3.3, CLEAR, CLEAR + 0.36, along, 0.008)
    for a, b in ((X0, PILLARS[0][0]), (PILLARS[0][1], PILLARS[1][0])):
        box(a, BACK - 3.3, b, BACK + 3.3, LOW, TOP, along, 0.008)
    for x, side in ((PILLARS[0][0], -1), (PILLARS[0][1], 1), (PILLARS[1][0], -1)):  # steel shoes on the sides of the pillars
        box(min(x, x + side * 0.5), BACK - 4.2, max(x, x + side * 0.5), BACK + 8, LOW - 0.01, TOP, plate)
    for k, x in enumerate(RAFTERS):
        end = FACE if k in (7, 14) else END
        v = [(x + s * half, y, high(y) - d) for y in (START, end) for d in (0, 0.145) for s in (-1, 1)]
        mesh(r, 'rafter', v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], across, False)
        for a, b in ((START, START + 4), (end - 4, end)):
            z = min(high(a), high(b)) - 0.151
            box(x - half - 0.3, a, x + half + 0.3, b, z, z + 0.10, plate)
    for a, b in ((129.8, 336), (RIGHT, 134), (OUTER, 126), (129.8, OUTER)):  # two crosses of thin steel rods on top of the rafters
        rod(r, (a, FRONT + 4, high(FRONT + 4) + 0.012), (b, FACE - 1, high(FACE - 1) + 0.008), 0.006, plate)
    m = cloth()
    for s in range(STRIPS):
        y, pts = FRONT + 5 + s * (WIDE + 1.9), []
        for k, x in enumerate(RAFTERS):
            z = 0.006 if (k + s) % 2 else -0.151  # over or under the rafter, from its top
            if pts:
                xp, zp = pts[-1]
                for i in range(1, 8):
                    f = i / 8
                    pts.append((xp + (x - half - 0.3 - xp) * f, zp + (z - zp) * f - 0.02 * 4 * f * (1 - f)))
            pts += [(x - half - 0.3, z), (x + half + 0.3, z)]
        v = [(x, y + WIDE * c / 4, high(y + WIDE * c / 4) + z - 0.006 * math.sin(c * math.pi / 4) * (0 < i < len(pts) - 1)) for i, (x, z) in enumerate(pts) for c in range(5)]
        mesh(r, 'strip', v, [(i * 5 + c, i * 5 + c + 1, i * 5 + c + 6, i * 5 + c + 5) for i in range(len(pts) - 1) for c in range(4)], m)
    if seats:  # an example, at the outer end, clear of the view from the bedroom
        base, pad, dark = r.mat('seat base', (0.50, 0.49, 0.46), 0.8), r.mat('seat cushion', (0.72, 0.70, 0.65), 0.95), plate
        for a in ((-56, 170, -18, 290), (-18, 170, 84, 208)):
            box(*a, 0.06, 0.24, base)
        for k in range(3):
            box(-44, 171 + 40 * k, -18, 209 + 40 * k, 0.24, 0.42, pad, 0.03)
            box(-55, 171 + 40 * k, -44, 209 + 40 * k, 0.30, 0.78, pad, 0.03)
        for k in range(2):
            box(-17 + 51 * k, 182, 33 + 51 * k, 208, 0.24, 0.42, pad, 0.03)
            box(-17 + 51 * k, 171, 33 + 51 * k, 182, 0.30, 0.78, pad, 0.03)
        box(6, 228, 52, 264, 0.30, 0.34, r.mat('seat table', (0.30, 0.18, 0.10), 0.5), 0.005)
        for x in (8, 48):
            for y in (230, 260):
                box(x, y, x + 2, y + 2, 0, 0.30, dark)
