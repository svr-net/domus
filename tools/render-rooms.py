"""Room renders for the specification, built to scale from config/house.json.

Needs Blender's Python module (pip install bpy). Run from the repository root:
    python tools/render-rooms.py [view ...] [--draft]
Views: living dining kitchen bedroom bathroom box pool terrace deck

Room, window, door and furniture positions are read off plan A2.1, heights off sections A2.4,
outside finishes off elevations A2.5, the terrace beams off roof plan A2.2 and the pool off
drawing G1. The size of the ceiling recesses, interior finishes, planting and furniture styles
are assumed. Coordinates are plan units, as in house.json, with y pointing down the drawing.
Heights are in metres above the finished ground floor, which is 0.15 m above level 0.00.
"""
import json, math, os, random, sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

house = json.load(open('config/house.json'))
U = house['plan']['metresPerUnit']
H = house['ceiling']['height']
BEAM, SOFFIT, TOP = 3.26, 3.30, 3.95  # front beam, veranda ceiling, top of the roof walls
OPENING, HEAD = 2.75, 2.95  # top of the glass, and of the roller shutter box above it
draft = '--draft' in sys.argv
views = [a for a in sys.argv[1:] if not a.startswith('--')] or ['living', 'dining', 'kitchen', 'bedroom', 'bathroom', 'box', 'pool', 'terrace', 'deck']
OUTSIDE = ('pool', 'terrace', 'deck')
outside = False
evening = False  # house lights dimmed for the evening
DECK = -0.90
WATER, BENCH, POOL = DECK - 0.15, DECK - 0.40, DECK - 1.55
DEEP = house['ceiling']['recessDepth']
WARM = (1.0, 0.80, 0.58)
WARMER = (1.0, 0.74, 0.48)  # 2700 K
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


def cladding():
    """Split local stone in uneven courses, for walls facing either way."""
    if 'cladding' in mats:
        return mats['cladding']
    m = mat('cladding', (0.36, 0.32, 0.26), 0.95)
    nt = m.node_tree
    new = nt.nodes.new
    co, sep, add, uv = new('ShaderNodeTexCoord'), new('ShaderNodeSeparateXYZ'), new('ShaderNodeMath'), new('ShaderNodeCombineXYZ')
    warp, mixv, brick, bump, tone = new('ShaderNodeTexNoise'), new('ShaderNodeVectorMath'), new('ShaderNodeTexBrick'), new('ShaderNodeBump'), new('ShaderNodeTexNoise')
    scale = new('ShaderNodeVectorMath')
    nt.links.new(co.outputs['Object'], sep.inputs[0])
    nt.links.new(sep.outputs['X'], add.inputs[0])
    nt.links.new(sep.outputs['Y'], add.inputs[1])
    nt.links.new(add.outputs[0], uv.inputs['X'])
    nt.links.new(sep.outputs['Z'], uv.inputs['Y'])
    warp.inputs['Scale'].default_value = 3.5
    nt.links.new(uv.outputs[0], warp.inputs['Vector'])
    scale.operation = 'SCALE'
    scale.inputs['Scale'].default_value = 0.07
    nt.links.new(warp.outputs['Color'], scale.inputs[0])
    nt.links.new(uv.outputs[0], mixv.inputs[0])
    nt.links.new(scale.outputs[0], mixv.inputs[1])
    brick.offset, brick.squash, brick.squash_frequency = 0.37, 1.7, 3
    for k, v in (('Scale', 1), ('Brick Width', 0.34), ('Row Height', 0.115), ('Mortar Size', 0.007), ('Mortar Smooth', 0.3), ('Bias', -0.1)):
        brick.inputs[k].default_value = v
    brick.inputs['Color1'].default_value = (0.42, 0.36, 0.28, 1)
    brick.inputs['Color2'].default_value = (0.21, 0.19, 0.17, 1)
    brick.inputs['Mortar'].default_value = (0.09, 0.08, 0.07, 1)
    nt.links.new(mixv.outputs[0], brick.inputs['Vector'])
    b = nt.nodes['Principled BSDF']
    nt.links.new(brick.outputs['Color'], b.inputs['Base Color'])
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 1.0, 0.03
    bump.invert = True
    nt.links.new(brick.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs[0], b.inputs['Normal'])
    nt.nodes.remove(tone)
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


def lit(name, lumens_per_metre, width, dim, color=WARM):
    return mat(f'{name}{dim}', color, emit=lumens_per_metre * dim / (width * math.pi * 683))


def line(circuit, dim):
    """Surface profile 30 x 22 mm on the ceiling with an opal face."""
    c = next(c for c in house['circuits'] if c['id'] == circuit)
    if evening:
        dim = min(dim, 0.15)
    if c.get('recess'):
        return ring(c, dim)
    m = lit('line' + circuit, c['wattsPerMetre'] * 70, 0.026, dim)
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


def ring(c, dim):
    """45 degree corner profile in the top corner of the recess, with the driver box at its edge."""
    s, z = 0.024, H + DEEP
    m = lit('line' + c['id'], c['wattsPerMetre'] * 70, s * 1.3, dim)
    pts = [P(*p, z) for p in c['fixtures'][0]]
    mid = sum(pts, Vector()) / len(pts)
    for a, b in zip(pts, pts[1:]):
        t = (b - a).normalized()
        n = Vector((-t.y, t.x, 0))
        n = n if n.dot(mid - a) > 0 else -n
        for k, material in ((1.0, white), (1.06, m)):
            low, side = Vector((0, 0, -s * k)), n * s * k
            v = [a, a + side, a + low, b, b + side, b + low]
            me = bpy.data.meshes.new('profile')
            me.from_pydata([tuple(p) for p in v], [], [(1, 4, 5, 2)] if material is m else [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (0, 2, 5, 3)])
            me.materials.append(material)
            bpy.context.collection.objects.link(bpy.data.objects.new('profile', me))
    x, y = c['feed']
    ys = [p[1] for p in c['fixtures'][0]]
    top = y - min(ys) < max(ys) - y
    edge = min(ys) + 2.5 if top else max(ys) - 2.5
    d = 1 if top else -1
    box(x - 7.5, edge, x + 7.5, edge + d * 4.6, z - 0.055, z, white, 0.004)
    # One straight run from the box past the light point, then across to the fan
    fan = min((f for f in house['circuits'] if f['kind'] == 'fan' and f['room'] == c['room']), key=lambda f: math.dist(f['fixtures'][0], c['feed']))
    fx, fy = fan['fixtures'][0]
    box(x - 0.4, edge, x + 0.4, fy, z - 0.01, z, white)
    box(x, fy - 0.4, fx, fy + 0.4, z - 0.01, z, white)


