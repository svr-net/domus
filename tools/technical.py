"""Four technical views for render-rooms.py: the pool plant room, the hot water tank, the roof collectors, and the
space above a bedroom ceiling with its air conditioner.

Room sizes come from the drawings. The place of each part is a proposal and is kept in config/pool.json,
config/hot-water.json and config/hvac.json, which the specifications also use for their plans. Pipes and parts are simplified.
"""
import json, math
import bpy
from mathutils import Vector

VIEWS = ('plant', 'tank', 'collectors', 'aircon')


def view(name, k):
    """Builds the scene with the tools of render-rooms.py (k). Returns camera, target, lens and the numbered points."""
    global K
    K = k
    return {'plant': plant, 'tank': tank, 'collectors': collectors, 'aircon': aircon}[name]()


def V(x, y, z=0.0):
    """Metres in the room, with y pointing down the drawing."""
    return Vector((x, -y, z))


def bx(x0, y0, z0, x1, y1, z1, m, bevel=0.0):
    return K.mesh_box(V(x0, y0, z0), V(x1, y1, z1), m, bevel)


def pipe(points, r, m, collars=True):
    points = [V(*p) for p in points]
    c = bpy.data.curves.new('pipe', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution = '3D', r, 6
    s = c.splines.new('POLY')
    s.points.add(len(points) - 1)
    for p, q in zip(s.points, points):
        p.co = (*q, 1)
    c.materials.append(m)
    o = bpy.data.objects.new('pipe', c)
    bpy.context.collection.objects.link(o)
    if not collars:
        return
    for a, b, d in zip(points, points[1:], points[2:]):
        for end in (a, d):
            way = (end - b).normalized()
            tube(b + way * r * 0.2, b + way * r * 2.6, r * 1.24, m)


def tube(a, b, r, m):
    d = b - a
    o = K.cyl((a + b) / 2, r, d.length, m)
    o.rotation_mode, o.rotation_quaternion = 'QUATERNION', d.to_track_quat('Z', 'Y')
    return o


def valve(at, axis, m, handle, r=0.032):
    p = V(*at)
    d = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}[axis]
    for q in (-1, 1):
        tube(p + d * q * r * 1.2, p + d * q * r * 2.4, r * 1.65, m)
    tube(p - d * r * 1.3, p + d * r * 1.3, r * 1.4, m)
    out = Vector((0, -1, 0)) if axis != 'Y' else Vector((-1, 0, 0))
    tube(p, p + out * r * 2.6, r * 0.5, handle)
    tip = p + out * r * 2.6
    K.mesh_box(tip - Vector((r * 0.4, r * 0.4, r * 0.4)) - d * r * 1.7, tip + Vector((r * 0.4, r * 0.4, r * 0.4)) + d * r * 1.7, handle, 0.003)


def lamp(at, size, energy, color=(1, 0.95, 0.88), aim=None):
    bpy.ops.object.light_add(type='AREA', location=at)
    o = bpy.context.object
    o.data.energy, o.data.size, o.data.color = energy, size, color
    if aim is not None:
        o.rotation_euler = (aim - at).to_track_quat('-Z', 'Y').to_euler()


