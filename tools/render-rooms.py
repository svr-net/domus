"""Room renders for the specification, built to scale from config/house.json.

Needs Blender's Python module and Pillow (pip install bpy pillow). Run from the repository root:
    python tools/render-rooms.py [view ...] [--draft]
Views: living dining entry hall kitchen bedroom wardrobe bathroom night learning bathroom3 box pool terrace deck channel channel-both west fence corner gate parking plant tank collectors

Room, window and door positions are read off plan A2.1 and agree with the owner's SketchUp model
within 10 cm. Heights, windows, roof, terraces, stairs and pool levels follow that model. Every tile is laid as in the model, from config/tiles.json.
Tile pictures are not in the repository: put them in a folder as <kind>.jpg and name it in DOMUS_TILES. Without them, tiles are one colour.
Other finishes and furniture follow the owner's design images. The size of the
planting is assumed. Coordinates are plan units, as in house.json, with y pointing down the drawing.
Heights are in metres above the finished ground floor, which is 0.15 m above level 0.00.
"""
import json, math, os, random, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import boundary
import pergola
import technical
import textures
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector, noise
from mathutils.geometry import tessellate_polygon

house = json.load(open('config/house.json'))
air = json.load(open('config/hvac.json'))['units']
U = house['plan']['metresPerUnit']
tiling = json.load(open('config/tiles.json'))
samples = {t['image']: t['sample'] for t in json.load(open('config/tiling.json'))['tiles'].values() if 'sample' in t}
H = house['ceiling']['height']
BEAM, SOFFIT, TOP = 3.42, 3.42, 3.72  # front beam, veranda ceiling, top of the roof walls
OPENING = HEAD = 2.49  # top of the terrace windows
SILL, PATIO = 0.50, 2.30  # windows to the patios
draft = '--draft' in sys.argv
EDGE = ('fence', 'corner', 'gate', 'parking')  # the wall, the gate and the parking at the edge of the plot
PERGOLA = ('pergola', 'pergola-room', 'pergola-under', 'parasol')  # the shade outside, on a July afternoon
views = [a for a in sys.argv[1:] if not a.startswith('--')] or ['living', 'dining', 'entry', 'hall', 'kitchen', 'bedroom', 'wardrobe', 'bathroom', 'night', 'learning', 'bathroom3', 'box', 'pool', 'terrace', 'deck', 'west', 'front', *EDGE, *technical.VIEWS, *SKIRTING, *samples]
PAINTED = ('wall', 'sage', 'beige')
SKIRTING = tuple(f'skirting-{r}' for r in ('bedroom', 'learning', 'living', 'kitchen', 'corridor', 'laundry', 'bathroom', 'toilet'))  # the foot of the walls in each room
STAIRS = ('stairs-main', 'stairs-west', 'stairs-small', 'stairs-upper', 'stairs-lower')
CHANNELS = ('channel', 'channel-both')
OUTSIDE = ('pool', 'terrace', 'deck', 'west', 'front', 'front-day', *CHANNELS, *STAIRS, *EDGE, *PERGOLA)
outside = False
evening = False  # house lights dimmed for the evening
night = False  # only the light under the basins
DECK = -0.90
WEST = -85  # outer end of the west terrace, 0.6 m further out than in the SketchUp model: measured in three drone photos, and to be checked on site
FRONT, PORCH = 837.7, 767.7  # outer faces of the front wall and of the back wall of the laundry terrace
# Bench, floor and steps of the pool as measured in the photo of the finished concrete: four equal drops of 29 cm below the bench
WATER, BENCH, POOL = DECK - 0.15, DECK - 0.32, DECK - 1.47
SPREAD = 4  # watts of soft light in the pool water
TREADS = 14.4, 30, 45.5  # how far each step comes out from the bench, on three sides
DEEP = 0.1  # thickness of the ceiling board
WARM = (1.0, 0.80, 0.58)
WARMER = (1.0, 0.74, 0.48)  # 2700 K
LIGHT = {2700: WARMER, 3000: WARM, 4000: (1.0, 0.90, 0.78)}
mats = {}


flip = False  # bedroom 2 and its bathroom mirror bedroom 1 about x = 820