def fan(circuit, turn=0.3):
    """Three-blade fan, 132 cm across, blades 2.85 m above the floor."""
    c = next(c for c in house['circuits'] if c['id'] == circuit)
    p, z = P(*c['fixtures'][0]), 2.85
    blade = mat('blade', (0.52, 0.34, 0.18), 0.45, tex='grain')
    cyl(p + Vector((0, 0, H + DEEP - 0.035)), 0.065, 0.07, white)
    cyl(p + Vector((0, 0, (z + H + DEEP) / 2)), 0.011, H + DEEP - z, white)
    cyl(p + Vector((0, 0, z + 0.05)), 0.07, 0.11, white)
    cyl(p + Vector((0, 0, z - 0.012)), 0.075, 0.02, blade)
    shape = [(0.03, 0.045), (0.16, 0.040), (0.30, 0.062), (0.48, 0.066), (0.60, 0.055), (0.65, 0.030), (0.66, 0.0)]
    outline = shape + [(r, -w * 0.8) for r, w in reversed(shape[:-1])]
    for i in range(3):
        a = turn + i * 2.0944
        u, v = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        verts = [tuple(p + u * r + v * w + Vector((0, 0, z + w * 0.22 + dz))) for dz in (0.006, -0.006) for r, w in outline]
        k = len(outline)
        me = bpy.data.meshes.new('blade')
        me.from_pydata(verts, [], [tuple(range(k)), tuple(range(2 * k - 1, k - 1, -1))] + [(j, j + k, (j + 1) % k + k, (j + 1) % k) for j in range(k)])
        me.materials.append(blade)
        bpy.context.collection.objects.link(bpy.data.objects.new('blade', me))


def window(x0, y0, x1, y1, z0=0.0, z1=OPENING, panes=1, door=()):
    """Frame and glass in the plane of the wall. The long side gives the direction.

    panes is a number of equal panes or a list of their edges from 0 to 1. Panes listed in door are solid.
    """
    flat = abs(x1 - x0) > abs(y1 - y0)
    t = 1.6
    edges = [i / panes for i in range(panes + 1)] if isinstance(panes, int) else panes

    def at(k):
        return (x0 + (x1 - x0) * k, y0) if flat else (x0, y0 + (y1 - y0) * k)
    for i, (k0, k1) in enumerate(zip(edges, edges[1:])):
        a, b = at(k0), at(k1)
        for p, s in ((a, 1), (b, -1)):
            if flat:
                box(p[0], p[1], p[0] + 2.6 * s, p[1] + t, z0, z1, dark)
            else:
                box(p[0], p[1], p[0] + t, p[1] + 2.6 * s, z0, z1, dark)
        for z, h in ((z0, 0.055), (z1 - 0.055, 0.055)):
            box(a[0], a[1], b[0] if flat else a[0] + t, b[1] if not flat else a[1] + t, z, z + h, dark)
        g, w, m = (0.2, 1.2, dark) if i in door else (0.8, 0.05, glass())
        if flat:
            box(a[0], a[1] + g, b[0], a[1] + g + w, z0, z1, m)
        else:
            box(a[0] + g, a[1], a[0] + g + w, b[1], z0, z1, m)
    # Roller shutter box, and the strip of wall above it
    a, b = at(0), at(1)
    for lo, hi, m in ((z1, HEAD, dark), (HEAD, H, wall)):
        if flat:
            box(a[0], a[1], b[0], a[1] + 6.5, lo, hi, m)
        else:
            box(a[0], a[1], a[0] + 6, b[1], lo, hi, m)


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
    holes = [r['recess'] for r in house['rooms'] if 'recess' in r and x0 <= r['recess'][0][0] <= x1 and y0 <= r['recess'][0][1] <= y1]
    holes = [(h[0][0], h[0][1], h[2][0], h[2][1]) for h in holes]
    # Skylight over the bath, 1.0 x 1.0 m
    sky = [s for s in ((207.5, 711, 253.7, 757),) if x0 <= s[0] <= x1]
    xs = sorted({x0 - 14, x1 + 14, *(v for h in holes for v in (h[0], h[2])), *(v for h in sky for v in (h[0], h[2]))})
    ys = sorted({y0 - 14, y1 + 14, *(v for h in holes for v in (h[1], h[3])), *(v for h in sky for v in (h[1], h[3]))})
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(ys, ys[1:]):
            if not any(h[0] <= a and b <= h[2] and h[1] <= c and d <= h[3] for h in holes + sky):
                box(a, c, b, d, H, H + DEEP, ceil)
    if not sky:
        box(x0 - 14, y0 - 14, x1 + 14, y1 + 14, H + DEEP, H + DEEP + 0.1, ceil)
    for a, c, b, d in sky:
        for e in ((x0 - 14, y0 - 14, x1 + 14, c), (x0 - 14, d, x1 + 14, y1 + 14), (x0 - 14, c, a, d), (b, c, x1 + 14, d)):
            box(*e, H + DEEP, TOP - 0.02, ceil)
        box(a, c, b, d, TOP - 0.06, TOP - 0.05, glass())
        for e in ((a, c, a + 2, d), (b - 2, c, b, d), (a, c, b, c + 2), (a, d - 2, b, d)):
            box(*e, TOP - 0.08, TOP - 0.02, dark)
    if outside:
        return
    box(x0 - 900, y0 - 900, x1 + 900, y1 + 900, -0.4, -0.12, mat('ground', (0.10, 0.11, 0.08), 1))