def plant():
    room = json.load(open('config/pool.json'))['room']
    W, D = room['size']
    top = 2.40
    at = {p['id']: p['box'] for p in room['parts']}
    mid = lambda i: ((at[i][0] + at[i][2]) / 2, (at[i][1] + at[i][3]) / 2)
    m = K.mat
    concrete, paint, floor = m('concrete', (0.50, 0.49, 0.47), 0.9), m('paint', (0.74, 0.73, 0.70), 0.85), m('floorpaint', (0.20, 0.23, 0.26), 0.45)
    pvc, black, body = m('pvc', (0.17, 0.19, 0.21), 0.4), m('black', (0.018, 0.018, 0.02), 0.35), m('body', (0.78, 0.78, 0.77), 0.3)
    red, blue, steel = m('red', (0.55, 0.03, 0.02), 0.4), m('blue', (0.02, 0.12, 0.42), 0.4), K.steel
    screen = m('screen', (0.1, 0.5, 0.9), 0.3, emit=0.35)
    # Shell. The wall with the control panel is left out, so the camera can stand back
    far = D + 1.8
    bx(-0.3, -0.3, -0.12, W + 0.3, far, 0, floor)
    bx(-0.3, -1.6, top, W + 0.3, far, top + 0.2, paint)
    bx(W, -1.6, 0, W + 0.3, far, top, paint)
    d0, d1 = room['door']
    for y0, y1, z0 in ((0, d0, 0), (d0, d1, 2.35), (d1, far, 0)):
        bx(-0.3, y0, z0, 0, y1, top, paint)
    bx(-1.9, d0 - 0.6, -0.1, -0.3, far, 0, floor)
    bx(-1.9, d0 - 0.6, 0, -1.8, far, top, paint)
    hx0, _, hx1, _ = at['hatch']
    sill, head = 1.40, 2.00
    for a in ((-0.3, 0, hx0, top), (hx1, 0, W, top), (hx0, 0, hx1, sill), (hx0, head, hx1, top)):
        bx(a[0], -0.3, a[1], a[2], 0, a[3], paint)
    # Balance tank behind the wall
    wet = m('wet', (0.16, 0.30, 0.34), 0.35)
    bx(0, -1.6, 0, W, -1.3, top, wet)
    bx(0, -1.3, 0, W, -0.3, 1.02, wet)
    bx(hx0 - 0.02, -0.302, sill - 0.03, hx1 + 0.02, 0.012, sill, steel)
    for i in range(4):
        x = hx0 + 0.12 + i * 0.05
        tube(V(x, -0.42, 1.0 + 0.12 * i), V(x, -0.42, head + 0.25), 0.004, steel)
    # Filter
    fx, fy = mid('filter')
    K.turned(V(fx, fy, 0), [(0, 0), (0.35, 0), (0.37, 0.03), (0.31, 0.17), (0.40, 0.22), (0.445, 0.33), (0.45, 0.45), (0.45, 0.72), (0.43, 0.86), (0.34, 0.98), (0.19, 1.05), (0.17, 1.06), (0.17, 1.14), (0.15, 1.17), (0, 1.175)], black, n=72)
    for z in (0.40, 0.78):
        K.cyl(V(fx, fy, z), 0.456, 0.018, black, verts=72)
    K.cyl(V(fx, fy, 1.20), 0.035, 0.07, black)
    K.cyl(V(fx - 0.0, fy, 1.27), 0.04, 0.025, body, 'X')
    vx, vz = fx + 0.60, 0.62
    tube(V(fx + 0.42, fy, vz), V(vx - 0.08, fy, vz), 0.085, black)
    K.cyl(V(vx, fy, vz), 0.115, 0.20, black, 'X')
    K.cyl(V(vx + 0.125, fy, vz), 0.075, 0.05, body, 'X')
    K.mesh_box(V(vx + 0.145, fy - 0.02, vz - 0.02), V(vx + 0.185, fy + 0.02, vz + 0.19), red, 0.01)
    # Pump on its plinth, with the strainer towards the tank
    px0, py0, px1, py1 = at['pump']
    py, pz = (py0 + py1) / 2, 0.30
    bx(px0 - 0.06, py0 - 0.04, 0, px1 + 0.06, py1 + 0.04, 0.10, concrete, 0.01)
    bx(px1 - 0.36, py - 0.13, 0.11, px1, py + 0.13, 0.44, body, 0.045)
    K.cyl(V(px1 - 0.13, py, 0.46), 0.085, 0.06, black)
    K.cyl(V(px1 - 0.29, py, 0.46), 0.045, 0.05, black)
    K.cyl(V(px0 + 0.17, py, pz - 0.02), 0.088, 0.30, black, 'X')
    for i in range(9):
        K.cyl(V(px0 + 0.05 + i * 0.028, py, pz - 0.02), 0.099, 0.007, black, 'X')
    bx(px0 + 0.04, py - 0.085, pz + 0.075, px0 + 0.30, py + 0.085, pz + 0.175, black, 0.02)
    bx(px0 + 0.09, py - 0.05, pz + 0.176, px0 + 0.2, py + 0.05, pz + 0.18, screen)
    bx(px0 + 0.06, py - 0.09, 0.10, px0 + 0.30, py + 0.09, 0.17, black, 0.01)
    # Pipes: tank to pump, pump to filter, filter to the treatment line and back to the pool
    r, sx, rx, line, end = 0.0315, px1 + 0.24, px1 - 0.29, 1.20, 2.75
    pipe([(sx, 0, pz), (sx, py, pz), (px1 - 0.02, py, pz)], r, pvc)
    valve((sx, 0.25, pz), 'Y', pvc, red)
    pipe([(rx, py, 0.48), (rx, py, 1.0), (vx, py, 1.0), (vx, fy, 1.0), (vx, fy, vz + 0.1)], r, pvc)
    valve((rx, py, 0.80), 'Z', pvc, red)
    tube(V(rx, py, 0.58), V(rx, py, 0.68), r * 1.5, black)
    wall = W - 0.12
    pipe([(vx, fy - 0.08, vz), (vx, 0.12, vz), (vx, 0.12, line), (wall, 0.12, line), (wall, end, line), (W, end, line)], r, pvc)
    pipe([(vx, fy + 0.08, vz), (vx, fy + 0.60, vz), (vx, fy + 0.60, 0.05), (0, fy + 0.60, 0.05)], r, pvc)
    for x in (2.0, 3.2):
        bx(x - 0.02, 0, line - 0.05, x + 0.02, 0.10, line - 0.035, steel)
    # Heat pump branch
    _, hy0, _, hy1 = at['heating']
    for y in (hy0, hy1):
        pipe([(wall, y, line), (wall, y, 2.05), (W, y, 2.05)], r, pvc)
        tube(V(wall, y - 0.06, line), V(wall, y + 0.06, line), r * 1.35, pvc)
        valve((wall, y, 1.55), 'Z', pvc, red)
    valve((wall, (hy0 + hy1) / 2, line), 'Y', pvc, red)
    # Flow switch and measuring probes
    fly = mid('flow')[1]
    for y, c in ((fly, black), (fly + 0.12, blue), (fly + 0.2, red)):
        tube(V(wall, y, line + 0.02), V(wall, y, line + (0.12 if c is black else 0.17)), 0.026 if c is black else 0.012, c)
        tube(V(wall, y - 0.03, line), V(wall, y + 0.03, line), r * 1.35, pvc)
    # Salt cell and its box
    _, sy0, _, sy1 = at['salt']
    tube(V(wall, sy0, line), V(wall, sy1, line), 0.062, body)
    for y in (sy0, sy1):
        tube(V(wall, y - 0.03, line), V(wall, y + 0.03, line), 0.074, pvc)
    sy = (sy0 + sy1) / 2
    bx(W - 0.11, sy - 0.14, 1.55, W, sy + 0.14, 1.93, body, 0.02)
    bx(W - 0.114, sy - 0.10, 1.80, W - 0.108, sy + 0.02, 1.86, screen)
    K.cable([V(W - 0.06, sy, 1.55), V(W - 0.05, sy + 0.02, 1.42), V(wall, sy, line + 0.06)], 0.006, black)
    # pH controller and the acid in its tray
    ax0, ay0, ax1, ay1 = at['acid']
    ay = (ay0 + ay1) / 2
    bx(W - 0.13, ay - 0.10, 1.55, W, ay + 0.10, 1.86, blue, 0.02)
    bx(W - 0.134, ay - 0.07, 1.74, W - 0.128, ay + 0.07, 1.80, screen)
    for z0, z1, e in ((0, 0.02, 0), (0.02, 0.16, 1)):
        if not e:
            bx(ax0, ay0, 0, ax1, ay1, z1, m('tray', (0.75, 0.42, 0.02), 0.5))
        else:
            for q in ((ax0, ay0, ax1, ay0 + 0.02), (ax0, ay1 - 0.02, ax1, ay1), (ax0, ay0, ax0 + 0.02, ay1), (ax1 - 0.02, ay0, ax1, ay1)):
                bx(q[0], q[1], z0, q[2], q[3], z1, m('tray', (0.75, 0.42, 0.02), 0.5))
    bx(ax0 + 0.10, ay - 0.14, 0.03, ax1 - 0.08, ay + 0.14, 0.46, m('drum', (0.72, 0.76, 0.80), 0.35), 0.035)
    K.cyl(V(ax0 + 0.2, ay, 0.48), 0.03, 0.05, red)
    K.cable([V(ax0 + 0.2, ay, 0.5), V(ax0 + 0.2, ay, 0.9), V(W - 0.06, ay + 0.03, 1.2), V(W - 0.06, ay + 0.03, 1.55)], 0.005, body)
    K.cable([V(W - 0.06, ay - 0.03, 1.55), V(W - 0.05, ay - 0.05, 1.4), V(wall, ay - 0.08, line + 0.05)], 0.005, body)
    tube(V(wall, ay - 0.08, line), V(wall, ay - 0.08, line + 0.07), 0.014, black)
    # Level controller
    lx, _ = mid('level')
    bx(lx - 0.10, 0, 1.56, lx + 0.10, 0.09, 1.80, body, 0.012)
    bx(lx - 0.07, 0.088, 1.72, lx + 0.02, 0.093, 1.76, screen)
    K.cable([V(lx + 0.05, 0.04, 1.80), V(lx + 0.12, 0.03, 1.95), V(hx0 + 0.1, -0.1, head - 0.03), V(hx0 + 0.15, -0.42, head + 0.2)], 0.006, black)
    # Filling pipe with its valve, ending above the water
    pipe([(hx0 + 0.55, 0.06, top), (hx0 + 0.55, 0.06, head - 0.09), (hx0 + 0.55, -0.55, head - 0.09), (hx0 + 0.55, -0.55, head - 0.25)], 0.014, m('copper', (0.55, 0.26, 0.13), 0.3, 0.9))
    K.cyl(V(hx0 + 0.55, 0.06, 2.19), 0.032, 0.09, black)
    # Fan in its duct along the ceiling
    dx0, dy0, dx1, dy1 = at['fan']
    dy, dz = (dy0 + dy1) / 2, top - 0.14
    zinc = m('zinc', (0.62, 0.64, 0.66), 0.35, 0.9)
    tube(V(-0.3, dy, dz), V(W - 0.45, dy, dz), 0.08, zinc)
    for i in range(27):
        K.cyl(V(0.0 + i * 0.15, dy, dz), 0.083, 0.008, zinc, 'X')
    tube(V(W - 0.45, dy, dz), V(W - 0.41, dy, dz), 0.10, zinc)
    tube(V(dx0, dy, dz), V(dx1, dy, dz), 0.115, body)
    for x in (dx0, dx1):
        tube(V(x - 0.04, dy, dz), V(x + 0.04, dy, dz), 0.095, body)
    bx((dx0 + dx1) / 2 - 0.08, dy + 0.06, dz - 0.07, (dx0 + dx1) / 2 + 0.08, dy + 0.17, dz + 0.07, body, 0.01)
    # Drain pit with its pump
    qx0, qy0, qx1, qy1 = at['drain']
    bx(qx0 - 0.03, qy0 - 0.03, 0, qx1 + 0.03, qy1 + 0.03, 0.006, steel)
    bx(qx0, qy0, 0, qx1, qy1, 0.0075, black)
    qx, qy = (qx0 + qx1) / 2, (qy0 + qy1) / 2
    K.cyl(V(qx, qy, 0.06), 0.08, 0.12, body)
    K.cyl(V(qx, qy, 0.135), 0.07, 0.03, blue)
    pipe([(qx, qy, 0.14), (qx, qy, 0.30), (W - 0.05, qy, 0.30), (W - 0.05, qy, top)], 0.018, pvc)
    # Ceiling lights
    for x in (1.0, 3.2):
        bx(x - 0.6, 1.40, top - 0.07, x + 0.6, 1.50, top - 0.001, m('tubelight', (1, 1, 1), emit=6.0))
        lamp(V(x, 1.45, top - 0.09), 0.9, 34)
    lamp(V(1.6, 4.9, 2.1), 1.2, 30, aim=V(2.4, 0.6, 0.7))
    marks = {
        'pump': V(px1 - 0.14, py + 0.13, 0.34), 'filter': V(fx + 0.05, fy + 0.45, 0.62), 'hatch': V((hx0 + hx1) / 2 + 0.2, 0, 1.55), 'level': V(lx, 0.09, 1.64),
        'heating': V(wall, hy0, 1.86), 'flow': V(wall, fly, line + 0.02), 'salt': V(W - 0.11, sy, 1.68), 'acid': V(ax0 + 0.12, ay, 0.28),
        'fan': V((dx0 + dx1) / 2, dy, dz - 0.1), 'drain': V(qx, qy, 0.05),
    }
    order = [p['id'] for p in room['parts'] if p['id'] in marks]
    return V(1.35, 4.75, 1.78), V(2.62, 0.9, 0.98), 20.5, {i + 1: marks[q] for i, q in enumerate(order)}


