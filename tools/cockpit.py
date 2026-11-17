"""The player's car interior, modelled for the driver's-eye view (compact hatchback, Golf-sized).
Called from build_models.py (blender -b --python tools/build_models.py). FAST=1 skips the texture bake.

Axes: X = forward, Y = left, Z = up, origin at the rear axle on the ground (glTF turns that into
the simulator's x forward, y up, z right). The driver's eye is at EYE.

What the simulator relies on (player.js buildCockpit):
  Cockpit       everything that does not move, one mesh, colour + baked occlusion in one texture
  Wheel         steering wheel, modelled in the WHEEL FRAME: X = driver's right, Z = up along the rim
                plane, -Y = towards the driver. The simulator turns it about that axis.
  Hands         gloved hands on the rim at a quarter to three, same frame, turned with the wheel
  Column        column shroud and wiper stalk, same frame, does not turn
  IndStalk      indicator lever, same frame, origin at its pivot (tilts up/down)
  Handbrake     lever on the console, origin at its pivot, cockpit frame
  ClusterScreen, CenterScreen   UV-mapped planes the simulator paints with a canvas
  Glass         windscreen and side windows (transparent)
  Body          the car's own flanks and wheels, only seen in the door mirrors
  MirrorI/L/R   empties where the mirror glass goes
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix

FAST = os.environ.get('FAST') == '1'
EYE = Vector((1.28, 0.37, 1.24))
WC, WT = Vector((1.70, 0.37, 0.93)), 0.5          # wheel centre and tilt, as in player.js
MIRROR_I, MIRROR_L = Vector((1.70, 0.0, 1.365)), Vector((2.0, 0.99, 1.03))
CLUSTER_C, CLUSTER_W, CLUSTER_H = Vector((1.972, 0.37, 0.952)), 0.30, 0.112
SCREEN_C, SCREEN_W, SCREEN_H = Vector((1.91, -0.02, 1.077)), 0.226, 0.13   # bottom edge clears the dash top (~1.0)


def lin(h):
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))


def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)


def wheel_frame():
    c, s = math.cos(WT), math.sin(WT)
    X, Y, Z = Vector((0, -1, 0)), Vector((c, 0, -s)), Vector((s, 0, c))
    return Matrix(((X.x, Y.x, Z.x, WC.x), (X.y, Y.y, Z.y, WC.y), (X.z, Y.z, Z.z, WC.z), (0, 0, 0, 1)))


# ---------------------------------------------------------------- materials
def node(nt, t, loc=(0, 0), **kw):
    n = nt.nodes.new(t); n.location = loc
    for k, v in kw.items(): setattr(n, k, v)
    return n


def ramp(nt, fac, c0, c1, p0=0.0, p1=1.0):
    r = node(nt, 'ShaderNodeValToRGB')
    e = r.color_ramp.elements; e[0].position = p0; e[1].position = p1
    e[0].color = (*c0, 1); e[1].color = (*c1, 1)
    nt.links.new(fac, r.inputs['Fac']); return r.outputs['Color']


def shade(c, k): return tuple(min(1.0, v * k) for v in c)


def coord(nt, scale=(1, 1, 1)):
    tc = node(nt, 'ShaderNodeTexCoord'); mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); return mp.outputs['Vector']


def pat_noise(scale, amt, detail=6.0):
    def f(nt, col):
        n = node(nt, 'ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
        nt.links.new(coord(nt), n.inputs['Vector'])
        return ramp(nt, n.outputs['Fac'], shade(col, 1 - amt), shade(col, 1 + amt), 0.3, 0.7)
    return f


def pat_fabric(nt, col):
    # woven seat cloth: fine diagonal rib plus fibre noise
    w = node(nt, 'ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'DIAGONAL'
    w.inputs['Scale'].default_value = 7.0; w.inputs['Distortion'].default_value = 1.5; w.inputs['Detail'].default_value = 2.0
    nt.links.new(coord(nt), w.inputs['Vector'])
    n = node(nt, 'ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 90.0; nt.links.new(coord(nt), n.inputs['Vector'])
    m = node(nt, 'ShaderNodeMath', operation='MULTIPLY'); nt.links.new(w.outputs['Fac'], m.inputs[0]); nt.links.new(n.outputs['Fac'], m.inputs[1])
    return ramp(nt, m.outputs['Value'], shade(col, 0.78), shade(col, 1.25), 0.05, 0.5)


def pat_grille(nt, col):
    # speaker grille: a grid of holes, in the door's plane (x, z)
    sep = node(nt, 'ShaderNodeSeparateXYZ'); nt.links.new(coord(nt), sep.inputs['Vector'])
    def wave(sock):
        m = node(nt, 'ShaderNodeMath', operation='MULTIPLY'); m.inputs[1].default_value = 2 * math.pi / 0.007
        nt.links.new(sock, m.inputs[0]); s = node(nt, 'ShaderNodeMath', operation='SINE'); nt.links.new(m.outputs[0], s.inputs[0]); return s.outputs[0]
    a, b = wave(sep.outputs['X']), wave(sep.outputs['Z'])
    m = node(nt, 'ShaderNodeMath', operation='MULTIPLY'); nt.links.new(a, m.inputs[0]); nt.links.new(b, m.inputs[1])
    return ramp(nt, m.outputs[0], shade(col, 1.3), shade(col, 0.25), 0.35, 0.7)


def pat_brushed(nt, col):
    n = node(nt, 'ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 3.0; n.inputs['Detail'].default_value = 8.0
    nt.links.new(coord(nt, (1.0, 1.0, 140.0)), n.inputs['Vector'])
    return ramp(nt, n.outputs['Fac'], shade(col, 0.8), shade(col, 1.2), 0.35, 0.65)


MATS = {}
def pmat(name, hexcol, rough=0.75, metal=0.0, pattern=None, tile=1.0, emit=None, alpha=None, nbake=False):
    """tile: strength of the fine grain normal map (0 = smooth). nbake: not part of the texture bake."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = nt.nodes.get('Principled BSDF'); col = lin(hexcol)
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if pattern: nt.links.new(pattern(nt, col), b.inputs['Base Color'])
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*lin(emit[0]), 1); b.inputs['Emission Strength'].default_value = emit[1]
    if alpha is not None:
        b.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
        try: m.blend_method = 'BLEND'
        except Exception: pass
        m.use_backface_culling = False
    m['tile'] = tile; m['metal'] = metal; m['nbake'] = nbake; m['hex'] = hexcol
    MATS[name] = m
    return m


# ---------------------------------------------------------------- mesh helpers
def finish(o, smooth=38, subd=0, bevel=0.0, segs=2):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = segs; md.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier='bev')
    if subd:
        md = o.modifiers.new('sub', 'SUBSURF'); md.levels = subd
        bpy.ops.object.modifier_apply(modifier='sub')
    if smooth:
        md = o.modifiers.new('es', 'EDGE_SPLIT'); md.split_angle = math.radians(smooth)
        bpy.ops.object.modifier_apply(modifier='es')
    for p in o.data.polygons: p.use_smooth = True
    o.select_set(False)
    return o