def living_kitchen():
    shell(835, 433, 1197, 812, floor)
    T = 8
    # North wall with the 5.35 m opening
    box(820, 433 - T, 876, 433, 0, H, wall)
    box(1129, 433 - T, 1176, 433, 0, H, wall)
    window(876, 426, 1129, 426, panes=4)
    # West: picture window, wall, corridor opening, cabinet
    box(835 - T, 520, 835, 547, 0, H, wall)
    box(835 - T, 433, 835, 520, 0, 0.6, wall)
    window(829, 433, 829, 520, 0.6)
    box(835 - T, 655, 838, 662, 0, H, wall)
    box(810, 662, 838, 746, 0, H, oak)
    box(835 - T, 746, 835, 796, 0, H, wall)
    # The door to the entrance patio
    box(700, 540, 724, 547, 0, H, wall)
    box(809, 540, 835, 547, 0, H, wall)
    window(724, 540, 809, 540, door=(0,))
    box(730, 547, 731.2, 549, 0.75, 2.0, steel, 0.004)
    box(700, 655, 835, 657, 0, H, wall)
    box(698, 547, 700, 657, 0, H, wall)
    box(700, 540, 835, 660, -0.05, 0, floor)
    box(700, 540, 835, 660, H, H + 0.1, ceil)
    # South: entrance glazing, column, kitchen wall with window over the worktop
    window(835, 788, 942, 788, panes=[0, 0.26, 0.79, 1], door=(1,))
    box(911, 786, 912.5, 788, 0.75, 2.2, steel, 0.004)
    box(942, 760, 959, 820, 0, H, wall)
    box(959, 812, 1017, 820, 0, H, wall)
    box(1112, 812, 1205, 820, 0, H, wall)
    box(1017, 812, 1112, 820, 0, 1.15, wall)
    window(1017, 814, 1112, 814, 1.15, panes=[0, 0.26, 0.74, 1])
    # East
    box(1168, 433, 1176, 606, 0, H, wall)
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
    box(987, 811.4, 1121, 812, 0.91, 1.12, stone)
    box(1121, 811.4, 1168.5, 812, 0.91, 1.39, stone)
    # Shelf at window sill level, with the worktop strip under it
    box(987, 805.5, 1121, 814, 1.12, 1.15, oak)
    box(986.9, 807, 1120.1, 808, 1.112, 1.12, lit('worktop', 840, 0.021, 0.8))
    for i in range(2):
        box(1121 + i * 23.9 + 0.1, 795, 1121 + (i + 1) * 23.9 - 0.1, 812, 1.39, 2.35, oak, 0.002)
    cable([P(1066, 803, 0.91), P(1066, 803, 1.25), P(1066, 799, 1.30), P(1066, 795, 1.24), P(1066, 795, 1.18)], 0.011, steel)
    box(1048, 788, 1084, 801, 0.9, 0.913, steel, 0.003)
    # Island: 3.0 x 1.3 m, strip under the top on all sides
    box(1000, 681, 1128, 727, 0, 0.86, oak, 0.003)
    box(994.7, 670, 1133, 730, 0.88, 0.92, stone, 0.004)
    box(998, 673, 1130, 727.2, 0.86, 0.88, dark)
    m = lit('island', 840, 0.02, 0.45)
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
    living_lights()


def cove(x0, y0, x1, y1, inner, dim):
    """Plaster shelf along one side of the recess, level with the ceiling. The strip lies on it behind a 55 mm lip."""
    ix, iy = inner
    m = lit('cove', 1248, 0.010, dim, WARMER)
    d = 0.15 / U
    box(x0, y0, x1 + ix * d, y1 + iy * d, H, H + 0.010, ceil)
    box(x0 + ix * (d - 0.5), y0 + iy * (d - 0.5), x1 + ix * d, y1 + iy * d, H + 0.010, H + 0.055, ceil)
    box(x0 + ix * 2.2, y0 + iy * 2.2, x1 + ix * (2.2 + 0.47), y1 + iy * (2.2 + 0.47), H + 0.010, H + 0.013, m)


def curtain(x0, x1, y):
    """Linen curtain, drawn back, from ceiling to floor."""
    n = 160
    pts = [P(x0 + (x1 - x0) * i / n, y + 1.6 * math.sin(i / n * (x1 - x0) * 1.5)) for i in range(n + 1)]
    me = bpy.data.meshes.new('curtain')
    me.from_pydata([(*p.xy, z) for p in pts for z in (0.01, H - 0.01)], [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)])
    me.materials.append(linen)
    for p in me.polygons:
        p.use_smooth = True
    bpy.context.collection.objects.link(bpy.data.objects.new('curtain', me))


def dome(x, y, z, r, m, lamp):
    """Pendant shade, open below, with the lamp inside."""
    k, n = 12, 64
    ring_at = [(r * math.sin(i / k * math.pi / 2), z + r * 0.72 * math.cos(i / k * math.pi / 2)) for i in range(1, k + 1)]
    c = P(x, y)
    verts = [(c.x + a * math.cos(j / n * 6.28319), c.y + a * math.sin(j / n * 6.28319), h) for a, h in ring_at for j in range(n)]
    me = bpy.data.meshes.new('dome')
    me.from_pydata(verts, [], [tuple(range(n))] + [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(k - 1) for j in range(n)])
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('dome', me)
    bpy.context.collection.objects.link(o)
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness = 0.006
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.045, segments=24, ring_count=12, location=P(x, y, z + r * 0.36))
    bpy.context.object.data.materials.append(lamp)
    cyl(P(x, y, (z + r * 0.72 + H + DEEP) / 2), 0.003, H + DEEP - z - r * 0.72, dark)


def bulb(name, lumens, radius):
    return mat(name, WARMER, emit=lumens / (4 * math.pi * radius ** 2 * math.pi * 683))