def tank():
    hot = json.load(open('config/hot-water.json'))
    house = K.house
    room = next(r for r in house['rooms'] if r['id'] == 'utility')
    X0, Y0 = min(p[0] for p in room['outline']), min(p[1] for p in room['outline'])
    U = K.U
    D, W, top = (max(p[1] for p in room['outline']) - Y0) * U, 3.6, K.H
    tx, ty = ((hot['place']['tank'][i] - (X0, Y0)[i]) * U for i in (0, 1))
    m = K.mat
    paint, floor = m('paint', (0.74, 0.72, 0.68), 0.9), m('floorgrey', (0.42, 0.41, 0.39), 0.4)
    skin, black, body = m('skin', (0.70, 0.71, 0.72), 0.38), m('black', (0.02, 0.02, 0.022), 0.45), m('body', (0.78, 0.78, 0.77), 0.3)
    warm, cold, solar, back = m('warmpipe', (0.55, 0.04, 0.03), 0.6), m('coldpipe', (0.03, 0.16, 0.48), 0.6), m('solarpipe', (0.035, 0.037, 0.04), 0.8), m('backpipe', (0.60, 0.24, 0.03), 0.6)
    brass, red, screen = m('brass', (0.62, 0.42, 0.16), 0.3, 0.9), m('red', (0.55, 0.03, 0.02), 0.35), m('screen', (0.1, 0.5, 0.9), 0.3, emit=0.35)
    bx(-0.15, -0.15, -0.1, W, D + 0.15, 0, floor)
    bx(-0.15, -0.15, top, W, D + 0.15, top + 0.1, paint)
    bx(-0.15, -0.15, 0, 0, D + 0.15, top, paint)
    bx(0, -0.15, 0, W, 0, top, paint)
    bx(0, D, 0, W, D + 0.15, top, paint)
    # Tank on a low base, with its flange and electric element towards the room
    r, h = hot['system']['tankDiameter'] / 2, hot['system']['tankHeight']
    z = 0.08
    K.cyl(V(tx, ty, z / 2), r * 0.9, z, m('concrete', (0.45, 0.44, 0.42), 0.9), verts=72)
    K.turned(V(tx, ty, z), [(0, 0), (r - 0.02, 0), (r, 0.02), (r, h - 0.07), (r - 0.02, h - 0.03), (r * 0.6, h), (0, h)], skin, n=96)
    for q in (0.05, h - 0.09):
        K.cyl(V(tx, ty, z + q), r + 0.004, 0.06, black, verts=96)
    way = (V(1.9, 1.35) - V(tx, ty)).normalized()
    side = Vector((-way.y, way.x, 0))
    axis = V(tx, ty)
    port = lambda q, turn=0.0, out=0.0: axis + (way * math.cos(turn) + side * math.sin(turn)) * (r + out) + Vector((0, 0, q))
    el = 0.95
    tube(port(el, 0, -0.02), port(el, 0, 0.03), 0.085, black)
    tube(port(el, 0, 0.03), port(el, 0, 0.12), 0.055, body)
    bx(1.24, 0, 0.98, 1.34, 0.06, 1.14, body, 0.008)
    K.cable([port(el, 0, 0.10), port(el - 0.30, 0.15, 0.18), port(el - 0.35, 0.6, 0.16), V(1.20, 0.05, 0.62), V(1.29, 0.03, 0.98)], 0.007, black)
    tube(port(1.35, 0.0, -0.01), port(1.35, 0.0, 0.015), 0.045, body)
    flat = lambda v: (v.x, -v.y, v.z)
    # Solar pump unit on the corridor wall, with two pipes to the roof and two to the coil
    ux0, ux1, uz0, uz1 = 0.86, 1.16, 1.22, 1.68
    bx(ux0, 0, uz0, ux1, 0.17, uz1, m('case', (0.10, 0.105, 0.11), 0.7), 0.03)
    for x in (ux0 + 0.08, ux1 - 0.08):
        K.cyl(V(x, 0.175, uz1 - 0.10), 0.045, 0.02, body, 'Y')
        K.cyl(V(x, 0.18, uz1 - 0.10), 0.036, 0.02, black, 'Y')
    bx(ux0 + 0.09, 0.165, uz0 + 0.10, ux1 - 0.09, 0.20, uz0 + 0.22, body, 0.008)
    bx(ux0 + 0.02, 0, uz1 + 0.20, ux1 - 0.02, 0.06, uz1 + 0.42, body, 0.01)
    bx(ux0 + 0.05, 0.058, uz1 + 0.30, ux1 - 0.05, 0.063, uz1 + 0.38, screen)
    p = 0.019
    hi, lo = flat(port(0.98, 0.95)), flat(port(0.32, 0.95))
    pipe([(ux0 + 0.08, 0.09, top), (ux0 + 0.08, 0.09, uz1)], p, solar)
    pipe([(ux1 - 0.08, 0.09, top), (ux1 - 0.08, 0.09, uz1)], p, solar)
    pipe([(ux0 + 0.08, 0.09, uz0), (ux0 + 0.08, 0.09, hi[2]), (hi[0], 0.09, hi[2]), (hi[0] - 0.05, hi[1], hi[2])], p, solar)
    pipe([(ux1 - 0.08, 0.09, uz0), (ux1 - 0.08, 0.09, lo[2]), (lo[0], 0.09, lo[2]), (lo[0] - 0.05, lo[1], lo[2])], p, solar)
    # Expansion vessels on the wall beside toilet 1: red for the solar circuit, white for the drinking water
    for y, zc, c, rad in ((0.98, 1.92, red, 0.145), (1.40, 1.92, body, 0.13)):
        K.turned(V(0.19, y, zc - 0.20), [(0, 0), (rad * 0.6, 0.015), (rad, 0.09), (rad, 0.31), (rad * 0.6, 0.385), (0, 0.40)], c, n=48)
        K.cyl(V(0.19, y, zc), rad + 0.004, 0.012, c)
        bx(0, y - 0.05, zc - 0.03, 0.06, y + 0.05, zc + 0.03, K.steel)
    pipe([(0.19, 0.98, 1.73), (0.19, 0.98, 1.60), (0.06, 0.98, 1.60), (0.06, 0.80, 1.60), (0.06, 0.80, top - 0.12), (0.70, 0.05, top - 0.12), (ux0 + 0.08, 0.05, top - 0.12)], 0.009, m('copper', (0.55, 0.26, 0.13), 0.3, 0.9), False)
    # Hot water: from the top of the tank to the mixing valve, then to the house
    mx, my, mz = 0.10, 1.16, 1.30
    pipe([(tx, ty, z + h), (tx, ty, z + h + 0.13), (0.08, 0.80, z + h + 0.13), (0.08, 0.80, mz), (mx, my - 0.06, mz)], p, warm)
    tube(V(mx, my - 0.07, mz), V(mx, my + 0.07, mz), 0.030, brass)
    tube(V(mx, my, mz - 0.07), V(mx, my, mz), 0.030, brass)
    K.cyl(V(mx, my, mz + 0.06), 0.036, 0.075, black)
    pipe([(mx, my + 0.06, mz), (mx, 1.62, mz), (mx, 1.62, top)], p, warm)
    # Cold water: safety group, a branch to the mixing valve and one to the bottom of the tank
    cy = 1.40
    inlet, stand = flat(port(0.17, -0.75)), flat(port(0.17, -0.75, 0.09))
    pipe([(0.10, cy, 0.0), (0.10, cy, 0.30)], p, cold)
    pipe([(0.10, cy, 0.30), (0.10, cy, 1.0), (0.10, my, 1.0), (0.10, my, mz - 0.06)], p, cold)
    pipe([(0.10, cy, 0.54), (stand[0], stand[1], 0.54), (stand[0], stand[1], 0.17), (inlet[0], inlet[1], 0.17)], p, cold)
    tube(V(0.10, cy, 0.22), V(0.10, cy, 0.36), 0.032, brass)
    tube(V(0.10, cy, 0.29), V(0.20, cy, 0.29), 0.020, brass)
    K.cyl(V(0.22, cy, 0.29), 0.026, 0.04, red, 'X')
    pipe([(0.19, 1.40, 1.73), (0.19, 1.40, 1.55), (0.10, 1.40, 1.0)], 0.009, cold, False)
    # Return from the far bathrooms, with its pump
    ry = 1.62
    entry = flat(port(1.15, -0.62))
    pipe([(0.20, ry, top), (0.20, ry, 0.86), (0.20, 1.02, 0.86), (0.20, 0.96, 1.15), (entry[0], entry[1], 1.15)], 0.014, back)
    tube(V(0.20, 1.36, 0.86), V(0.20, 1.20, 0.86), 0.030, brass)
    tube(V(0.20, 1.28, 0.86), V(0.29, 1.28, 0.86), 0.046, red)
    tube(V(0.29, 1.28, 0.86), V(0.345, 1.28, 0.86), 0.050, black)
    tube(V(0.345, 1.28, 0.86), V(0.348, 1.28, 0.86), 0.036, screen)
    lamp(V(1.7, 0.95, top - 0.05), 1.3, 42)
    lamp(V(2.9, 1.2, 1.9), 0.7, 14, aim=V(0.4, 0.8, 1.0))
    marks = [port(1.55, 0.1, 0.0), V((ux0 + ux1) / 2, 0.18, uz0 + 0.06), V((ux0 + ux1) / 2, 0.06, uz1 + 0.24), V(0.30, 0.98, 1.95), V(mx + 0.03, my, mz + 0.05), V(0.32, 1.28, 0.82), port(el, 0, 0.12), V(0.12, cy, 0.24), V(0.30, 1.40, 1.95)]
    return V(2.72, 1.60, 1.60), V(0.52, 0.66, 1.16), 19, {i + 1: v for i, v in enumerate(marks)}