def P(x, y, z=0.0):
    x = 1640 - x if flip else x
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
    h = [max(d, 1e-4) / 2 for d in hi - lo]
    me = bpy.data.meshes.new('box')
    me.from_pydata([(x * h[0], y * h[1], z * h[2]) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], [],
                   [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    o = bpy.data.objects.new('box', me)
    o.location = (lo + hi) / 2
    bpy.context.collection.objects.link(o)
    if bevel:
        mod = o.modifiers.new('b', 'BEVEL')
        mod.width, mod.segments = bevel, 3
        for f in o.data.polygons:
            f.use_smooth = True
        o.modifiers.new('n', 'WEIGHTED_NORMAL')
    o.data.materials.append(m)
    return o


standing = []  # the painted walls of this view, for their skirting


def box(x0, y0, x1, y1, z0, z1, m, bevel=0.0):
    if z0 <= 0.01 and z1 > 0.4 and m.name in PAINTED:
        standing.append([sorted(c) for c in zip(P(x0, y0)[:2], P(x1, y1)[:2])])
    return mesh_box(P(x0, y0, z0), P(x1, y1, z1), m, bevel)


def cyl(at, r, h, m, axis='Z', verts=48):
    rot = {'Z': (0, 0, 0), 'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0)}[axis]
    ring_at = [(r * math.cos(i / verts * math.tau), r * math.sin(i / verts * math.tau)) for i in range(verts)]
    me = bpy.data.meshes.new('cyl')
    me.from_pydata([(x, y, z) for z in (-h / 2, h / 2) for x, y in ring_at], [],
                   [(i, (i + 1) % verts, (i + 1) % verts + verts, i + verts) for i in range(verts)] + [tuple(range(verts))[::-1], tuple(range(verts, 2 * verts))])
    me.polygons.foreach_set('use_smooth', [True] * verts + [False] * 2)
    me.materials.append(m)
    o = bpy.data.objects.new('cyl', me)
    o.location, o.rotation_euler = at, rot
    bpy.context.collection.objects.link(o)
    return o


def ring(at, r0, r1, m, axis, verts=96):
    """Flat ring, facing both ways."""
    me = bpy.data.meshes.new('ring')
    pts = [(r * math.cos(i / verts * math.tau), r * math.sin(i / verts * math.tau), 0) for r in (r0, r1) for i in range(verts)]
    me.from_pydata(pts, [], [(i, (i + 1) % verts, (i + 1) % verts + verts, i + verts) for i in range(verts)])
    me.materials.append(m)
    o = bpy.data.objects.new('ring', me)
    o.location, o.rotation_euler = at, {'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0)}[axis]
    bpy.context.collection.objects.link(o)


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
    global wall, ceil, white, dark, walnut, stone, linen, steel, chrome, alu, ceramic, floor, timberfloor, sage, cream, brown, carpet, pillow, towel, leafy
    wall = mat('wall', (0.70, 0.66, 0.61), 0.9)
    ceil = mat('ceiling', (0.86, 0.85, 0.83), 0.95)
    white = mat('white', (0.80, 0.79, 0.77), 0.4)
    dark = mat('dark', (0.03, 0.03, 0.032), 0.35, 0.3)
    walnut = mat('walnut', (0.115, 0.055, 0.032), 0.4, tex='upright')
    stone = mat('stone', (0.70, 0.67, 0.62), 0.25)
    linen = mat('linen', (0.74, 0.70, 0.63), 0.95)
    steel = mat('steel', (0.62, 0.62, 0.62), 0.22, 1.0)
    chrome = mat('chrome', (0.80, 0.81, 0.82), 0.06, 1.0)
    alu = mat('alu', (0.75, 0.75, 0.75), 0.35, 1.0)
    ceramic = mat('ceramic', (0.85, 0.85, 0.84), 0.12)
    floor, timberfloor = grout('stone120'), grout('plank')
    sage = mat('sage', (0.40, 0.47, 0.35), 0.9)
    cream = mat('cream', (0.70, 0.65, 0.57), 0.9)
    brown = mat('brown', (0.055, 0.028, 0.018), 0.9)
    carpet = mat('carpet', (0.52, 0.48, 0.42), 1)
    pillow = mat('pillow', (0.13, 0.22, 0.06), 0.8)
    towel = mat('towel', (0.38, 0.29, 0.21), 1)
    leafy = mat('leafy', (0.05, 0.17, 0.03), 0.55)


def lit(name, lumens_per_metre, width, dim, color=WARM):
    return mat(f'{name}{dim}', color, emit=lumens_per_metre * dim / (width * math.pi * 683))


def line(circuit, dim):
    """Trimless profile in the plasterboard: only its opal cover shows, 15 mm wide and flush with the ceiling."""
    c = next(c for c in house['circuits'] if c['id'] == circuit)
    if evening:
        dim = min(dim, 0.15)
    if night:
        dim = 1e-6
    m = lit('line' + circuit, c['wattsPerMetre'] * 70, 0.015, dim, LIGHT[c['kelvin']])
    for path in c['fixtures']:
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            a, b = P(x0, y0, H), P(x1, y1, H)
            along = (b - a).normalized() * 0.0075  # so that corners close
            side = Vector((0, 1, 0)) if y0 == y1 else Vector((1, 0, 0))
            mesh_box(a - along - side * 0.0075, b + along + side * 0.0075 - Vector((0, 0, 0.001)), m)


def air_slots(*areas):
    """Slots of the air conditioning in the ceiling: a white frame, 4 cm wide, with two dark gaps."""
    frame, gap = mat('slotframe', (0.80, 0.80, 0.79), 0.5), mat('slotgap', (0.015, 0.015, 0.016), 0.9)
    for u in air:
        if u['areas'][0] in areas:
            for x0, y0, x1, y1 in u['slots'] + [r for r in u['returns'] if r[3] - r[1] < 3]:
                y = (y0 + y1) / 2
                box(x0, y - 0.95, x1, y + 0.95, H - 0.002, H, frame)
                for d in (-0.38, 0.38):
                    box(x0 + 0.3, y + d - 0.21, x1 - 0.3, y + d + 0.21, H - 0.0025, H - 0.001, gap)


def fan(circuit, turn=0.3):
    """White three-blade fan by Lucci Air: Climate IV in the bedrooms, Whitehaven in the living room."""
    c = next(c for c in house['circuits'] if c['id'] == circuit)
    p, big = P(*c['fixtures'][0]), c['diameter'] / 2
    gloss = mat('fan', (0.84, 0.84, 0.83), 0.3)
    z = H - 0.265
    # Half widths before and behind the middle line, from the hub to the tip, and the height of the middle line
    if c['room'] == 'living':
        turned(p + Vector((0, 0, H - 0.07)), [(0, 0), (0.065, 0), (0.078, 0.02), (0.085, 0.07)], gloss)
        cyl(p + Vector((0, 0, H - 0.08)), 0.013, 0.08, gloss)
        turned(p + Vector((0, 0, z + 0.01)), [(0.105, 0), (0.105, 0.07), (0.06, 0.145), (0, 0.155)], gloss)
        turned(p + Vector((0, 0, z - 0.03)), [(0, 0), (0.06, 0.002), (0.082, 0.018), (0.085, 0.04), (0, 0.045)], gloss)
        shape = [(0.0, 0.060, 0.060, 0.0), (0.10, 0.052, 0.060, 0.002), (0.2, 0.046, 0.066, 0.006), (0.35, 0.050, 0.088, 0.010), (0.5, 0.058, 0.100, 0.012), (0.65, 0.060, 0.098, 0.016), (0.8, 0.056, 0.080, 0.024), (0.9, 0.046, 0.060, 0.032), (0.97, 0.028, 0.034, 0.039), (1.0, 0.006, 0.008, 0.043)]
    else:
        turned(p + Vector((0, 0, H - 0.065)), [(0, 0), (0.066, 0), (0.072, 0.006), (0.072, 0.065)], gloss)
        cyl(p + Vector((0, 0, H - 0.11)), 0.012, 0.12, gloss)
        turned(p + Vector((0, 0, z - 0.05)), [(0, 0), (0.076, 0), (0.081, 0.005), (0.081, 0.095), (0.074, 0.102), (0.024, 0.104), (0.024, 0.13), (0, 0.13)], gloss)
        shape = [(0.0, 0.044, 0.044, 0.0), (0.3, 0.050, 0.050, 0.0), (0.6, 0.056, 0.056, 0.0), (0.9, 0.062, 0.062, 0.0), (0.93, 0.063, 0.062, 0.0), (0.99, 0.064, -0.030, 0.0), (1.0, 0.064, -0.050, 0.0)]
    for i in range(3):
        a = turn + i * math.tau / 3
        u, v = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        verts, across = [], 7
        for k, lead, trail, up in shape:
            for j in range(across):
                w = lead - (lead + trail) * j / (across - 1)
                pitch = 0.30 * (1 - 0.55 * k)
                camber = 0.012 * (1 - (2 * j / (across - 1) - 1) ** 2)
                verts.append(tuple(p + u * (0.06 + (big - 0.06) * k) + v * w + Vector((0, 0, z - 0.005 + up + w * pitch + camber))))
        me = bpy.data.meshes.new('blade')
        me.from_pydata(verts, [], [(r * across + j, r * across + j + 1, (r + 1) * across + j + 1, (r + 1) * across + j) for r in range(len(shape) - 1) for j in range(across - 1)])
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.materials.append(gloss)
        o = bpy.data.objects.new('blade', me)
        bpy.context.collection.objects.link(o)
        o.modifiers.new('smooth', 'SUBSURF').render_levels = 2
        o.modifiers.new('thick', 'SOLIDIFY').thickness = 0.006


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
    # Wall above
    a, b = at(0), at(1)
    box(a[0], a[1], b[0] if flat else a[0] + 6, a[1] + 6.5 if flat else b[1], z1, H, wall)


def plate(x, y, gangs, face, z=1.1):
    """Wall plate, one 71 mm module per gang. face is the plan direction it looks to."""
    p = P(x, y, z)
    n = Vector((-face[0] if flip else face[0], -face[1], 0))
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


def shell(x0, y0, x1, y1, fl):
    # From outside, nothing may stick out of the walls beside the patios
    left, right = next(((a, b) for a, b in ((100, 341), (458, 709), (822, 1182)) if a <= x0 <= b), (0, 1640)) if outside else (0, 9999)

    def slab(a, c, b, d, z0, z1, m):
        for y, e, lo, hi in ((c, min(d, 600), max(a, left + 1), min(b, right - 1)), (max(c, 600), min(d, 679), a, b), (max(c, 679), d, max(a, 119) if outside else a, b)):
            if y < e and lo < hi:
                box(lo, y, hi, e, z0, z1, m)
    slab(x0 - 14, y0 - 14, x1 + 14, y1 + 14, -0.05, 0, fl)
    slab(x0 - 14, y0 - 14, x1 + 14, y1 + 14, H, H + DEEP + 0.1, ceil)
    if outside:
        return
    box(x0 - 900, y0 - 900, x1 + 900, y1 + 900, -0.4, -0.12, mat('ground', (0.10, 0.11, 0.08), 1))


def upright(axis, a, b, at, to, z0, z1, m, bevel=0.0):
    """Box standing along a wall: from a to b along the axis, and from at to to across it."""
    return box(a, at, b, to, z0, z1, m, bevel) if axis == 'x' else box(at, a, to, b, z0, z1, m, bevel)


def spot(axis, along, across, z=0.0):
    return P(along, across, z) if axis == 'x' else P(across, along, z)


TEXTURES = os.path.join(tempfile.gettempdir(), 'domus-textures')


def picture(name, emit=0.0, rough=0.6):
    """Material from one of the pictures in tools/textures.py."""
    key = f'{name}{emit}{rough}'
    if key in mats:
        return mats[key]
    path = os.path.join(TEXTURES, f'{name}.png')
    if not os.path.exists(path):
        os.makedirs(TEXTURES, exist_ok=True)
        part = f'{path}.{os.getpid()}.png'
        getattr(textures, name)().save(part)
        os.replace(part, path)
    m = mat(key, (0.5, 0.5, 0.5), rough)
    nt = m.node_tree
    t, b = nt.nodes.new('ShaderNodeTexImage'), nt.nodes['Principled BSDF']
    t.image = bpy.data.images.load(path)
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if emit:
        nt.links.new(t.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = emit
    return m


def panel(axis, a, b, at, z0, z1, m, crop=(0, 0, 1, 1)):
    """Flat picture on a wall. a is the left edge of the picture and b the right edge."""
    v = [spot(axis, a, at, z0), spot(axis, b, at, z0), spot(axis, b, at, z1), spot(axis, a, at, z1)]
    me = bpy.data.meshes.new('panel')
    me.from_pydata([tuple(p) for p in v], [], [(0, 1, 2, 3)])
    u0, v0, u1, v1 = crop
    for loop, uv in zip(me.uv_layers.new().data, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
        loop.uv = uv
    me.materials.append(m)
    bpy.context.collection.objects.link(bpy.data.objects.new('panel', me))


def linear(rgb, k=1.0):
    return tuple(k * (c / 255) ** 2.2 for c in rgb)


def tile_mat(kind):
    """One tile of this kind, with its picture if there is one."""
    key = f'tile {kind}'
    if key in mats:
        return mats[key]
    rough = {'plank': 0.5, 'pattern': 0.35, 'marblefloor': 0.32, 'marblewall': 0.35, 'marbleskirt': 0.35}.get(kind, 0.42 if kind.startswith('stone') else 0.7)
    m = mat(key, linear(tiling['kinds'][kind]['rgb']), rough)
    path = os.path.join(os.environ.get('DOMUS_TILES', ''), f'{kind}.jpg')
    if os.path.exists(path):
        nt = m.node_tree
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.abspath(path), check_existing=True)
        nt.links.new(t.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    return m


def grout(kind, k=0.62):
    return mat(f'grout {kind}', linear(tiling['kinds'][kind]['rgb'], k), 0.9)


def lay(x0, y0, x1, y1, axes=(0, 1, 2), kinds=None, loose=False):
    """Lay the tiles of the model inside this part of the plan on the surfaces that are there now.

    Each tile moves up to 12 cm to meet its floor or wall. A tile with no surface behind it is left out, or stays put if loose.
    """
    bpy.context.view_layer.update()
    deps, sc = bpy.context.evaluated_depsgraph_get(), bpy.context.scene
    made, laid = {}, 0
    for kind, axis, side, at, points in tiling['tiles']:
        if axis not in axes or (kinds and kind not in kinds):
            continue
        if axis == 1 and side == 1 and 659 < at < 661:  # the back of a tile over each bathroom door, which would show in the bedroom
            continue
        xyz = [Vector((at, p, q) if axis == 0 else (p, at, q) if axis == 1 else (p, q, at)) for p, q, _, _ in points]
        if not all(x0 <= p.x <= x1 and y0 <= p.y <= y1 for p in xyz):
            continue
        v = [Vector((p.x * U, -p.y * U, p.z)) for p in xyz]
        n = Vector([side if i == axis else 0 for i in range(3)])
        order = tessellate_polygon([v])
        shift = 0 if loose else None
        for t in sorted(order, key=lambda t: -(v[t[1]] - v[t[0]]).cross(v[t[2]] - v[t[0]]).length):
            c = sum((v[i] for i in t), Vector()) / 3
            hit, where, facing, *_ = sc.ray_cast(deps, c + n * 0.12, -n, distance=0.24)
            if hit and abs(facing.dot(n)) > 0.9:
                shift = (where - c).dot(n) + 0.0015
                break
        if shift is None:
            continue
        laid += 1
        shift += laid % 40 * 2e-5  # where tiles of the model overlap, they must not share a plane
        # Draw the edges in by 1.2 mm for the joint
        mid = sum(v, Vector()) / len(v)
        a, b = [i for i in range(3) if i != axis]
        turn = sum(p[a] * q[b] - q[a] * p[b] for p, q in zip(v, v[1:] + v[:1]))
        out = []
        for i, p in enumerate(v):
            q = p.copy()
            for d in (p - v[i - 1], v[(i + 1) % len(v)] - p):
                l = math.hypot(d[a], d[b]) or 1
                s = 0.0012 if turn > 0 else -0.0012
                q[a] -= s * d[b] / l
                q[b] += s * d[a] / l
            out.append(tuple(q + n * shift))
        vs, fs, uv = made.setdefault(kind, ([], [], []))
        k = len(vs)
        vs += out
        for t in order:
            fs.append([k + i for i in t])
            uv += [c for i in t for c in points[i][2:]]
    for kind, (vs, fs, uv) in made.items():
        me = bpy.data.meshes.new(f'tiles {kind}')
        me.from_pydata(vs, [], fs)
        me.uv_layers.new().data.foreach_set('uv', uv)
        me.materials.append(tile_mat(kind))
        bpy.context.collection.objects.link(bpy.data.objects.new(f'tiles {kind}', me))
    return sum(len(m[1]) for m in made.values())


def skirting():
    """Skirting cut from the floor tiles along every painted wall: 7 cm high and level with the wall, or 15 cm high and 12 mm proud in the bathrooms.

    It stops at doors, windows and furniture that touches the wall. Its joints follow those of the floor, in pieces of up to 1.2 m.
    """
    bpy.context.view_layer.update()
    deps, sc = bpy.context.evaluated_depsgraph_get(), bpy.context.scene
    lines = [[(x * U, -y * U) for x, y, *_ in points] for _, axis, _, at, points in tiling['tiles'] if axis == 2 and abs(at) < 0.05]

    def look(axis, side, plane, t):
        """The floor tile and the exact place of the wall at this point, or None where there is no free painted wall."""
        p, toward = [0, 0, 0.035], [0, 0, 0]
        p[axis], p[1 - axis], toward[axis] = plane + side * 0.03, t, -side
        hit, at, _, _, o, _ = sc.ray_cast(deps, Vector(p), Vector((0, 0, -1)), distance=0.06)
        if not hit or not o.name.startswith('tiles '):
            return None
        kind, base = o.data.materials[0].name.removeprefix('tile '), at.z
        hit, at, _, _, o, _ = sc.ray_cast(deps, Vector(p), Vector(toward), distance=0.032)
        m = o.data.materials[0].name if hit and o.data.materials else ''
        return (kind, round(at[axis], 4), base) if m in PAINTED or m.startswith(('forest', 'jungle')) else None

    step, seen = 0.02, {}
    for wall_ in standing:
        for axis in (0, 1):
            for side in (-1, 1):
                plane, (a, b) = wall_[axis][side > 0], wall_[1 - axis]
                for k in range(math.ceil(a / step), math.floor(b / step) + 1):
                    found = look(axis, side, plane, k * step)
                    if found:
                        seen.setdefault((axis, side, found[1], found[2] > 0.008, found[0].startswith('marble')), {})[k] = (found, plane)
    for (axis, side, at, _, bath), ks in seen.items():
        runs = []
        for k in sorted(ks):
            if runs and k == runs[-1][-1] + 1:
                runs[-1].append(k)
            else:
                runs.append([k])
        for run in runs:
            (kind, _, base), plane = ks[run[len(run) // 2]]

            def end(k, way):
                near, far = k * step, (k + way) * step
                for _ in range(6):
                    mid = (near + far) / 2
                    near, far = (mid, far) if look(axis, side, plane, mid) else (near, mid)
                return near
            a, b = end(run[0], -1), end(run[-1], 1)
            if b - a < 0.03:
                continue
            row, cuts, joints = at + side * 0.02, [a], set()
            for v in lines:
                for p, q in zip(v, v[1:] + v[:1]):
                    if (p[axis] - row) * (q[axis] - row) < 0:
                        joints.add(round(p[1 - axis] + (q[1 - axis] - p[1 - axis]) * (row - p[axis]) / (q[axis] - p[axis]), 4))
            long = 0.61 if kind == 'grip60' else 1.222
            while b - cuts[-1] > long + 0.003:
                near = [j for j in joints if long / 4 < j - cuts[-1] <= long + 0.003 and b - j > 0.1]
                cuts.append(max(near) if near else cuts[-1] + long)
            cuts.append(b)
            high, out = (0.15, 0.012) if bath else (0.07, 0.0008)
            back = mat(f'joint {kind}', linear(tiling['kinds'][kind]['rgb'], 0.85 if bath else 0.4), 0.9)

            def face(s0, s1, z0, z1, off, m, uv=None):
                me = bpy.data.meshes.new('skirting')
                corners = []
                for s, z in ((s0, z0), (s1, z0), (s1, z1), (s0, z1)):
                    c = [0, 0, z]
                    c[axis], c[1 - axis] = at + side * off, s
                    corners.append(tuple(c))
                me.from_pydata(corners, [], [(0, 1, 2, 3)])
                if uv:
                    for loop, w in zip(me.uv_layers.new().data, uv):
                        loop.uv = w
                me.materials.append(m)
                bpy.context.collection.objects.link(bpy.data.objects.new('skirting', me))
            if bath:  # the strip stands on the wall
                lo, hi = [0, 0, base], [0, 0, base + high]
                lo[axis], hi[axis], lo[1 - axis], hi[1 - axis] = at, at + side * out, a, b
                mesh_box(Vector(lo), Vector(hi), back, 0.001)
            else:
                face(a, b, base, base + high + 0.0025, out / 2, back)
            wide = 0.202 if kind == 'plank' else 1.222 if kind == 'stone120' else 0.61
            for n, (s0, s1) in enumerate(zip(cuts, cuts[1:])):
                u, v = min(1, (s1 - s0) / long), (0.08 + 0.27 * n + 0.11 * len(run)) % (1 - min(0.9, high / wide))
                face(s0 + 0.001, s1 - 0.001, base + 0.003, base + high, out + 0.0003, tile_mat('marbleskirt' if bath else kind), ((0, v), (u, v), (u, v + high / wide), (0, v + high / wide)))


def slabs(name, color, w, h, wall=False, rough=0.35):
    """Large stone tiles with faint veins, on a floor or on walls facing either way."""
    if name in mats:
        return mats[name]
    m = mat(name, color, rough)
    nt = m.node_tree
    new, link = nt.nodes.new, nt.links.new
    co, brick, warp, ramp, tone = new('ShaderNodeNewGeometry'), new('ShaderNodeTexBrick'), new('ShaderNodeTexNoise'), new('ShaderNodeValToRGB'), new('ShaderNodeMix')
    vec = co.outputs['Position']
    if wall:
        sep, add, uv = new('ShaderNodeSeparateXYZ'), new('ShaderNodeMath'), new('ShaderNodeCombineXYZ')
        link(vec, sep.inputs[0])
        link(sep.outputs['X'], add.inputs[0])
        link(sep.outputs['Y'], add.inputs[1])
        link(add.outputs[0], uv.inputs['X'])
        link(sep.outputs['Z'], uv.inputs['Y'])
        vec = uv.outputs[0]
    for k, v in (('Scale', 1), ('Brick Width', w), ('Row Height', h), ('Mortar Size', 0.0015), ('Mortar Smooth', 0)):
        brick.inputs[k].default_value = v
    brick.offset = 0.0 if wall or w / h < 3 else 0.37
    brick.inputs['Color1'].default_value = (*color, 1)
    brick.inputs['Color2'].default_value = (*[c * (0.96 if w / h < 3 else 0.80) for c in color], 1)
    brick.inputs['Mortar'].default_value = (*[c * 0.55 for c in color], 1)
    link(vec, brick.inputs['Vector'])
    warp.inputs['Scale'].default_value, warp.inputs['Detail'].default_value, warp.inputs['Distortion'].default_value = 1.1, 7, 1.6
    link(vec, warp.inputs['Vector'])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.44, (0.90, 0.90, 0.90, 1)
    e[1].position, e[1].color = 0.56, (0.93, 0.93, 0.93, 1)
    e.new(0.5).color = (1, 1, 1, 1)
    link(warp.outputs['Fac'], ramp.inputs['Fac'])
    tone.data_type, tone.blend_type = 'RGBA', 'MULTIPLY'
    tone.inputs['Factor'].default_value = 1
    link(brick.outputs['Color'], tone.inputs['A'])
    link(ramp.outputs['Color'], tone.inputs['B'])
    link(tone.outputs['Result'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    return m


def turned(at, profile, m, sx=1.0, sy=1.0, n=48, thick=0.0):
    """Round or oval body from a list of (radius, height)."""
    verts = [(at.x + r * sx * math.cos(j / n * math.tau), at.y + r * sy * math.sin(j / n * math.tau), at.z + z) for r, z in profile for j in range(n)]
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(profile) - 1) for j in range(n)]
    me = bpy.data.meshes.new('turned')
    me.from_pydata(verts, [], faces)
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('turned', me)
    bpy.context.collection.objects.link(o)
    if thick:
        o.modifiers.new('s', 'SOLIDIFY').thickness = thick
    return o


def oval_bath(at, rings, m):
    """Free-standing bath with straight sides and round ends. rings are (half length, half width, height), up the outside and down the inside."""
    n, verts = 96, []
    for a, b, z in rings:
        for j in range(n):
            c, s = math.cos((j + 0.5) / n * math.tau), math.sin((j + 0.5) / n * math.tau)
            verts.append((at.x + math.copysign(a - b, c) + b * c, at.y + b * s, at.z + z))
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rings) - 1) for j in range(n)]
    me = bpy.data.meshes.new('bath')
    me.from_pydata(verts, [], faces)
    me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('bath', me)
    bpy.context.collection.objects.link(o)
    return o


def rods(pairs, r, m):
    """Many thin straight bars as one object."""
    c = bpy.data.curves.new('rods', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution = '3D', r, 2
    c.use_fill_caps = True
    for a, b in pairs:
        s = c.splines.new('POLY')
        s.points.add(1)
        s.points[0].co, s.points[1].co = (*a, 1), (*b, 1)
    c.materials.append(m)
    bpy.context.collection.objects.link(bpy.data.objects.new('rods', c))


def frame(axis, a, b, at, out, z0, z1, w, d, m, base=True):
    """Four rails around an opening, w wide and standing d out from the wall."""
    t = at + d * out
    upright(axis, a - w, a, at, t, z0, z1 + w * U, m)
    upright(axis, b, b + w, at, t, z0, z1 + w * U, m)
    upright(axis, a, b, at, t, z1, z1 + w * U, m)
    if base:
        upright(axis, a, b, at, t, z0, z0 + w * U, m)


def doorset(axis, a, b, at, out, handle=1):
    """White door in a walnut frame. handle is 1 at the b side and -1 at the a side."""
    frame(axis, a, b, at, out, 0, 2.35, 3.2, 1.0, walnut, base=False)
    upright(axis, a, b, at, at + 0.4 * out, 0, 2.35, white)
    upright(axis, a, b, at + 0.4 * out, at + 0.42 * out, 1.02, 1.024, steel)
    h, e = (b - 3, b - 9) if handle > 0 else (a + 3, a + 9)
    rods([(spot(axis, h, at + 0.4 * out, 1.02), spot(axis, h, at + 2.6 * out, 1.02)), (spot(axis, h, at + 2.6 * out, 1.02), spot(axis, e, at + 2.6 * out, 1.02))], 0.009, steel)


def shaker(axis, a, b, at, out, z0, z1, knob=None, glazed=False):
    """White cabinet door with a raised frame."""
    g = 0.15
    a, b, z0, z1 = a + g, b - g, z0 + g * U, z1 - g * U
    if not glazed:
        upright(axis, a, b, at, at + 0.5 * out, z0, z1, white)
    w = 2.6
    frame(axis, a + w, b - w, at, out, z0 + 0, z1 - w * U, w, 1.0, white)
    if glazed:
        for i in (1, 2, 3):
            z = z0 + (z1 - z0) * i / 4
            upright(axis, a, b, at, at + 0.8 * out, z - 0.006, z + 0.006, white)
        m = (a + b) / 2
        upright(axis, m - 0.3, m + 0.3, at, at + 0.8 * out, z0, z1, white)
    if knob:
        k, z = knob
        cyl(spot(axis, a + (b - a) * k, at + 1.6 * out, z), 0.014, 0.025, dark, 'Y' if axis == 'x' else 'X', 20)


def fronds(at, count, length, seed, material, rise=0.9, wide=0.24, room=None):
    """Arching palm leaves from one point, kept inside a room (x0, y0, x1, y1)."""
    lo, hi = (P(room[0], room[3]), P(room[2], room[1])) if room else (None, None)

    def keep(p):
        if room:
            p.x = min(max(p.x, min(lo.x, hi.x)), max(lo.x, hi.x))
            p.y = min(max(p.y, lo.y), hi.y)
        return p
    rnd = random.Random(seed)
    verts, faces = [], []
    for i in range(count):
        a, k = i / count * math.tau + rnd.uniform(-0.3, 0.3), rnd.uniform(0.75, 1.1) * length
        u, up = Vector((math.cos(a), math.sin(a), 0)), rnd.uniform(0.55, 1.2) * rise
        side = Vector((-u.y, u.x, 0))
        pts = [keep(at + u * k * t + Vector((0, 0, k * (up * 1.7 * t - 1.5 * t * t)))) for t in (j / 18 for j in range(19))]
        cable(pts[::3], 0.004, material)
        for j in range(3, 19):
            l = k * wide * math.sin(math.pi * min(1, j / 18 * 0.85 + 0.15)) ** 0.7
            d = (pts[j] - pts[j - 1]).normalized()
            for s in (-1, 1):
                tip = keep(pts[j] + (side * s + d * 0.8).normalized() * l - Vector((0, 0, l * 0.35)))
                q = len(verts)
                mid = pts[j].lerp(tip, 0.45)
                verts += [tuple(pts[j]), tuple(mid + d * 0.011), tuple(tip), tuple(mid - d * 0.011)]
                faces.append((q, q + 1, q + 2, q + 3))
    me = bpy.data.meshes.new('fronds')
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    bpy.context.collection.objects.link(bpy.data.objects.new('fronds', me))


def pot(x, y, h=0.42, r=0.21):
    turned(P(x, y), [(0, 0), (r * 0.62, 0), (r * 0.9, h * 0.35), (r, h * 0.7), (r * 0.86, h), (r * 0.78, h), (r * 0.78, h * 0.9), (0, h * 0.9)], ceramic)


def palm(x, y, h, seed, room):
    pot(x, y)
    fronds(P(x, y, 0.4), 15, h * 0.62, seed, leafy, 1.25, room=room)


def rug(x0, y0, x1, y1, ends='x'):
    """Pale rug with a dark brown band at two ends."""
    box(x0, y0, x1, y1, 0, 0.010, carpet)
    for k in (0, 1):
        if ends == 'x':
            x = (x0 + 3, x1 - 5)[k]
            box(x, y0, x + 2, y1, 0.0, 0.0115, brown)
        else:
            y = (y0 + 3, y1 - 5)[k]
            box(x0, y, x1, y + 2, 0.0, 0.0115, brown)


def dining_chair(x, y, face):
    """White seat with a curved back on slanted walnut legs. face is the side it looks to, in degrees."""
    c, a0 = P(x, y), math.radians(face)
    turned(c, [(0, 0.44), (0.21, 0.44), (0.235, 0.46), (0.22, 0.485), (0, 0.475)], cream, 1, 1, 32)
    n, verts = 22, []
    for i in range(n + 1):
        t = i / n * 2 - 1
        a = a0 + math.pi + t * 1.75
        r = 0.26 + 0.05 * abs(t) ** 2
        lo, hi = 0.655, 0.80 - 0.10 * abs(t) ** 1.5
        verts += [(c.x + math.cos(a) * r, c.y + math.sin(a) * r, lo), (c.x + math.cos(a) * (r + 0.03), c.y + math.sin(a) * (r + 0.03), hi)]
    me = bpy.data.meshes.new('back')
    me.from_pydata(verts, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)])
    me.materials.append(cream)
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('back', me)
    bpy.context.collection.objects.link(o)
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness = 0.03
    legs = []
    for k, top in ((0.75, 0.665), (-0.75, 0.665), (2.35, 0.68), (-2.35, 0.68)):
        a = a0 + k
        d = Vector((math.cos(a), math.sin(a), 0))
        legs.append((c + d * 0.29, c + d * 0.245 + Vector((0, 0, top))))
    rods(legs, 0.014, walnut)


def right_of(axis, out):
    """Direction along a wall that is on the right of someone who faces it."""
    return (out if axis == 'x' else -out) * (-1 if flip else 1)


def tap(axis, along, at, out, z=1.02):
    """Two-hole basin tap in the wall: round plates of 68 mm, 110 mm apart, a flat spout that reaches 171 mm, and the lever on the right."""
    turn, lever = 'Y' if axis == 'x' else 'X', along + right_of(axis, out) * 0.110 / U
    for c in (along, lever):
        cyl(spot(axis, c, at + 0.2 * out, z), 0.034, 0.010, chrome, turn, 64)
    w = 0.015 / U
    upright(axis, along - w, along + w, at, at + 0.181 / U * out, z - 0.009, z + 0.009, chrome, 0.006)
    cyl(spot(axis, along, at + 0.171 / U * out, z - 0.012), 0.011, 0.008, chrome, 'Z', 32)
    cyl(spot(axis, lever, at + 1.3 * out, z), 0.022, 0.045, chrome, turn, 48)
    w = 0.014 / U
    upright(axis, lever - w, lever + w, at + 0.045 / U * out, at + 0.059 / U * out, z - 0.085, z + 0.018, chrome, 0.006)


def vanity(axis, a, b, at, out):
    """Floating white unit of 120 x 46 x 60 cm with two drawers and recessed grips, the basin in one piece with the top, a strip of light below, and a round mirror with LED built in."""
    m, d = (a + b) / 2, 0.46 / U * out
    a, b = m - 0.60 / U, m + 0.60 / U
    upright(axis, a + 1, b - 1, at + 6.8 * out, at + 7.2 * out, 0.256, 0.261, lit('basin', 350, 0.008, 0.5 if night else 0.2, LIGHT[3000]))
    on = 1e-6 if night else 0.8
    front, side = d - 0.020 / U * out, 0.018 / U
    body = upright(axis, a + side, b - side, at, d + at - 0.055 / U * out, 0.262, 0.846, white)
    for e in (a, b - side):
        upright(axis, e, e + side, at, at + front, 0.262, 0.846, white, 0.001)
    upright(axis, a + side, b - side, at, at + front, 0.262, 0.280, white)
    for z0, z1 in ((0.262, 0.520), (0.556, 0.808)):
        upright(axis, a, b, at + front, at + d, z0, z1, white, 0.002)
    top = upright(axis, a - 0.1, b + 0.1, at, at + d + 0.1 * out, 0.846, 0.862, ceramic, 0.004)
    w = 0.30 / U
    cut = upright(axis, m - w, m + w, at + 0.095 / U * out, at + 0.405 / U * out, 0.755, 0.95, ceramic, 0.04)
    cut.hide_render = True
    for o in (body, top):
        c = o.modifiers.new('c', 'BOOLEAN')
        c.object, c.operation = cut, 'DIFFERENCE'
    tap(axis, m, at, out)
    r = 0.46
    glassy = mat('mirror', (0.9, 0.9, 0.9), 0.01, 1.0)
    turn = 'Y' if axis == 'x' else 'X'
    # Light all round behind the mirror, and a frosted ring near its edge
    cyl(spot(axis, m, at + 0.7 * out, 1.58), r - 0.05, 0.026, lit('mirror halo', 500, 0.026, on), turn, 96)
    cyl(spot(axis, m, at + 2.0 * out, 1.58), r, 0.03, glassy, turn, 96)
    ring(spot(axis, m, at + 2.8 * out, 1.58), r - 0.055, r - 0.030, lit('mirror ring', 500, 0.025, on), turn)
    for k, h in ((0.86, 0.14), (0.91, 0.10)):
        turned(spot(axis, a + (b - a) * k, at + 9 * out, 0.862), [(0, 0), (0.03, 0), (0.032, h * 0.6), (0.012, h * 0.8), (0.012, h), (0, h)], ceramic if h > 0.12 else brown, n=20)
    for k, h in ((0, 0.018), (1, 0.052)):  # folded hand towels
        upright(axis, a + 4, a + 13 - k, at + 12 * out, at + 18 * out, 0.846 + h, 0.876 + h, linen, 0.012)


def radiator(axis, mid, at, out):
    """White towel radiator with staggered groups of flat bars, and two towels."""
    for d in (-1, 1):
        rods([(spot(axis, mid + d * 1.2, at + 2.5 * out, 0.5), spot(axis, mid + d * 1.2, at + 2.5 * out, 2.05))], 0.012, white)
    for i in range(6):
        s = 5 if i % 2 else -5
        for j in range(4):
            z = 0.58 + i * 0.25 + j * 0.042
            upright(axis, mid + s - 10, mid + s + 10, at + 2.9 * out, at + 3.8 * out, z, z + 0.03, white, 0.002)
    for s, z0, m in ((-9, 0.75, towel), (8, 0.95, brown)):
        for k in range(4):
            upright(axis, mid + s - 5 + k * 2.3, mid + s - 2.4 + k * 2.3, at + 3.6 * out, at + (5.2 + 0.5 * (k % 2)) * out, z0, z0 + 0.72, m, 0.012)


def toilet(axis, along, at, out):
    sx, sy = (1, 1.35) if axis == 'x' else (1.35, 1)
    c = spot(axis, along, at + 13 * out)
    turned(c, [(0, 0.12), (0.09, 0.12), (0.13, 0.2), (0.175, 0.32), (0.185, 0.385), (0, 0.385)], ceramic, sx, sy)
    turned(c, [(0, 0.39), (0.185, 0.39), (0.19, 0.40), (0.187, 0.42), (0, 0.425)], ceramic, sx, sy)
    upright(axis, along - 7.8, along + 7.8, at, at + 10 * out, 0.14, 0.42, ceramic, 0.02)
    upright(axis, along - 5.5, along + 5.5, at, at + 0.5 * out, 0.85, 1.0, white, 0.003)


def rain_shower(x, y, out):
    """Chrome shower in the wall: a 25 cm head on an arm, a round plate of 20 cm with two knobs, and a hand shower on its right, where its pipe was built."""
    left = -right_of('x', out)
    cyl(P(x, y + 0.25 * out, 2.13), 0.030, 0.010, chrome, 'Y')
    cable([P(x, y, 2.13), P(x, y + 5 * out, 2.165), P(x, y + 12 * out, 2.213), P(x, y + 17 * out, 2.245), P(x, y + 18.3 * out, 2.245), P(x, y + 18.4 * out, 2.20), P(x, y + 18.4 * out, 2.13)], 0.011, chrome)
    turned(P(x, y + 18.4 * out, 2.10), [(0, 0), (0.122, 0), (0.125, 0.004), (0.122, 0.008), (0.03, 0.016), (0.018, 0.045), (0, 0.045)], chrome, n=96)
    cyl(P(x, y + 0.25 * out, 1.05), 0.10, 0.010, chrome, 'Y', 96)
    for z in (1.0, 1.10):
        cyl(P(x, y + 1.7 * out, z), 0.0235, 0.052, chrome, 'Y')
        cyl(P(x, y + 2.2 * out, z + 0.027), 0.005, 0.012, chrome, 'Z', 16)
    h = x - left * 0.19 / U
    cyl(P(h, y + 0.25 * out, 1.10), 0.027, 0.010, chrome, 'Y')
    cyl(P(h, y + 1.4 * out, 1.10), 0.013, 0.05, chrome, 'Y')
    cable([P(h, y + 2.6 * out, 1.05), P(h, y + 2.6 * out, 1.14), P(h, y + 2.6 * out, 1.22), P(h, y + 2.7 * out, 1.27)], 0.013, chrome)
    cyl(P(h, y + 3.0 * out, 1.30), 0.055, 0.022, chrome, 'Y', 64)
    cable([P(h, y + 2.6 * out, 1.05), P(h, y + 2.6 * out, 0.80), P(h + left * 0.4, y + 2.4 * out, 0.36), P(h - left * 0.9, y + 2.0 * out, 0.31), P(h - left * 2.2, y + 1.6 * out, 0.36), P(h - left * 1.4, y + 1.0 * out, 0.85), P(h, y + 0.9 * out, 1.08)], 0.006, chrome)


def bath_tap(x, y, toward):
    """Chrome tap standing on the floor, 1.16 m high. The spout reaches 20 cm towards the given point, and the hand shower hangs on the other side."""
    dx, dy = toward[0] - x, toward[1] - y
    far = math.hypot(dx, dy) * U
    at = lambda s, z: P(x + s / far * dx, y + s / far * dy, z)
    turned(P(x, y, 0.004), [(0, 0), (0.10, 0), (0.10, 0.047), (0.097, 0.05), (0, 0.05)], chrome, n=96)
    rods([(at(0, 0.04), at(0, 0.85))], 0.0225, chrome)
    rods([(at(0, 0.84), at(0, 1.05))], 0.015, chrome)
    cable([at(0, 1.02), at(0, 1.05)] + [at(0.0985 - 0.0985 * math.cos(k / 12 * math.pi), 1.045 + 0.100 * math.sin(k / 12 * math.pi)) for k in range(1, 12)] + [at(0.197, 1.045), at(0.197, 1.03)], 0.015, chrome)
    rods([(at(-0.065, 0.867), at(0.076, 0.867)), (at(0, 0.79), at(0.079, 0.79))], 0.024, chrome)
    rods([(at(0.066, 0.88), at(0.066, 0.925)), (at(0.070, 0.78), at(0.070, 0.69))], 0.005, chrome)
    rods([(at(-0.041, 0.88), at(-0.041, 1.07))], 0.012, chrome)
    cable([at(-0.041, 0.85), at(-0.043, 0.55), at(-0.05, 0.24), at(-0.035, 0.19), at(0.0, 0.22), at(0.030, 0.55), at(0.022, 0.80)], 0.006, chrome)


def living_kitchen():
    shell(835, 433, 1197, 812, floor)
    T = 8
    # North wall with the 5.35 m opening
    box(820, 433 - T, 876, 433, 0, H, wall)
    box(1129, 433 - T, 1176, 433, 0, H, wall)
    window(876, 426, 1129, 426, panes=2)
    # West: picture window, wall, corridor opening, hall shelving
    box(835 - T, 520, 835, 547, 0, H, sage)
    box(835 - T, 433, 835, 520, 0, SILL, sage)
    window(829, 433, 829, 520, SILL, PATIO)
    box(834.4, 433, 835, 520, PATIO, H, sage)
    box(835 - T, 655, 838, 662, 0, H, wall)
    box(806, 662, 811, 746, 0, H, sage)
    hall_shelves()
    box(835 - T, 746, 835, 796, 0, H, wall)
    # The door to the entrance patio
    box(700, 540, 724, 547, 0, H, wall)
    box(809, 540, 835, 547, 0, H, wall)
    window(724, 540, 809, 540, 0, 2.35, door=(0,))
    box(730, 547, 731.2, 549, 0.75, 2.0, steel, 0.004)
    # Corridor to bedroom 1
    box(339, 655, 827, 657, 0, H, wall)
    box(339, 603, 698, 605, 0, H, wall)
    box(698, 547, 700, 605, 0, H, sage)
    box(806, 657, 827, 662, 0, H, sage)
    box(806, 746, 827, 750, 0, H, sage)
    doorset('y', 554, 597, 700, 1)
    box(337, 605, 339, 655, 0, H, wall)
    doorset('y', 609, 651, 339, 1)
    doorset('x', 701, 744, 655, -1)  # bathroom 3
    for z0, z1, m in ((-0.05, 0, floor), (H, H + 0.1, ceil)):
        box(698, 540, 821, 603, z0, z1, m)
        box(337, 603, 821, 657, z0, z1, m)
        box(806, 657, 821, 750, z0, z1, m)
    # South: entrance glazing, column, kitchen wall with window over the worktop
    window(835, 788, 942, 788, panes=[0, 0.26, 0.79, 1], door=(1,), z1=2.59)
    box(911, 786, 912.5, 788, 0.75, 2.2, steel, 0.004)
    box(942, 760, 959, 820, 0, H, sage)
    lattice()
    box(959, 812, 1017, 820, 0, H, sage)
    box(1112, 812, 1205, 820, 0, H, sage)
    box(1017, 812, 1112, 820, 0, 1.30, sage)
    window(1017, 814, 1112, 814, 1.30, 2.70, panes=2)
    box(1017, 812, 1112, 814, 2.70, H, sage)
    # East, with the way to the bedroom 2 hall
    box(1168, 433, 1176, 606, 0, H, sage)
    box(1168, 655, 1205, 672, 0, H, sage)
    box(1197, 672, 1205, 820, 0, H, sage)
    box(1302, 600, 1309, 660, 0, H, wall)
    doorset('y', 609, 651, 1302, -1)
    box(1176, 598, 1302, 606, 0, H, wall)
    box(1205, 655, 1302, 662, 0, H, wall)
    box(1211, 598, 1309, 660, -0.05, 0, floor)
    box(1211, 598, 1309, 660, H, H + 0.1, ceil)
    lay(330, 420, 1312, 830, (2,), ('stone120', 'stone120x60'))
    kitchen()
    # Dining table by the picture window
    rug(858, 446, 952, 592)
    black = mat('blackglass', (0.012, 0.014, 0.016), 0.04)
    box(882, 461, 928, 575, 0.735, 0.75, black, 0.004)
    for y in (482, 554):
        s = 1 if y < 518 else -1
        rods([(P(905 + k * 19, y - s * 9, 0), P(905 + k * 9, y + s * 7, 0.735)) for k in (-1, 1)], 0.021, walnut)
        box(893, y + s * 5, 917, y + s * 9, 0.70, 0.735, walnut)
    for y in (483, 518, 553):
        dining_chair(873, y, 0)
        dining_chair(937, y, 180)
    turned(P(905, 520, 0.75), [(0, 0), (0.05, 0), (0.11, 0.05), (0.13, 0.09), (0.12, 0.09), (0.04, 0.02), (0, 0.02)], brown)
    turned(P(903, 500, 0.75), [(0, 0), (0.035, 0), (0.05, 0.10), (0.02, 0.19), (0.026, 0.23)], ceramic)
    leaves([P(903, 500, 1.06)], 0.09, 0.022, 90, cream, 3)
    for x in (892, 918):
        for y in (483, 553):
            turned(P(x, y, 0.75), [(0, 0.004), (0.13, 0.008), (0.135, 0.014), (0, 0.010)], leafy)
            turned(P(x, y, 0.76), [(0, 0), (0.04, 0), (0.075, 0.045), (0.07, 0.045), (0, 0.01)], ceramic)
    # Sofa facing the television, with the long seat on the kitchen side
    base = mat('strap', (0.10, 0.055, 0.03), 0.5)
    for a in ((1024, 478, 1064, 521), (1024, 522, 1064, 565), (1024, 566, 1064, 609), (1065, 566, 1106, 609)):
        box(*a, 0.13, 0.42, cream, 0.06)
    box(1016, 478, 1027, 609, 0.40, 0.68, cream, 0.045)
    box(1027, 600, 1068, 611, 0.40, 0.68, cream, 0.045)
    for y in (499, 543, 588):
        box(1023.4, y - 3.5, 1030, y + 3.5, 0.11, 0.41, base, 0.006)
        box(1015.5, y - 3.5, 1027.4, y + 3.5, 0.36, 0.69, base, 0.01)
    for x in (1028, 1060, 1102):
        for y in (482, 605) if x < 1100 else (570, 605):
            cyl(P(x, y, 0.065), 0.018, 0.13, dark, verts=16)
    for x, y in ((1030, 490), (1030, 515), (1030, 575)):
        o = box(x - 1, y - 10, x + 7, y + 10, 0.42, 0.76, pillow, 0.07)
        o.rotation_euler.y = math.radians(-14)
    # Television and sideboard on the green wall
    box(1165.2, 469, 1167.8, 540, 1.18, 2.03, dark, 0.004)
    panel('y', 470, 539, 1165.1, 1.19, 2.02, picture('view', 0.004 if evening else 0.02, 0.2))
    box(1147, 458, 1167, 551, 0.2, 0.74, walnut, 0.003)
    for i in range(3):
        w = 87 / 3
        for z in (0.23, 0.40, 0.57) if i else (0.23,):
            box(1146.4, 461 + i * w + 0.2, 1147.5, 461 + (i + 1) * w - 0.2, z, z + (0.16 if i else 0.50) - 0.005, white, 0.002)
    for y in (464, 545):
        for x in (1150, 1164):
            cyl(P(x, y, 0.1), 0.013, 0.2, walnut, verts=16)
    for i, y in enumerate((486, 500, 514, 527)):
        o = box(1158, y - 4.2, 1159, y + 4.2, 0.74, 0.94 - 0.03 * (i % 2), walnut, 0.002)
        panel('y', y - 3.4, y + 3.4, 1157.9, 0.757, 0.92 - 0.03 * (i % 2), picture('forest'), (0.2 * i, 0.3, 0.2 * i + 0.2, 0.6))
    palm(1148, 446, 1.8, 4, (1100, 434, 1167, 470))
    # Buttons
    plate(951, 760, 3, (0, -1))
    plate(1182, 655, 3, (0, -1))
    plate(942, 772, 4, (-1, 0))
    living_lights()


def hall_shelves():
    """Walnut shelving with a mirror, across from the kitchen, with a light under its top shelf."""
    box(811, 663, 813, 745, 0.05, 2.35, walnut)
    for y in (663, 689, 716, 743.5):
        box(811, y, 836, y + 1.5, 0.05, 2.24, walnut)
    box(811, 663, 837, 745, 2.20, 2.24, walnut, 0.003)
    for z in (0.9, 1.25, 1.6, 1.92):
        box(813, 664, 834, 689, z, z + 0.025, walnut)
    for z in (0.9, 1.55):
        box(813, 690, 834, 716, z, z + 0.025, walnut)
    for a, b in ((664, 689), (690.5, 716), (717.5, 743)):
        for z in (0.08, 0.30):
            box(813, a + 0.3, 835.5, b - 0.3, z, z + 0.21, walnut, 0.003)
    box(813, 718, 814, 743, 0.55, 2.18, mat('mirror', (0.9, 0.9, 0.9), 0.01, 1.0))
    for i, (y, z, m) in enumerate(((671, 1.625, ceramic), (682, 1.625, brown), (676, 1.275, ceramic), (703, 1.575, pillow), (698, 0.925, ceramic), (671, 0.925, pillow), (677, 1.945, ceramic))):
        r = 0.07 + 0.015 * (i % 3)
        turned(P(824, y, z), [(0, 0), (r * 0.5, 0), (r, r * 0.9), (r * 0.75, r * 1.7), (r * 0.3, r * 2.0), (r * 0.36, r * 2.2)], m, n=32)
    box(816, 696, 830, 711, 0.925, 1.06, linen, 0.004)
    box(833.6, 664, 834.1, 744, 2.194, 2.199, lit('low', 600, 0.010, 0.6, WARMER))
    for z in (1.945, 2.24):
        for y in (668, 684, 706, 730) if z > 2 else ():
            turned(P(824, y, z), [(0, 0), (0.07, 0), (0.11, 0.09), (0.08, 0.19), (0.05, 0.21)], ceramic if y % 4 else pillow, n=32)


def lattice():
    """Walnut screen of crossing sticks between the entrance and the kitchen."""
    y0, y1, x = 727, 759, 950.5
    for y in (y0, y1 - 2):
        box(x - 3, y, x + 3, y + 2, 0.001, H - 0.001, walnut)
    box(x - 2.9, y0 + 2, x + 2.9, y1 - 2, 0.001, 0.16, walnut)
    box(x - 2.9, y0 + 2, x + 2.9, y1 - 2, H - 0.06, H - 0.001, walnut)
    rnd, z, sticks = random.Random(8), 0.12, []
    while z < H - 0.12:
        a, b = z + rnd.uniform(-0.05, 0.30), z + rnd.uniform(-0.05, 0.30)
        if rnd.random() < 0.3:
            b = a + rnd.choice((-1, 1)) * rnd.uniform(0.3, 0.55)
        sticks.append([P(x, y, min(max(k, 0.12), H - 0.05)) for y, k in ((y0 + 1, a), (y1 - 1, b))])
        z += 0.115
    rods(sticks, 0.012, walnut)


def kitchen():
    """White framed cabinets, black tops, a black fridge and an island with three pendants."""
    black = mat('blacktop', (0.018, 0.019, 0.021), 0.28)
    # Oven tower and wall cabinets on the east wall
    box(1170, 672, 1197, 706, 0, 2.62, white, 0.002)
    for z0, z1 in ((0.08, 0.36), (2.05, 2.60)):
        if z0 < 1:
            shaker('y', 672, 706, 1170, -1, z0, z1, (0.5, 0.30))
        else:
            shaker('y', 672, 689, 1170, -1, z0, z1, (0.86, z0 + 0.06))
            shaker('y', 689, 706, 1170, -1, z0, z1, (0.14, z0 + 0.06))
    for z0, z1 in ((0.40, 0.62), (0.64, 1.28), (1.30, 2.00)):
        box(1168.9, 674, 1170.5, 704, z0, z1, dark, 0.004)
        rods([(P(1167.4, 677, z1 - 0.09), P(1167.4, 701, z1 - 0.09))], 0.008, steel)
    box(1168.6, 681, 1169, 697, 1.92, 1.97, mat('clockface', (0.25, 0.45, 0.5), emit=0.02))
    box(1172, 706, 1197, 812, 0.08, 0.87, white)
    box(1171, 706, 1197, 812, 0.88, 0.915, black, 0.002)
    for i, (a, b) in enumerate(((706, 733), (733, 760), (760, 785))):
        shaker('y', a, b, 1172, -1, 0.70, 0.87, (0.5, 0.785))
        shaker('y', a, b, 1172, -1, 0.09, 0.69, (0.85 if i % 2 else 0.15, 0.62))
    cupboard = mat('cupboard', (0.70, 0.69, 0.66), 0.5)
    box(1181, 706, 1197, 790, 1.45, 1.47, white)
    box(1196, 706, 1197, 790, 1.45, 2.62, cupboard)
    for y in (706, 733.5, 761, 789):
        box(1181, y, 1197, y + 1, 1.45, 2.62, white)
    for z in (2.27, 2.60):
        box(1181, 706, 1197, 790, z, z + 0.02, white)
    box(1181.5, 707, 1197, 761, 1.46, 2.27, white)
    shaker('y', 706.5, 734, 1181, -1, 1.45, 2.28, (0.85, 1.55))
    shaker('y', 734, 761.5, 1181, -1, 1.45, 2.28, (0.15, 1.55))
    shaker('y', 761.5, 790, 1181, -1, 1.45, 2.28, (0.15, 1.55), glazed=True)
    for z in (1.72, 2.0):
        box(1183, 762, 1196, 789, z, z + 0.008, glass())
    for y, z, m in ((768, 1.47, ceramic), (780, 1.47, ceramic), (770, 1.728, ceramic), (782, 2.008, pillow), (715, 2.29, ceramic), (745, 2.29, pillow), (778, 2.29, brown)):
        turned(P(1189, y, z), [(0, 0), (0.04, 0), (0.075, 0.07), (0.06, 0.13), (0.045, 0.16)], m, n=24)
    for i in range(8):
        box(1184, 721 + i * 1.3, 1195, 722 + i * 1.3, 2.29, 2.46 + 0.02 * (i % 3), (brown, linen, pillow)[i % 3])
    turned(P(1184, 689, 2.62), [(0, 0), (0.09, 0), (0.12, 0.12), (0.11, 0.17), (0, 0.15)], ceramic, n=32)
    fronds(P(1184, 689, 2.76), 16, 0.24, 6, leafy, 0.8, 0.4)
    upright('y', 712, 783, 1183.5, 1184.5, 1.443, 1.45, lit('worktop', 840, 0.021, 0.7))
    # Fridge and the window wall
    box(959.5, 780, 987, 811, 0.03, 1.80, dark, 0.008)
    box(973.1, 779.6, 973.4, 781, 0.05, 1.79, black)
    box(962.5, 779.3, 970, 780.5, 1.0, 1.38, steel, 0.004)
    for x in (971.6, 974.9):
        rods([(P(x, 777.8, 0.5), P(x, 777.8, 1.6))], 0.009, dark)
    turned(P(972, 797, 1.80), [(0, 0), (0.12, 0), (0.17, 0.14), (0.15, 0.25), (0, 0.22)], ceramic)
    fronds(P(972, 797, 2.03), 22, 0.30, 9, leafy, 0.6, 0.4)
    box(988, 788, 1172, 812, 0.08, 0.87, white)
    box(988, 790, 1172, 812, 0, 0.08, dark)
    box(988, 785.5, 1172, 812, 0.88, 0.915, black, 0.002)
    units = (988, 1008, 1036, 1078, 1098, 1122, 1146, 1171)
    for i, (a, b) in enumerate(zip(units, units[1:])):
        if i == 1:
            box(a + 0.3, 786.8, b - 0.3, 789, 0.10, 0.87, dark, 0.003)
            rods([(P(a + 4, 785.5, 0.74), P(b - 4, 785.5, 0.74))], 0.008, steel)
        elif i == 2:  # double white sink
            box(a, 784.6, b, 808, 0.66, 0.921, ceramic, 0.012)
            for c in (a + 1.5, (a + b) / 2 + 0.6):
                box(c, 787, c + 18.2, 805, 0.919, 0.9225, mat('basin', (0.55, 0.55, 0.54), 0.2), 0.001)
            shaker('x', a, (a + b) / 2, 788, -1, 0.09, 0.64, (0.85, 0.56))
            shaker('x', (a + b) / 2, b, 788, -1, 0.09, 0.64, (0.15, 0.56))
        else:
            shaker('x', a, b, 788, -1, 0.70, 0.87, (0.5, 0.785))
            shaker('x', a, b, 788, -1, 0.09, 0.69, (0.85 if i % 2 else 0.15, 0.62))
    cable([P(1057, 808, 0.92), P(1057, 808, 1.26), P(1057, 804, 1.31), P(1057, 799, 1.25), P(1057, 799, 1.18)], 0.011, steel)
    box(1000, 795, 1016, 808, 0.915, 1.25, dark, 0.01)  # coffee machine
    box(1020, 798, 1031, 807, 0.915, 1.08, ceramic, 0.02)
    box(1016, 810.2, 1113, 814, 1.13, 1.152, white, 0.002)
    # Island: 3.0 x 1.3 m, with open shelves at the ends and on the stool side
    box(1016, 690, 1112, 727, 0.08, 0.86, white)
    for x in (1000, 1015, 1112, 1127):
        box(x, 684, x + 1.2, 727, 0, 0.86, white)
    for z in (0.08, 0.34, 0.60):
        for a, b in ((1000, 1016), (1112, 1128)):
            box(a, 684, b, 727, z, z + 0.02, white)
    for i in range(4):
        shaker('x', 1016 + i * 24, 1040 + i * 24, 690, -1, 0.09, 0.85)
    box(994.7, 670, 1133, 730, 0.88, 0.92, black, 0.004)
    box(998, 673, 1130, 727.2, 0.86, 0.88, dark)
    m = lit('island', 840, 0.02, 0.45, WARMER)
    for a in ((996.5, 671.6, 1131.2, 672.6), (996.5, 727.4, 1131.2, 728.4), (996.5, 671.6, 997.5, 728.4), (1130.2, 671.6, 1131.2, 728.4)):
        box(*a, 0.868, 0.879, m)
    box(1044, 703, 1084, 725, 0.92, 0.924, dark, 0.002)
    for x in (1004, 1121):
        for z in (0.36, 0.62):
            box(x, 690, x + 5, 702, z, z + 0.2, linen, 0.004)
    for x in (1022.5, 1050.5, 1077.5, 1105):
        turned(P(x, 658, 0.63), [(0, 0), (0.19, 0), (0.20, 0.02), (0.19, 0.045), (0, 0.045)], dark)
        turned(P(x, 658, 0.675), [(0, 0), (0.17, 0), (0.18, 0.03), (0.15, 0.06), (0, 0.06)], cream)
        c, verts = P(x, 658), []
        for i in range(19):
            a = math.pi / 2 + (i / 9 - 1) * 1.1
            verts += [(c.x + math.cos(a) * 0.19, c.y + math.sin(a) * 0.19, z) for z in (0.76, 0.93)]
        me = bpy.data.meshes.new('stool')
        me.from_pydata(verts, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(18)])
        me.materials.append(cream)
        o = bpy.data.objects.new('stool', me)
        bpy.context.collection.objects.link(o)
        o.modifiers.new('s', 'SOLIDIFY').thickness = 0.05
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = 0.02, 3
        legs = [Vector((math.cos(k), math.sin(k), 0)) for k in (0.785, 2.356, 3.927, 5.498)]
        rods([(c + d * 0.21, c + d * 0.16 + Vector((0, 0, 0.64))) for d in legs] + [(c + d * 0.18 + Vector((0, 0, 0.6)), c + d * 0.2 + Vector((0, 0, 0.92))) for d in legs[:2]], 0.007, steel)
        for r, z in ((0.20, 0.2), (0.185, 0.4)):
            bpy.ops.mesh.primitive_torus_add(location=c + Vector((0, 0, z)), major_radius=r, minor_radius=0.006, major_segments=48, minor_segments=8)
            bpy.context.object.data.materials.append(steel)
    turned(P(1108, 700, 0.92), [(0, 0), (0.05, 0), (0.14, 0.06), (0.15, 0.09), (0.14, 0.09), (0, 0.02)], ceramic)
    for i, colour in enumerate(((0.75, 0.42, 0.03), (0.72, 0.55, 0.05), (0.35, 0.45, 0.06), (0.75, 0.42, 0.03))):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.04, segments=20, ring_count=12, location=P(1106 + (i % 2) * 4, 698.5 + (i // 2) * 3.6, 1.0))
        bpy.context.object.data.materials.append(mat(f'fruit{i}', colour, 0.45))
    turned(P(1092, 712, 0.92), [(0, 0), (0.035, 0), (0.035, 0.15), (0.014, 0.2), (0.014, 0.25)], pillow, n=24)


def learning():
    """Learning space: mural, desk, sofa, coloured glass sliding wall and the parrot's corner."""
    shell(471, 433, 697, 592, timberfloor)
    box(464, 425, 497, 433, 0, H, sage)
    box(664, 425, 704, 433, 0, H, sage)
    window(497, 425, 664, 425, panes=2)
    box(497, 432.4, 664, 433, HEAD, H, sage)
    box(464, 433, 471, 592, 0, H, sage)
    panel('y', 592, 433, 471.3, 0, H, picture('jungle'), (0, 0, 1, 1))
    # East wall with a picture window and the door to the hall
    box(697, 520, 704, 599, 0, H, sage)
    box(697, 433, 704, 520, 0, SILL, sage)
    if not outside:
        window(698, 433, 698, 520, SILL, PATIO)
    box(696.6, 433, 697.4, 520, PATIO, H, sage)
    doorset('y', 548, 588, 697, -1, -1)
    # Sliding wall in coloured glass
    box(464, 592, 704, 599, 2.36, H, sage)
    for a, b in ((464, 480), (690, 704)):
        box(a, 592, b, 599, 0, H, sage)
    tint = [mat(f'tint{i}', c, 0.08) for i, c in enumerate(((0.80, 0.80, 0.80), (0.36, 0.44, 0.43), (0.52, 0.60, 0.50)))]
    panes = ((480, 505, 0.93, 2.33, 0), (505, 585, 0.93, 2.33, 1), (480, 541, 0.03, 0.93, 2), (541, 585, 0.03, 0.93, 0), (585, 652, 1.62, 2.33, 0), (585, 652, 0.03, 1.62, 2), (652, 690, 1.15, 2.33, 1), (652, 690, 0.03, 1.15, 0))
    for a, b, z0, z1, k in panes:
        a, b = 1170 - b, 1170 - a  # seen from inside, the pale pane is on the left
        box(a, 594, b, 595, z0, z1, tint[k])
        for e in (a, b):
            box(e - 0.9, 592.6, e + 0.9, 596, z0, z1, dark)
        for z in (z0, z1):
            box(a, 592.6, b, 596, z - 0.02, z + 0.02, dark)
    lay(460, 415, 712, 602, (2,), ('plank',))
    rug(520, 452, 642, 548)
    # Leather sofa in a steel frame
    hide = mat('hide', (0.045, 0.028, 0.022), 0.45)
    for a, z0, z1 in (((553, 556, 617, 586), 0.12, 0.42), ((546, 555, 553, 588), 0.12, 0.66), ((617, 555, 624, 588), 0.12, 0.66), ((546, 580, 624, 589), 0.12, 0.70)):
        box(*a, z0, z1, hide, 0.045)
    for x in (545, 625):
        cable([P(x, 556, 0), P(x, 553, 0.3), P(x, 554, 0.62), P(x, 560, 0.63), P(x, 588, 0.55)], 0.014, steel)
    # Desk with drawers, chair and lamp
    box(471.5, 438, 502, 526, 0.72, 0.75, walnut, 0.003)
    box(472, 494, 501, 526, 0.04, 0.72, walnut, 0.003)
    for z0, z1 in ((0.50, 0.70), (0.07, 0.49)):
        for a, b in ((495, 510), (510, 525)):
            box(501, a + 0.3, 501.8, b - 0.3, z0, z1, white, 0.002)
    for x in (473, 500):
        box(x, 439, x + 1.4, 440.4, 0, 0.72, walnut)
    c = P(516, 468)
    box(507, 459, 526, 478, 0.44, 0.48, hide, 0.015)
    o = box(525, 459.5, 526.5, 477.5, 0.52, 0.86, hide, 0.012)
    rods([(c + Vector((0, 0, 0.08)), c + Vector((0, 0, 0.44)))] + [(c + Vector((0, 0, 0.09)), c + Vector((math.cos(a) * 0.29, math.sin(a) * 0.29, 0.04))) for a in (0.785, 2.356, 3.927, 5.498)], 0.012, steel)
    for y in (459, 478):
        cable([P(526, y, 0.80), P(526, y, 0.62), P(512, y, 0.66), P(510, y, 0.46)], 0.009, steel)
    box(482, 455, 484, 470, 0.86, 1.03, dark, 0.004)
    cyl(P(483, 462, 0.8), 0.012, 0.12, dark, verts=16)
    # Parrot on its table stand
    rods([(P(486, 500, 0.77), P(486, 500, 1.05)), (P(486, 516, 0.77), P(486, 516, 1.05)), (P(486, 498, 1.05), P(486, 518, 1.05))], 0.009, steel)
    box(477, 495, 498, 521, 0.75, 0.775, steel, 0.004)
    parrot(P(486, 507, 1.06))
    # Play tree
    pale = mat('palewood', (0.62, 0.50, 0.36), 0.6)
    box(478, 545, 498, 566, 0, 0.03, pale, 0.004)
    t = P(488, 555)
    V = lambda a, r, z: t + Vector((math.cos(a) * r, math.sin(a) * r, z))
    rods([(t, V(0, 0, 1.55))] + [(V(a, 0, z), V(a, r, z + r * 0.75)) for a, r, z in ((1.2, 0.42, 0.6), (4.4, 0.40, 0.75), (0.2, 0.34, 0.95), (1.9, 0.40, 1.1), (4.9, 0.42, 1.15), (3.2, 0.26, 1.3), (1.0, 0.30, 1.4), (5.3, 0.25, 1.5))], 0.017, pale)
    rnd = random.Random(2)
    for a, r, z in ((1.2, 0.40, 0.88), (1.9, 0.38, 1.36), (4.9, 0.40, 1.43)):
        for i in range(6):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=rnd.uniform(0.018, 0.045), segments=16, ring_count=10, location=V(a, r, z - 0.07 * i))
            bpy.context.object.data.materials.append(mat(f'toy{i % 4}', ((0.6, 0.03, 0.03), (0.75, 0.45, 0.03), (0.05, 0.30, 0.28), (0.6, 0.03, 0.03))[i % 4], 0.35))
    cage()
    for c in ('54.1', '54.3', '54.4'):
        line(c, 0.8)
    air_slots('learning')


def parrot(at):
    g = mat('feathers', (0.12, 0.30, 0.03), 0.7)
    turned(at, [(0, 0), (0.030, 0.02), (0.042, 0.07), (0.034, 0.125), (0.031, 0.15), (0.034, 0.17), (0.022, 0.195), (0, 0.20)], g, n=20)
    rods([(at + Vector((0, 0.0, 0.04)), at + Vector((-0.05, 0.0, -0.13)))], 0.012, g)
    turned(at + Vector((0.032, 0, 0.158)), [(0, 0), (0.010, 0.006), (0.008, 0.02), (0, 0.024)], mat('beak', (0.6, 0.12, 0.04), 0.4), n=10)


def cage():
    """Bird cage on a wheeled stand by the window."""
    metal = mat('cage', (0.45, 0.47, 0.47), 0.35, 0.8)
    (x0, y0), (x1, y1) = (661, 437), (693, 463)
    lo, hi = 0.68, 1.62
    seg = [(P(x, y, 0.05), P(x, y, hi)) for x in (x0, x1) for y in (y0, y1)]
    for z in (0.28, lo, lo + 0.05, hi):
        seg += [(P(x0, y, z), P(x1, y, z)) for y in (y0, y1)] + [(P(x, y0, z), P(x, y1, z)) for x in (x0, x1)]
    rods(seg, 0.011, metal)
    n, k = 26, 21
    bars = [(P(x0 + (x1 - x0) * i / n, y, lo), P(x0 + (x1 - x0) * i / n, y, hi)) for i in range(1, n) for y in (y0, y1)]
    bars += [(P(x, y0 + (y1 - y0) * i / k, lo), P(x, y0 + (y1 - y0) * i / k, hi)) for i in range(1, k) for x in (x0, x1)]
    bars += [(P(x0, y0 + (y1 - y0) * i / k, z), P(x1, y0 + (y1 - y0) * i / k, z)) for i in range(1, k) for z in (0.28, hi)]
    rods(bars, 0.002, metal)
    box(x0, y0, x1, y1, lo - 0.05, lo, metal, 0.004)
    perch = mat('perch', (0.42, 0.20, 0.10), 0.7)
    rods([(P(x0, 452, 1.0), P(x1, 446, 1.05)), (P(x0, 445, 1.32), P(x1, 456, 1.30))], 0.014, perch)
    rods([(P(x0 + 4, y, hi), P(x0 + 4, y, hi + 0.35)) for y in (y0 + 5, y1 - 5)] + [(P(x0 + 4, y0 + 4, hi + 0.35), P(x0 + 4, y1 - 4, hi + 0.35))], 0.011, metal)
    for y in (y0 + 8, y1 - 8):
        turned(P(x0 + 7, y, hi + 0.26), [(0, 0), (0.04, 0), (0.05, 0.07), (0.046, 0.07), (0, 0.01)], steel, n=24)
    for x in (x0, x1):
        for y in (y0, y1):
            cyl(P(x, y, 0.028), 0.028, 0.02, dark, 'X', 20)


def bathroom3():
    """Shower room: vanity on the end wall, toilet under the window, patterned shower wall."""
    tile = grout('marblewall', 0.85)
    shell(683, 662, 814, 746, grout('marblefloor'))
    box(676, 655, 683, 753, 0, H, tile)
    box(814, 655, 821, 753, 0, H, tile)
    box(676, 655, 821, 662, 0, H, tile)
    box(676, 746, 737, 753, 0, H, tile)
    box(754.5, 746, 821, 753, 0, H, tile)
    box(737, 746, 754.5, 753, 0, 1.50, tile)
    box(676, 737.7, 710.5, 746, 0, H, tile)
    box(710.5, 741.3, 766.5, 746, 0, 1.18, tile)
    window(737, 749.5, 754.5, 749.5, 1.50, 2.60)
    box(737, 746, 754.5, 753, 2.61, H, tile)
    lay(676, 655, 821, 753)
    vanity('y', 676, 730, 683, 1)
    bpy.ops.mesh.primitive_torus_add(location=P(684.5, 668, 1.05), rotation=(0, math.pi / 2, 0), major_radius=0.08, minor_radius=0.005)
    bpy.context.object.data.materials.append(steel)
    box(684, 665.5, 685.6, 670.5, 0.62, 0.99, brown, 0.012)
    toilet('x', 745, 741.3, -1)
    doorset('x', 701, 744, 662, 1, -1)
    radiator('x', 781, 662, 1)
    # Shower
    rain_shower(789, 745.7, -1)
    box(770, 737, 808, 740, 0.003, 0.006, steel, 0.001)
    box(764, 694, 764.5, 746, 0.01, 2.15, glass())
    # Scent sticks on the sill
    box(740, 747, 743, 749, 1.50, 1.57, dark, 0.004)
    rods([(P(741.5, 748, 1.56), P(741.5 + d, 748, 1.74)) for d in (-2, -1, 0.3, 1.2, 2.2)], 0.0015, dark)
    for c in ('53.4',):
        line(c, 0.9)


def laundry():
    """The laundry, seen only at its east end."""
    shell(428, 662, 677, 746, grout('grip60'))
    box(421, 655, 684, 662, 0, H, wall)
    box(677, 655, 684, 753, 0, H, wall)
    box(421, 655, 428, 753, 0, H, wall)
    box(421, 746, 601, 753, 0, H, wall)
    box(637, 746, 684, 753, 0, H, wall)
    box(601, 746, 637, 753, 0, 1.2, wall)
    window(601, 749, 637, 749, 1.2, 2.3)
    lay(421, 655, 684, 753, (2,), ('grip60', 'stone120x60'))
    for x in (586, 616):  # washing machine and dryer
        box(x, 662.8, x + 28.3, 691, 0.01, 0.85, white, 0.006)
        cyl(P(x + 14.1, 691.2, 0.45), 0.17, 0.02, steel, 'Y')
        cyl(P(x + 14.1, 691.8, 0.45), 0.145, 0.03, dark, 'Y')
        box(x + 1, 690.8, x + 27.3, 691.3, 0.74, 0.83, ceramic, 0.002)
    box(584, 662, 646, 692, 0.87, 0.90, walnut, 0.003)
    turned(P(662, 676), [(0, 0), (0.15, 0), (0.19, 0.46), (0.175, 0.46), (0.14, 0.03), (0, 0.03)], cream)
    bpy.ops.object.light_add(type='AREA', location=P(590, 706, H - 0.05))
    bpy.context.object.data.size, bpy.context.object.data.energy, bpy.context.object.data.color = 1.2, 5, (1, 0.93, 0.84)


def toilet1():
    """Toilet 1: tiled walls down to the floor, a hanging bowl, and no hole in the floor."""
    tile = grout('marblewall', 0.85)
    shell(339, 675, 419, 746, grout('marblefloor'))
    box(332, 668, 426, 674.6, 0, H, tile)
    box(332, 745.4, 426, 753, 0, 1.5, tile)
    box(332, 745.4, 375.6, 753, 1.5, H, tile)
    box(395.8, 745.4, 426, 753, 1.5, H, tile)
    window(375.6, 750, 395.8, 750, 1.5, 2.6)
    box(419.4, 668, 426, 753, 0, H, tile)
    box(415.7, 674.6, 426, 745.4, 0, 1.265, tile)
    box(332, 668, 339.4, 753, 0, H, tile)
    lay(332, 668, 426, 753)
    doorset('y', 692, 728, 339.4, 1)
    toilet('y', 711, 415.2, -1)
    rods([(P(415, 731, 0.72), P(409, 731, 0.72)), (P(409, 731, 0.72), P(409, 737, 0.72))], 0.006, chrome)
    cyl(P(409, 734.3, 0.72), 0.05, 0.1, white, 'Y')
    bpy.ops.object.light_add(type='AREA', location=P(375, 711, H - 0.05))
    bpy.context.object.data.size, bpy.context.object.data.energy, bpy.context.object.data.color = 0.8, 2.5, (1, 0.94, 0.86)


def suite(mirrored):
    """Bedroom and bathroom 1, or their mirror image, bedroom and bathroom 2."""
    global flip
    flip = mirrored
    beige = mat('beige', (0.66, 0.61, 0.55), 0.9)
    closet = mat('closet', (0.62, 0.55, 0.46), 0.55)
    shell(107, 431, 333, 822, timberfloor)
    lay(*((1290, 418, 1545, 664) if flip else (95, 418, 350, 664)), (2,), ('plank',))
    T = 7
    box(100, 431 - T, 153, 431, 0, H, beige)
    box(297, 431 - T, 340, 431, 0, H, beige)
    window(153, 425, 297, 425, panes=2)
    box(153, 430.4, 297, 431, HEAD, H, beige)
    box(100, 431, 107, 662, 0, H, beige)
    panel('y', 656, 431, 107.3, 0, H, picture('forest'))
    # Wardrobe, 3.20 m long and 0.65 m deep. It starts 30 cm from the sliding doors, behind the air slot, and ends before the light switch beside the room door
    for i in range(5):
        w = 151.2 / 5
        box(302.7, 445.2 + i * w + 0.12, 304.3, 445.2 + (i + 1) * w - 0.12, 0.05, H - 0.02, closet)
        y = 445.2 + (i + (0.94 if i % 2 == 0 else 0.06)) * w
        box(301.7, y - 0.7, 302.9, y + 0.7, 1.05, 1.22, white, 0.003)
    box(304.1, 445.2, 333, 596.4, 0, H, closet)
    plate(333, 603.5, 2, (-1, 0))
    # Wall with the room door
    box(333, 431, 340, 822, 0, H, beige)
    doorset('y', 612, 652, 333, -1, -1)
    # Wall to the bathroom
    box(107, 656, 334, 662, 0, H, beige)
    doorset('x', 212, 255, 656, -1)
    frame('x', 268, 286, 656, -1, 0.35, 1.95, 1.6, 1.0, walnut)
    box(268, 655.4, 286, 656, 0.35, 1.95, mat('mirror', (0.9, 0.9, 0.9), 0.01, 1.0))
    # Bed with a quilted headboard, on the middle line of the room, and a bench at its foot
    rug(150, 478, 255, 609)
    for i in range(3):
        box(107.5, 496 + i * 31.4, 112, 496 + (i + 1) * 31.4 - 0.2, 0.25, 1.08, cream, 0.03)
    box(111, 497, 208, 590, 0.12, 0.34, cream, 0.02)
    box(111.5, 498, 206, 589, 0.34, 0.56, white, 0.05)
    box(146, 494.6, 209, 592.4, 0.22, 0.60, quilt(), 0.05)
    for x in (116, 203):
        for y in (501, 586):
            box(x - 1.5, y - 1.5, x + 1.5, y + 1.5, 0, 0.12, walnut)
    for y, m, lean, x in ((500, white, -28, 114), (546, white, -28, 114), (504, pillow, -20, 122), (550, pillow, -20, 122), (514, linen, -16, 128), (560, linen, -16, 128)):
        o = box(x, y, x + 7, y + (39 if m is white else 23), 0.56, 0.98 if m is white else 0.96, m, 0.07)
        o.rotation_euler.y = math.radians(-lean if flip else lean)
    box(214, 506, 233, 582, 0.26, 0.45, cream, 0.03)
    rods([(P(x, y, 0), P(x, y, 0.27)) for x in (217, 230) for y in (512, 576)], 0.009, dark)
    for y in (471, 594):
        box(107.5, y, 129, y + 24, 0.08, 0.44, cream, 0.004)
        box(107.5, y - 0.4, 129.6, y + 24.4, 0.44, 0.47, walnut, 0.003)
        box(129, y + 0.4, 129.5, y + 23.6, 0.262, 0.268, dark)
        cyl(P(113, y + 12, 0.48), 0.06, 0.015, dark)
        cable([P(113, y + 12, 0.48), P(111, y + 12, 0.95), P(116, y + 12, 1.18), P(121, y + 12, 1.17)], 0.006, dark)
        cyl(P(121, y + 12, 1.13), 0.045, 0.09, dark, verts=32)
        cyl(P(121, y + 12, 1.084), 0.038, 0.004, lit('reading', 100, 0.05, 0.5, WARMER), verts=32)
    # Dressing table, stool, prints and palm by the bathroom wall
    box(150, 634, 201, 655, 0.74, 0.77, white, 0.006)
    box(152, 636, 199, 655, 0.60, 0.74, white, 0.004)
    for a, b in ((152, 167), (167.5, 183.5), (184, 199)):
        box(a + 0.4, 635.4, b - 0.4, 636.2, 0.62, 0.73, white, 0.002)
        cyl(P((a + b) / 2, 635, 0.675), 0.009, 0.02, dark, 'Y', 16)
    for x, s in ((153, -1), (198, 1)):
        for y in (637, 653):
            cable([P(x, y, 0.62), P(x + s * 1.2, y - 1, 0.45), P(x - s * 0.4, y, 0.2), P(x + s * 1.0, y - 0.8, 0.0)], 0.015, white)
    box(164, 616, 187, 632, 0.36, 0.46, pillow, 0.03)
    rods([(P(x, y, 0), P(x, y, 0.37)) for x in (166, 185) for y in (618, 630)] + [(P(166, 624, 0.02), P(185, 624, 0.02))], 0.007, steel)
    cyl(P(162, 648, 0.98), 0.10, 0.012, mat('mirror', (0.9, 0.9, 0.9), 0.01, 1.0), 'Y', 48)
    cyl(P(162, 648, 0.82), 0.012, 0.12, white, verts=16)
    turned(P(192, 647, 0.77), [(0, 0), (0.035, 0), (0.04, 0.18), (0.036, 0.2)], pillow, n=24)
    leaves([P(192, 647, 1.12)], 0.045, 0.02, 60, mat('tulip', (0.5, 0.02, 0.04), 0.6), 3)
    rods([(P(192, 647, 0.95), P(192, 647, 1.12))], 0.003, leafy)
    for i, (a, b, z0, z1) in enumerate(((152, 171, 1.55, 2.12), (174, 190, 1.75, 2.20), (155, 171, 1.13, 1.48), (174, 193, 1.12, 1.70))):
        frame('x', a, b, 656, -1, z0, z1, 0.8, 0.9, white)
        panel('x', b, a, 655.6, z0, z1, picture('jungle' if i % 2 else 'forest'), (0.1 + 0.2 * i, 0.15 + 0.1 * i, 0.32 + 0.2 * i, 0.5 + 0.1 * i))
    palm(130, 632, 1.45, 5, (108.5, 580, 170, 654))
    for y in (484, 621):
        plate(107.4, y, 1, (1, 0), 0.8)
    plate(206, 656, 3, (0, -1))
    # Bathroom
    tile = grout('marblewall', 0.85)
    box(134, 662, 333, 822, 0, 0.004, grout('marblefloor'))
    box(134, 661.8, 333, 662.4, 0, H, tile)
    # The side walls are painted, with only a skirting tile on them
    box(332.6, 662, 333.2, 822, 0, H, wall)
    box(127, 662, 134, 696, 0, H, wall)
    box(127, 724.4, 134, 829, 0, H, wall)
    box(127, 696, 134, 724.4, 0, 0.60, wall)
    box(127, 696, 134, 724.4, 2.50, H, wall)
    window(130, 696, 130, 724.4, 0.60, 2.50)
    for a, b in ((134, 161.5), (180.5, 289.2), (308.1, 334)):
        box(a, 822, b, 829, 0, H, tile)
    for a, b in ((161.5, 180.5), (289.2, 308.1)):
        box(a, 822, b, 829, 0, 0.60, tile)
        box(a, 822, b, 829, 2.50, H, tile)
        window(a, 824, b, 824, 0.60, 2.50)
    for a, b in ((134, 151), (316, 333)):
        box(a, 817, b, 822, 0, H, tile)
    # Half-height wall between the bath and the shower
    box(184, 760, 276, 766, 0, 1.15, tile)
    box(183.6, 759.6, 276.4, 766.4, 1.15, 1.165, tile)
    # Two panes of fixed glass on it, up to the ceiling, without metal
    for a, b in ((184, 229.9), (230.1, 276)):
        box(a, 762.8, b, 763.27, 1.165, H, glass())
    lay(*((1300, 655, 1515, 832) if flip else (125, 655, 340, 832)), kinds=('marblefloor', 'marblewall', 'pattern'))
    doorset('x', 212, 255, 662.4, 1, -1)
    for a, b in ((136.6, 199.4), (269.1, 331.9)):
        vanity('x', a + 2, b - 2, 662.8, 1)
    # Free-standing bath against a half-height wall, with the shower behind it
    # 165 x 85 cm and 55 cm high, with a foot of 101 cm. As built, the tap pipes come up past the end of the wall, and the drain
    # pipe 44 cm along it. The bath stands over that drain, so it is not in the middle of the wall.
    oval_bath(P(209.5, 733, 0.004), [(0.505, 0.255, 0), (0.56, 0.284, 0.055), (0.633, 0.323, 0.14), (0.729, 0.374, 0.275), (0.787, 0.405, 0.41), (0.822, 0.4235, 0.535), (0.825, 0.425, 0.545), (0.821, 0.421, 0.55),
                                     (0.806, 0.406, 0.55), (0.802, 0.402, 0.545), (0.775, 0.385, 0.45), (0.715, 0.35, 0.30), (0.64, 0.30, 0.19), (0.55, 0.24, 0.14), (0.45, 0.17, 0.13), (0.10, 0.05, 0.126), (0.01, 0.01, 0.125)], ceramic)
    turned(P(209.5, 733, 0.129), [(0, 0), (0.033, 0), (0.033, 0.006), (0, 0.009)], ceramic)
    bath_tap(178.5, 754.1, (190.6, 733))
    rain_shower(235, 821.6, -1)
    box(205, 812, 262, 815, 0.006, 0.009, steel, 0.001)
    radiator('y', 778, 134, 1)
    turned(P(147, 742), [(0, 0), (0.17, 0), (0.20, 0.45), (0.185, 0.45), (0.17, 0.05), (0, 0.05)], walnut, 1.1, 0.85)
    turned(P(147, 742), [(0, 0.40), (0.18, 0.40)], walnut, 1.1, 0.85)
    # Tall cupboard and the toilet door
    box(311, 688, 332.6, 730, 0, 2.25, white, 0.003)
    for k in (0, 1):
        box(310.2, 688.3 + 21 * k, 311, 708.7 + 21 * k, 0.75, 2.22, white, 0.002)
        rods([(P(309, 707 + 4 * k, 1.1), P(309, 707 + 4 * k, 1.75))], 0.006, steel)
    doorset('y', 748, 786, 332.6, -1)
    plate(262, 656, 2, (0, -1), 1.1)
    flip = False
    for c, d in (('1', 0.8), ('7', 0.8), ('8', 0.8), ('4', 0.9), ('5', 0.9)):
        line(('56.' if mirrored else '55.') + c, d)
    air_slots('bed2' if mirrored else 'bed1')
    fan('F2' if mirrored else 'F1', 0.7)


def quilt():
    """Pale bedspread with a fine raised pattern."""
    if 'quilt' in mats:
        return mats['quilt']
    m = mat('quilt', (0.62, 0.58, 0.53), 0.95)
    nt = m.node_tree
    n, b = nt.nodes.new('ShaderNodeTexVoronoi'), nt.nodes.new('ShaderNodeBump')
    n.inputs['Scale'].default_value = 28
    b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.6, 0.01
    co = nt.nodes.new('ShaderNodeNewGeometry')
    nt.links.new(co.outputs['Position'], n.inputs['Vector'])
    nt.links.new(n.outputs['Distance'], b.inputs['Height'])
    nt.links.new(b.outputs[0], nt.nodes['Principled BSDF'].inputs['Normal'])
    return m


def bulb(name, lumens, radius):
    return mat(name, WARMER, emit=lumens / (4 * math.pi * radius ** 2 * math.pi * 683))


def living_lights():
    """Lines of light with open corners, pendants on the island, and pairs of lines at both entrances."""
    fan('F4', 0.5)
    fan('F5', 0.9)
    for c, d in (('52.2', 0.25), ('52.3', 0.25), ('52.6', 0.35), *((k, 0.12 if evening else 0.5) for k in ('51.1', '51.6', '51.7')), *((k, 0.15 if evening else 0.3) for k in ('52.1', '53.9')), ('53.1', 0.15)):
        line(c, d)
    air_slots('living')
    # Three bottle-shaped pendants over the island
    hung = next(c for c in house['circuits'] if c['id'] == '51.4')
    glow, n = bulb('pendant', 560 if evening else 806, 0.035), hung['fixtures']
    for x, y in n:
        at, z = P(x, y), hung['z']
        turned(at + Vector((0, 0, z)), [(0.095, 0), (0.105, 0.05), (0.085, 0.16), (0.045, 0.27), (0.024, 0.36), (0.018, 0.44), (0.001, 0.45)], ceramic, thick=0.004)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.035, segments=24, ring_count=12, location=at + Vector((0, 0, z + 0.06)))
        bpy.context.object.data.materials.append(glow)
        cyl(at + Vector((0, 0, (z + 0.45 + H) / 2)), 0.002, H - z - 0.45, dark)
        cyl(at + Vector((0, 0, H - 0.012)), 0.05, 0.024, steel)
    box(n[0][0], n[0][1] - 0.4, n[-1][0], n[0][1] + 0.4, H - 0.01, H, white)
    box(1149.6, 460, 1150.1, 549, 0.193, 0.197, lit('low', 600, 0.010, 0.6, WARMER))
    # Arc lamp over the dining table
    x, y = next(c for c in house['circuits'] if c['id'] == 'L1')['fixtures'][0]
    turned(P(853, 446), [(0, 0), (0.16, 0), (0.16, 0.05), (0, 0.055)], steel)
    cable([P(853, 446, 0.04), P(849, 440, 1.3), P(862, 455, 2.35), P(886, 480, 2.45), P(x, y, 2.2), P(x, y, 1.98)], 0.011, steel)
    turned(P(x, y, 1.70), [(0.20, 0), (0.185, 0.27)], mat('shade', (0.92, 0.86, 0.76), emit=0.10 if evening else 0.16))
    bpy.ops.object.light_add(type='POINT', location=P(x, y, 1.82))
    k = bpy.context.object.data
    k.energy, k.color, k.shadow_soft_size = 1100 / 683, WARMER, 0.05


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


def noon(w):
    """Sky by day, pale at the horizon."""
    nt = w.node_tree
    co, sep, ramp = (nt.nodes.new(n) for n in ('ShaderNodeTexCoord', 'ShaderNodeSeparateXYZ', 'ShaderNodeValToRGB'))
    nt.links.new(co.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], nt.nodes['Background'].inputs[0])
    e = ramp.color_ramp.elements
    e[0].color, e[1].position, e[1].color = (0.62, 0.76, 0.93, 1), 0.55, (0.13, 0.30, 0.68, 1)
    nt.nodes['Background'].inputs[1].default_value = 0.8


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


def blades(rows, material, name):
    """Narrow leaves, each a row of (centre, half width) from its base to its tip, folded along the middle."""
    verts, faces = [], []
    for row, side, fold in rows:
        q = len(verts)
        for c, half in row:
            verts += [tuple(c - side * half + fold * half), tuple(c), tuple(c + side * half + fold * half)]
        for j in range(len(row) - 1):
            k = q + 3 * j
            faces += [(k, k + 1, k + 4, k + 3), (k + 1, k + 2, k + 5, k + 4)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    for f in me.polygons:
        f.use_smooth = True
    bpy.context.collection.objects.link(bpy.data.objects.new(name, me))


def agave(x, y, z, seed):
    """A small rosette of broad, soft leaves."""
    rnd, at, rows = random.Random(seed), P(x, y, z), []
    for i in range(26):
        a, up = i * 2.4 + rnd.uniform(-0.12, 0.12), 0.35 + 1.0 * i / 25  # the inner leaves stand up
        u, k = Vector((math.cos(a), math.sin(a), 0)), rnd.uniform(0.24, 0.30)
        row = [(at + u * k * t * math.cos(up) + Vector((0, 0, 0.03 + k * (t * math.sin(up) - 0.16 * t * t * (1.4 - up)))), 0.040 * (0.55 + 1.5 * t) * (1 - t ** 3) + 0.001) for t in (j / 9 for j in range(10))]
        rows.append((row, Vector((-u.y, u.x, 0)), Vector((0, 0, 0.35))))
    blades(rows, mat('agave', (0.23, 0.31, 0.16), 0.6), 'agave')


def rosemary(x, y, z, seed):
    """Upright stems with short needles."""
    rnd, at, rows = random.Random(seed), P(x, y, z), []
    for i in range(120):
        a, lean, k = rnd.uniform(0, math.tau), rnd.uniform(0.05, 0.62), rnd.uniform(0.24, 0.40)
        base = at + Vector((rnd.uniform(-0.10, 0.10), rnd.uniform(-0.05, 0.05), 0))
        d = Vector((math.cos(a) * math.sin(lean), math.sin(a) * math.sin(lean), math.cos(lean)))
        for j in range(46):
            t, b = 0.12 + 0.88 * j / 45, j * 2.4
            u = d.orthogonal().normalized()
            out = (u * math.cos(b) + d.cross(u) * math.sin(b) + d * 0.9).normalized()
            p, long = base + d * k * t, 0.030 * (1.15 - 0.5 * t)
            rows.append(([(p, 0.0022), (p + out * long * 0.6, 0.0022), (p + out * long, 0.0006)], out.orthogonal().normalized(), Vector((0, 0, 0.1))))
    blades(rows, mat('rosemary', (0.17, 0.25, 0.13), 0.7), 'rosemary')


def tile_pool_steps():
    """The model has the bench 14 cm below the deck and steps of 21 to 40 cm. Move its tiles there to the bench and the steps as built."""
    drop = (BENCH - POOL) / 4
    moves = [((794.8, 809.7, 821.9, 837.3, 1183.3, 1198.9, 1210.7, 1224.8), (*(835 - d for d in TREADS[::-1]), 835, 1181, *(1181 + d for d in TREADS))),
             ((15.3, 30.7, 45, 57.5, 107.8), (*(63 - d for d in TREADS[::-1]), 63, 112)),
             ((-2.404, -2.052, -1.65, -1.247, -1.037, -0.905), (POOL, POOL + drop, POOL + 2 * drop, POOL + 3 * drop, BENCH, DECK - 0.005))]

    def move(axis, v):
        a, b = moves[axis]
        i = min(max(sum(v > x for x in a) - 1, 0), len(a) - 2)
        w = b[i] + (v - a[i]) * (b[i + 1] - b[i]) / (a[i + 1] - a[i])
        near = min(b, key=lambda e: abs(e - w))
        return near if abs(near - w) < (0.03 if axis == 2 else 0.03 / U) else w  # to the very edge of the step

    def cut(k, axis, points):  # each piece shows its own part of a tile of 160 x 80 cm
        w, h = [U if i < 2 else 1 for i in range(3) if i != axis]
        x, y = min(q[0] for q in points), min(q[1] for q in points)
        return [[p, q, k * 0.37 % 1 + (p - x) * w / 1.6, k * 0.61 % 1 + (q - y) * h / 0.8] for p, q in points]

    for k, t in enumerate(tiling['tiles']):
        kind, axis, _, at, points = t
        if kind not in ('steps', 'poolgrey') or (axis == 2 and at > -1):
            continue
        spans = [[q[i] for q in points] for i in (0, 1)]
        spans.insert(axis, [at])
        if min(spans[0]) > 794 and max(spans[0]) < 1226 and min(spans[1]) > 15 and max(spans[1]) < 109:
            p, q = [i for i in range(3) if i != axis]
            t[3:] = move(axis, at), cut(k, axis, [(move(p, c[0]), move(q, c[1])) for c in points])
    # The two short walls of the bench, which the model leaves bare
    for x, face in ((835, 1), (1181, -1)):
        tiling['tiles'].append(['steps', 0, face, x, cut(x, 0, [(63.1, BENCH), (111.9, BENCH), (111.9, DECK - 0.16), (63.1, DECK - 0.16)])])


def rain_channels():
    """The open channels in the concrete of the pool deck and the west terrace, seen in the drone photos. They lie on tile joints of the model, under
    loose steel plates that carry a strip of the terrace tile, 11 cm wide. The covers end where the tiles of the row on the pool side end, and the
    water runs in through the gap of 9 mm on each side."""
    gap, stone = mat('gap', (0.012, 0.012, 0.013), 0.9), tile_mat('sand120')
    half, edge = 0.055, 0.064
    lines = json.load(open('config/tiling.json'))['channel']['lines']
    for n, (line, across, turn, base) in enumerate(zip(lines, (173.1, 1536.35, 173.65), (False, True, False), (DECK, DECK, 0.0))):
        put = lambda s, c, z: (*(P(across + c / U, s, 0) if turn else P(s, across + c / U, 0))[:2], base + z)
        p, q = put(line['from'], -edge, -0.004), put(line['to'], edge, 0.0034)
        mesh_box(tuple(map(min, p, q)), tuple(map(max, p, q)), gap)
        way = math.copysign(1, line['step'])
        ends = [line['from'], *(line['joint'] + k * line['step'] for k in range(40) if way * (line['joint'] + k * line['step']) < way * line['to'] - 1), line['to']]
        for k, (s0, s1) in enumerate(zip(ends, ends[1:])):
            s0, s1 = s0 + way * 0.0025 / U, s1 - way * 0.0025 / U
            u, v = abs(s1 - s0) * U / 1.222, 0.12 + 0.23 * ((k * 7 + n * 3) % 4)
            corners = [put(s0, -half, 0.004), put(s1, -half, 0.004), put(s1, half, 0.004), put(s0, half, 0.004)]
            me = bpy.data.meshes.new('cover')
            me.from_pydata(corners, [], [(0, 1, 2, 3)])
            me.uv_layers.new().data.foreach_set('uv', [0, v, u, v, u, v + 0.09, 0, v + 0.09])
            me.materials.append(stone)
            bpy.context.collection.objects.link(bpy.data.objects.new('cover', me))


def lounger(x):
    """Sunbed: a frame on four legs carries the seat, and struts carry the raised back. It stands clear of the rain channel."""
    rail, seat, hinge, long, tilt = DECK + 0.26, DECK + 0.30, 142, 0.62, math.radians(32)
    for a in (x, x + 28.5):
        box(a, 90, a + 1.5, 168, rail, rail + 0.04, dark)
        for y in (94, 162):
            box(a, y, a + 1.5, y + 2, DECK, rail, dark)
    for y in (90, 128, 166.5):
        box(x, y, x + 30, y + 1.5, rail, rail + 0.04, dark)
    box(x + 0.6, 91, x + 29.4, hinge, seat, seat + 0.08, linen, 0.02)
    away = (P(x, hinge + 10) - P(x, hinge)).normalized()
    at = lambda px, s, up: P(px, hinge, seat) + away * (s * math.cos(tilt) - up * math.sin(tilt)) + Vector((0, 0, s * math.sin(tilt) + up * math.cos(tilt)))
    v = [tuple(at(px, s, up)) for px in (x + 0.6, x + 29.4) for s, up in ((0, 0), (long, 0), (long, 0.08), (0, 0.08))]
    me = bpy.data.meshes.new('back')
    me.from_pydata(v, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
    me.materials.append(linen)
    bpy.context.collection.objects.link(bpy.data.objects.new('back', me))
    rods([(at(a, 0, -0.012), at(a, long, -0.012)) for a in (x + 1, x + 29)] + [(at(a, long * 0.72, -0.012), P(a, 164, rail + 0.02)) for a in (x + 1, x + 29)] + [(at(x + 1, long * 0.72, -0.012), at(x + 29, long * 0.72, -0.012))], 0.011, dark)


def wall_lights(dim, entrance=False):
    """Up and down lamps with two bulbs of 575 lm, 85% of it through the glass: beside the doors, and on the front of the pillars, where the cables are."""
    glow = mat('walllight', WARMER, emit=dim)
    # [x, y at the wall, direction the lamp faces, underside, beam down, beam up]. Narrow beams along the pillars and where no ceiling is above.
    if entrance:
        lamps = [(x, y, dx, dy, 1.88, 120, 36) for s in house['sensorLamps'] for x, y, dx, dy in s['fixtures']]
    else:
        lamps = [(x, 316, 0, -1, 1.68, 36, 36) if c.get('mount') == 'pillar' else (x, 414, 0, -1, 2.0, 120, 36 if c['room'] in ('bed1', 'bed2') else 120)
                 for c in house['circuits'] if c['kind'] == 'wall' for x, _ in c['fixtures']]
    for x, y, dx, dy, z0, down, up in lamps:
        def block(half, near, far, z, height, m, bevel=0):
            a, b = sorted((x - half * dy + near * dx, x + half * dy + far * dx)), sorted((y - half * dx + near * dy, y + half * dx + far * dy))
            box(a[0], b[0], a[1], b[1], z, z + height, m, bevel)
        block(2.2, 0, 2.7, z0, 0.15, dark, 0.002)
        for z, angle, turn in ((z0 - 0.004, down, 0), (z0 + 0.15, up, 1)):
            block(1.7, 0.5, 2.2, z, 0.004, glow)
            bpy.ops.object.light_add(type='SPOT', location=P(x + 1.35 * dx, y + 1.35 * dy, z + (0.02 if turn else -0.015)))
            o = bpy.context.object
            o.rotation_euler.x = math.pi * turn
            cone = 2 * math.pi * (1 - math.cos(math.radians(angle / 2)))
            o.data.energy, o.data.color = 575 * 0.85 * dim / 683 * 4 * math.pi / cone, WARMER
            o.data.spot_size, o.data.spot_blend, o.data.shadow_soft_size = math.radians(min(angle * 1.25, 170)), 0.7, 0.02


def outdoor_lights(plaster, pool):
    """The pool leads, the steps are faint, and the lamps on the pillars light the veranda."""
    # Steps: the same strips, front edges only, just bright enough to walk by
    steps = lit('steps', 350, 0.006, 0.04, WARMER)
    for i in range(3):
        a, b, y = 760.4 + (2 * i + 1) * 18.9, 1246.7 - (2 * i + 1) * 18.9, 216.6 + (2 * i + 1) * 18.88
        z = DECK + 0.15 * (2 * i + 2) - 0.03
        box(a, y - 0.3, b, y, z - 0.003, z, steps)
        x = 419.6 + 18.92 * 2 * i
        box(x, 80, x + 0.3, 288, -0.15 * (2 * i) - 0.033, -0.15 * (2 * i) - 0.03, steps)
        z = DECK + 0.15 * (2 * i + 2) - 0.03
        box(1611, 310.7 + 24 * i, 1660, 311 + 24 * i, z - 0.003, z, steps)
    # Veranda seat: a trace of light in the groove under its front edge
    for x0, x1 in ((516, 755), (1250, 1592)):
        box(x0, 288.8, x1, 289.2, -0.355, -0.35, steps)
    # Pool: one straight line under a stone lip and the bench edge, tilted 45 degrees out into the water
    line_mat = lit('pool', 480, 0.016, 1.0, (1.0, 0.86, 0.68))
    for x0, x1, z in ((562, 835, WATER - 0.15), (835, 1181, BENCH), (1181, 1414, WATER - 0.15)):
        box(x0, 60, x1, 63, z - 0.03, z, pool)
        me = bpy.data.meshes.new('poolline')
        me.from_pydata([tuple(P(*p)) for p in ((x0, 62.4, z - 0.043), (x1, 62.4, z - 0.043), (x1, 61.8, z - 0.031), (x0, 61.8, z - 0.031))], [], [(0, 1, 2, 3)])
        me.materials.append(line_mat)
        bpy.context.collection.objects.link(bpy.data.objects.new('poolline', me))
    # Water spreads part of that light, so the steps below are not black
    bpy.ops.object.light_add(type='AREA', location=P(988, -31, WATER - 0.03))
    o = bpy.context.object
    o.data.shape, o.data.size, o.data.size_y = 'RECTANGLE', 850 * U, 186 * U
    o.data.energy, o.data.color = SPREAD, (0.72, 0.95, 0.90)
    o.visible_camera = o.visible_glossy = False
    box(1660, 80, 1660.6, 239, 1.14, 1.18, plaster)
    box(1662, 86, 1663, 228, 1.176, 1.18, lit('bbq', 840, 0.02, 0.2, WARMER))
    # West terrace edge, garden stairs and shower
    box(WEST + 2, 77, 414, 77.4, 0.02, 0.035, steps)
    box(WEST, 79, WEST + 0.4, 290, 0.02, 0.035, steps)
    for i in range(7):
        y, z = 194 - 18.92 * i, -0.28 - 0.217 * i - 0.03
        box(WEST - 70, y - 0.3, WEST - 10, y, z - 0.003, z, steps)
    for i in range(0, 15, 2):
        z = -1.69 - 0.16 * i - 0.03
        box(WEST - 9 + 14.17 * i, -108, WEST - 8.7 + 14.17 * i, -65, z - 0.003, z, steps)
    box(1711, -66, 1711.6, -9, 1.27, 1.273, steps)
    wall_lights(0.35)


def garden():
    """Brushed concrete from the gate to bedroom 2, the rock with its earth-coloured render, solar lamps, and the land above it, on the entrance side."""
    def surface(name, color, rough, tone, bump, grit=False):
        """Even colour with soft patches (scale, darkest share) and a fine grain (scale along, across, depth)."""
        m = mat(name, color, rough)
        new, join = m.node_tree.nodes.new, m.node_tree.links.new
        at, patch, ramp, stretch, grain, relief = (new(f'ShaderNode{k}') for k in ('NewGeometry', 'TexNoise', 'ValToRGB', 'Mapping', 'TexNoise', 'Bump'))
        patch.inputs['Scale'].default_value, patch.inputs['Detail'].default_value = tone[0], 5
        for e, position, share in zip(ramp.color_ramp.elements, (0.3, 0.7), (tone[1], 1)):
            e.position, e.color = position, (*(c * share for c in color), 1)
        stretch.inputs['Scale'].default_value = (bump[0], bump[1], bump[0])
        grain.inputs['Scale'].default_value, grain.inputs['Detail'].default_value = 1, 4
        relief.inputs['Strength'].default_value, relief.inputs['Distance'].default_value = 0.5, bump[2]
        p = m.node_tree.nodes['Principled BSDF']
        join(at.outputs['Position'], patch.inputs['Vector']); join(patch.outputs[0], ramp.inputs[0]); join(ramp.outputs[0], p.inputs['Base Color'])
        if grit:  # marble grains of about 4 mm in the last coat
            cells, one, dots, blend = new('ShaderNodeTexVoronoi'), new('ShaderNodeSeparateColor'), new('ShaderNodeValToRGB'), new('ShaderNodeMix')
            cells.inputs['Scale'].default_value = 170
            for e, position, share in zip(dots.color_ramp.elements, (0.2, 0.95), (0.80, 1.22)):
                e.position, e.color = position, (share, share, share, 1)
            blend.data_type, blend.blend_type = 'RGBA', 'MULTIPLY'
            blend.inputs[0].default_value = 1
            join(at.outputs['Position'], cells.inputs['Vector']); join(cells.outputs['Color'], one.inputs[0]); join(one.outputs[0], dots.inputs[0])
            join(ramp.outputs[0], blend.inputs[6]); join(dots.outputs[0], blend.inputs[7]); join(blend.outputs[2], p.inputs['Base Color'])
        join(at.outputs['Position'], stretch.inputs[0]); join(stretch.outputs[0], grain.inputs['Vector']); join(grain.outputs[0], relief.inputs['Height']); join(relief.outputs[0], p.inputs['Normal'])
        return m

    concrete = surface('brushed', (0.47, 0.455, 0.43), 0.9, (0.7, 0.86), (160, 22, 0.003))
    foot, gate, end, slab = FRONT + 189, -705, 1690, 154  # rock 4 m from the house, joints every 3.25 m
    box(-1500, FRONT - 0.2, 3000, foot + 12, -0.3, -0.055, mat('joint', (0.16, 0.15, 0.14), 1))
    x = 116
    while x < end:
        box(x, FRONT + 0.1, min(x + slab, end) - 0.5, foot + 14, -0.2, -0.04, concrete)
        x += slab
    for i in range(5):  # the whole gate side
        for j in range(4):
            box(116 - (i + 1) * 164, foot + 14 - (j + 1) * 156, 116 - i * 164 - 0.5, foot + 14 - j * 156 - 0.5, -0.2, -0.04, concrete)
    # The render follows the rock: soft waves, leaning back a little
    def face(x, t):
        waves = noise.noise((x * 0.009, t * 0.9, 1)) + 0.55 * noise.noise((x * 0.035, t * 2.4, 2)) + 0.28 * noise.noise((x * 0.1, t * 6, 3))
        return foot + 6 + 8 * t + 11 * waves + 14 * max(0, t - 0.86) ** 1.5 / 0.14 ** 1.5
    earth = surface('render', (0.40, 0.315, 0.225), 0.95, (1.1, 0.80), (24, 24, 0.012), True)
    xs, ts = [gate + 7 * i for i in range(377)], [i / 24 for i in range(25)]
    v = [tuple(P(x, face(x, t), (2.0 + 0.14 * noise.noise((x * 0.008, 0, 5))) * t - 0.08)) for x in xs for t in ts]
    me = bpy.data.meshes.new('render')
    me.from_pydata(v, [], [(i * 25 + k, i * 25 + k + 1, i * 25 + k + 26, i * 25 + k + 25) for i in range(376) for k in range(24)])
    me.materials.append(earth)
    for q in me.polygons:
        q.use_smooth = True
    bpy.context.collection.objects.link(bpy.data.objects.new('render', me))
    for x in range(gate + 40, 1900, 95):  # drain pipes every 2 m
        y = face(x, 0.12)
        box(x, y - 1.6, x + 2.2, y + 3, 0.13, 0.177, mat('drain', (0.10, 0.10, 0.10), 0.6))
    def solar(x, y, z, aim, energy, angle):
        bpy.ops.object.light_add(type='SPOT', location=P(x, y, z))
        o = bpy.context.object
        o.rotation_euler = (P(*aim) - P(x, y, z)).to_track_quat('-Z', 'Y').to_euler()
        o.data.energy, o.data.color, o.data.spot_size, o.data.spot_blend, o.data.shadow_soft_size = energy, WARMER, math.radians(angle), 0.9, 0.02
    black = mat('solar lamp', (0.03, 0.03, 0.032), 0.4)
    for x in (-612, -159, -8):  # on the rock of the gate side, 40 cm above the ground
        y = face(x + 3, 0.22)
        box(x, y - 3.2, x + 6, y + 3, 0.40, 0.46, black)
        solar(x + 3, y - 2.6, 0.39, (x + 3, y - 4.5, 0), 5, 120)
    boundary.parking(sys.modules[__name__])
    for u in boundary.LAMPS:
        x, y = 514 - u / U, 20.36 / U - 175
        solar(x, y, 1.79, (x, y - 14, 0), 5, 120)
    steel, soil = mat('planter', (0.045, 0.045, 0.048), 0.5), mat('soil', (0.10, 0.07, 0.045), 1)
    for x in (309, 687, 1065, 1443):  # planters of 1.80 × 0.30 × 0.59 m in front of the house, each with a small spot on the rock
        near, far = foot - 19, foot - 4.8
        for x0, y0, x1, y1 in ((-42.5, near, 42.5, near + 0.6), (-42.5, far - 0.6, 42.5, far), (-42.5, near, -41.9, far), (41.9, near, 42.5, far)):
            box(x + x0, y0, x + x1, y1, -0.05, 0.59, steel)
        box(x - 42, near + 0.5, x + 42, far - 0.5, 0, 0.54, soil)
        for k, dx in enumerate((-32, -14, 14, 32)):  # rosemary and agave in turn
            (agave if k % 2 else rosemary)(x + dx, foot - 12, 0.54, x + k)
        box(x - 1.2, foot - 9.5, x + 1.2, foot - 7, 0.54, 0.66, black)
        solar(x, foot - 7, 0.67, (x, foot + 9, 1.35), 3.5, 110)
    box(-1500, foot + 24, 3000, 2600, -0.3, 1.86, mat('ground', (0.30, 0.22, 0.14), 1))
    rnd = random.Random(4)
    for i in range(170):
        bush(rnd.uniform(-600, 1300), rnd.uniform(1080, 1500), 1.84, rnd.uniform(0.22, 0.45), 300 + i)


def rubble():
    """Natural stone walls as built: grey, rust and beige blocks of two sizes, with light joints."""
    if 'rubble' in mats:
        return mats['rubble']
    m = mat('rubble', (0.3, 0.27, 0.24), 0.9)
    nt = m.node_tree
    new, join = nt.nodes.new, nt.links.new
    pos, split, uv = new('ShaderNodeNewGeometry'), new('ShaderNodeSeparateXYZ'), new('ShaderNodeCombineXYZ')
    join(pos.outputs['Position'], split.inputs[0])
    along = new('ShaderNodeMath')
    join(split.outputs[0], along.inputs[0])
    join(split.outputs[1], along.inputs[1])
    join(along.outputs[0], uv.inputs[0])
    join(split.outputs[2], uv.inputs[1])
    noise, bend, shift = new('ShaderNodeTexNoise'), new('ShaderNodeVectorMath'), new('ShaderNodeVectorMath')
    noise.inputs['Scale'].default_value = 4
    join(uv.outputs[0], noise.inputs['Vector'])
    bend.operation = 'SCALE'
    bend.inputs['Scale'].default_value = 0.09
    join(noise.outputs['Color'], bend.inputs[0])
    join(uv.outputs[0], shift.inputs[0])
    join(bend.outputs[0], shift.inputs[1])
    bricks = []
    for width, height, offset in ((0.34, 0.17, 0.5), (0.17, 0.085, 0)):
        t = new('ShaderNodeTexBrick')
        t.offset, t.inputs['Scale'].default_value = offset, 1
        for k, v in (('Brick Width', width), ('Row Height', height), ('Mortar Size', 0.008), ('Mortar Smooth', 0.3)):
            t.inputs[k].default_value = v
        for k, v in (('Color1', 0), ('Color2', 1), ('Mortar', 0.5)):
            t.inputs[k].default_value = (v, v, v, 1)
        join(shift.outputs[0], t.inputs['Vector'])
        bricks.append(t)
    big, few = bricks
    halve = new('ShaderNodeMath')  # half of the big blocks are four small ones
    halve.operation = 'GREATER_THAN'
    halve.inputs[1].default_value = 0.45
    join(big.outputs['Color'], halve.inputs[0])

    def mix(kind, factor, a, b, i=(2, 3), out=0):
        n = new('ShaderNodeMix')
        n.data_type = kind
        i, out = ((6, 7), 2) if kind == 'RGBA' else (i, out)
        join(factor, n.inputs[0])
        for k, v in zip(i, (a, b)):
            if hasattr(v, 'links'):
                join(v, n.inputs[k])
            else:
                n.inputs[k].default_value = v
        return n.outputs[out]
    tone = mix('RGBA', halve.outputs[0], big.outputs['Color'], few.outputs['Color'])
    joint = new('ShaderNodeMath')
    joint.operation = 'MAXIMUM'
    join(big.outputs['Fac'], joint.inputs[0])
    join(mix('FLOAT', halve.outputs[0], 0.0, few.outputs['Fac']), joint.inputs[1])
    ramp = new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    stones = ((0, (0.26, 0.255, 0.25)), (0.22, (0.42, 0.31, 0.22)), (0.36, (0.34, 0.33, 0.315)), (0.52, (0.52, 0.46, 0.37)), (0.64, (0.30, 0.295, 0.285)), (0.78, (0.44, 0.27, 0.17)), (0.88, (0.42, 0.395, 0.36)))
    for k, (at, colour) in enumerate(stones):
        e = ramp.color_ramp.elements[k] if k < 2 else ramp.color_ramp.elements.new(at)
        e.position, e.color = at, (*colour, 1)
    join(tone, ramp.inputs[0])
    join(mix('RGBA', joint.outputs[0], ramp.outputs[0], (0.50, 0.46, 0.40, 1)), nt.nodes['Principled BSDF'].inputs['Base Color'])
    rough, height, bump = new('ShaderNodeTexNoise'), new('ShaderNodeMath'), new('ShaderNodeBump')
    rough.inputs['Scale'].default_value, rough.inputs['Detail'].default_value = 14, 6
    join(uv.outputs[0], rough.inputs['Vector'])
    height.operation = 'SUBTRACT'
    join(rough.outputs[0], height.inputs[0])
    join(joint.outputs[0], height.inputs[1])
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 0.7, 0.02
    join(height.outputs[0], bump.inputs['Height'])
    join(bump.outputs[0], nt.nodes['Principled BSDF'].inputs['Normal'])
    return m


def entrance_side():
    """The side of the house with the entrance and the laundry terrace. Openings are measured in the model, stone, beams and heights in the site photos."""
    top, under = 4.4, 3.5  # top of the roof walls, underside of the front beam
    stone, oak = rubble(), mat('lintel', (0.10, 0.075, 0.055), 0.75, tex='grain')
    plaster = mat('plaster', (0.62, 0.57, 0.49), 0.95)
    lime = mat('lime', (0.68, 0.64, 0.55), 0.95)
    door = mat('door', (0.10, 0.10, 0.11), 0.45)
    glow = mat('roomlight', (1.0, 0.78, 0.52), emit=0.010)
    # Behind the glass only a plain lit room, since hardly anything shows from the path
    box(822, 433, 1205, 822, -0.05, 0, grout('stone120x60', 0.9))
    box(822, 650, 1205, 655, 0, H, wall)
    box(822, 650, 1205, 782, H, H + 0.1, ceil)
    box(959, 782, 1205, 822, H, H + 0.1, ceil)  # not in the entrance recess
    window(843, 788, 945, 788, panes=[0, 0.26, 0.79, 1], door=(1,), z1=2.55)
    box(919, 789.6, 920.5, 791.4, 0.75, 2.2, steel, 0.004)
    window(1021, 814, 1116, 814, 1.30, 2.65, panes=2)
    for x in (895, 1068):
        bpy.ops.object.light_add(type='AREA', location=P(x, 735, H - 0.1))
        g = bpy.context.object.data
        g.energy, g.color, g.size = 1.6, WARM, 1.4

    def slit(x0, x1, y, z0, z1):
        """Narrow window with a blind, and light behind it."""
        for a in ((x0, x0 + 1.4, z0, z1), (x1 - 1.4, x1, z0, z1), (x0, x1, z0, z0 + 0.03), (x0, x1, z1 - 0.03, z1)):
            box(a[0], y - 6, a[1], y - 4, a[2], a[3], dark)
        box(x0, y - 5.2, x1, y - 5, z0, z1, glass())
        box(x0, y - 9, x1, y - 8.6, z0, z1, glow)

    def wall_with(x0, x1, y0, y1, top, holes, plaster=plaster):
        at = x0
        for a, b, z0, z1 in holes:
            box(at, y0, a, y1, -0.05, top, plaster)
            box(a, y0, b, y1, z1, top, plaster)
            if z0 > 0:
                box(a, y0, b, y1, -0.05, z0, plaster)
            at = b
        box(at, y0, x1, y1, -0.05, top, plaster)
    # The front wall: bathroom 1, the entrance, the kitchen, toilet 2 and bathroom 2
    tall = [(a, b, 0.58, 2.45) for a, b in ((162, 181), (290, 308), (1259, 1277), (1336, 1354), (1463, 1481))]
    wall_with(119, 351, 826, FRONT, top, tall[:2])
    box(351, 826, 822, FRONT, under, top, plaster)
    wall_with(822, 960, 822, FRONT, under, [(843, 945, 0, under)])
    wall_with(960, 1174, 822, FRONT - 0.7, under, [(1021, 1116, 1.30, 2.65)], stone)
    wall_with(1174, 1526, 822, FRONT, under, tall[2:])
    box(822, 822, 1526, FRONT, under, top, plaster)
    box(1008, 826, 1129, FRONT - 0.3, 2.65, 2.80, oak)
    for a, b, *_ in tall:
        slit(a, b, FRONT, 0.58, 2.45)
    # Entrance: side walls, bare ceiling and the wall above the door
    box(828, 782, 843, 823, -0.05, under + 0.1, plaster)
    box(945, 782, 959, 823, -0.05, under + 0.1, plaster)
    box(842, 782, 946, 789, 2.55, under + 0.1, plaster)
    box(842, 782, 946, FRONT - 0.5, under, under + 0.1, plaster)
    # Laundry terrace: stone wall under open beams, with the doors and windows of toilet 1, the laundry and bathroom 3
    small = [(376, 397, 1.48, 2.55), (494, 540, 0, 2.55), (568, 587, 1.48, 2.55), (613, 634, 1.48, 2.55), (737, 757, 1.48, 2.55)]
    wall_with(345, 828, PORCH - 8, PORCH, 3.6, small, stone)
    box(345, PORCH - 8, 828, PORCH - 0.5, 3.6, top, plaster)
    for a, b in ((364, 407), (483, 643), (727, 770)):
        box(a, PORCH - 6, b, PORCH + 0.4, 2.55, 2.70, oak)
    for a, b in ((460, 475), (706, 725)):
        box(a, PORCH - 1, b, 827, 3.55, top, plaster)
    for a, b, z0, z1 in small:
        if z0:
            slit(a, b, PORCH, z0, z1)
    box(494, PORCH - 5, 540, PORCH - 3, 0, 2.55, door)
    for k in range(1, 6):
        box(494 + k * 7.67 - 0.15, PORCH - 3.05, 494 + k * 7.67 + 0.15, PORCH - 2.95, 0.02, 2.53, dark)
    box(535, PORCH - 3, 536.4, PORCH - 0.8, 0.75, 1.45, steel, 0.004)
    box(340, 746, 351, 827, -0.05, top, plaster)
    box(822, 746, 828, 823, -0.05, top, plaster)
    # Roof and floors
    box(119, 600, 1526, PORCH - 8, H + 0.55, H + 0.75, plaster)
    box(300, 740, 1000, FRONT - 0.2, -0.2, -0.005, grout('stone120x60', 0.8))
    lay(341, 744, 946, 839, (2,), ('stone120x60',))
    garden()
    wall_lights(0.35, entrance=True)


def west_side(plaster, pave):
    """Side path and stairs from the house down to the plant room, as in the SketchUp model but for the lower flight."""
    box(WEST - 71.5, 194, WEST - 9, 411, -2.6, -0.28, pave)
    for k in range(13):
        box(WEST - 71.5, 194 - 9.46 * (k + 1), WEST - 9, 194 - 9.46 * k, -2.6, -0.28 - 0.1085 * (k + 1), pave)
    box(WEST - 71.5, -109, WEST - 9, 71, -2.6, -1.691, pave)
    for k in range(15):  # down to the plant room, as in the permit drawing and the drone photo
        box(WEST - 9 + 14.17 * k, -109, WEST + 5.17 + 14.17 * k, -59, -4.3, -1.69 - 0.16 * (k + 1), pave)
    box(WEST + 203.5, -109, 190, -59, -4.3, -4.09, pave)
    box(WEST, -59, 198, -49, -4.3, -3.4, plaster)
    box(190, -118, 198, -59, -4.3, -3.4, plaster)
    # Outer wall, which slopes down beside the stairs
    box(WEST - 81, 194, WEST - 71.5, 411, -2.6, 0.41, plaster)
    box(WEST - 81, -118, WEST - 71.5, 71, -2.6, -1.12, plaster)
    box(WEST - 71.5, -118, 190, -109, -4.3, -1.82, plaster)
    me = bpy.data.meshes.new('slope')
    v = [tuple(P(x, y, z)) for x in (WEST - 81, WEST - 71.5) for y, z in ((71, -2.6), (194, -2.6), (194, 0.41), (71, -1.12))]
    me.from_pydata(v, [], [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7)])
    me.materials.append(plaster)
    bpy.context.collection.objects.link(bpy.data.objects.new('slope', me))


def parasol():
    """White parasol on a side post at the BBQ, 3.5 m wide with eight sides, on a granite base with wheels."""
    cloth, steel, granite = mat('parasol', (0.80, 0.77, 0.70), 0.9), mat('parasol frame', (0.045, 0.05, 0.055), 0.45, metal=0.3), mat('granite', (0.10, 0.10, 0.105), 0.5)
    cx, cy, py, rim, top = 1574, 138, 231, DECK + 2.2, DECK + 2.72
    r = 1.75 / U
    ring = [(cx + r * math.cos(math.radians(22.5 + 45 * k)), cy + r * math.sin(math.radians(22.5 + 45 * k))) for k in range(8)]
    me = bpy.data.meshes.new('parasol')
    v = [tuple(P(cx, cy, top)), *(tuple(P(x, y, rim)) for x, y in ring), *(tuple(P(x, y, rim - 0.10)) for x, y in ring)]
    me.from_pydata(v, [], [(0, 1 + k, 1 + (k + 1) % 8) for k in range(8)] + [(1 + k, 9 + k, 9 + (k + 1) % 8, 1 + (k + 1) % 8) for k in range(8)])
    me.materials.append(cloth)
    bpy.context.collection.objects.link(bpy.data.objects.new('parasol', me))
    rods([(P(cx, cy, top - 0.03), P(x, y, rim - 0.02)) for x, y in ring], 0.012, steel)
    rods([(P(cx, py, DECK + 0.1), P(cx, py, top + 0.28))], 0.035, steel)
    rods([(P(cx, py, top + 0.24), P(cx, cy, top + 0.10)), (P(cx, cy, top + 0.12), P(cx, cy, top - 0.06))], 0.03, steel)
    rods([(P(cx, py, DECK + 1.35), P(cx, py - 30, top + 0.19))], 0.02, steel)
    half = 0.45 / U
    box(cx - half, py - half, cx + half, py + half, DECK + 0.06, DECK + 0.13, granite, 0.01)
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        box(cx + sx * (half - 4) - 1.2, py + sy * (half - 4) - 1.2, cx + sx * (half - 4) + 1.2, py + sy * (half - 4) + 1.2, DECK, DECK + 0.06, steel)


def exterior(view):
    plaster = mat('plaster', (0.62, 0.57, 0.49), 0.95)  # the two renders of the model
    lime = mat('lime', (0.68, 0.64, 0.55), 0.95)
    pave, stone = grout('sand120', 0.8), grout('sand120', 0.95)
    timber = mat('timber', (0.40, 0.25, 0.14), 0.6, tex='upright')
    pool = grout('poolgrey')
    soil = mat('soil', (0.07, 0.09, 0.05), 1)
    # House
    living_kitchen()
    suite(False)
    learning()
    suite(True)
    blocks = ((100, 341), (458, 709), (822, 1182), (1295, 1540))
    for (a, b), (w0, w1) in zip(blocks, ((153, 297), (497, 664), (876, 1129), (1342, 1487))):
        box(a, 414, w0, 424, 0, H, lime)
        box(w1, 414, b, 424, 0, H, lime)
        box(w0, 414, w1, 424, OPENING, H, lime)
        box(a, 414, b, 424, H, TOP, lime)
        for x in (a, b - 6):
            box(x, 424, x + 6, 432, 0, TOP, lime)
            for z0, z1 in ((0, SILL), (PATIO, TOP)) if x in (703, 822) else ((0, TOP),):  # two walls have a picture window
                box(x, 432, x + 6, 521, z0, z1, lime)
            box(x, 521, x + 6, 600, 0, TOP, lime)
        box(a + 1, 424, b - 1, 830, H + 0.25, TOP, plaster)
    window(698, 433, 698, 520, SILL, PATIO)
    box(100, 600, 1540, 679, H + 0.25, TOP - 0.002, plaster)
    box(118, 679, 1522, 830, H + 0.25, TOP - 0.002, plaster)
    for x in (118, 1512):
        box(x, 664, x + 10, 830, -0.04, H + 0.25, plaster)
    # Back walls of the patios: picture windows left and right, the entrance door in the middle
    for a, b, w0, w1 in ((341, 458, 352, 435), (1182, 1295, 1207, 1290)):
        for e in ((a, 582, w0, 592, 0, TOP), (w1, 582, b, 592, 0, TOP), (w0, 582, w1, 592, 0, SILL), (w0, 582, w1, 592, PATIO, TOP)):
            box(*e, lime)
        window(w0, 585, w1, 585, SILL, PATIO)
        box(a, 660, b, 664, 0, H, wall)
        box(a, 592, b, 664, H, H + 0.05, ceil)
        box(a, 592, b, 664, -0.05, 0, floor)
        line_glow = P((a + b) / 2, 630, H - 0.15)
        bpy.ops.object.light_add(type='AREA', location=line_glow)
        g = bpy.context.object.data
        g.energy, g.color, g.size = 1.2, WARM, 0.8
    for e in ((709, 530, 724, 540, 0, TOP), (809, 530, 822, 540, 0, TOP), (724, 530, 809, 540, 2.35, TOP)):
        box(*e, lime)
    # Stone end walls
    for x0, x1, d in ((84, 100, 122), (1540, 1556, 1518)):
        for z0, z1, m in ((-0.04, 2.9, rubble()), (2.9, TOP - 0.001, plaster)):
            box(x0, 406, x1, 679, z0, z1, m)
            box(min(x1, d), 406, max(x0, d), 414, max(z0, 0), z1, m)
    # Veranda floor, front beam and columns
    box(85, 316, 1602, 600, -0.2, -0.005, pave)
    box(1602, 360, 1662, 600, -0.2, -0.005, pave)
    box(1602, 288, 1609, 360, DECK, -0.005, plaster)
    box(WEST, 77, 418, 316, -0.2, -0.005, pave)
    box(WEST, 316, 85, 411, -0.2, -0.005, pave)
    box(WEST, 77, 418, 290, -2.6, -0.2, plaster)
    west_side(plaster, pave)
    for col in house['plan']['columns']:
        (x0, y0), (x1, y1) = col[0], col[2]
        box(x0, y0, x1, y1, 0, BEAM, plaster)
        box(x0, y1, x1, 414.5, BEAM, TOP - 0.001, plaster)  # the beam from the column back to the house
    box(123.6, 316, 1518, 344, BEAM, TOP, plaster)
    # Roof over the living and learning verandas. The bedroom terraces are open
    for x0, x1 in ((471, 697), (835, 1170)):
        box(x0, 344, x1, 414, SOFFIT, TOP, lime)
    # Retaining walls, the plastered seat along the veranda with its blocks at the columns, and steps
    box(418, 291, 513, 316, DECK, -0.01, plaster)
    for a, b in ((513, 757), (1247, 1602)):
        # A groove under the front edge hides the light line E7
        for y, z0, z1 in ((288, DECK, -0.375), (289.2, -0.375, -0.35), (288, -0.35, -0.31)):
            box(a, y, b, 311, z0, z1, plaster)
        box(a, 311, b, 316, DECK, -0.005, plaster)
    for a, b in ((690, 720), (1287, 1320), (1500, 1531)):
        box(a, 287, b, 311.2, DECK, 0, plaster, 0.012)
    tiers = [(760.4 + i * 18.9, 1246.7 - i * 18.9, 216.6 + i * 18.88) for i in range(6)]
    for i, (a, b, y) in enumerate(tiers):
        z = DECK + 0.15 * (i + 1)
        box(a, y, b, 318, DECK, z - 0.03, plaster)
        box(a - 0.9, y - 0.9, b + 0.9, 318, z - 0.03, z, stone)
    box(513, 317, 1602, 330, DECK, -0.2, plaster)
    for k in range(6):
        x = 419.6 + 18.92 * k
        box(418, 77, x, 291, DECK, -0.15 * k - 0.03, plaster)
        box(418, 77, x + 0.9, 291, -0.15 * k - 0.03, -0.15 * k, stone)
        box(1609, 299 + k * 12, 1662, 400, DECK, DECK + 0.15 * (k + 1) - 0.03, plaster)
        box(1609, 298.1 + k * 12, 1662, 400, DECK + 0.15 * (k + 1) - 0.03, DECK + 0.15 * (k + 1), stone)
    # Pool deck, with a stone coping around the water
    for a in ((513, 123, 1426, 316), (513, 75, 824, 123), (1192, 75, 1426, 123), (1426, -128, 1662, 330)):
        box(*a, DECK - 0.12, DECK, pave)
    for a in ((550.5, 63, 835, 75), (1181, 63, 1426, 75), (824, 75, 835, 123), (1181, 75, 1192, 123), (835, 112, 1181, 123), (1414, -136, 1426, 63)):
        box(*a, DECK - 0.15, DECK + 0.002, stone)
    box(513, 63, 550.5, 75, DECK - 0.12, DECK, pave)
    # Pool, with a bench and steps on the house side
    box(562, -126, 1414, 112, POOL - 0.1, POOL, pool)
    box(1414, -126, 1416, 63, POOL, DECK - 0.15, pool)
    box(562, 63, 835, 65, POOL, DECK - 0.15, pool)
    box(1181, 63, 1414, 65, POOL, DECK - 0.15, pool)
    box(835, 63, 1181, 112, POOL, BENCH, pool)
    box(835, 112, 1181, 113, BENCH, DECK - 0.15, pool)
    for x in (833, 1181):
        box(x, 63, x + 2, 112, BENCH, DECK - 0.15, pool)
    for i, d in enumerate(TREADS):
        box(835 - d, 63 - d, 1181 + d, 63, POOL, BENCH - (i + 1) * (BENCH - POOL) / 4, pool)
    tile_pool_steps()
    # Overflow edge on the far side and the planter end, with its channel
    box(550.5, -136, 1414, -126, -3.5, WATER - 0.004, pool)
    box(550.5, -126, 562, 63, -3.5, WATER - 0.004, pool)
    box(514, -175, 1426, -164, -3.5, DECK - 0.49, stone)
    box(514, -164, 525, 63, -3.5, DECK - 0.49, stone)
    box(525, -164, 1426, -136, -2.4, -2.3, pool)
    box(525, -164, 550.5, 63, -2.4, -2.3, pool)
    # The small stairs are built with six steps (drone photo). The model has five, so its tiles there are laid again
    five = [t for t in tiling['tiles'] if t[1] == 2 and -0.8 < t[3] < -0.1 and min(p[0] for p in t[4]) > 1600 and 310 < min(p[1] for p in t[4]) < 350]
    tiling['tiles'] = [t for t in tiling['tiles'] if t not in five]
    for t in tiling['tiles']:  # floor tiles stop at the foot of the stairs
        if t[1] == 2 and t[3] < -0.85 and max(p[0] for p in t[4]) > 1609 and max(p[1] for p in t[4]) > 298:
            t[4] = [[p, min(q, 298), u, v] for p, q, u, v in t[4]]
    kind, _, _, _, ps = five[0]
    low = min(p[1] for p in ps)
    for k in range(1, 6):
        tiling['tiles'].append([kind, 2, 1, -0.15 * k, [[p, q - low + 359.1 - 12 * k, u, v] for p, q, u, v in ps]])
    lay(WEST - 13, -185, 1720, 420, loose=True)
    lay(341, 400, 822, 600, (2,), ('sand120',))
    lay(1182, 400, 1295, 600, (2,), ('sand120',))
    w = water()
    for a, z in (((562, -126, 1414, 63), WATER), ((835, 63, 1181, 112), WATER), ((525, -164, 1426, -136), -2.0), ((525, -136, 550.5, 63), -2.0)):
        bpy.ops.mesh.primitive_plane_add(size=1, location=P((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, z))
        o = bpy.context.object
        o.scale = ((a[2] - a[0]) * U, (a[3] - a[1]) * U, 1)
        o.data.materials.append(w)
    # Glass railings
    for k in range(5):
        a = WEST + 1 + k * 124.1
        box(a, 70, a + 121.6, 70.6, 0.06, 0.92, glass())
    for a in (72, 190):
        box(WEST - 2, a, WEST - 1.4, a + 116, 0.06, 0.92, glass())
    box(1428, -133, 1660, -132.4, DECK, DECK + 0.95, glass())
    rain_channels()
    if view != 'channel-both':  # there it would hide the channel
        pergola.build(sys.modules[__name__], seats=view in PERGOLA)
    if view == 'parasol':
        parasol()
    # Furniture on the deck
    for x in (582, 661, 739, 1254, 1357):
        lounger(x)
    # Barbecue and shower walls
    box(1690, 60, 1702, 245, DECK, 1.3, plaster)
    box(1660, 80, 1690, 239, DECK, DECK + 0.87, timber)
    box(1658, 78, 1690, 241, DECK + 0.87, DECK + 0.91, stone)
    box(1660, 80, 1690, 239, 1.18, 1.31, plaster)
    for y in (76, 239):
        box(1660, y, 1690, y + 4, DECK, 1.31, plaster)
    # Low wall beside the small stairs, as in the drone photos
    me = bpy.data.meshes.new('sidewall')
    v = [tuple(P(x, y, z)) for x in (1662, 1672) for y, z in ((243, DECK), (411, DECK), (411, 0.45), (340, 0.45), (243, 0.12))]
    me.from_pydata(v, [], [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5), (4, 3, 8, 9), (3, 2, 7, 8)])
    me.materials.append(plaster)
    bpy.context.collection.objects.link(bpy.data.objects.new('sidewall', me))
    box(1540, 401, 1662, 411, -0.2, 0.45, plaster)
    # Outdoor shower, with walls on three sides
    for a in ((1712, -76, 1720, 0), (1665, -76, 1712, -70), (1665, -6, 1712, 0)):
        box(*a, DECK, 1.31, plaster)
    # Concrete box and tray beside the pool, and the olive trees on the land around the plot
    box(WEST, -49, 505, 64, -3.4, -2.0, pave)  # an empty concrete box today, and its use is not decided yet
    box(WEST - 9, 61, 514, 77, -3.4, 0.06, plaster)
    box(WEST - 9, -59, WEST, 61, -3.4, -1.39, plaster)
    box(WEST - 9, 77, WEST, 411, -3.4, 0.06, plaster)
    box(505, -140, 514, 77, -3.4, DECK, plaster)
    box(504, -170, 514, -140, -3.4, -1.39, plaster)  # closes the corner beside the pool wall
    box(WEST, -59, 505, -49, -3.4, -1.39, plaster)
    box(198, -128, 505, -59, -3.4, -2.06, pave)
    box(190, -138, 514, -128, -3.4, -1.82, plaster)
    box(190, -128, 198, -59, -3.4, -1.82, plaster)
    if view in ('deck', 'channel-both', *EDGE, *PERGOLA):  # the views that show the edge of the plot
        boundary.build(sys.modules[__name__])
    else:
        for a in ((-6000, -9000, 9000, -118), (-6000, -49, 9000, 9000), (-6000, -118, WEST - 71.5, -49), (194, -118, 9000, -49)):  # open at the lower stairs
            box(*a, -3.0, -2.6, soil)
        box(WEST - 81, -3000, 2400, -181, -2.6, -1.94, mat('lawn', (0.07, 0.13, 0.04), 1))
        box(WEST - 81, -181, 514, -138, -2.6, -1.94, mat('lawn', (0.07, 0.13, 0.04), 1))
        box(-3000, -3000, WEST - 81, 411, -2.6, -2.2, mat('gravel', (0.34, 0.27, 0.22), 1))
        for a in ((-900, 411, 84, 1300), (1556, 440, 2400, 1300)):
            box(*a, -2.6, -0.04, mat('concrete', (0.42, 0.42, 0.41), 0.9))
        for i in range(6):
            olive(-560 - i * 170, 480 + (i % 3) * 90, -2.4, 1.8, 10 + i)
            olive(2150 + i * 150, 380 + (i % 3) * 110, -2.0, 1.8, 20 + i)
    outdoor_lights(plaster, pool)


def open_box():
    """Looking up through an open service hatch, 30 x 30 cm, at the driver and controller on the concrete."""
    grey = mat('driver', (0.55, 0.56, 0.58), 0.35, 0.8)
    yellow = mat('yellow', (0.9, 0.62, 0.02), 0.4)
    grn = mat('terminal', (0.02, 0.30, 0.06), 0.4)
    blk = mat('cable', (0.015, 0.015, 0.015), 0.5)
    red = mat('red', (0.5, 0.02, 0.02), 0.5)
    label = mat('label', (0.8, 0.8, 0.8), 0.5)
    slab = mat('slab', (0.42, 0.42, 0.41), 0.95)
    h, t, top = 0.15, 0.0125, 0.50
    for lo, hi in (((-2, h), (2, 2)), ((-2, -2), (2, -h)), ((-2, -h), (-h, h)), ((h, -h), (2, h))):
        mesh_box((*lo, 0), (*hi, t), ceil)
    mesh_box((-2, -2, top), (2, 2, top + 0.05), slab)
    # The line of light, flush with the board
    m = lit('detail', 840, 0.015, 0.05)
    mesh_box((-2, -0.3575, -0.0006), (2, -0.3425, 0.001), m)
    # Aluminium frame of the hatch, and its door hanging open
    for a, b in (((-h, -h), (h, -h + 0.004)), ((-h, h - 0.004), (h, h)), ((-h, -h), (-h + 0.004, h)), ((h - 0.004, -h), (h, h))):
        mesh_box((*a, -0.0005), (*b, 0.03), steel)
    mesh_box((-h - 0.013, -h + 0.006, -0.29), (-h - 0.0005, h - 0.006, 0.0), white, 0.001)
    # Driver, 140 x 63 x 32 mm, screwed to the concrete
    mesh_box((-0.115, -0.075, top - 0.032), (0.025, -0.012, top), grey, 0.003)
    mesh_box((-0.102, -0.067, top - 0.0324), (0.012, -0.020, top - 0.032), label)
    for x in (-0.100, -0.008):
        mesh_box((x, -0.065, top - 0.0327), (x + 0.018, -0.022, top - 0.0324), dark)
    # Controller, 42 x 37 x 12 mm, in a plastic box with its lid off
    e = 0.002
    mesh_box((0.050, -0.090, top - e), (0.130, -0.010, top), white)
    for a, b in (((0.050, -0.090), (0.130, -0.090 + e)), ((0.050, -0.010 - e), (0.130, -0.010)), ((0.050, -0.090), (0.050 + e, -0.010)), ((0.130 - e, -0.090), (0.130, -0.010))):
        mesh_box((*a, top - 0.030), (*b, top), white)
    mesh_box((0.069, -0.062, top - 0.018), (0.111, -0.025, top - 0.006), yellow, 0.002)
    mesh_box((0.072, -0.068, top - 0.017), (0.108, -0.058, top - 0.007), grn, 0.001)
    # Mains cable from the light point in the concrete, and 24 V to the line
    cyl((-0.120, 0.070, top - 0.002), 0.013, 0.004, mat('hole', (0.02, 0.02, 0.02), 0.9))
    cable([(-0.120, 0.070, top), (-0.120, 0.070, top - 0.03), (-0.132, 0.02, top - 0.02), (-0.130, -0.040, top - 0.016), (-0.113, -0.043, top - 0.016)], 0.004, blk)
    for i, k in enumerate((red, blk)):
        d = i * 0.005
        cable([(0.025, -0.040 - d, top - 0.016), (0.040, -0.044 - d, top - 0.012), (0.055, -0.074, top - 0.012), (0.076 + d, -0.078, top - 0.013), (0.077 + d, -0.066, top - 0.012)], 0.0015, k)
        cable([(0.100 + d, -0.066, top - 0.012), (0.100 + d, -0.092, top - 0.013), (0.098 + d, -0.160, top - 0.06), (0.080 + d, -0.300, 0.05), (0.075 + d, -0.350, 0.014)], 0.0015, k)
    for at, power, size in (((-0.4, 0.8, -1.0), 2.2, 0.8), ((0.0, 0.10, 0.02), 0.06, 0.12)):
        bpy.ops.object.light_add(type='AREA', location=at)
        o = bpy.context.object
        o.rotation_euler = (Vector((0, -0.05, top)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        o.data.energy, o.data.size, o.data.color = power, size, (1, 0.95, 0.88)
    return {
        'line': (0.10, -0.35, 0), 'hatch': (-h - 0.006, 0.0, -0.20), 'driver': (-0.045, -0.043, top - 0.033), 'controller': (0.090, -0.043, top - 0.019), 'light point': (-0.120, 0.070, top - 0.01),
    }


def sample(name):
    """One tile, laid. With 'at' it is a piece of the model itself, otherwise a plain grid on a floor or wall."""
    t = samples[name]
    kind = t['kinds'][0]
    if 'at' in t:
        x, y = t['at']
        w = 3.4 / U
        lay(x - w, y - w, x + w, y + w, (2,), t['kinds'], loose=True)
        z = t.get('z', 0)
        box(x - 2 * w, y - 2 * w, x + 2 * w, y + 2 * w, z - 0.02, z - 0.004, grout(kind))
        return P(x, y, z)
    w, h = t['size']
    m = tile_mat(kind)
    if t.get('ribs'):
        nt = m.node_tree
        wave, bump, co = (nt.nodes.new(f'ShaderNode{k}') for k in ('TexWave', 'Bump', 'TexCoord'))
        wave.wave_profile, wave.inputs['Scale'].default_value = 'SIN', 1 / 0.02 / 3.2  # one rib about every 2 cm
        nt.links.new(co.outputs['Object'], wave.inputs['Vector'])
        nt.links.new(wave.outputs['Fac'], bump.inputs['Height'])
        bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 1.0, 0.004
        nt.links.new(bump.outputs[0], nt.nodes['Principled BSDF'].inputs['Normal'])
    stand = (lambda a, c: (a, 0, c)) if t.get('wall') else (lambda a, c: (a, c, 0))
    pic = tiling['kinds'][kind]['size']
    for i in range(-8, 9):
        for k in range(-8, 9):
            a, c, e = i * w, k * h, 0.0012
            vs = [stand(a + e, c + e), stand(a + w - e, c + e), stand(a + w - e, c + h - e), stand(a + e, c + h - e)]
            long = max(w, h) / min(w, h) / (pic[0] / pic[1])  # below 1, the tile shows only part of the picture
            uv = [(0, 0), (min(long, 1), 0), (min(long, 1), 1), (0, 1)]
            if w < h:
                uv = uv[3:] + uv[:3]
            if (i * 3 + k * 5) % 2:
                uv = [(1 - q, 1 - r) for q, r in uv]
            me = bpy.data.meshes.new('tile')
            me.from_pydata(vs, [], [(0, 1, 2, 3)])
            me.uv_layers.new().data.foreach_set('uv', [q for one in uv for q in one])
            me.materials.append(m)
            bpy.context.collection.objects.link(bpy.data.objects.new('tile', me))
    mesh_box(*(((-20, 0.004, -20), (20, 0.02, 20)) if t.get('wall') else ((-20, -20, -0.02), (20, 20, -0.004))), grout(kind))
    return Vector((0.2, 0, 0.3)) if t.get('wall') else Vector((0.3, 0.3, 0))


CAMERAS = {  # position, target (plan units and metres), lens, and a downward shift that keeps upright lines straight
    'living': ((896, 652, 1.6), (1062, 470, 1.4), 17),
    'dining': ((1122, 448, 1.62), (905, 640, 1.9), 15),
    'entry': ((893, 560, 1.55), (884, 780, 1.95), 15),
    'hall': ((912, 604, 1.6), (690, 608, 1.86), 17),
    'kitchen': ((972, 592, 1.62), (1088, 765, 1.4), 15),
    'bedroom': ((1341, 548, 1.5), (1500, 541, 1.75), 13),
    'wardrobe': ((1522, 462, 1.55), (1352, 566, 1.6), 13),
    'bathroom': ((1320, 757, 1.55), (1464, 724, 1.38), 13),
    'night': ((1320, 757, 1.55), (1464, 715, 1.22), 13),
    'learning': ((674, 586, 1.55), (545, 466, 1.52), 14),
    'bathroom3': ((808, 733, 1.5), (700, 693, 1.6), 12),
    'pool': ((1475, -250, 2.0), (895, 330, 2.0), 19.5, -0.12),
    'terrace': ((1290, 100, 0.65), (930, 400, 0.75), 22),
    'channel-both': ((-215, 150, 7.5), (420, 200, -1.0), 24),
    'channel': ((1601, 108, 0.62), (1440, 190, -0.86), 24),
    'west': ((-250, -205, 6.6), (95, 125, -1.2), 20),
    'deck': ((70, 236, 1.8), (900, 178, -0.55), 20),
    'fence': ((1560, -1134, -4.5), (899, -411, -3.9), 23),
    'corner': ((-941, -1681, -6.95), (-799, -1046, -6.95), 25, 0.03),
    'gate': ((-1000, 640, 1.5), (-705, 738, 1.05), 21),
    'parking': ((-150, 440, 1.7), (-425, 850, 1.15), 26),
    'pergola': ((575, 92, 0.85), (205, 232, 1.75), 18),
    'pergola-room': ((235, 424, 1.6), (235, 0, 1.6), 14, 0.13),  # up to the concrete beam, which the timber touches
    'pergola-under': ((-76, 200, 1.5), (330, 250, 2.35), 15),
    'parasol': ((1400, -48, 1.35), (1572, 200, 0.28), 18),
    'stairs-main': ((800, 126, 0.55), (930, 280, -0.52), 20),
    'stairs-west': ((655, 246, 1.55), (455, 176, -0.62), 21),
    'stairs-small': ((1490, 22, 0.95), (1612, 320, -0.6), 24),
    'stairs-upper': ((-124, -80, 1.8), (-100, 150, -0.75), 22),
    'stairs-lower': ((159, -84, -2.1), (64.5, -84, -3.12), 17),
    'skirting-bedroom': ((1372, 596, 0.5), (1330, 652, 0.14), 20),
    'skirting-learning': ((640, 548, 0.5), (694, 496, 0.13), 20),
    'skirting-living': ((1108, 650, 0.62), (1166, 560, 0.24), 20),
    'skirting-kitchen': ((1136, 640, 0.6), (1176, 668, 0.28), 17),
    'skirting-corridor': ((620, 640, 0.62), (548, 606, 0.16), 18),
    'skirting-laundry': ((598, 738, 0.8), (672, 668, 0.2), 20),
    'skirting-bathroom': ((1452, 700, 0.75), (1506, 748, 0.12), 20),
    'skirting-toilet': ((348, 741, 1.1), (412, 700, 0.3), 17),
    'front': ((1215, 950, 1.65), (590, 868, 1.4), 18),
    'front-day': ((1235, 872, 1.6), (820, 985, 1.2), 18),
}


def setup(view):
    global outside, evening, night
    standing.clear()
    outside = view in OUTSIDE
    evening = outside or view in ('living', 'dining')
    night = view == 'night'
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats.clear()
    materials()
    sc = bpy.context.scene
    points = {}
    cam = bpy.data.cameras.new('cam')
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    if view in samples:
        aim = sample(view)
        wall_view = samples[view].get('wall')
        pos = aim + (Vector((-1.5, -2.5, 0.35)) if wall_view else Vector((-1.0, -2.4, 2.3)))
        cam.lens = 38 if wall_view else 46 if 'at' in samples[view] else 34
        sky, power = (0.95, 0.97, 1.0), 0.75
        bpy.ops.object.light_add(type='SUN', rotation=(math.radians(62), 0, math.radians(-68)) if wall_view else (math.radians(58), 0, math.radians(40)))
        bpy.context.object.data.energy, bpy.context.object.data.angle = 1.6, 0.05
    elif view == 'box':
        points = open_box()
        pos, aim, cam.lens = Vector((0.03, 0.16, -0.78)), Vector((0.0, -0.10, 0.02)), 38
        sky, power = (0.9, 0.95, 1), 0.06
        sc.view_settings.exposure = 2.2
    elif view in technical.VIEWS:
        pos, aim, cam.lens, points = technical.view(view, sys.modules[__name__])
        sky, power = ((0.55, 0.68, 0.92), 0.8) if view == 'collectors' else ((0.8, 0.9, 1), 0.10)
        sc.view_settings.exposure = 0.0 if view == 'collectors' else 0.2
    else:
        if view.startswith('front'):
            entrance_side()
        elif outside:
            exterior(view)
        elif view in ('living', 'dining', 'entry', 'hall', 'kitchen', 'skirting-living', 'skirting-kitchen', 'skirting-corridor'):
            living_kitchen()
        elif view == 'skirting-laundry':
            laundry()
        elif view == 'skirting-toilet':
            toilet1()
        elif view in ('learning', 'skirting-learning'):
            learning()
        elif view == 'bathroom3':
            bathroom3()
        else:
            suite(True)
        if not outside:
            skirting()
        a, b, cam.lens, *shift = CAMERAS[view]
        cam.shift_y = sum(shift)
        pos, aim = P(*a), P(*b)
        sky, power = (0.10, 0.20, 0.45), 0.018
        sc.view_settings.exposure = 2.5 if view in ('bathroom', 'bathroom3') else 4.3 if night else 4.4 if evening or view == 'skirting-corridor' else 3.2
        if not outside:  # as a camera would, take part of the yellow out of the warm light
            sc.view_settings.use_white_balance = True
            sc.view_settings.white_balance_temperature = 5600 if evening else 5200
    cam.clip_start = 0.02
    co.location = pos
    co.rotation_euler = (aim - pos).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*sky, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = power
    sc.world = w
    if view in ('front-day', *CHANNELS, *EDGE, *PERGOLA):  # by day: sun from the pool side, lamps off
        for o in bpy.data.objects:
            if o.type == 'LIGHT':
                o.data.energy = 0
        for m in mats.values():
            for n in m.node_tree.nodes:
                if 'Emission Strength' in n.inputs or n.type == 'EMISSION':
                    n.inputs['Strength' if n.type == 'EMISSION' else 'Emission Strength'].default_value = 0
        w.node_tree.nodes['Background'].inputs[0].default_value, w.node_tree.nodes['Background'].inputs[1].default_value = (0.42, 0.60, 0.92, 1), 0.9
        bpy.ops.object.light_add(type='SUN', rotation=(math.radians(29.6), 0, math.radians(64.7)) if view in PERGOLA else (math.radians(38), 0, math.radians(200)))
        bpy.context.object.data.energy, bpy.context.object.data.angle, bpy.context.object.data.color = 4.2, 0.01, (1, 0.93, 0.82)
        sc.view_settings.exposure = -0.35 if view in CHANNELS else -0.05  # pale tiles in full sun
        if view in (*EDGE, *PERGOLA):
            noon(w)
    elif outside:
        dusk(w)
        sc.view_settings.exposure = 4.5 if view == 'stairs-lower' else 3.9  # that flight lies between two walls
    if view in samples:
        sc.view_settings.exposure = 0
    r = sc.render
    r.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24 if draft else 48
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8
    sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.view_settings.view_transform = 'Standard' if view in samples else 'AgX'
    if view not in samples:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    r.resolution_x, r.resolution_y = (640, 400) if draft or view in samples else (1080, 675) if view in (*STAIRS, *PERGOLA, *SKIRTING, 'skirting', 'skirting-flush') else (1920, 1200) if view == 'pool' else (1440, 900)
    r.image_settings.file_format = 'JPEG'
    r.image_settings.quality = 88
    r.filepath = f'/tmp/draft-{view}.jpg' if draft else os.path.abspath(f'docs/images/{view}.jpg' if view in samples else f'docs/images/render-{view}.jpg')
    bpy.context.view_layer.update()
    if points:
        spots = {k: [round(v, 4) for v in (lambda c: (c.x, 1 - c.y))(world_to_camera_view(sc, co, Vector(p)))] for k, p in points.items()}
        print('POINTS', json.dumps(spots))
    bpy.ops.render.render(write_still=True)


for v in views:
    setup(v)