def living_lights():
    """Hidden light on two sides, a lit wood wall, pendants over the table and light near the floor."""
    cove(870, 627, 1140, 627, (0, -1), 0.2)
    cove(870, 461, 870, 627 - 0.15 / U, (1, 0), 0.2)
    fan('F4', 0.5)
    fan('F5', 0.2)
    for c, d in (('51.1', 0.12 if evening else 0.5), ('53.1', 0.15)):
        line(c, d)
    # Pendants take the place of the dining fan
    clay = mat('clay', (0.20, 0.13, 0.10), 0.7)
    for y in (521, 575):
        dome(1082, y, 1.42, 0.24, clay, bulb('pendant', 1000, 0.045))
    box(1078, 515, 1086, 581, H + DEEP - 0.03, H + DEEP, white, 0.004)
    # Slatted oak on the dining end wall, lit from behind a pelmet
    box(1166.8, 434, 1168, 531.5, 0, H, dark)
    y = 434.2
    while y < 531:
        box(1165.4, y, 1166.8, y + 1.4, 0, H, oak)
        y += 2.0
    box(1159.6, 434, 1160.4, 531.5, H - 0.09, H, ceil)
    box(1162.6, 434.5, 1163.1, 531, H - 0.006, H - 0.003, lit('graze', 1248, 0.010, 0.45, WARMER))
    # Light under the window bench and the sideboard
    low = lit('low', 600, 0.010, 0.5, WARMER)
    box(844.6, 436, 845.1, 563, 0.113, 0.117, low)
    box(1153.6, 436, 1154.1, 525, 0.113, 0.117, low)
    # Lamps
    shade = mat('shade', (0.9, 0.62, 0.36), emit=0.55 / 683 * 60)
    cyl(P(866, 609, 1.42), 0.17, 0.26, shade)
    cyl(P(866, 609, 0.66), 0.009, 1.3, dark)
    cyl(P(866, 609, 0.01), 0.13, 0.02, dark)
    bpy.ops.object.light_add(type='POINT', location=P(866, 609, 1.25))
    k = bpy.context.object.data
    k.energy, k.color, k.shadow_soft_size = 500 / 683, WARMER, 0.05
    cyl(P(1159, 452, 0.98), 0.09, 0.2, shade)
    cyl(P(1159, 452, 0.84), 0.035, 0.08, ceramic)
    curtain(877, 902, 436)
    curtain(1103, 1128, 436)


def bed_bath(door_open):
    shell(107, 431, 333, 822, plank)
    T = 7
    box(100, 431 - T, 153, 431, 0, H, wall)
    box(297, 431 - T, 340, 431, 0, H, wall)
    window(153, 425, 297, 425, panes=2)
    box(100, 431, 107, 662, 0, H, wall)
    # Wardrobe on the east wall, 3.80 m
    for i in range(8):
        w = 175 / 8
        box(305, 431 + i * w + 0.15, 332, 431 + (i + 1) * w - 0.15, 0.06, H - 0.1, oak)
    box(305.5, 431, 333, 606, 0, H, dark)
    # East wall with the room door
    box(333, 431, 340, 822, 0, H, wall)
    box(332.4, 612, 333, 655, 0, 2.35, white, 0.003)
    # Wall to the bathroom, door 0.90 x 2.35 standing open
    box(107, 656, 212, 662, 0, H, wall)
    box(255, 656, 334, 662, 0, H, wall)
    box(212, 656, 255, 662, 2.35, H, wall)
    if door_open:
        box(252.6, 662, 254.4, 703, 0, 2.34, white, 0.003)
    else:
        box(212, 659, 255, 661, 0, 2.34, white, 0.003)
        cyl(P(217, 664, 1.0), 0.01, 0.13, steel, 'X')
    # Bed on the west wall, night tables, desk on the south wall
    box(107, 441, 110, 582, 0, 1.15, oak, 0.004)
    box(111, 465, 206, 558, 0.1, 0.32, walnut, 0.01)
    box(110.5, 466, 205, 557, 0.32, 0.55, white, 0.05)
    box(139, 463.5, 207, 559.5, 0.36, 0.6, linen, 0.05)
    box(180, 463.3, 207.4, 559.7, 0.37, 0.62, cushion, 0.05)
    for y in (470, 514):
        box(113, y, 133, y + 39, 0.56, 0.74, white, 0.07)
    for y in (442, 561):
        box(107.5, y, 129, y + 21, 0.3, 0.52, walnut, 0.004)
        cyl(P(118, y + 9, 0.60), 0.05, 0.16, ceramic)
    box(127.5, 634, 194, 656, 0.72, 0.75, walnut, 0.004)
    for x in (128, 192):
        box(x, 635, x + 1.5, 655, 0, 0.72, dark)
    cyl(P(161, 624, 0.44), 0.18, 0.05, cushion)
    cyl(P(161, 624, 0.22), 0.018, 0.42, dark)
    cyl(P(161, 624, 0.01), 0.16, 0.02, dark)
    cyl(P(182, 647, 0.86), 0.05, 0.22, ceramic)
    for y in (452, 571):
        plate(107, y, 1, (1, 0), 0.8)
    plate(204, 656, 3, (0, -1))
    # Bathroom
    box(134, 662, 333, 822, 0, 0.004, bathfloor)
    box(127, 656, 134, 697, 0, H, wall)
    box(127, 726, 134, 829, 0, H, wall)
    box(127, 697, 134, 726, 0, 0.45, wall)
    window(130, 697, 130, 726, 0.45)
    tile = mat('walltile', (0.60, 0.56, 0.50), 0.3, tex='tile')
    box(134, 822, 160, 829, 0, H, wall)
    box(179, 822, 289, 829, 0, H, tile)
    box(306, 822, 334, 829, 0, H, wall)
    for a, b in ((160, 179), (289, 306)):
        box(a, 822, b, 829, 0, 0.45, wall)
        window(a, 824, b, 824, 0.45)
    for a, b in ((134, 151), (316, 333)):
        box(a, 817, b, 822, 0, H, wall)
    box(186, 760.5, 274, 761.1, 0.0, 2.1, glass())
    box(186, 760.2, 274, 761.4, 2.09, 2.11, dark)
    for x in (235,):
        cable([P(x, 822, 2.15), P(x, 805, 2.17)], 0.011, steel)
        cyl(P(x, 804, 2.14), 0.12, 0.012, steel)
        box(x - 4, 819, x + 4, 822, 1.05, 1.09, steel, 0.006)
    # Bath: outer block with the inside cut out
    tub = box(191, 724, 269, 758, 0, 0.58, ceramic, 0.02)
    cut = box(194, 727, 266, 755, 0.16, 0.9, ceramic, 0.05)
    mod = tub.modifiers.new('c', 'BOOLEAN')
    mod.object, mod.operation = cut, 'DIFFERENCE'
    cut.hide_render = True
    cable([P(230, 759, 0.58), P(230, 759, 0.85), P(230, 754, 0.9), P(230, 748, 0.84)], 0.012, steel)
    for c, x0, x1 in (('55.3', 144, 200), ('55.7', 267, 323)):
        box(x0, 663, x1, 684, 0.45, 0.85, oak, 0.004)
        box(x0, 663, x1, 684.5, 0.85, 0.88, stone, 0.002)
        cyl(P((x0 + x1) / 2, 674, 0.93), 0.2, 0.11, ceramic)
        box(x0, 662, x1, 663.4, 1.1, 2.1, mat('mirror', (0.9, 0.9, 0.9), 0.02, 1.0))
        box(x0, 662, x1, 663.2, 2.10, 2.125, lit('mirrorstrip', 840, 0.025, 0.8))
    for x in (134.4, 331.7):
        for i in range(9):
            cyl(P(x + 0.7, 751.5, 0.9 + i * 0.07), 0.011, 0.4, steel, 'Y')
    plate(262, 656, 2, (0, -1), 1.1)
    for c, d in (('55.1', 0.8), ('55.4', 0.9), ('55.5', 0.9)):
        line(c, d)
    fan('F1', 0.7)