def collectors():
    hot, layout = json.load(open('config/hot-water.json')), json.load(open('config/solar.json'))['layout']
    U, P, m = K.U, K.P, K.mat
    s, place = hot['system'], hot['place']
    plaster, gravel = m('plaster', (0.66, 0.61, 0.53), 0.95), m('roofgravel', (0.52, 0.50, 0.47), 1.0, tex=None)
    nt = gravel.node_tree
    noise, ramp, bump = (nt.nodes.new(f'ShaderNode{n}') for n in ('TexNoise', 'ValToRGB', 'Bump'))
    noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = 38, 6
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.35, (0.26, 0.24, 0.22, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.65, (0.72, 0.69, 0.64, 1)
    co = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(co.outputs['Object'], noise.inputs['Vector'])
    nt.links.new(noise.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    nt.links.new(noise.outputs[0], bump.inputs['Height'])
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 1.0, 0.03
    nt.links.new(bump.outputs[0], nt.nodes['Principled BSDF'].inputs['Normal'])
    # Roof from the roof plan: walls 30 cm above the gravel, and openings over the patios and terraces
    inside = lambda poly, x, y: sum((a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] for a, b in zip(poly, poly[1:] + poly[:1])) % 2
    every = [layout['outline'], *layout['areas'], *layout['open']]
    xs, ys = (sorted({p[i] for poly in every for p in poly}) for i in (0, 1))
    for x0, x1 in zip(xs, xs[1:]):
        for y0, y1 in zip(ys, ys[1:]):
            x, y = (x0 + x1) / 2, (y0 + y1) / 2
            if not inside(layout['outline'], x, y) or any(inside(q, x, y) for q in layout['open']):
                continue
            field = any(inside(q, x, y) for q in layout['areas'])
            K.box(x0, y0, x1, y1, -3.75, 0 if field else 0.30, gravel if field else plaster)
    sky0 = place['skylight']
    K.box(*sky0, 0, 0.45, plaster)
    K.box(sky0[0] + 9, sky0[1] + 9, sky0[2] - 9, sky0[3] - 9, 0.45, 0.47, K.glass())
    for i in range(8):  # beams over the open terrace
        K.box(152 + i * 23, 328, 158 + i * 23, 407, 0.02, 0.22, m('timber', (0.40, 0.25, 0.14), 0.6))
    # Ground, deck and pool
    pave = m('pave', (0.66, 0.60, 0.50), 0.9)
    K.box(-3000, -3000, 5000, 4000, -7.0, -6.6, m('soil', (0.20, 0.17, 0.11), 1))
    K.box(-57, 77, 1662, 830, -4.2, -3.87, pave)
    K.box(513, -128, 1662, 292, -5.0, -4.77, pave)
    K.box(562, -126, 1414, 100, -4.9, -4.75, m('water', (0.10, 0.36, 0.40), 0.05))
    K.box(-4000, 679, 6000, 9000, -7.0, -3.9, m('drive', (0.33, 0.28, 0.20), 1))
    for i, (x, y) in enumerate(((-150, 300), (-220, 520), (-130, 760), (120, 1010), (330, 1080), (-260, 960), (560, 1040))):
        K.olive(x, y, -5.6 if y < 800 else -4.4, 2.0, 60 + i)
    # Collectors side by side, facing the pool side
    w, long, thick = s['collectorSize']
    t = math.radians(s['tilt'])
    x0, y0 = place['collectors']
    glass, alu, block = m('absorber', (0.012, 0.022, 0.06), 0.12), K.alu, m('block', (0.55, 0.54, 0.52), 0.9)
    base = 0.16
    for i in range(s['collectors']):
        x = x0 * U + i * (w + s['collectorGap'])
        for inset, m0, z0, z1 in ((0, alu, 0, thick), (0.03, glass, thick, thick + 0.003)):
            o = K.mesh_box((-w / 2 + inset, -long / 2 + inset, z0), (w / 2 - inset, long / 2 - inset, z1), m0, 0 if inset else 0.004)
            half = Vector((0, 0, (z0 + z1) / 2))
            o.rotation_euler.x = -t
            up = Vector((0, -math.sin(t) * -1, math.cos(t)))
            o.location = Vector((x + w / 2, -y0 * U - math.cos(t) * long / 2, base + math.sin(t) * long / 2)) + up * half.z
        for q in (0.18, w - 0.18):  # frame and ballast
            a, b = Vector((x + q, -y0 * U, base)), Vector((x + q, -y0 * U - math.cos(t) * long, base + math.sin(t) * long))
            foot = Vector((b.x, b.y, base))
            for g, h in ((a, b), (a, foot), (foot, b)):
                tube(g, h, 0.018, alu)
            for c in (a + Vector((0, -0.12, 0)), foot + Vector((0, 0.12, 0)), (a + foot) / 2):
                K.mesh_box(c + Vector((-0.12, -0.20, -base)), c + Vector((0.12, 0.20, -0.02)), block, 0.01)
    # Two insulated pipes, over the low wall and down above the tank
    right = x0 * U + s['collectors'] * w + (s['collectors'] - 1) * s['collectorGap']
    back = y0 * U + math.cos(t) * long
    dx = place['tank'][0] * U
    dark = m('solarpipe', (0.035, 0.037, 0.04), 0.8)
    high = base + math.sin(t) * long
    left, run = x0 * U, back + 0.45
    over = lambda y: [(333 * U - 0.10, y, 0.10), (333 * U - 0.10, y, 0.34), (346 * U + 0.10, y, 0.34), (346 * U + 0.10, y, 0.10), (dx, y, 0.10), (dx, y, 0.0)]
    pipe([(right - 0.02, back - 0.05, high - 0.02), (right + 0.10, back - 0.05, high - 0.02), (right + 0.10, run - 0.05, high - 0.02), (right + 0.10, run - 0.05, 0.10), *over(run - 0.05)], 0.024, dark)
    pipe([(left + 0.02, y0 * U + 0.05, base + 0.02), (left - 0.12, y0 * U + 0.05, base + 0.02), (left - 0.12, run + 0.05, 0.10), *over(run + 0.05)], 0.024, dark)
    K.box(dx / U - 9, run / U - 7, dx / U + 9, run / U + 7, 0, 0.16, K.alu, 0.01)
    bpy.ops.object.light_add(type='SUN', rotation=(math.radians(48), 0, math.radians(38)))
    bpy.context.object.data.energy, bpy.context.object.data.angle, bpy.context.object.data.color = 3.4, 0.01, (1, 0.93, 0.84)
    centre = Vector(((x0 * U + right) / 2, -(y0 * U + back) / 2, high / 2 + 0.2))
    return P(500, 420, 5.6), P(276, 640, 0.0), 27, {1: centre, 2: V(332 * U, run, 0.36), 3: V(dx, run, 0.18)}


def aircon():
    """Bedroom 1 from above, with the concrete slab taken off, except for a strip on the left."""
    hvac = json.load(open('config/hvac.json'))
    unit, c = next(u for u in hvac['units'] if u['id'] == 'AC3'), hvac['ceiling']
    room = next(r for r in K.house['rooms'] if r['id'] == 'bed1')
    X0, Y0 = min(p[0] for p in room['outline']), min(p[1] for p in room['outline'])
    W, D = (max(p[0] for p in room['outline']) - X0) * K.U, 2.15
    m = K.mat
    lx, ly = (lambda x: (x - X0) * K.U), (lambda y: (y - Y0) * K.U)
    z = c['underInsulation']
    foam = c['drawn'] + c['free']  # underside of the insulation
    slab = foam + c['insulation']
    paint, board = m('paint', (0.74, 0.72, 0.68), 0.9), m('plasterboard', (0.70, 0.69, 0.66), 0.95)
    zinc, dark = m('zinc', (0.46, 0.47, 0.48), 0.42, 0.75), m('foam', (0.03, 0.031, 0.033), 0.85)
    concrete, green = m('concrete', (0.45, 0.44, 0.42), 0.9), m('xps', (0.30, 0.48, 0.20), 0.9)
    black, body = m('black', (0.02, 0.02, 0.022), 0.45), m('body', (0.78, 0.78, 0.77), 0.3)

    def sheet(x0, y0, x1, y1, z0, z1, holes, mat):
        xs = sorted({x0, x1, *(h[i] for h in holes for i in (0, 2))})
        ys = sorted({y0, y1, *(h[i] for h in holes for i in (1, 3))})
        for a, b in zip(xs, xs[1:]):
            for p, q in zip(ys, ys[1:]):
                if not any(h[0] <= a and b <= h[2] and h[1] <= p and q <= h[3] for h in holes):
                    bx(a, p, z0, b, q, z1, mat)

    # Room below: floor, side walls and the terrace window
    bx(-0.2, -0.3, -0.1, W + 0.2, 6, 0, m('floorwood', (0.36, 0.25, 0.16), 0.5))
    for a, b in ((-0.2, 0), (W, W + 0.2)):
        bx(a, -0.3, 0, b, D, slab, paint)
    w0, w1 = lx(153), lx(297)
    bx(0, -0.3, 0, w0, 0, slab, paint)
    bx(w1, -0.3, 0, W, 0, slab, paint)
    bx(w0, -0.3, c['glassTop'], w1, 0, slab, paint)
    for a, b, g, h in ((w0, w1, 0, 0.06), (w0, w1, c['glassTop'] - 0.06, c['glassTop']), (w0, w0 + 0.06, 0, c['glassTop']), (w1 - 0.06, w1, 0, c['glassTop']), ((w0 + w1) / 2 - 0.05, (w0 + w1) / 2 + 0.05, 0, c['glassTop'])):
        bx(a, -0.22, g, b, -0.14, h, K.dark)
    bx(-3, -6, -0.12, W + 3, -0.3, -0.02, m('pave', (0.66, 0.60, 0.50), 0.9))
    # Ceiling board on steel channels, with the slot and the service opening
    ux0, uy0, ux1, uy1 = lx(unit['box'][0]), ly(unit['box'][1]), lx(unit['box'][2]), ly(unit['box'][3])
    sx0, sy, sx1 = lx(unit['slots'][0][0]), ly(unit['slots'][0][1]), lx(unit['slots'][0][2])
    slot, hatch = (sx0, sy - 0.035, sx1, sy + 0.035), (ux0 - 0.03, uy1 - 0.34, ux1 + 0.03, uy1 + 0.34)
    sheet(0, 0, W, D, z - 0.0125, z, [slot, hatch], board)
    channels = [0.25 + 0.5 * i for i in range(10)]
    channels = [x for x in channels if not hatch[0] - 0.2 < x < hatch[2] + 0.2] + [hatch[0] - 0.05, hatch[2] + 0.05]
    for x in channels:
        bx(x - 0.03, 0.42 if sx0 < x < sx1 else 0.02, z, x + 0.03, D, z + 0.027, zinc)
        for y in (0.6, 1.5):
            bx(x - 0.012, y - 0.001, z + 0.02, x + 0.012, y + 0.001, slab, zinc)
    # Hinged grille in the service opening
    for i in range(18):
        y = hatch[1] + 0.02 + i * 0.0385
        bx(hatch[0] + 0.02, y, z - 0.012, hatch[2] - 0.02, y + 0.012, z - 0.004, body)
    for a, b, g, h in ((hatch[0], hatch[0] + 0.02, hatch[1], hatch[3]), (hatch[2] - 0.02, hatch[2], hatch[1], hatch[3]), (hatch[0], hatch[2], hatch[1], hatch[1] + 0.02), (hatch[0], hatch[2], hatch[3] - 0.02, hatch[3])):
        bx(a, g, z - 0.012, b, h, z + 0.05, zinc)
    # Indoor unit, hung on four rods, with its cover seam, pipe side and electrical box
    u0 = z + 0.03
    u1 = u0 + unit['size'][1]
    bx(ux0, uy0, u0, ux1, uy1, u1, zinc, 0.006)
    bx(ux0 + 0.004, uy0 + 0.30, u1, ux1 - 0.004, uy0 + 0.305, u1 + 0.003, black)
    bx(ux1, uy0 + 0.12, u0 + 0.03, ux1 + 0.05, uy0 + 0.40, u1 - 0.03, zinc, 0.004)
    bx(ux1, uy0 + 0.46, u0 + 0.04, ux1 + 0.09, uy0 + 0.70, u1 - 0.04, body, 0.006)
    for x in (ux0 - 0.02, ux1 + 0.02):
        for y in (uy0 + 0.08, uy1 - 0.08):
            K.cyl(V(x, y, (u1 + slab) / 2 - 0.05), 0.006, slab - u1 + 0.10, zinc)
            bx(x - 0.03, y - 0.03, u1 - 0.09, x + 0.03, y + 0.03, u1 - 0.085, zinc)
    # Air box over the slot, joined to the unit
    bx(sx0 - 0.02, sy - 0.12, z + 0.002, sx1 + 0.02, sy + 0.12, u1 - 0.02, dark, 0.012)
    bx(ux0 + 0.05, sy + 0.12, u0 + 0.02, ux1 - 0.05, uy0, u1 - 0.02, dark, 0.004)
    # Pipes to the outdoor unit, drain and cables along the side wall
    lagging, grey, wall = m('pipefoam', (0.045, 0.047, 0.05), 0.85), m('pvc', (0.42, 0.20, 0.09), 0.5), W - 0.09
    pipe([(ux1 + 0.03, uy0 + 0.20, u0 + 0.16), (wall, uy0 + 0.20, u0 + 0.16), (wall, D + 0.25, u0 + 0.16)], 0.024, lagging)
    pipe([(ux1 + 0.03, uy0 + 0.29, u0 + 0.10), (wall - 0.07, uy0 + 0.29, u0 + 0.10), (wall - 0.07, D + 0.25, u0 + 0.10)], 0.018, lagging)
    pipe([(ux1 + 0.03, uy0 + 0.36, u0 + 0.05), (ux1 + 0.10, uy0 + 0.36, u0 + 0.05), (ux1 + 0.10, uy0 + 0.36, u0 + 0.19), (wall - 0.17, uy0 + 0.36, u0 + 0.19), (wall - 0.17, D + 0.25, u0 + 0.15)], 0.017, grey)
    bx(ux1 + 0.27, uy1 + 0.02, z + 0.03, ux1 + 0.37, uy1 + 0.12, z + 0.07, body, 0.006)
    K.cable([V(ux1 + 0.09, uy0 + 0.60, u0 + 0.10), V(ux1 + 0.22, uy0 + 0.70, z + 0.12), V(ux1 + 0.32, uy1 + 0.03, z + 0.06)], 0.005, m('datawire', (0.10, 0.35, 0.75), 0.5))
    # A strip of the slab and its insulation
    bx(-0.2, -0.3, foam, 1.2, D, slab, green)
    bx(-0.2, -0.3, slab, 1.2, D, slab + c['slab'], concrete)
    lamp(V(2.6, 3.6, 5.2), 2.2, 130, aim=V(3.0, 0.8, 2.9))
    lamp(V(2.0, 3.4, 1.9), 1.5, 25, aim=V(2.4, 0.4, 1.2))
    bpy.ops.object.light_add(type='SUN', rotation=(math.radians(50), 0, math.radians(215)))
    bpy.context.object.data.energy, bpy.context.object.data.angle = 1.6, 0.05
    marks = [V((ux0 + ux1) / 2, uy0 + 0.42, u1), V(sx0 + 0.55, sy, u1 - 0.02), V((ux0 + ux1) / 2, uy1 + 0.20, z), V(wall, uy1 - 0.12, u0 + 0.18), V(wall - 0.17, uy1 + 0.36, u0 + 0.17), V(ux1 + 0.32, uy1 + 0.07, z + 0.07), V(2.0, 1.45, z + 0.01), V(1.2, 1.25, slab + 0.10)]
    return V(2.55, 4.0, 4.75), V(2.92, 0.90, 2.66), 28.5, {i + 1: v for i, v in enumerate(marks)}