def mk(name, verts, faces, mats, fmat=None, smooth=38, subd=0, recalc=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.validate(); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for m in mats: me.materials.append(m)
    if fmat:
        for i, p in enumerate(me.polygons): p.material_index = fmat[i] if i < len(fmat) else 0
    if recalc:
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    return finish(o, smooth, subd)


def loft(name, secs, mats, closed=True, caps=True, fm=None, smooth=38, subd=0):
    """Skin a list of cross-sections (equal point counts). fm(i, k) picks the material of a band."""
    n = len(secs[0]); V = [p for s in secs for p in s]; F, FM = [], []
    for i in range(len(secs) - 1):
        for k in range(n if closed else n - 1):
            k2 = (k + 1) % n
            F.append((i * n + k, i * n + k2, (i + 1) * n + k2, (i + 1) * n + k)); FM.append(fm(i, k) if fm else 0)
    if caps and closed:
        F.append(tuple(range(n))[::-1]); F.append(tuple((len(secs) - 1) * n + k for k in range(n)))
        FM += [fm(0, 0) if fm else 0, fm(len(secs) - 2, 0) if fm else 0]
    return mk(name, V, F, mats, FM, smooth, subd)


def rbox(size, loc, mat, bevel=0.01, rot=(0, 0, 0), subd=0, segs=2, smooth=38):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = size; o.data.materials.append(mat)
    if subd: segs, subd = 1, 1             # one bevel cut plus one subdivision already rounds a cushion
    return finish(o, smooth, subd, bevel, segs)


def cyl(r, depth, loc, mat, rot=(0, 0, 0), verts=20, bevel=0.003, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.object; o.data.materials.append(mat)
    return finish(o, 30, 0, bevel, 2)


def orient(o, normal, up=Vector((0, 0, 1))):
    """Point an object's local -Y... no: local +Z along 'normal' (with local Y as close to 'up' as possible)."""
    z = Vector(normal).normalized(); x = Vector(up).cross(z).normalized(); y = z.cross(x)
    R = Matrix(((x.x, y.x, z.x), (x.y, y.y, z.y), (x.z, y.z, z.z))).to_4x4()
    o.matrix_world = Matrix.Translation(o.location) @ R


def beam(p0, p1, w, d, mat, bevel=0.01, up=Vector((0, 0, 1))):
    a, b = Vector(p0), Vector(p1); ax = b - a
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    o = bpy.context.object; o.scale = (w, d, ax.length)
    o.rotation_euler = ax.to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(mat)
    return finish(o, 38, 0, bevel, 2)


def tube(name, pts, radii, mat, sides=10, tip=True, smooth=0):
    """Sweep a circle along a Catmull-Rom spline through pts; rounded tip at the end."""
    P = [Vector(p) for p in pts]; R = list(radii)
    S, SR = [], []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for j in range(4):
            t = j / 4
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            S.append(q); SR.append(R[i] + (R[i + 1] - R[i]) * t)
    S.append(P[-1]); SR.append(R[-1])
    T = [(S[min(i + 1, len(S) - 1)] - S[max(i - 1, 0)]).normalized() for i in range(len(S))]
    n0 = T[0].orthogonal().normalized(); V, rings = [], []
    nrm = n0
    for i, (c, t) in enumerate(zip(S, T)):
        nrm = (nrm - t * nrm.dot(t)).normalized(); bi = t.cross(nrm)
        rings.append([c + (nrm * math.cos(a) + bi * math.sin(a)) * SR[i] for a in [2 * math.pi * k / sides for k in range(sides)]])
    if tip:
        c, t, r = S[-1], T[-1], SR[-1]
        bi = t.cross(nrm)
        for a in (0.5, 0.95, 1.3):
            rr = r * math.cos(a); off = r * math.sin(a)
            rings.append([c + t * off + (nrm * math.cos(b) + bi * math.sin(b)) * rr for b in [2 * math.pi * k / sides for k in range(sides)]])
    for ring in rings: V += ring
    F = []
    for i in range(len(rings) - 1):
        for k in range(sides):
            k2 = (k + 1) % sides; F.append((i * sides + k, i * sides + k2, (i + 1) * sides + k2, (i + 1) * sides + k))
    V.append(S[0] - T[0] * SR[0] * 0.3); F += [(len(V) - 1, (k + 1) % sides, k) for k in range(sides)]
    if tip: V.append(S[-1] + T[-1] * SR[-1]); last = len(rings) - 1; F += [(last * sides + k, last * sides + (k + 1) % sides, len(V) - 1) for k in range(sides)]
    return mk(name, V, F, [mat], None, smooth, 0)


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.data.name = name; o.select_set(False)
    return o


def rrect(w, h, r, seg=4):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for j in range(seg + 1):
            a = math.radians(a0 + 90 * j / seg); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def plate(name, c, u, v, w, h, r, depth, mat, seg=4, smooth=38):
    """Rounded-rectangle slab centred at c, spanned by unit vectors u (width) and v (height); thickness along -(u x v)."""
    u, v = Vector(u).normalized(), Vector(v).normalized(); n = u.cross(v)
    pts = rrect(w, h, r, seg)
    front = [Vector(c) + u * x + v * y for x, y in pts]; back = [p - n * depth for p in front]
    return loft(name, [back, front], [mat], True, True, None, smooth)


# ---------------------------------------------------------------- the interior
def build_parts():
    M = {}
    M['soft'] = pmat('SoftTop', 0x2b2c2f, 0.82, 0, pat_noise(260, 0.06), 1.0)
    M['trim'] = pmat('Trim', 0x37393d, 0.74, 0, pat_noise(220, 0.05), 0.8)
    M['decor'] = pmat('Decor', 0x6a6f76, 0.36, 0.55, pat_brushed, 0.0)
    M['piano'] = pmat('Piano', 0x0b0c0d, 0.14, 0.0, None, 0.0)
    M['satin'] = pmat('Satin', 0xb5b9bf, 0.3, 0.75, None, 0.0)
    M['liner'] = pmat('Liner', 0x9c9890, 0.95, 0, pat_noise(320, 0.05), 1.4)
    M['pillar'] = pmat('Pillar', 0x8f8b84, 0.9, 0, pat_noise(300, 0.04), 1.0)
    M['fabric'] = pmat('SeatFabric', 0x3d4046, 0.96, 0, pat_fabric, 1.6)
    M['bolster'] = pmat('SeatSide', 0x232427, 0.62, 0, pat_noise(240, 0.05), 1.0)
    M['carpet'] = pmat('Carpet', 0x1f2022, 1.0, 0, pat_noise(420, 0.18), 1.8)
    M['rubber'] = pmat('Rubber', 0x121314, 0.7, 0, None, 0.3)
    M['grille'] = pmat('Grille', 0x2a2b2e, 0.6, 0, pat_grille, 0.0)
    M['paint'] = pmat('Paint', 0x2c4d78, 0.32, 0.45, None, 0.0)
    M['belt'] = pmat('Belt', 0x1c1d1f, 0.8, 0, pat_noise(500, 0.08), 1.2)
    M['led'] = pmat('Ambient', 0xffc890, 0.5, 0, None, 0, (0xffb36b, 2.5), None, True)
    M['lens'] = pmat('Lens', 0x8a8984, 0.3, 0, None, 0, None, None, True)
    P = []
    add = P.append

    # ---- dashboard upper (soft touch), lowered in front of the driver for the instrument pod
    def dash_top(y):
        xs = 0.09 * (y / 0.8) ** 2
        A = [(2.36 - xs, 0.928), (2.24 - xs * 0.7, 0.958), (2.12, 0.985), (2.0, 1.0), (1.935, 0.996), (1.89, 0.982), (1.864, 0.958), (1.853, 0.928), (1.856, 0.897), (1.90, 0.886), (2.10, 0.882), (2.36 - xs, 0.89)]
        B = [(2.36 - xs, 0.928), (2.24 - xs * 0.7, 0.944), (2.12, 0.932), (2.03, 0.912), (1.96, 0.903), (1.91, 0.898), (1.878, 0.888), (1.864, 0.872), (1.862, 0.856), (1.90, 0.848), (2.10, 0.85), (2.36 - xs, 0.89)]
        b = 1 - sstep(0.17, 0.26, abs(y - 0.37)); e = sstep(0.68, 0.80, abs(y))
        return [Vector((a[0] * (1 - b) + c[0] * b + e * 0.03, y, a[1] * (1 - b) + c[1] * b - e * 0.02)) for a, c in zip(A, B)]
    ys = [-0.80 + 1.6 * i / 26 for i in range(27)]
    add(loft('DashTop', [dash_top(y) for y in ys], [M['soft']]))
    # ---- lower dash, knee bolster raised on the driver's side so the pedals can be seen
    def dash_low(y):
        A = [(1.86, 0.868), (1.854, 0.80), (1.832, 0.745), (1.805, 0.70), (1.795, 0.665), (1.815, 0.635), (1.90, 0.60), (2.05, 0.575), (2.36, 0.58), (2.36, 0.868)]
        B = [(1.866, 0.856), (1.866, 0.81), (1.862, 0.785), (1.866, 0.76), (1.88, 0.735), (1.91, 0.715), (1.98, 0.69), (2.08, 0.665), (2.36, 0.64), (2.36, 0.856)]
        b = 1 - sstep(0.22, 0.32, abs(y - 0.37)); e = sstep(0.70, 0.80, abs(y))
        return [Vector((a[0] * (1 - b) + c[0] * b + e * 0.03, y, a[1] * (1 - b) + c[1] * b)) for a, c in zip(A, B)]
    add(loft('DashLow', [dash_low(y) for y in ys], [M['trim']]))
    # decor inlay with the ambient light strip under it
    for y0, y1 in ((-0.775, 0.15), (0.585, 0.775)):
        yy = [y0 + (y1 - y0) * i / 12 for i in range(13)]
        add(loft('Inlay', [[Vector((1.851, y, 0.894)), Vector((1.849, y, 0.866)), Vector((1.866, y, 0.866)), Vector((1.866, y, 0.894))] for y in yy], [M['decor']], smooth=30))
        add(loft('Led', [[Vector((1.852, y, 0.8655)), Vector((1.852, y, 0.8625)), Vector((1.862, y, 0.8625)), Vector((1.862, y, 0.8655))] for y in yy], [M['led']], smooth=30))
    # instrument pod: hood over the cluster, side cheeks, black surround
    def hood(y):
        t = abs(y - 0.37) / 0.215; d = sstep(0.55, 1.0, t)
        S = [(1.882, 1.047), (1.915, 1.063), (1.975, 1.071), (2.05, 1.061), (2.105, 1.03), (2.125, 0.95), (2.07, 0.95), (2.04, 1.02), (1.965, 1.04), (1.90, 1.037)]
        return [Vector((x + d * 0.05, y, 0.9 + (z - 0.9) * (1 - 0.75 * d * d))) for x, z in S]
    add(loft('Hood', [hood(0.37 - 0.215 + 0.43 * i / 18) for i in range(19)], [M['soft']]))
    n = (EYE - CLUSTER_C).normalized(); u = Vector((0, -1, 0)); v = n.cross(u).normalized()
    add(plate('ClusterBezel', CLUSTER_C - n * 0.004, u, v, CLUSTER_W + 0.03, CLUSTER_H + 0.034, 0.012, 0.03, M['piano']))
    # centre screen standing on the dash, with its stand
    sn = (EYE - SCREEN_C); sn.z *= 0.6; sn = sn.normalized(); su = Vector((0, 0, 1)).cross(sn).normalized(); sv = sn.cross(su).normalized()
    add(plate('ScreenBody', SCREEN_C - sn * 0.003, su, sv, SCREEN_W + 0.018, SCREEN_H + 0.018, 0.01, 0.022, M['piano']))
    add(rbox((0.06, 0.12, 0.08), (SCREEN_C.x + 0.05, SCREEN_C.y, 1.0), M['soft'], 0.02))
    # centre vents under the screen, outer vents at the dash ends
    def vent(c, w, h, nrm, slats=5):
        nrm = Vector(nrm).normalized(); vu = Vector((0, 0, 1)).cross(nrm).normalized(); vv = nrm.cross(vu)
        add(plate('VentFrame', c, vu, vv, w, h, 0.012, 0.012, M['satin']))
        add(plate('VentHole', c + nrm * 0.0015, vu, vv, w - 0.012, h - 0.012, 0.008, 0.02, M['piano']))
        for i in range(slats):
            z = -h / 2 + 0.01 + (h - 0.02) * i / (slats - 1)
            add(plate('Slat', c + nrm * 0.004 + vv * z, vu, nrm.cross(vu) * -1, w - 0.016, 0.006, 0.002, 0.003, M['rubber'], 1, 0))
    for y in (0.088, -0.088): vent(Vector((1.858, y, 0.918)), 0.135, 0.046, (-1, 0, 0.05))
    vent(Vector((1.875, 0.705, 0.915)), 0.10, 0.065, (-1, -0.15, 0.08)); vent(Vector((1.866, -0.705, 0.917)), 0.10, 0.065, (-1, 0.15, 0.08))
    # glovebox lid and handle, passenger airbag seam
    add(plate('Glovebox', Vector((1.818, -0.46, 0.748)), Vector((0, -1, 0)), Vector((0.42, 0, 1)), 0.44, 0.10, 0.02, 0.01, M['trim']))
    add(rbox((0.012, 0.07, 0.012), (1.81, -0.46, 0.79), M['satin'], 0.004))
    # ---- centre stack down to the console, with the climate bar and phone tray
    def stack(y):
        S = [(1.856, 0.87), (1.842, 0.81), (1.805, 0.735), (1.75, 0.68), (1.67, 0.648), (1.645, 0.625), (1.645, 0.40), (2.0, 0.40), (2.0, 0.87)]
        e = sstep(0.11, 0.15, abs(y))
        return [Vector((x + e * 0.012, y, z)) for x, z in S]
    add(loft('Stack', [stack(-0.15 + 0.3 * i / 10) for i in range(11)], [M['trim']]))
    add(plate('Climate', Vector((1.828, 0, 0.84)), Vector((0, -1, 0)), Vector((0.45, 0, 1)), 0.25, 0.05, 0.012, 0.008, M['piano']))
    for y in (0.07, -0.07): add(rbox((0.004, 0.05, 0.004), (1.822, y, 0.836), M['satin'], 0.001))
    add(plate('Tray', Vector((1.705, 0, 0.664)), Vector((0, -1, 0)), Vector((0.7, 0, 0.45)), 0.2, 0.09, 0.015, 0.006, M['rubber']))
    # ---- centre console with gear selector, cupholders, handbrake slot, armrest
    def cons(x):
        S = [(0.13, 0.62), (0.126, 0.636), (0.104, 0.646), (-0.104, 0.646), (-0.126, 0.636), (-0.13, 0.62), (-0.152, 0.38), (0.152, 0.38)]
        return [Vector((x, yy, z)) for yy, z in S]
    add(loft('Console', [cons(1.66 - 0.7 * i / 8) for i in range(9)], [M['trim']]))
    add(plate('ShiftPanel', Vector((1.44, 0, 0.6475)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.17, 0.2, 0.03, 0.004, M['piano']))
    add(cyl(0.032, 0.006, (1.44, 0, 0.651), M['satin'], verts=24))
    add(cyl(0.011, 0.07, (1.44, 0, 0.685), M['rubber'], verts=12))
    add(rbox((0.06, 0.04, 0.05), (1.445, 0, 0.73), M['bolster'], 0.016, (0, -0.15, 0), 1))
    add(rbox((0.03, 0.042, 0.006), (1.455, 0, 0.757), M['satin'], 0.003))
    for y in (0.047, -0.047):
        add(cyl(0.038, 0.004, (1.29, y, 0.647), M['satin'], verts=24)); add(cyl(0.034, 0.006, (1.29, y, 0.648), M['rubber'], verts=24))
    add(plate('BrakeSlot', Vector((1.13, 0, 0.6475)), Vector((0, -1, 0)), Vector((1, 0, 0)), 0.075, 0.3, 0.03, 0.004, M['piano']))
    add(rbox((0.32, 0.22, 0.07), (0.83, 0, 0.705), M['bolster'], 0.03, (0, 0, 0), 1))
    # ---- floor, tunnel, footwell, pedals
    add(rbox((2.9, 1.66, 0.04), (0.55, 0, 0.36), M['carpet'], 0.01))
    add(beam((1.95, 0, 0.38), (2.38, 0, 0.62), 1.55, 0.04, M['carpet'], 0.01, Vector((0, 1, 0))))
    add(rbox((1.9, 0.3, 0.08), (0.75, 0, 0.42), M['carpet'], 0.03))
    add(rbox((0.08, 0.13, 0.015), (1.99, 0.42, 0.48), M['rubber'], 0.006, (0, -1.1, 0)))       # brake pedal
    add(beam((2.12, 0.42, 0.68), (2.0, 0.42, 0.5), 0.02, 0.012, M['satin'], 0.004))
    add(rbox((0.17, 0.055, 0.012), (2.04, 0.28, 0.45), M['rubber'], 0.005, (0, -1.0, 0)))      # accelerator
    add(rbox((0.2, 0.08, 0.015), (1.99, 0.6, 0.44), M['rubber'], 0.006, (0, -0.85, 0)))        # footrest
    # ---- doors (front and rear), both sides
    for sy in (1, -1):
        def door(x, arm):
            inner = [(0.80, 0.37), (0.80, 0.42), (0.772, 0.47), (0.79, 0.56), (0.80, 0.64), (0.80 - 0.055 * arm, 0.675), (0.80 - 0.065 * arm, 0.712), (0.80 - 0.05 * arm, 0.735), (0.797, 0.752), (0.808, 0.80), (0.814, 0.90), (0.818, 0.952), (0.835, 0.972), (0.86, 0.978), (0.90, 0.975), (0.90, 0.37)]
            return [Vector((x, sy * yy, z)) for yy, z in inner]
        mf = lambda i, k: 0 if k < 4 else 2 if k < 8 else 1 if k < 12 else 3
        dm = [M['trim'], M['soft'], M['bolster'], M['rubber']]
        xs = [2.23 - (2.23 - 0.96) * i / 13 for i in range(14)]
        add(loft('DoorF', [door(x, sstep(1.95, 1.72, x) * sstep(0.96, 1.12, x)) for x in xs], dm, fm=mf))
        xs = [0.92 - (0.92 + 0.2) * i / 9 for i in range(10)]
        add(loft('DoorR', [door(x, 0.6 * sstep(0.9, 0.75, x) * sstep(-0.2, 0.0, x)) for x in xs], dm, fm=mf))
        for x0, x1 in ((2.0, 1.0), (0.88, -0.15)):
            yy = [x0 + (x1 - x0) * i / 10 for i in range(11)]
            add(loft('DoorDecor', [[Vector((x, sy * 0.806, 0.79)), Vector((x, sy * 0.8045, 0.775)), Vector((x, sy * 0.82, 0.775)), Vector((x, sy * 0.82, 0.79))] for x in yy], [M['decor']], smooth=30))
            add(loft('DoorLed', [[Vector((x, sy * 0.8055, 0.7745)), Vector((x, sy * 0.8055, 0.7718)), Vector((x, sy * 0.82, 0.7718)), Vector((x, sy * 0.82, 0.7745))] for x in yy], [M['led']], smooth=30))
        # handle in its recess, window switches, speakers
        add(plate('HandleCup', Vector((1.66, sy * 0.808, 0.845)), Vector((sy, 0, 0)), Vector((0, 0, 1)), 0.13, 0.05, 0.02, 0.012, M['piano']))
        add(rbox((0.11, 0.016, 0.016), (1.65, sy * 0.797, 0.846), M['satin'], 0.006))
        add(plate('Switches', Vector((1.5, sy * 0.765, 0.739)), Vector((sy, 0, 0)), Vector((0, sy * 1, 0.25)), 0.12, 0.05, 0.012, 0.008, M['piano']))
        for i in range(2 if sy < 0 else 4):
            add(rbox((0.018, 0.022, 0.012), (1.535 - 0.024 * i, sy * 0.765, 0.748), M['rubber'], 0.004))
        add(cyl(0.075, 0.012, (1.78, sy * 0.795, 0.52), M['grille'], (math.pi / 2, 0, 0), 32)); add(cyl(0.083, 0.008, (1.78, sy * 0.799, 0.52), M['satin'], (math.pi / 2, 0, 0), 32))
        add(cyl(0.055, 0.01, (0.55, sy * 0.795, 0.53), M['grille'], (math.pi / 2, 0, 0), 28))
        add(plate('Pull', Vector((0.55, sy * 0.79, 0.835)), Vector((sy, 0, 0)), Vector((0, 0, 1)), 0.1, 0.04, 0.016, 0.01, M['piano']))
        add(rbox((0.08, 0.014, 0.014), (0.55, sy * 0.781, 0.836), M['satin'], 0.005))
        # mirror sail (triangle trim at the front of the door window), tweeter
        add(mk('Sail', [Vector((2.25, sy * 0.81, 0.955)), Vector((2.02, sy * 0.83, 0.975)), Vector((2.17, sy * 0.79, 1.08)), Vector((2.25, sy * 0.85, 0.955)), Vector((2.02, sy * 0.87, 0.975)), Vector((2.17, sy * 0.83, 1.08))],
                   [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], [M['soft']]))
        add(cyl(0.018, 0.008, (2.14, sy * 0.808, 1.0), M['grille'], (math.pi / 2, 0, 0), 16))
        # ---- pillars (A, B, C), roof rails, grab handles
        def pillar(name, p0, p1, w, dpt, inward, mat, segs=10):
            a, b = Vector(p0), Vector(p1); ax = (b - a).normalized(); nin = Vector(inward).normalized()
            nin = (nin - ax * nin.dot(ax)).normalized(); wv = ax.cross(nin).normalized()
            S = []
            for j in range(segs + 1):
                t = -1 + 2 * j / segs; S.append((t * w / 2, dpt * (1 - abs(t) ** 5) ** 0.35))
            sec = lambda c, k: [c + wv * x * k + nin * y * k for x, y in S]
            stations = [a + (b - a) * i / 8 for i in range(9)]
            return loft(name, [sec(c, 1.0) for c in stations], [mat], True, True, None, 50)
        add(pillar('PillarA', (2.255, sy * 0.808, 0.94), (1.585, sy * 0.70, 1.478), 0.078, 0.048, (-0.45, -sy, -0.1), M['pillar']))
        add(pillar('PillarB', (0.97, sy * 0.86, 0.97), (0.90, sy * 0.735, 1.462), 0.12, 0.035, (0.15, -sy, 0.1), M['pillar']))
        add(rbox((0.13, 0.06, 0.62), (0.955, sy * 0.835, 0.66), M['trim'], 0.02))
        def csec(t):
            f0, f1 = Vector((-0.12, sy * 0.86, 0.975)).lerp(Vector((0.03, sy * 0.72, 1.455)), t), Vector((-0.62, sy * 0.80, 0.99)).lerp(Vector((-0.24, sy * 0.66, 1.46)), t)
            inn = Vector((0, -sy * 0.05, 0))
            return [f0 + (f1 - f0) * u + inn * (0.35 + 0.65 * math.sin(math.pi * u)) for u in [k / 8 for k in range(9)]] + [f0 + (f1 - f0) * u + Vector((0, sy * 0.01, 0)) for u in [1 - k / 8 for k in range(9)]]
        add(loft('PillarC', [csec(i / 6) for i in range(7)], [M['pillar']], smooth=50))
        add(beam((1.58, sy * 0.70, 1.478), (-0.24, sy * 0.665, 1.462), 0.05, 0.075, M['pillar'], 0.02))
        for x in ((1.05,) if sy < 0 else ()) + (0.15,):
            add(beam((x + 0.11, sy * 0.69, 1.42), (x - 0.11, sy * 0.69, 1.42), 0.022, 0.028, M['trim'], 0.008))
            for dx in (0.1, -0.1): add(rbox((0.03, 0.03, 0.05), (x + dx, sy * 0.70, 1.445), M['trim'], 0.01))
        # seat belt anchor on the B pillar
        add(rbox((0.05, 0.02, 0.07), (0.925, sy * 0.8, 1.3), M['trim'], 0.008))
        # sun visor folded up, with its hinge rod and clip
        add(rbox((0.17, 0.37, 0.022), (1.47, sy * 0.38, 1.478), M['liner'], 0.008, (0, 0.1, 0), 1))
        add(cyl(0.006, 0.36, (1.555, sy * 0.38, 1.485), M['liner'], (math.pi / 2, 0, 0), 10))
        add(rbox((0.025, 0.02, 0.012), (1.555, sy * 0.15, 1.49), M['liner'], 0.004))
    # ---- headliner, windscreen header, overhead console with lights, mirror foot
    def roofsec(x):
        return [Vector((x, yy, 1.47 + 0.045 * (1 - (yy / 0.72) ** 2))) for yy in [0.72 - 1.44 * k / 14 for k in range(15)]] + \
               [Vector((x, yy, 1.52 + 0.045 * (1 - (yy / 0.72) ** 2))) for yy in [-0.72 + 1.44 * k / 14 for k in range(15)]]
    add(loft('Headliner', [roofsec(1.60 - 2.0 * i / 10) for i in range(11)], [M['liner']], smooth=50))
    add(beam((1.62, 0.7, 1.476), (1.62, -0.7, 1.476), 0.06, 0.035, M['liner'], 0.012, Vector((1, 0, 0))))
    add(rbox((0.15, 0.24, 0.03), (1.535, 0, 1.495), M['trim'], 0.01, (0, 0.12, 0), 1))
    for y in (0.065, -0.065): add(rbox((0.05, 0.06, 0.006), (1.53, y, 1.479), M['lens'], 0.003, (0, 0.12, 0)))
    add(rbox((0.025, 0.04, 0.008), (1.59, 0, 1.478), M['piano'], 0.003, (0, 0.12, 0)))
    add(rbox((0.1, 0.2, 0.012), (0.35, 0, 1.513), M['trim'], 0.005)); add(rbox((0.07, 0.12, 0.006), (0.35, 0, 1.506), M['lens'], 0.003))
    add(rbox((0.08, 0.07, 0.03), (1.745, 0, 1.44), M['piano'], 0.01, (0, 0.9, 0)))
    add(beam((1.735, 0, 1.432), (MIRROR_I.x + 0.025, 0, MIRROR_I.z + 0.012), 0.016, 0.016, M['piano'], 0.006))
    # ---- seats: driver, front passenger, rear bench
    def seat(x, y, w, back=True, head=True, drv=False):
        add(rbox((0.5, w * 0.64, 0.1), (x + 0.26, y, 0.55), M['fabric'], 0.03, (0, -0.1, 0), 1))
        for k in (1, -1):
            add(rbox((0.5, w * 0.2, 0.15), (x + 0.26, y + k * w * 0.4, 0.565), M['bolster'], 0.04, (k * 0.12, -0.1, 0), 1))
        add(rbox((0.5, w, 0.12), (x + 0.26, y, 0.47), M['bolster'], 0.03, (0, -0.1, 0)))
        if back:
            add(rbox((0.1, w * 0.62, 0.6), (x - 0.02, y, 0.93), M['fabric'], 0.03, (0, -0.26, 0), 1))
            for k in (1, -1): add(rbox((0.17, w * 0.21, 0.56), (x - 0.0, y + k * w * 0.41, 0.92), M['bolster'], 0.045, (-k * 0.2, -0.26, 0), 1))
            add(rbox((0.08, w * 0.9, 0.6), (x - 0.09, y, 0.92), M['bolster'], 0.03, (0, -0.26, 0), 1))
        if head:
            add(rbox((0.1, 0.25, 0.17), (x - 0.13, y, 1.36), M['bolster'], 0.035, (0, -0.2, 0), 2))
            for k in (1, -1): add(cyl(0.006, 0.12, (x - 0.12, y + k * 0.075, 1.25), M['satin'], (0, -0.2, 0), 8))
    seat(0.98, 0.37, 0.52, True, True, True); seat(0.98, -0.37, 0.52)
    # rear bench: cushion, backrest in two parts, three headrests
    add(rbox((0.5, 1.3, 0.12), (-0.02, 0, 0.56), M['fabric'], 0.04, (0, -0.08, 0), 1))
    add(rbox((0.52, 1.36, 0.14), (-0.02, 0, 0.47), M['bolster'], 0.04, (0, -0.08, 0)))
    for y, w in ((0.36, 0.78), (-0.36, 0.62)):
        add(rbox((0.13, w - 0.06, 0.6), (-0.3, y * 0.95, 0.9), M['fabric'], 0.04, (0, -0.22, 0), 1))
    for y in (0.42, 0, -0.42):
        add(rbox((0.08, 0.22 if y else 0.18, 0.14), (-0.4, y, 1.29), M['bolster'], 0.03, (0, -0.15, 0), 2))
        for k in (1, -1): add(cyl(0.005, 0.1, (-0.39, y + k * 0.06, 1.2), M['satin'], (0, -0.15, 0), 8))
    add(rbox((0.42, 1.52, 0.03), (-0.78, 0, 0.98), M['carpet'], 0.01))
    add(rbox((0.06, 1.6, 0.66), (-0.95, 0, 0.66), M['trim'], 0.02))
    # ---- seat belts: driver's belt across the chest, passenger's hanging on the pillar
    add(tube('BeltD', [(0.925, 0.79, 1.29), (1.02, 0.63, 1.2), (1.13, 0.52, 1.07), (1.2, 0.36, 0.92), (1.17, 0.2, 0.72), (1.12, 0.15, 0.64)], [0.022] * 6, M['belt'], 6, False))
    add(tube('BeltP', [(0.93, -0.80, 1.29), (0.95, -0.81, 1.0), (0.96, -0.80, 0.7)], [0.02] * 3, M['belt'], 6, False))
    add(rbox((0.05, 0.012, 0.07), (0.955, -0.80, 0.95), M['satin'], 0.004))
    for y in (0.36, -0.36): add(rbox((0.04, 0.03, 0.06), (0.98 + 0.3, y - 0.27 * (1 if y > 0 else -1) + (0.02 if y > 0 else -0.02), 0.63), M['piano'], 0.01))
    # ---- bonnet, wipers resting at the bottom of the windscreen
    def bon(x):
        z0 = 0.905 - (x - 2.3) * 0.085; hw = 0.80 - 0.06 * max(0, x - 3.0)
        top = [Vector((x, yy, z0 + 0.035 * (1 - (yy / hw) ** 2))) for yy in [hw - 2 * hw * k / 14 for k in range(15)]]
        return top + [Vector((p.x, p.y, p.z - 0.03)) for p in reversed(top)]
    add(loft('Bonnet', [bon(2.29 + 1.15 * i / 8) for i in range(9)], [M['paint']], smooth=50))
    add(rbox((0.11, 1.5, 0.03), (2.34, 0, 0.92), M['rubber'], 0.008))
    for y0, y1 in ((0.32, -0.26), (-0.36, -0.78)):
        add(beam((2.375, y0, 0.948), (2.36, y1, 0.952), 0.012, 0.018, M['rubber'], 0.004, Vector((1, 0, 1))))
        add(beam((2.39, y0 + 0.02, 0.94), (2.37, y1 + 0.12, 0.956), 0.01, 0.008, M['rubber'], 0.003, Vector((1, 0, 1))))
    # door mirror arms from the sail panel to the housing (the housing itself is built by the simulator)
    for sy in (1, -1):
        add(beam((2.14, sy * 0.872, 0.995), (MIRROR_L.x + 0.06, sy * (MIRROR_L.y - 0.075), MIRROR_L.z - 0.025), 0.05, 0.025, M['rubber'], 0.01))
    return P, M


def build_wheel_group(M):
    """Steering wheel, hands, column and stalks in the wheel frame."""
    G = {}
    leather = pmat('WheelLeather', 0x1d1e20, 0.55, 0, pat_noise(300, 0.05), 1.3)
    glove = pmat('Glove', 0x1e1b18, 0.5, 0, pat_noise(260, 0.07), 1.6)
    sleeve = pmat('Sleeve', 0x1f2329, 0.92, 0, pat_noise(180, 0.08), 1.4)
    cuff = pmat('Cuff', 0x2c3138, 0.85, 0, pat_noise(300, 0.06), 1.0)
    skin = pmat('Skin', 0xb87f62, 0.6, 0, pat_noise(40, 0.05, 3.0), 0.5)
    piano, satin, rub, soft = [pmat(n + 'W', M[k]['hex'], *a) for n, k, a in (('Piano', 'piano', (0.14, 0, None, 0)), ('Satin', 'satin', (0.3, 0.75, None, 0)), ('Rubber', 'rubber', (0.7, 0, None, 0.3)), ('SoftTop', 'soft', (0.82, 0, pat_noise(260, 0.06), 1.0)))]
    R = 0.185
    W = []
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=0.0168, major_segments=64, minor_segments=14, rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object; o.scale = (1, 1, 1.18); o.data.materials.append(leather); W.append(finish(o, 0))
    # hub with the airbag cover and a plain round emblem
    W.append(rbox((0.135, 0.05, 0.106), (0, 0.03, -0.006), leather, 0.03, (0, 0, 0), 1))
    W.append(rbox((0.142, 0.03, 0.112), (0, 0.045, -0.006), soft, 0.02))
    W.append(cyl(0.02, 0.004, (0, 0.004, 0.006), satin, (math.pi / 2, 0, 0), 28)); W.append(cyl(0.016, 0.005, (0, 0.003, 0.006), piano, (math.pi / 2, 0, 0), 28))
    for sx in (1, -1):
        sec = lambda x, w, y: [Vector((x, y + dy, z)) for dy, z in [(-0.008, w / 2), (0.01, w / 2), (0.012, -w / 2), (-0.008, -w / 2)]]
        W.append(loft('Spoke', [sec(sx * (0.06 + 0.11 * i / 6), 0.058 - 0.014 * i / 6, 0.03 - 0.03 * i / 6) for i in range(7)], [leather], smooth=40, subd=1))
        c = Vector((sx * 0.105, 0.008, -0.002))
        W.append(plate('Buttons', c, Vector((1, 0, 0)), Vector((0, 0, 1)), 0.052, 0.034, 0.01, 0.006, piano))
        W.append(rbox((0.012, 0.004, 0.012), (sx * 0.093, -0.0015, 0.006), satin, 0.002)); W.append(rbox((0.012, 0.004, 0.012), (sx * 0.117, -0.0015, -0.008), satin, 0.002))
    for sx in (1, -1):
        W.append(beam((sx * 0.026, 0.03, -0.055), (sx * 0.042, 0.004, -0.17), 0.02, 0.014, leather, 0.006))
        W.append(beam((sx * 0.026, 0.021, -0.065), (sx * 0.04, -0.004, -0.15), 0.006, 0.004, satin, 0.002))
    wheel = join(W, 'Wheel'); G['Wheel'] = wheel
    # gloved hands at a quarter to three, a bit above the spokes
    H = []
    for s in (-1, 1):
        def C(a): return Vector((s * R * math.sin(a), 0, R * math.cos(a)))
        def rad(a): return Vector((s * math.sin(a), 0, math.cos(a)))
        def tan_(a): return Vector((s * math.cos(a), 0, -math.sin(a)))
        Yv = Vector((0, 1, 0))
        def Pt(a, th, rho): return C(a) + (-Yv * math.cos(math.radians(th)) + rad(a) * math.sin(math.radians(th))) * rho
        ah = math.radians(86)
        # four fingers: knuckles on the outer face of the rim, wrapped round the back, tips showing inside
        fingers = [(-0.032, 0.0098, 262), (-0.011, 0.0106, 268), (0.010, 0.0102, 264), (0.030, 0.0090, 252)]
        knuck = []
        for d, r, tip in fingers:
            a = ah + d / R
            path = [Pt(a, 78, 0.040), Pt(a, 108, 0.034), Pt(a, 145, 0.0285), Pt(a, 185, 0.0272), Pt(a, 228, 0.0268), Pt(a, tip, 0.0266)]
            H.append(tube('Finger', path, [r * 1.12, r * 1.08, r, r * 0.98, r * 0.94, r * 0.86], skin, 10, True, 0))
            knuck.append(Pt(a, 80, 0.040))
        K = sum(knuck, Vector()) / 4; a = ah
        # wrist: towards the driver, a little outside and below the rim
        Wr = C(a) - Yv * 0.092 + rad(a) * 0.05 + tan_(a) * 0.022
        L = (K - Wr).normalized(); T = tan_(a); Nn = T.cross(L).normalized(); T = L.cross(Nn).normalized()
        if Nn.dot(rad(a)) < 0: Nn = -Nn
        secs = []
        for i in range(8):
            t = i / 7; c = K + (Wr - K) * t + Nn * (0.008 * math.sin(math.pi * t)) - T * (0.004 * t)
            w, h = 0.086 - 0.03 * t ** 1.5, 0.027 + 0.011 * t
            secs.append([c + T * (w / 2 * math.copysign(abs(math.cos(q)) ** 0.75, math.cos(q))) + Nn * (h / 2 * math.sin(q)) for q in [2 * math.pi * k / 14 for k in range(14)]])
        H.append(loft('Palm', secs, [skin], True, True, None, 0, 1))
        # thumb along the near face of the rim, pointing up
        tb = Wr + (K - Wr) * 0.42 - T * 0.036 - Nn * 0.008
        th = [tb, Pt(a - 0.026 / R, 34, 0.036), Pt(a - 0.043 / R, 12, 0.029), Pt(a - 0.058 / R, -2, 0.0275)]
        H.append(tube('Thumb', th, [0.015, 0.0132, 0.0118, 0.0108], skin, 10, True, 0))
        # slim forearm in a jacket sleeve: elbow low and only a little outside the wrist
        Mi = wheel_frame().inverted()
        El = Mi @ Vector((1.37, 0.37 + s * -0.235, 0.775)); Sh = Mi @ Vector((1.2, 0.37 + s * -0.21, 1.02))
        back = (Wr - K).normalized()
        H.append(tube('Wrist', [Wr - back * 0.012, Wr + back * 0.03], [0.027, 0.0275], skin, 12, False, 0))
        H.append(tube('Cuff', [Wr + back * 0.022, Wr + back * 0.05], [0.0335, 0.0345], cuff, 14, False, 0))
        H.append(tube('Sleeve', [Wr + back * 0.04, Wr + (El - Wr) * 0.45 + back * 0.02, El, El + (Sh - El) * 0.6], [0.032, 0.036, 0.043, 0.05], sleeve, 14, True, 0))
    G['Hands'] = join(H, 'Hands')
    # column shroud with the wiper stalk; the indicator lever is separate so it can move
    def shr(y):
        t = (y - 0.07) / 0.2; w, top, bot = 0.06 + 0.012 * t, 0.042 + 0.01 * t, -0.07 - 0.02 * t
        return [Vector((x, y, z)) for x, z in [(w, bot), (w, top - 0.02), (w - 0.02, top), (-w + 0.02, top), (-w, top - 0.02), (-w, bot)]]
    Cc = [loft('Shroud', [shr(0.07 + 0.2 * i / 5) for i in range(6)], [soft], subd=1), cyl(0.03, 0.08, (0, 0.06, 0), rub, (math.pi / 2, 0, 0), 16)]
    Cc.append(tube('Wiper', [(0.055, 0.1, 0.018), (0.12, 0.09, 0.026), (0.2, 0.075, 0.034)], [0.008, 0.0075, 0.0085], rub, 10))
    Cc.append(cyl(0.0095, 0.02, (0.19, 0.077, 0.033), satin, (0, math.pi / 2, 0), 12))
    G['Column'] = join(Cc, 'Column')
    pv = Vector((-0.055, 0.1, 0.018))
    st = [tube('Ind', [pv, pv + Vector((-0.07, -0.01, 0.008)), pv + Vector((-0.145, -0.025, 0.016))], [0.008, 0.0075, 0.0088], rub, 10), cyl(0.0098, 0.02, tuple(pv + Vector((-0.135, -0.023, 0.015))), satin, (0, math.pi / 2, 0), 12)]
    ind = join(st, 'IndStalk'); G['IndStalk'] = ind
    for o in ind.data.vertices: o.co -= pv
    piv = bpy.data.objects.new('IndPivot', None); piv.location = pv; bpy.context.collection.objects.link(piv); ind.parent = piv; G['IndPivot'] = piv
    # handbrake lever (cockpit frame, origin at the pivot)
    hp = Vector((1.02, 0, 0.64))
    hb = [tube('Lever', [hp + Vector((0.02, 0, 0.01)), hp + Vector((0.16, 0, 0.026)), hp + Vector((0.3, 0, 0.034))], [0.017, 0.02, 0.021], leather, 12), cyl(0.012, 0.012, tuple(hp + Vector((0.322, 0, 0.034))), satin, (0, math.pi / 2, 0), 14)]
    h = join(hb, 'Handbrake')
    for o in h.data.vertices: o.co -= hp
    G['Handbrake'] = h; hpv = bpy.data.objects.new('HbPivot', None); hpv.location = hp; bpy.context.collection.objects.link(hpv); h.parent = hpv; G['HbPivot'] = hpv
    return G


# ---------------------------------------------------------------- glass, screens, body, anchors (not baked)
def build_unbaked(M):
    glass = pmat('Glass', 0x1a2a30, 0.04, 0, None, 0, None, 0.12, True)
    frit = pmat('Frit', 0x070708, 0.25, 0, None, 0, None, None, True)
    scr = pmat('Screen', 0x050607, 0.2, 0, None, 0, None, None, True)
    out = []
    def ws(t, y):
        bx = 2.335 - 0.09 * (y / 0.8) ** 2; tx = 1.625 - 0.05 * (y / 0.7) ** 2
        return Vector((bx + (tx - bx) * t, y * (1 - 0.135 * t), 0.93 + (1.485 - 0.93) * t))
    rows = [[ws(t, -0.80 + 1.6 * k / 12) for k in range(13)] for t in [i / 6 for i in range(7)]]
    V = [p for r in rows for p in r]; F = [(i * 13 + k, i * 13 + k + 1, (i + 1) * 13 + k + 1, (i + 1) * 13 + k) for i in range(6) for k in range(12)]
    G = [mk('Windscreen', V, F, [glass], None, 60, 0, False)]
    # black frit band along the top and sides, wider behind the mirror foot
    def band(t0, t1, k0, k1):
        pts = [[ws(t, -0.80 + 1.6 * k / 24) - Vector((0.004, 0, 0.003)) for k in range(k0, k1 + 1)] for t in (t0, t1)]
        n = len(pts[0]); Vv = pts[0] + pts[1]
        return mk('Frit', Vv, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], [frit], None, 60, 0, False)
    out += [band(0.955, 1.0, 0, 24), band(0.0, 1.0, 0, 1), band(0.0, 1.0, 23, 24), band(0.84, 0.955, 11, 13)]
    for sy in (1, -1):
        def quad(name, pts):
            return mk(name, [Vector(p) for p in pts], [(0, 1, 2, 3)], [glass], None, 60, 0, False)
        G.append(quad('SideF', [(2.22, sy * 0.862, 0.97), (1.0, sy * 0.885, 0.97), (0.93, sy * 0.752, 1.45), (1.57, sy * 0.715, 1.47)]))
        G.append(quad('SideR', [(0.9, sy * 0.885, 0.97), (-0.13, sy * 0.87, 0.97), (0.02, sy * 0.73, 1.44), (0.86, sy * 0.752, 1.45)]))
    G.append(mk('Rear', [Vector((-0.64, 0.78, 0.99)), Vector((-0.64, -0.78, 0.99)), Vector((-0.27, -0.64, 1.45)), Vector((-0.27, 0.64, 1.45))], [(0, 1, 2, 3)], [glass], None, 60, 0, False))
    out.append(join(G, 'Glass'))
    # screens: plain planes with 0..1 UVs, painted by the simulator
    def screen(name, c, u, v, w, h):
        u, v = Vector(u).normalized(), Vector(v).normalized()
        V = [c - u * w / 2 - v * h / 2, c + u * w / 2 - v * h / 2, c + u * w / 2 + v * h / 2, c - u * w / 2 + v * h / 2]
        o = mk(name, V, [(0, 1, 2, 3)], [scr], None, 0, 0, False)
        uvl = o.data.uv_layers.new(name='UVMap')
        for li, (uu, vv) in zip(range(4), [(0, 0), (1, 0), (1, 1), (0, 1)]): uvl.data[li].uv = (uu, vv)
        return o
    n = (EYE - CLUSTER_C).normalized(); u = Vector((0, -1, 0)); v = u.cross(n).normalized()
    if v.z < 0: v = -v
    out.append(screen('ClusterScreen', CLUSTER_C + n * 0.001, u, v, CLUSTER_W, CLUSTER_H))
    sn = (EYE - SCREEN_C); sn.z *= 0.6; sn = sn.normalized(); su = Vector((0, 0, 1)).cross(sn).normalized(); sv = sn.cross(su).normalized()
    if su.y > 0: su = -su
    out.append(screen('CenterScreen', SCREEN_C + sn * 0.0015, su, sv, SCREEN_W, SCREEN_H))
    # the car's own flanks and wheels for the door mirrors
    paint = pmat('BodyPaint', 0x2c4d78, 0.3, 0.4, None, 0, None, None, True); tyre = pmat('Tyre', 0x141414, 0.9, 0, None, 0, None, None, True)
    B = []
    for sy in (1, -1):
        def fl(x):
            arch = max(0.0, 1 - ((x - 0.0) / 0.42) ** 2) ** 0.5 + max(0.0, 1 - ((x - 2.63) / 0.42) ** 2) ** 0.5
            zb = 0.3 + 0.33 * arch
            zt = 0.935 if x < 2.2 else min(0.935, 0.87 - (x - 2.3) * 0.085)
            return [Vector((x, sy * yy, min(z, zt))) for yy, z in [(0.86, zb), (0.905, zb + 0.06), (0.912, 0.62), (0.9, 0.84), (0.88, 0.95), (0.85, 0.95), (0.85, zb)]]
        B.append(loft('Flank', [fl(-0.84 + 4.28 * i / 48) for i in range(49)], [paint], smooth=45))
        for x in (0.0, 2.63): B.append(cyl(0.31, 0.2, (x, sy * 0.79, 0.31), tyre, (math.pi / 2, 0, 0), 24))
    out.append(join(B, 'Body'))
    E = []
    for name, p in (('MirrorI', MIRROR_I), ('MirrorL', MIRROR_L), ('MirrorR', Vector((MIRROR_L.x, -MIRROR_L.y, MIRROR_L.z)))):
        e = bpy.data.objects.new(name, None); e.location = p; bpy.context.collection.objects.link(e); E.append(e)
    return out, E


# ---------------------------------------------------------------- baking
def grain_normal(path, size=512, seed=3):
    """Tileable leather/plastic grain as a normal map (band-limited noise, periodic)."""
    rng = np.random.default_rng(seed)
    f = np.fft.fftfreq(size)[:, None] ** 2 + np.fft.fftfreq(size)[None, :] ** 2
    h = np.zeros((size, size))
    for s, a in ((0.012, 1.0), (0.03, 0.5), (0.08, 0.25)):
        n = np.fft.fft2(rng.standard_normal((size, size))); h += a * np.real(np.fft.ifft2(n * np.exp(-f / (2 * s * s))))
    h = (h - h.mean()) / h.std()
    h = np.sign(h) * np.abs(h) ** 0.7                    # rounder pebbles
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    k = 0.9; nz = 1.0 / np.sqrt(1 + (k * dx) ** 2 + (k * dy) ** 2)
    rgb = np.stack([(-k * dx * nz) * 0.5 + 0.5, (-k * dy * nz) * 0.5 + 0.5, nz * 0.5 + 0.5, np.ones_like(nz)], -1)
    img = bpy.data.images.new('Grain', size, size, alpha=False); img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(rgb.astype(np.float32).ravel()); img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    return img


def setup_cycles():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('METAL', 'NONE'):
            try:
                pr.compute_device_type = t; pr.get_devices()
                for d in pr.devices: d.use = True
                sc.cycles.device = 'GPU' if t != 'NONE' else 'CPU'; break
            except Exception: continue
    except Exception: pass
    if sc.world is None: sc.world = bpy.data.worlds.new('W')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get('Background')
    if bg: bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0
    sc.render.bake.margin = 6; sc.cycles.use_denoising = False


def uv_unwrap(objs, margin):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='UVMap'); o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    a3 = auv = 0.0
    for o in objs:
        me = o.data; uv = me.uv_layers[0].data
        for p in me.polygons:
            a3 += p.area
            l = [uv[i].uv for i in p.loop_indices]
            auv += abs(sum(l[i].x * l[(i + 1) % len(l)].y - l[(i + 1) % len(l)].x * l[i].y for i in range(len(l)))) / 2
    return math.sqrt(auv / max(a3, 1e-9))               # UV units per metre


def bake(objs, size, name, mats, aodist=(0.45, 2.2), samples=64):
    sc = bpy.context.scene
    imgs = {k: bpy.data.images.new(name + k, size, size, alpha=False, float_buffer=True) for k in ('ao1', 'ao2', 'col')}
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get('BakeTarget') or node(nt, 'ShaderNodeTexImage'); n.name = 'BakeTarget'
        nt.nodes.active = n; n.select = True
        m['metal_keep'] = nt.nodes.get('Principled BSDF').inputs['Metallic'].default_value
        nt.nodes.get('Principled BSDF').inputs['Metallic'].default_value = 0.0
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    for key, kind, kw in (('ao1', 'AO', {}), ('ao2', 'AO', {}), ('col', 'DIFFUSE', {'pass_filter': {'COLOR'}})):
        for m in mats: m.node_tree.nodes['BakeTarget'].image = imgs[key]
        if kind == 'AO': sc.world.light_settings.distance = aodist[0] if key == 'ao1' else aodist[1]; sc.cycles.samples = samples
        else: sc.cycles.samples = 1
        bpy.ops.object.bake(type=kind, margin=6, use_clear=True, **kw)
    for m in mats: m.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value = m['metal_keep']
    px = lambda k: np.array(imgs[k].pixels[:], dtype=np.float32).reshape(size, size, 4)
    a1, a2, col = px('ao1')[..., 0], px('ao2')[..., 0], px('col')[..., :3]
    ao = np.clip(a1, 0, 1) ** 1.15 * (0.42 + 0.58 * np.clip(a2, 0, 1))
    ao = 0.2 + 0.8 * ao
    lin_ = np.clip(col * ao[..., None], 0, 1)
    srgb = np.where(lin_ <= 0.0031308, lin_ * 12.92, 1.055 * lin_ ** (1 / 2.4) - 0.055)
    out = bpy.data.images.new(name, size, size, alpha=False)
    out.pixels.foreach_set(np.concatenate([srgb, np.ones((size, size, 1), np.float32)], -1).astype(np.float32).ravel())
    return out


def wire_export(mats, atlas, grain, uvpm):
    """Material as exported: base colour from the atlas, fine grain normal map tiled over it."""
    for m in mats:
        nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
        for l in list(b.inputs['Base Color'].links): nt.links.remove(l)
        if atlas is not None:
            t = node(nt, 'ShaderNodeTexImage'); t.image = atlas; nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if False and m['tile'] > 0 and grain is not None:
            uvn = node(nt, 'ShaderNodeUVMap'); uvn.uv_map = 'UVMap'
            mp = node(nt, 'ShaderNodeMapping'); s = 1.0 / (uvpm * 0.05); mp.inputs['Scale'].default_value = (s, s, 1)
            nt.links.new(uvn.outputs['UV'], mp.inputs['Vector'])
            gt = node(nt, 'ShaderNodeTexImage'); gt.image = grain; nt.links.new(mp.outputs['Vector'], gt.inputs['Vector'])
            nm = node(nt, 'ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.35 * m['tile']
            nt.links.new(gt.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])


def build(ROOT, path=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear(); random.seed(4)
    P, M = build_parts()
    cockpit = join(P, 'Cockpit')
    G = build_wheel_group(M)
    small = [G['Wheel'], G['Hands'], G['Column'], G['IndStalk'], G['Handbrake']]
    unbaked, anchors = build_unbaked(M)
    path = path or os.path.join(ROOT, 'models', 'cockpit.glb')
    tex = os.environ.get('COCKPIT_TEX') or os.path.join(os.path.dirname(path), '.tex'); os.makedirs(tex, exist_ok=True)
    all_big = list(cockpit.data.materials); big_mats = [m for m in all_big if not m['nbake']]
    small_mats = list({m.name: m for o in small for m in o.data.materials}.values())
    uv1 = uv_unwrap([cockpit], 0.0015); uv2 = uv_unwrap(small, 0.004)
    if not FAST:
        setup_cycles()
        # wheel-frame parts sit in their real place while the light is baked
        Mw = wheel_frame(); keep = {}
        for o in (G['Wheel'], G['Hands'], G['Column'], G['IndPivot']): keep[o.name] = o.matrix_world.copy(); o.matrix_world = Mw @ o.matrix_world
        bpy.context.view_layer.update()
        for o in unbaked: o.hide_render = True
        a1 = bake([cockpit], 2048, 'CockpitAtlas', all_big)
        a2 = bake(small, 1024, 'WheelAtlas', small_mats, (0.25, 1.5))
        for o in (G['Wheel'], G['Hands'], G['Column'], G['IndPivot']): o.matrix_world = keep[o.name]
        for o in unbaked: o.hide_render = False
        for img, nm in ((a1, 'cockpit_atlas.jpg'), (a2, 'wheel_atlas.jpg')):
            img.filepath_raw = os.path.join(tex, nm); img.file_format = 'JPEG'
            bpy.context.scene.render.image_settings.quality = 88; img.save()
        grain = None
        wire_export(big_mats, a1, grain, uv1); wire_export(small_mats, a2, grain, uv2)
    else:
        wire_export(all_big, None, None, uv1); wire_export(small_mats, None, None, uv2)
    objs = [cockpit] + small + [G['IndPivot'], G['HbPivot']] + unbaked + anchors
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False)
    for extra in (dict(export_image_format='JPEG', export_image_quality=86, export_vertex_color='NONE'), dict(export_image_format='JPEG', export_jpeg_quality=86), dict(export_image_format='JPEG'), dict()):
        try:
            bpy.ops.export_scene.gltf(**kw, **extra); break
        except TypeError: continue
    tris = sum(len(p.vertices) - 2 for o in objs if o.type == 'MESH' for p in o.data.polygons)
    print('COCKPIT', 'tris', tris, 'uv/m', round(uv1, 3), round(uv2, 3), 'bytes', os.path.getsize(path))