def dusk(w):
    """Evening sky, warm at the horizon and dark blue above."""
    nt = w.node_tree
    co, sep, ramp = (nt.nodes.new(n) for n in ('ShaderNodeTexCoord', 'ShaderNodeSeparateXYZ', 'ShaderNodeValToRGB'))
    nt.links.new(co.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.85, 0.42, 0.24, 1)
    e[1].position, e[1].color = 0.55, (0.05, 0.10, 0.30, 1)
    k = e.new(0.16)
    k.color = (0.30, 0.28, 0.42, 1)
    nt.links.new(ramp.outputs[0], nt.nodes['Background'].inputs[0])
    nt.nodes['Background'].inputs[1].default_value = 0.05


def water():
    m = glass().copy()
    m.name = 'water'
    nt = m.node_tree
    for node in nt.nodes:
        if node.type == 'BSDF_TRANSPARENT':
            node.inputs['Color'].default_value = (0.45, 0.80, 0.86, 1)
    bump, noise = nt.nodes.new('ShaderNodeBump'), nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 5
    bump.inputs['Strength'].default_value = 0.12
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    for node in nt.nodes:
        if node.type in ('BSDF_GLOSSY', 'LAYER_WEIGHT'):
            nt.links.new(bump.outputs[0], node.inputs['Normal'])
    return m


def olive(x, y, z, size=1.0, seed=1):
    rnd = random.Random(seed)
    bark = mat('bark', (0.16, 0.12, 0.08), 0.95)
    leaf = mat('olive', (0.13, 0.17, 0.08), 0.8)
    base = P(x, y, z)
    crowns = []
    for _ in range(7):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(0.2, 0.9) * size
        c = base + Vector((math.cos(a) * r, math.sin(a) * r, rnd.uniform(1.6, 2.5) * size))
        crowns.append(c)
        cable([base, base + Vector((0.08, 0.05, 0.8 * size)), c], 0.045 * size, bark)
    verts, faces = [], []
    for c in crowns:
        for _ in range(1100):
            d = Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized() * rnd.uniform(0.25, 1) * 0.62 * size
            d.z *= 0.75
            u = Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized()
            v = u.orthogonal().normalized()
            p, k = c + d, len(verts)
            verts += [tuple(p - u * 0.06), tuple(p + v * 0.02), tuple(p + u * 0.06), tuple(p - v * 0.02)]
            faces.append((k, k + 1, k + 2, k + 3))
    me = bpy.data.meshes.new('leaves')
    me.from_pydata(verts, [], faces)
    me.materials.append(leaf)
    bpy.context.collection.objects.link(bpy.data.objects.new('leaves', me))


def leaves(centres, radius, size, count, material, seed, flat=0.8):
    """Loose balls of small leaves."""
    rnd = random.Random(seed)
    verts, faces = [], []
    for c in centres:
        for _ in range(count):
            d = Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized() * rnd.uniform(0.35, 1) * radius
            d.z *= flat
            u = Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized()
            v = u.orthogonal().normalized()
            p, k = c + d, len(verts)
            verts += [tuple(p - u * size), tuple(p + v * size * 0.4), tuple(p + u * size), tuple(p - v * size * 0.4)]
            faces.append((k, k + 1, k + 2, k + 3))
    me = bpy.data.meshes.new('leaves')
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    bpy.context.collection.objects.link(bpy.data.objects.new('leaves', me))


def bush(x, y, z, r, seed):
    rnd = random.Random(seed)
    at = [P(x + rnd.uniform(-14, 14), y + rnd.uniform(-10, 10), z + r * rnd.uniform(0.5, 0.9)) for _ in range(4)]
    leaves(at, r, 0.05, 1500, mat('bush', (0.10, 0.15, 0.06), 0.8), seed)


def flowers(x0, x1, y, z):
    """Low planting along a bed, with some flowers."""
    rnd = random.Random(int(x0))
    at = [P(x, y + rnd.uniform(-2, 2), z + 0.12) for x in [x0 + i * 11 for i in range(int((x1 - x0) / 11) + 1)]]
    for c in at:
        c.z += rnd.uniform(-0.04, 0.08)
    leaves(at, 0.19, 0.035, 700, mat('bush', (0.10, 0.15, 0.06), 0.8), 7)
    for i, colour in enumerate(((0.45, 0.06, 0.20), (0.24, 0.13, 0.42))):
        leaves(at[i::2], 0.21, 0.018, 160, mat(f'petal{i}', colour, 0.8), 8 + i)


def arch(x0, x1, y0, y1, m):
    """White wall between two columns with the wide, flat arch of elevation A2.5."""
    w = (x1 - x0) * U
    pts = []
    n, spring, shoulder, crown, s = 10, 2.32, 2.76, BEAM - 0.05, 0.36
    for i in range(n + 1):  # tight curve at each side
        k = i / n * math.pi / 2
        pts.append((s * (1 - math.cos(k)), spring + (shoulder - spring) * math.sin(k) ** 1.25))
    for i in range(1, 2 * n):  # flat curve across
        k = i / (2 * n)
        pts.append((s + (w - 2 * s) * k, shoulder + (crown - shoulder) * (1 - (2 * k - 1) ** 2)))
    pts += [(w - a, z) for a, z in reversed(pts[:n + 1])]
    a, b = P(x0, y0), P(x0, y1)
    top, k = TOP, len(pts)
    verts = [(p.x + d, p.y, h) for p in (a, b) for d, z in pts for h in (z, top)]
    faces = []
    for j in range(k - 1):
        f, g = 2 * j, 2 * j + 2 * k
        faces += [(f, f + 2, f + 3, f + 1), (g, g + 1, g + 3, g + 2), (f, g, g + 2, f + 2)]
    me = bpy.data.meshes.new('arch')
    me.from_pydata(verts, [], faces)
    me.materials.append(m)
    bpy.context.collection.objects.link(bpy.data.objects.new('arch', me))


def simple_room(x0, x1, y1, win, circuit, fan_id):
    """A room seen only through its window."""
    shell(x0, 433, x1, y1, plank)
    box(x0 - 7, 424, win[0], 433, 0, H, wall)
    box(win[1], 424, x1 + 7, 433, 0, H, wall)
    window(win[0], 425, win[1], 425, panes=2)
    box(x0 - 7, 433, x0, y1, 0, H, wall)
    box(x1, 433, x1 + 7, y1, 0, H, wall)
    box(x0 - 7, y1, x1 + 7, y1 + 7, 0, H, wall)
    line(circuit, 0.7)
    fan(fan_id, 0.4)


def wall_lights(level):
    for c in house['circuits']:
        if c['kind'] == 'wall':
            for x, _ in c['fixtures'] if c['room'] != 'utility' else ():
                box(x - 2, 411, x + 2, 414, 2.0, 2.25, dark)
                for z in (1.995, 2.25):
                    box(x - 1.6, 411.4, x + 1.6, 413.6, z, z + 0.005, mat('walllight', WARM, emit=level))


def outdoor_lights(plaster, pool):
    """The pool leads, the steps are faint, the veranda ceiling glows and the olive trees are lit."""
    # Veranda: strip on a ledge behind the front beam, lighting the ceiling 14 cm above it
    glow = lit('veranda', 1248, 0.010, 0.7, WARMER)
    for x0, x1 in ((869, 1136), (505, 663)):
        z = SOFFIT - 0.15
        box(x0, 343, x1, 343.5, z, BEAM, plaster)
        box(x0, 343, x1, 348.5, z, z + 0.010, plaster)
        box(x0, 348, x1, 348.5, z + 0.010, z + 0.045, plaster)
        for x in (x0, x1 - 0.5):
            box(x, 343, x + 0.5, 348, z + 0.010, BEAM, plaster)
        box(x0 + 3, 345.4, x1 - 3, 345.9, z + 0.010, z + 0.013, glow)
    # Steps: the same strips, front edges only, just bright enough to walk by
    steps = lit('steps', 350, 0.006, 0.04, WARMER)
    for i in range(3):
        a, b, y = 759 + (2 * i + 1) * 14.6, 1245 - (2 * i + 1) * 14.6, 216 + (2 * i + 1) * 20
        z = DECK + 0.15 * (2 * i + 2) - 0.03
        box(a, y - 0.3, b, y, z - 0.003, z, steps)
        x = 420 + 15.5 * 2 * i
        box(x, 80, x + 0.3, 288, -0.15 * (2 * i) - 0.033, -0.15 * (2 * i) - 0.03, steps)
        z = DECK + 0.15 * (2 * i + 1) - 0.03
        box(1604, 321.7 + 16 * i, 1660, 322 + 16 * i, z - 0.003, z, steps)
    # Terrace wall: a trace of light under the cap
    for x0, x1 in ((516, 755), (1250, 1592)):
        box(x0, 292.6, x1, 293, -0.033, -0.03, steps)
    # Pool: one straight line under a stone lip and the bench edge, tilted 45 degrees out into the water
    line_mat = lit('pool', 480, 0.016, 1.0, (1.0, 0.86, 0.68))
    for x0, x1, z in ((562, 835, WATER - 0.15), (835, 1181, BENCH), (1181, 1414, WATER - 0.15)):
        box(x0, 60, x1, 63, z - 0.03, z, pool)
        me = bpy.data.meshes.new('poolline')
        me.from_pydata([tuple(P(*p)) for p in ((x0, 62.4, z - 0.043), (x1, 62.4, z - 0.043), (x1, 61.8, z - 0.031), (x0, 61.8, z - 0.031))], [], [(0, 1, 2, 3)])
        me.materials.append(line_mat)
        bpy.context.collection.objects.link(bpy.data.objects.new('poolline', me))
    # Two olive trees in the planter, each with two small spotlights (500 lm each, one position here) in the ground
    for x, y, z, s in ((186, 5, -1.4, 1.35), (456, 5, -1.4, 1.35)):
        at = P(x, y, z + 0.1) + Vector((0.5, 0.5, 0))
        bpy.ops.object.light_add(type='SPOT', location=at)
        o = bpy.context.object
        o.rotation_euler = (P(x, y, z + 2.1 * s) - at).to_track_quat('-Z', 'Y').to_euler()
        o.data.energy, o.data.color = 26, WARMER
        o.data.spot_size, o.data.spot_blend, o.data.shadow_soft_size = math.radians(55), 0.8, 0.03
    # Portable lanterns
    for x, y, z in ((632, 172, DECK), (714, 178, DECK), (1330, 176, DECK), (985, 385, 0)):
        lantern(x, y, z)
    box(1660, 80, 1660.6, 239, 1.14, 1.18, plaster)
    box(1662, 86, 1663, 228, 1.176, 1.18, lit('bbq', 840, 0.02, 0.2, WARMER))
    wall_lights(0.4)


def lantern(x, y, z):
    cyl(P(x, y, z + 0.01), 0.09, 0.02, dark)
    cyl(P(x, y, z + 0.16), 0.055, 0.22, mat('lantern', (0.95, 0.68, 0.40), emit=0.1))
    cyl(P(x, y, z + 0.30), 0.09, 0.02, dark)
    bpy.ops.object.light_add(type='POINT', location=P(x, y, z + 0.40))
    k = bpy.context.object.data
    k.energy, k.color, k.shadow_soft_size = 250 / 683, WARMER, 0.05


def exterior(view):
    plaster = mat('plaster', (0.62, 0.56, 0.46), 0.95)  # earth-coloured render
    lime = mat('lime', (0.80, 0.79, 0.75), 0.95)  # white render
    pave = mat('paving', (0.52, 0.48, 0.41), 0.75, tex='tile')
    timber = mat('timber', (0.40, 0.25, 0.14), 0.6, tex='upright')
    pool = mat('pooltile', (0.10, 0.33, 0.38), 0.4)
    soil = mat('soil', (0.07, 0.09, 0.05), 1)
    # House
    living_kitchen()
    bed_bath(False)
    simple_room(471, 697, 592, (497, 664), '54.1', 'F3')
    leg_table(540, 495, 628, 535, 0.75, walnut)
    simple_room(1307, 1533, 656, (1342, 1487), '56.1', 'F2')
    box(1433, 465, 1532, 558, 0.1, 0.6, linen, 0.05)
    blocks = ((100, 341), (458, 709), (822, 1182), (1295, 1540))
    for (a, b), (w0, w1) in zip(blocks, ((153, 297), (497, 664), (876, 1129), (1342, 1487))):
        box(a, 414, w0, 424, 0, H, lime)
        box(w1, 414, b, 424, 0, H, lime)
        box(w0, 414, w1, 424, OPENING, H, lime)
        box(a, 414, b, 424, H, TOP, lime)
        for x in (a, b - 6):
            box(x, 424, x + 6, 432, 0, TOP, lime)
            box(x, 432, x + 6, 521, 0, 0.6, lime) if x in (703, 822) else box(x, 432, x + 6, 521, 0, TOP, lime)
            box(x, 432, x + 6, 521, HEAD, TOP, lime)
            box(x, 521, x + 6, 600, 0, TOP, lime)
        box(a, 424, b, 830, H + 0.25, TOP, plaster)
    window(698, 433, 698, 520, 0.6)
    box(100, 600, 1540, 830, H + 0.25, TOP, plaster)
    # Back walls of the patios: picture windows left and right, the entrance door in the middle
    for a, b, w0, w1 in ((341, 458, 352, 435), (1182, 1295, 1207, 1290)):
        for e in ((a, 582, w0, 592, 0, TOP), (w1, 582, b, 592, 0, TOP), (w0, 582, w1, 592, 0, 0.6), (w0, 582, w1, 592, OPENING, TOP)):
            box(*e, lime)
        window(w0, 585, w1, 585, 0.6)
        box(a, 660, b, 664, 0, H, wall)
        box(a, 592, b, 664, H, H + 0.05, ceil)
        box(a, 592, b, 664, -0.05, 0, floor)
        line_glow = P((a + b) / 2, 630, H - 0.15)
        bpy.ops.object.light_add(type='AREA', location=line_glow)
        g = bpy.context.object.data
        g.energy, g.color, g.size = 1.2, WARM, 0.8
    for e in ((709, 530, 724, 540, 0, TOP), (809, 530, 822, 540, 0, TOP), (709, 530, 822, 540, HEAD, TOP)):
        box(*e, lime)
    # Stone end walls with a lower cap
    for x0, x1, d in ((84, 100, 122), (1540, 1556, 1518)):
        box(x0, 406, x1, 679, 0, 3.21, cladding())
        box(min(x0, d), 406, max(x1, d), 414, 0, 3.21, cladding())
        box(min(x0, d) - 0.5, 405.5, max(x1, d) + 0.5, 679.5, BEAM, 3.44, plaster)
        box(min(x0, d), 406, max(x1, d), 679, 3.21, BEAM, stone)
    # Veranda floor, front beam and columns
    box(85, 316, 1602, 600, -0.2, -0.005, pave)
    box(1602, 362, 1662, 600, -0.2, -0.005, pave)
    box(-200, 77, 418, 316, -0.2, -0.005, pave)
    box(-200, 77, 418, 290, -2.4, -0.2, plaster)
    for col in house['plan']['columns']:
        (x0, y0), (x1, y1) = col[0], col[2]
        box(x0, y0, x1, y1, 0, BEAM, plaster)
        for z in (0, BEAM - 0.05):
            box(x0 - 2, y0 - 2, x1 + 2, y1 + 2, z, z + 0.05, stone)
        box(x0, y1, x1, 414, BEAM, TOP, plaster)
    box(123.6, 316, 1518, 344, BEAM, TOP, plaster)
    # Roof over the middle of the two verandas, with an open slot at each side
    for x0, x1 in ((471, 697), (835, 1170)):
        box(x0 + 34, 344, x1 - 34, 414, SOFFIT, TOP, lime)
        box(x0, 406, x1, 414, SOFFIT, TOP, lime)
    # Bedroom terraces: seven timber beams, and an arch in front of the window
    for x0, x1 in ((136, 333.8), (1307.8, 1505.6)):
        for i in range(7):
            x = (x0 + x1) / 2 + (i - 3) * 24.8
            box(x - 2.4, 344, x + 2.4, 402, BEAM + 0.25, BEAM + 0.45, timber)
        arch(x0, x1, 402, 414, lime)
    # Retaining walls, flower beds and steps
    box(418, 291, 513, 316, DECK, -0.01, plaster)
    for a, b in ((513, 757), (1247, 1602)):
        box(a, 293, b, 316, DECK, -0.12, plaster)
        box(a, 291.5, b, 297, -0.12, 0, stone)
        flowers(a + 8, b - 8, 307, -0.12)
    tiers = [(759 + i * 14.6, 1245 - i * 14.6, 216 + i * 20) for i in range(6)]
    for i, (a, b, y) in enumerate(tiers):
        z = DECK + 0.15 * (i + 1)
        box(a, y, b, 318, DECK, z - 0.03, plaster)
        box(a - 0.9, y - 0.9, b + 0.9, 318, z - 0.03, z, stone)
    for k in range(6):
        x = 420 + 15.5 * k
        box(418, 77, x, 291, DECK, -0.15 * k - 0.03, plaster)
        box(418, 77, x + 0.9, 291, -0.15 * k - 0.03, -0.15 * k, stone)
        box(1602, 322 + k * 8, 1662, 400, DECK, DECK + 0.15 * (k + 1) - 0.03, plaster)
        box(1602, 321.1 + k * 8, 1662, 400, DECK + 0.15 * (k + 1) - 0.03, DECK + 0.15 * (k + 1), stone)
    # Pool deck, with a stone coping around the water
    for a in ((513, 123, 1426, 316), (513, 75, 824, 123), (1192, 75, 1426, 123), (1426, -128, 1662, 330)):
        box(*a, DECK - 0.12, DECK, pave)
    for a in ((550.5, 63, 835, 75), (1181, 63, 1426, 75), (824, 75, 835, 123), (1181, 75, 1192, 123), (835, 112, 1181, 123), (1414, -136, 1426, 63)):
        box(*a, DECK - 0.15, DECK + 0.002, stone)
    box(513, 63, 550.5, 75, DECK - 0.12, DECK, pave)
    # Pool: 1.40 m of water, with a bench and steps on the house side
    box(562, -126, 1414, 112, POOL - 0.1, POOL, pool)
    box(1414, -126, 1416, 63, POOL, DECK - 0.15, pool)
    box(562, 63, 835, 65, POOL, DECK - 0.15, pool)
    box(1181, 63, 1414, 65, POOL, DECK - 0.15, pool)
    box(835, 63, 1181, 112, POOL, BENCH, pool)
    box(835, 112, 1181, 113, BENCH, DECK - 0.15, pool)
    for x in (833, 1181):
        box(x, 63, x + 2, 112, BENCH, DECK - 0.15, pool)
    for i, (a, b, y) in enumerate(((821, 1194.5, 47), (807.7, 1208, 34), (793, 1222.7, 20))):
        box(a, y, b, 63, POOL, BENCH - (i + 1) * (BENCH - POOL) / 4, pool)
    # Overflow edge on the far side and the planter end, with its channel
    box(550.5, -136, 1414, -126, -3.5, WATER - 0.004, pool)
    box(550.5, -136, 562, 63, -3.5, WATER - 0.004, pool)
    box(514, -175, 1426, -164, -3.5, DECK - 0.65, stone)
    box(514, -175, 525, 63, -3.5, DECK - 0.65, stone)
    box(525, -164, 1426, -136, -2.4, -2.3, pool)
    box(525, -164, 550.5, 63, -2.4, -2.3, pool)
    w = water()
    for a, z in (((562, -126, 1414, 63), WATER), ((835, 63, 1181, 112), WATER), ((525, -164, 1426, -136), -2.0), ((525, -136, 550.5, 63), -2.0)):
        bpy.ops.mesh.primitive_plane_add(size=1, location=P((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, z))
        o = bpy.context.object
        o.scale = ((a[2] - a[0]) * U, (a[3] - a[1]) * U, 1)
        o.data.materials.append(w)
    # Glass railings
    box(-200, 70, 418, 70.6, 0, 0.9, glass())
    box(1428, -133, 1660, -132.4, DECK, DECK + 0.95, glass())
    # Furniture on the deck
    for x in (582, 661, 739, 1254, 1357):
        box(x, 109, x + 30, 160, DECK + 0.25, DECK + 0.33, linen, 0.02)
        o = box(x, 158, x + 30, 185, DECK + 0.25, DECK + 0.33, linen, 0.02)
        o.rotation_euler.x = math.radians(-32)
        o.location.z += 0.15
        for a in (x + 2, x + 27):
            for y in (112, 178):
                box(a, y, a + 1.5, y + 1.5, DECK, DECK + 0.25, dark)
    leg_table(870, 366, 960, 396, 0.42, walnut)
    box(1010, 372, 1120, 402, 0.1, 0.42, linen, 0.05)
    box(1010, 396, 1120, 406, 0.1, 0.78, linen, 0.05)
    # Barbecue and shower walls
    box(1690, 60, 1702, 245, DECK, 1.3, plaster)
    box(1660, 80, 1690, 239, DECK, DECK + 0.87, timber)
    box(1658, 78, 1690, 241, DECK + 0.87, DECK + 0.91, stone)
    box(1660, 80, 1690, 239, 1.18, 1.3, plaster)
    box(1690, -70, 1702, 10, DECK, 1.3, plaster)
    # Planters and trees
    box(-200, -49, 505, 64, -3.4, -1.4, soil)
    box(-200, 64, 514, 77, -3.4, 0, plaster)
    box(505, -140, 514, 77, -3.4, DECK, plaster)
    box(-200, -59, 505, -49, -3.4, -1.3, plaster)
    box(198, -128, 505, -59, -3.4, -2.2, soil)
    box(198, -138, 505, -128, -3.4, -2.05, plaster)
    for i, x in enumerate((186, 456)):
        olive(x, 5, -1.4, 1.35, i)
    for i, (x, y, z) in enumerate(((52, 5, -1.4), (120, 18, -1.4), (250, 8, -1.4), (319, 5, -1.4), (385, 14, -1.4), (240, -93, -2.2), (308, -93, -2.2), (380, -93, -2.2), (450, -93, -2.2))):
        bush(x, y, z, 0.45, 40 + i)
    box(-6000, -9000, 9000, 9000, -3.6, -3.4, soil)
    for i in range(6):
        olive(-150 - i * 170, 480 + (i % 3) * 90, -2.4, 1.8, 10 + i)
        olive(1800 + i * 150, 380 + (i % 3) * 110, -2.0, 1.8, 20 + i)
    outdoor_lights(plaster, pool)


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
    m = lit('detail', 840, 0.026, 0.05)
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
    'dining': ((893, 642, 1.5), (1168, 492, 1.42), 20),
    'kitchen': ((890, 575, 1.6), (1095, 765, 1.45), 18),
    'bedroom': ((300, 650, 1.55), (165, 480, 1.62), 16),
    'bathroom': ((325, 764, 1.6), (178, 672, 1.42), 15),
    'pool': ((1010, -335, 1.45), (838, 330, 0.75), 15.5),
    'terrace': ((1290, 100, 0.65), (930, 400, 0.75), 22),
    'deck': ((372, 215, 1.65), (1000, 205, -0.55), 20),
}


def setup(view):
    global outside, evening
    outside = view in OUTSIDE
    evening = outside or view in ('living', 'dining')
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
        if outside:
            exterior(view)
        elif view in ('living', 'dining', 'kitchen'):
            living_kitchen()
        else:
            bed_bath(view == 'bedroom')
        a, b, cam.lens = CAMERAS[view]
        pos, aim = P(*a), P(*b)
        sky, power = (0.10, 0.20, 0.45), 0.018
        sc.view_settings.exposure = 3.4 if view == 'bathroom' else 4.4 if evening else 3.9
    cam.clip_start = 0.02
    co.location = pos
    co.rotation_euler = (aim - pos).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*sky, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = power
    sc.world = w
    if outside:
        dusk(w)
        sc.view_settings.exposure = 3.9
    r = sc.render
    r.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24 if draft else 48 if outside else 72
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
