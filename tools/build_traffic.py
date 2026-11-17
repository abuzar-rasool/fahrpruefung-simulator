"""Builds the traffic vehicles, cyclists and pedestrians in Blender and writes models/traffic_*.glb
and js/data/models_traffic.js.
Run:  blender -b --python tools/build_traffic.py

Axes while modelling: X = forward, Y = left, Z = up, origin on the ground under the middle of the
vehicle (pedestrian limbs: at the hip or shoulder joint). The GLB writer turns that into the
simulator's frame (x forward, y up, z right): (X, Y, Z) -> (X, Z, -Y).

Every model is split into at most three parts so that one style draws as a handful of InstancedMeshes:
  paint  vertex colour = soft ambient occlusion (and fixed tints); three.js multiplies it with the
         per-instance colour, so every car can have its own paint
  glass  windows, drawn shiny; the vertex colour fades from dark to a lighter sky reflection at the top
  trim   everything else (tyres, black plastics, number plates, lamp housings, skin ...), with the real
         colour in the vertices
Lamps that light up are not modelled. The simulator draws them as small unlit boxes at the positions
written to MODELS_TRAFFIC_META (lamps, wheel centres, roof height), so they can blink and brake.

Far-away cars use a *_lo model (no decals, about 350 triangles). Small details on the near models are
thin "decals" a few millimetres above the body; they are never used on the far models, where the
depth buffer could no longer separate them from the body.

Colours are written as linear values (glTF COLOR_0, normalised 16 bit), so they look the same as the
sRGB hex values once three.js applies its sRGB output."""
import bpy, math, os, base64, json, struct, random
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PI = math.pi

def lin1(v):
    v /= 255.0
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

def lin(h):
    return (lin1((h >> 16) & 255), lin1((h >> 8) & 255), lin1(h & 255))

# ------------------------------------------------------------------ scene and materials
MATS, OBJS = {}, []

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear(); OBJS.clear()

def mat(part, hexcol):
    """part: 'P' paint, 'G' glass, 'T' trim. The material only carries the part and colour to the exporter."""
    key = '%s_%06x' % (part, hexcol)
    if key not in MATS:
        m = bpy.data.materials.new(key); m['part'] = part; m['hex'] = hexcol
        m.diffuse_color = (*lin(hexcol), 1)
        MATS[key] = m
    return MATS[key]

def mk(name, verts, faces, mats, fmat=None, bevel=None, ang=38, export=True):
    """Mesh object from raw vertices/faces in world coordinates (the object keeps an identity transform)."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    for m in mats: me.materials.append(m)
    if fmat:
        for i, p in enumerate(me.polygons): p.material_index = fmat[i]
    me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if bevel:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel[0]; md.segments = bevel[1]; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(bevel[2] if len(bevel) > 2 else 30)
    o['ang'] = ang
    if export: OBJS.append(o)
    return o

class Acc:
    """Collects primitives (each with its own material) into one object."""
    def __init__(s): s.v, s.f, s.m, s.mats = [], [], [], []
    def add(s, vf, m):
        if m not in s.mats: s.mats.append(m)
        k = s.mats.index(m); o = len(s.v)
        s.v += [Vector(p) for p in vf[0]]; s.f += [tuple(i + o for i in f) for f in vf[1]]; s.m += [k] * len(vf[1])
        return s
    def obj(s, name, bevel=None, ang=38, export=True):
        return mk(name, s.v, s.f, s.mats, s.m, bevel, ang, export) if s.f else None

def xf(vf, m):
    return [m @ Vector(p) for p in vf[0]], vf[1]

def TR(c, rz=0.0, ry=0.0, rx=0.0):
    return Matrix.Translation(Vector(c)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')

# ------------------------------------------------------------------ primitives (outward winding)
def box(c, s, rz=0.0, ry=0.0, rx=0.0):
    hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
    v = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz), (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return xf((v, f), TR(c, rz, ry, rx))

def box2(a, b):
    """Axis-aligned box between two corners."""
    return box([(a[i] + b[i]) / 2 for i in range(3)], [abs(b[i] - a[i]) for i in range(3)])

def beam(p0, p1, tx, ty):
    """Box of cross-section tx * ty from p0 to p1."""
    a, b = Vector(p0), Vector(p1); d = b - a
    q = d.to_track_quat('Z', 'X'); m = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4()
    return xf(box((0, 0, 0), (tx, ty, d.length)), m)

def revolve(prof, segs, c=(0, 0, 0), axis='Y', cap0=False, cap1=False, a0=0.0):
    """Surface of revolution around the Y axis; prof = [(radius, y), ...]. Then turned onto `axis`."""
    v, f = [], []
    for (r, y) in prof:
        for k in range(segs):
            a = a0 + 2 * PI * k / segs; v.append((r * math.cos(a), y, r * math.sin(a)))
    for i in range(len(prof) - 1):
        for k in range(segs):
            A0, A1, B0, B1 = i * segs + k, i * segs + (k + 1) % segs, (i + 1) * segs + k, (i + 1) * segs + (k + 1) % segs
            f.append((A0, B0, B1, A1))
    if cap0: f.append(tuple(range(segs)))
    if cap1: n = (len(prof) - 1) * segs; f.append(tuple(n + k for k in reversed(range(segs))))
    rot = {'Y': Matrix.Identity(4), 'X': Matrix.Rotation(-PI / 2, 4, 'Z'), 'Z': Matrix.Rotation(PI / 2, 4, 'X')}[axis]
    return xf((v, f), Matrix.Translation(Vector(c)) @ rot)

def cyl(c, r, d, axis='Y', segs=12, r2=None, a0=0.0):
    return revolve([(r, -d / 2), (r if r2 is None else r2, d / 2)], segs, c, axis, True, True, a0)

def sphere(c, r, segs=8, rings=6, sc=(1, 1, 1)):
    """UV sphere, scaled per axis."""
    v, f = [], []
    for i in range(1, rings):
        a = -PI / 2 + PI * i / rings
        for k in range(segs):
            b = 2 * PI * k / segs; v.append((math.cos(a) * math.cos(b), math.cos(a) * math.sin(b), math.sin(a)))
    n = len(v); v += [(0, 0, -1), (0, 0, 1)]; R = rings - 1
    for i in range(R - 1):
        for k in range(segs):
            f.append((i * segs + k, i * segs + (k + 1) % segs, (i + 1) * segs + (k + 1) % segs, (i + 1) * segs + k))
    for k in range(segs):
        f.append((n, (k + 1) % segs, k)); f.append((n + 1, (R - 1) * segs + k, (R - 1) * segs + (k + 1) % segs))
    return [(p[0] * r * sc[0] + c[0], p[1] * r * sc[1] + c[1], p[2] * r * sc[2] + c[2]) for p in v], f

def prism(pts, y0, y1):
    """2D polygon [(x, z), ...] in the X-Z plane (may be concave), extruded from y0 to y1."""
    n = len(pts); area = sum(pts[i][1] * pts[(i + 1) % n][0] - pts[i][0] * pts[(i + 1) % n][1] for i in range(n))
    v = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    f = [tuple(reversed(range(n))), tuple(n + i for i in range(n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return (v, f) if area * (y1 - y0) > 0 else flip((v, f))

def annulus(c, r0, r1, a0, a1, segs, y0, y1):
    """Part of a ring in the X-Z plane around c (wheel arch flare), extruded along Y."""
    pts = [(c[0] + r1 * math.cos(a0 + (a1 - a0) * i / segs), c[2] + r1 * math.sin(a0 + (a1 - a0) * i / segs)) for i in range(segs + 1)]
    pts += [(c[0] + r0 * math.cos(a1 - (a1 - a0) * i / segs), c[2] + r0 * math.sin(a1 - (a1 - a0) * i / segs)) for i in range(segs + 1)]
    return prism(pts, y0, y1)

def face_dir(vf, d):
    """Turns every face of an open patch so its normal points along d."""
    v, f = vf; d = Vector(d); out = []
    for q in f:
        a, b, c = Vector(v[q[0]]), Vector(v[q[1]]), Vector(v[q[2]])
        out.append(q if (b - a).cross(c - a).dot(d) >= 0 else tuple(reversed(q)))
    return v, out

def flip(vf):
    return vf[0], [tuple(reversed(f)) for f in vf[1]]

# ------------------------------------------------------------------ car body
def interp(st, k):
    xs = [s['x'] for s in st]
    def f(x):
        if x <= xs[0]: return st[0][k]
        for a, b in zip(st, st[1:]):
            if a['x'] <= x <= b['x']:
                t = (x - a['x']) / (b['x'] - a['x']); return a[k] + (b[k] - a[k]) * t
        return st[-1][k]
    return f

def zrs_of(s):
    """Height where the side of the cabin meets the roof (or the bonnet edge)."""
    return s['ztop'] - min(0.06, (s['ztop'] - s['zbelt']) * 0.2)

def ring_half(s, lo):
    zb, zbelt, ztop, w, tum = s['zb'], s['zbelt'], s['ztop'], s['w'], s['tum']
    zr = zrs_of(s)
    if lo:
        zsh = zbelt - 0.07; zw = (zb + 0.2 + zsh) / 2
        pts = [(0, zb + 0.03), (w - 0.07, zb), (w - 0.02, zb + 0.07), (w - 0.005, zb + 0.2), (w, zw), (w - 0.008, zsh), (w - 0.04, zbelt),
               (w - tum, zr), ((w - tum) * 0.5, ztop - 0.012), (0, ztop)]
        return [pts[i] for i in (0, 1, 3, 6, 7, 8, 9)]
    # Near models: a real car section. The sill tucks in, the door bows out to its widest just under the
    # shoulder crease, the flank steps in to the window line, the side glass curves in (tumblehome) and
    # the roof is crowned with rounded edges.
    # (low sections at the nose and the tail, like the bumper lip, get the same shape squeezed in height)
    k = max(0.05, min(1.0, (zbelt - zb) / 0.55))
    zsh = zbelt - 0.085 * k; hg = max(0.0, zr - zbelt); tk = s.get('tuck', 0.04)
    z4 = zb + 0.14 * k + 0.3 * max(0.0, zsh - 0.06 * k - zb - 0.14 * k)
    pts = [(0, zb + 0.02 * k), (w - 0.12, zb), (w - 0.06, zb + 0.025 * k), (w - tk, zb + 0.14 * k), (w - 0.012, z4), (w, zsh - 0.06 * k), (w - 0.005, zsh),
           (w - 0.032, zbelt), (w - 0.032 - (tum - 0.032) * 0.4, zbelt + hg * 0.55), (w - tum, zr),
           (w - tum - 0.6 * (ztop - zr) - 0.005, zr + (ztop - zr) * 0.62), ((w - tum) * 0.5, ztop - 0.1 * (ztop - zr)), (0, ztop)]
    return cr_dense(pts, [(-pts[1][0], pts[1][1])], [(-pts[-2][0], pts[-2][1])], skip=(0, 1))     # underbody stays coarse

def cr(p0, p1, p2, p3, t=0.5):
    """Catmull-Rom point between p1 and p2 (passes through the given points, so the body keeps its measured shape)."""
    return tuple(0.5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t * t + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t ** 3) for i in range(len(p1)))

def cr_dense(pts, pre, post, tol=0.0, j0=0, skip=()):
    """One new point between every pair; pre/post are the neighbours beyond the ends (mirror images at the centre line).
    With tol > 0 a pair only gets a point where the curve is more than tol away from the straight line (flat parts stay coarse)."""
    q = pre + list(pts) + post; out = []
    for i in range(1, len(q) - 2):
        out.append(q[i]); m = cr(q[i - 1], q[i], q[i + 1], q[i + 2])
        if i - 1 in skip: continue
        if tol <= 0 or max(abs(m[j] - (q[i][j] + q[i + 1][j]) / 2) for j in range(j0, len(m))) > tol: out.append(m)
    out.append(q[-2]); return out

# band index of a face, counted from the bottom centre (full ring), so materials can be chosen per band
HI_BANDS = ['bottom', 'rocker', 'sill', 'side', 'side', 'side', 'shoulder', 'cabin', 'cabin', 'roof', 'roof', 'roof']
LO_BANDS = ['bottom', 'sill', 'side', 'cabin', 'roof', 'roof']

def loft(st, lo, face_mat):
    rings = []
    for s in st:
        h = ring_half(s, lo)
        ring = [(s['x'], -y, z) for y, z in h] + [(s['x'], y, z) for y, z in h[-2:0:-1]]
        rings.append(ring)
    m = len(rings[0]); nh = len(ring_half(st[0], lo)); bands = LO_BANDS if lo else HI_BANDS; dn = 1 if lo else 2   # near rings have a point between each pair
    v, f, fm = [], [], []
    for r in rings: v += r
    for i in range(len(rings) - 1):
        for k in range(m):
            a, b, c, d = i * m + k, (i + 1) * m + k, (i + 1) * m + (k + 1) % m, i * m + (k + 1) % m
            f.append((a, b, c, d))
            kk = k if k < nh - 1 else (m - 1 - k); band = kk if lo else (kk if kk < 2 else 2 + (kk - 2) // 2)   # near: the two underbody segments are not split
            ctr = sum((Vector(v[j]) for j in (a, b, c, d)), Vector()) / 4
            fm.append(face_mat(bands[band], ctr, (st[i]['x'] + st[i + 1]['x']) / 2))
    f.append(tuple(range(m))); fm.append(face_mat('cap', Vector(v[0]), st[0]['x']))
    n = (len(rings) - 1) * m; f.append(tuple(n + k for k in reversed(range(m)))); fm.append(face_mat('cap', Vector(v[n]), st[-1]['x']))
    return v, f, fm

def body_object(spec, lo, livery=None):
    # Near models may have their own stations ('stn'): the same car with a nose and tail that lean back and a bumper lip
    st = [dict(zip(('x', 'zb', 'zbelt', 'ztop', 'w', 'tum'), s)) for s in (spec['st'] if lo else spec.get('stn', spec['st']))]
    if lo: st = [st[i] for i in spec['lo']]
    else:
        # Near models: a station between each pair, on a smooth curve through the measured ones (rounder roof, bonnet and corners)
        K = ('x', 'zb', 'zbelt', 'ztop', 'w', 'tum'); T = [tuple(q[k] for k in K) for q in st]
        T = cr_dense(T, [T[0]], [T[-1]], 0.004, 1); st = [dict(zip(K, q)) for q in T]
    paint = mat('P', 0xffffff); under = mat('T', 0x1c1d1f); clad = mat('T', 0x2a2c2f); glass = mat('T', 0x222a31) if lo else mat('G', 0x1a2127)
    mats = [paint, under, clad, glass]; extra = {}
    if livery:
        for k, hx in livery.items(): extra[k] = len(mats); mats.append(mat('P', hx))
    def fmat(band, c, x):
        if band in ('bottom', 'rocker'): return 1
        if band == 'sill' and spec.get('clad'): return 2
        if lo:
            if band == 'cabin' and any(w['xb'][1] - 0.02 < x < w['xb'][0] + 0.02 for w in spec['win']) and c.z > interp(st, 'zbelt')(x) + 0.02: return 3
            if band == 'roof' and (spec['ws'][0] <= x <= spec['ws'][1] or spec['rw'][0] <= x <= spec['rw'][1]): return 3
        if livery: return extra['low'] if band == 'side' else extra['up']
        return 0
    v, f, fm = loft(st, lo, fmat)
    body = mk('body', v, f, mats, fm, ang=34)
    if lo: return body, st
    # Wheel arches: short cylinders cut into each side; their walls become the black arch liners
    cut = Acc(); dark = mat('T', 0x111213)
    for xa in spec['axles']:
        for sy in (1, -1):
            yc = sy * (spec['w'] + 0.06)
            cut.add(cyl((xa, yc, spec['r']), spec['ra'], 0.62, 'Y', 6 if lo else 16), dark)
    co = cut.obj('cut', export=False); co.hide_render = True; co.display_type = 'WIRE'
    md = body.modifiers.new('arch', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = co
    for sv in ('EXACT', 'MANIFOLD', 'FLOAT', 'FAST'):
        try: md.solver = sv; break
        except Exception: continue
    try: md.material_mode = 'TRANSFER'
    except Exception: pass
    return body, st

def decal_grid(bvh, origin_fn, direction, nu, nv, off, m, name, ang=60):
    """Thin patch projected onto the body: origin_fn(u, v) gives a point outside the body, the patch vertex is
    where a ray from there along `direction` hits the body, lifted by `off` along the surface normal."""
    v, ok = [], True; d = Vector(direction).normalized(); nsum = Vector()
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, w = i / nu, j / nv; hit = None; t = 0.0
            while hit is None and t <= 1.0:         # a ray past the edge of the body: pull it towards the middle
                o = Vector(origin_fn(u + (0.5 - u) * t, w + (0.5 - w) * t)); hit, n, _, _ = bvh.ray_cast(o, d, 20.0); t += 0.05
            if hit is None: ok = False; hit, n = o + d * 3.0, -d
            elif t > 0.06: ok = False
            if n.dot(d) > 0: n = -n
            nsum += n; v.append(hit + n * off)
    f = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i; f.append((a, a + 1, a + nu + 2, a + nu + 1))
    # face the same way as the surface below
    p0, p1, p2 = Vector(v[f[0][0]]), Vector(v[f[0][1]]), Vector(v[f[0][2]])
    if (p1 - p0).cross(p2 - p0).dot(nsum) < 0: f = [tuple(reversed(q)) for q in f]
    if not ok: print('  decal', name, 'clamped to the body')
    return mk(name, v, f, [m], ang=ang)

def side_window(bvh, st, w, sy, grow, off, m, name):
    zbelt, zrs = interp(st, 'zbelt'), lambda x: zrs_of({k: interp(st, k)(x) for k in ('zbelt', 'ztop')})
    zt_cap = w.get('zt', 9)
    def o(u, vv):
        xb = w['xb'][0] + (w['xb'][1] - w['xb'][0]) * u; xt = w['xt'][0] + (w['xt'][1] - w['xt'][0]) * u
        xb += grow * (1 if u < 0.5 else -1); xt += grow * (1 if u < 0.5 else -1)
        x = xb + (xt - xb) * vv
        z0 = zbelt(x) + 0.035 - grow; z1 = min(zrs(x) - 0.03, zt_cap) + grow
        return (x, sy * 3.0, z0 + (z1 - z0) * vv)
    return decal_grid(bvh, o, (0, -sy, 0), 3, 2, off, m, name)

def end_window(bvh, z0, z1, hb, ht, front, grow, off, m, name):
    sx = 1 if front else -1
    def o(u, vv):
        z = z0 - grow + (z1 - z0 + 2 * grow) * vv; h = hb + (ht - hb) * vv + grow
        return (sx * 4.0, (u * 2 - 1) * h, z)
    return decal_grid(bvh, o, (-sx, 0, 0), 6, 5 if front else 3, off, m, name)

def end_quad(bvh, y0, y1, z0, z1, front, off, m, name, nu=1, nv=1):
    sx = 1 if front else -1
    return decal_grid(bvh, lambda u, vv: (sx * 4.0, y0 + (y1 - y0) * u, z0 + (z1 - z0) * vv), (-sx, 0, 0), nu, nv, off, m, name)

def surf_x(bvh, y, z, front):
    sx = 1 if front else -1
    hit, n, _, _ = bvh.ray_cast(Vector((sx * 4.0, y, z)), Vector((-sx, 0, 0)), 10)
    return hit.x if hit else sx * 2.0

def surf_y(bvh, x, z, sy):
    hit, n, _, _ = bvh.ray_cast(Vector((x, sy * 3.0, z)), Vector((0, -sy, 0)), 10)
    return hit.y if hit else sy * 0.9

def plate(bvh, yc, z0, front, name):
    """EU number plate: white with the blue band on the viewer's left, and a few black 'characters'."""
    w, h = 0.52, 0.11
    end_quad(bvh, yc - w / 2, yc + w / 2, z0, z0 + h, front, 0.012, mat('T', 0xf1f1ec), name)
    sgn = -1 if front else 1      # viewer's left: car's right (-Y) from the front, car's left (+Y) from behind
    yb = yc + sgn * (w / 2 - 0.022)
    end_quad(bvh, min(yb - 0.02 * sgn, yb + 0.02 * sgn), max(yb - 0.02 * sgn, yb + 0.02 * sgn), z0 + 0.006, z0 + h - 0.006, front, 0.016, mat('T', 0x1f45a8), name + 'eu')
    chars = [0.075, 0.125, 0.2, 0.25, 0.33, 0.38, 0.43]          # left edges, from the viewer's left
    for i, c in enumerate(chars):
        ya = yc + sgn * (w / 2 - c); yb = ya - sgn * 0.04
        end_quad(bvh, min(ya, yb), max(ya, yb), z0 + 0.018, z0 + h - 0.018, front, 0.016, mat('T', 0x1b1b1b), name + 'c%d' % i)

def ray_hit(bvh, o, d):
    d = Vector(d).normalized(); hit, n, _, _ = bvh.ray_cast(Vector(o), d, 20.0)
    if hit is None: return None, None
    return hit, (-n if n.dot(d) > 0 else n)

def corner_path(front, s, y0, yc, xc, th1, R=0.3):
    """Rays that sweep across the nose or the tail (along x) from y0 to yc and then round the corner onto
    the flank by th1 radians, aimed at (xc, yc). path(u, z) -> (origin, direction); u may go a little past 0..1."""
    sx = 1 if front else -1; L0 = max(0.0, yc - y0); L = L0 + R * th1
    def f(u, z):
        t = u * L
        if t <= L0: return Vector((sx * 4.0, s * (y0 + t), z)), Vector((-sx, 0, 0))
        th = (t - L0) / R; d = Vector((-sx * math.cos(th), -s * math.sin(th), 0))
        return Vector((xc, s * yc, z)) - d * 3.0, d
    return f

def path_decal(bvh, path, zf, ua, ub, nu, nv, off, m, name, ang=60):
    """Thin patch on the body along a corner path: columns u from ua to ub, rows between zf(u) = (z0, z1)."""
    v = []; nsum = Vector()
    for j in range(nv + 1):
        for i in range(nu + 1):
            u = ua + (ub - ua) * i / nu; z0, z1 = zf(u); z = z0 + (z1 - z0) * j / nv
            o, d = path(u, z); hit, n = ray_hit(bvh, o, d)
            if hit is None: hit, n = o + d * 3.0, -d; print('  decal', name, 'missed')
            nsum += n; v.append(hit + n * off)
    f = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i; f.append((a, a + 1, a + nu + 2, a + nu + 1))
    p0, p1, p2 = Vector(v[f[0][0]]), Vector(v[f[0][1]]), Vector(v[f[0][2]])
    if (p1 - p0).cross(p2 - p0).dot(nsum) < 0: f = [tuple(reversed(q)) for q in f]
    return mk(name, v, f, [m], ang=ang)

def lamp_on(L, role, a, na, b, nb, h, thick=0.014, off=0.006):
    """Lit box between two surface points (normals na, nb), turned to the surface: [role, x, y, z, sx, sy, sz, yaw, pitch]."""
    nm = (na + nb).normalized(); c = (a + b) / 2 + nm * off; ln = (b - a).length + 0.004
    f = nm if nm.x >= 0 else -nm
    L.append([role, round(c.x, 3), round(c.z, 3), round(-c.y, 3), thick, h, round(max(ln, 0.02), 3), round(math.atan2(f.y, f.x), 3), round(math.asin(max(-1.0, min(1.0, f.z))), 3)])

def lamp_strip(L, role, bvh, path, zc, u0, u1, n, h, **kw):
    pts = []
    for i in range(n + 1):
        u = u0 + (u1 - u0) * i / n; o, d = path(u, zc(u)); pts.append(ray_hit(bvh, o, d))
    for i in range(n):
        (a, na), (b, nb) = pts[i], pts[i + 1]
        if a is not None and b is not None: lamp_on(L, role, a, na, b, nb, h, **kw)

def disc_on(A, bvh, o, d, r, m, off, segs=10):
    hit, n = ray_hit(bvh, o, d)
    if hit is None: return
    A.add(xf(cyl((0, 0, 0), r, 0.008, 'Y', segs), Matrix.Translation(hit + n * off) @ n.to_track_quat('Y', 'Z').to_matrix().to_4x4()), m)

def clusters(spec, bvh, A, meta):
    """Head and tail lamp clusters that wrap round the corners: a dark outline, the housing (reflector grey at
    the front, deep red at the back), projector rings, and the lit LED strips for the simulator."""
    L = [l for l in meta['lamps'] if l[0] not in ('head', 'tail', 'indF', 'indR')]
    blk = mat('T', 0x101112); chrome = mat('T', 0x9aa1a8)
    for front, c in ((True, spec['hl']), (False, spec['tl'])):
        (zi0, zi1), (zo0, zo1) = c['z']
        zf = lambda u, zi0=zi0, zi1=zi1, zo0=zo0, zo1=zo1: (zi0 + (zo0 - zi0) * u, zi1 + (zo1 - zi1) * u)
        for s in (1, -1):
            P = corner_path(front, s, c['y0'], c['yc'], c['xc'], c['th'])
            tag = ('h' if front else 't') + ('l' if s > 0 else 'r')
            path_decal(bvh, P, lambda u: (zf(u)[0] - 0.014, zf(u)[1] + 0.014), -0.035, 1.035, 8, 2, 0.0045, blk, 'lo' + tag)
            path_decal(bvh, P, zf, 0.0, 1.0, 8, 2, 0.008, mat('T', 0x4b5258 if front else 0x5c0d0b), 'lh' + tag)
            zat = lambda u, v: zf(u)[0] + (zf(u)[1] - zf(u)[0]) * v
            if front:
                lamp_strip(L, 'head', bvh, P, lambda u: zat(u, c['drl']), 0.04, 0.86, 3, 0.022)
                for up in c['proj']:
                    o, d = P(up, zat(up, 0.6)); disc_on(A, bvh, o, d, 0.036, chrome, 0.011, 8)
                    lamp_strip(L, 'head', bvh, P, lambda u: zat(up, 0.6), up - 0.012, up + 0.012, 1, 0.036, off=0.016)
                lamp_strip(L, 'indF', bvh, P, lambda u: zat(u, 0.55), 0.88, 0.98, 1, 0.05)
            else:
                lamp_strip(L, 'tail', bvh, P, lambda u: zat(u, c['tail']), 0.03, 0.97, 4, 0.022)
                # the inner half of the lens is lit too, so brake lights read as a real area, not only a thin line
                lamp_strip(L, 'tail', bvh, P, lambda u: zat(u, 0.42), 0.04, 0.46, 2, 0.4 * (c['z'][0][1] - c['z'][0][0]), thick=0.01)
                i0, i1, iv = c['ind']; lamp_strip(L, 'indR', bvh, P, lambda u: zat(u, iv), i0, i1, 2, 0.022)
    meta['lamps'] = L

def car_meta(spec, bvh, st):
    """Lamp boxes and wheels for the simulator, in its frame (x forward, y up, z right)."""
    L = []
    def lamp(role, x, y, z, sx, sy, sz, both=True):
        for s in ((1, -1) if both else (1,)):
            L.append([role, round(x, 3), round(z, 3), round(-s * y, 3), sx, sz, sy])
    for (role, y, z, sy, sz) in spec['lamps']:
        front = role in ('head', 'indF')
        if role == 'head': z, sy, sz = z + sz / 2 - 0.022, sy * 0.9, 0.024     # LED daytime-running strip
        x = surf_x(bvh, y, z, front) + (-0.006 if front else 0.006)
        lamp(role, x, y, z, 0.03, sy, sz)
    if spec.get('cbl'):
        y, z = spec['cbl']; lamp('cbl', surf_x(bvh, 0, z, False) - 0.0, 0, z, 0.04, 0.32, 0.04, False)
    W = []
    for xa in spec['axles']:
        for s in (1, -1): W.append([round(xa, 3), spec['r'], round(-s * spec['track'], 3)])
    roof = [round(spec['roof'][0], 3), round(interp(st, 'ztop')(spec['roof'][0]), 3)]
    meta = {'lamps': L, 'wheels': W, 'r': spec['r'], 'roof': roof}
    if len(spec.get('doors', [])) > 1:
        # Driver's door for the simulator's opening door: [hinge x, rear edge x, bottom, beltline, window top, half width there]
        x0, x1 = spec['doors'][0][0], spec['doors'][1][0]; xm = (x0 + x1) / 2; zl = min(spec['doors'][0][1], spec['doors'][1][1]); zb = interp(st, 'zbelt')(xm)
        zt = min(zrs_of({k: interp(st, k)(xm - 0.2) for k in ('zbelt', 'ztop')}) - 0.03, spec['win'][0].get('zt', 9))
        meta['door'] = [round(v, 3) for v in (x0, x1, zl, zb, zt, surf_y(bvh, xm, (zl + zb) / 2, 1))]
    return meta

def build_car(name, spec, lo=False, livery=None, mirrors_paint=True):
    reset()
    body, st = body_object(spec, lo, livery)
    dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(body, dg)
    zbelt, ztop, wf, tum = interp(st, 'zbelt'), interp(st, 'ztop'), interp(st, 'w'), interp(st, 'tum')
    blk = mat('T', 0x141516); glass = mat('G', 0x1a2127); paint = mat('P', 0xffffff) if not livery else mat('P', livery.get('up', 0xffffff))
    A = Acc(); meta_extra = []
    if not lo:
        for i, w in enumerate(spec['win']):
            for sy in (1, -1):
                side_window(bvh, st, w, sy, 0.028, 0.0045, blk, 'wsur%d%d' % (i, sy))
                side_window(bvh, st, w, sy, 0.0, 0.010, glass, 'win%d%d' % (i, sy))
        ws, rw = spec['ws'], spec['rw']
        zc = ztop(ws[1]) + 0.04; zt = ztop(ws[0]) - 0.055
        hb = wf(ws[1]) - tum(ws[1] - 0.12) - 0.07; ht = wf(ws[0]) - tum(ws[0]) - 0.045
        end_window(bvh, zc, zt, hb, ht, True, 0.03, 0.0045, blk, 'wssur'); end_window(bvh, zc, zt, hb, ht, True, 0, 0.010, glass, 'ws')
        zc = ztop(rw[0]) + 0.04; zt = ztop(rw[1]) - 0.05
        if spec.get('rwz'): zc, zt = spec['rwz']
        hb = wf(rw[0]) - tum(rw[0]) - 0.07; ht = wf(rw[1]) - tum(rw[1]) - 0.06
        end_window(bvh, zc, zt, hb, ht, False, 0.03, 0.0045, blk, 'rwsur'); end_window(bvh, zc, zt, hb, ht, False, 0, 0.010, glass, 'rw')
        # Front: grille, lower intake, number plates; lamp housings (the lit lenses are drawn by the simulator)
        g = spec['grille']; end_quad(bvh, -g[0], g[0], g[1], g[2], True, 0.006, blk, 'grille', 2, 1)
        g = spec['intake']; end_quad(bvh, -g[0], g[0], g[1], g[2], True, 0.006, mat('T', 0x1e1f21), 'intake', 2, 1)
        plate(bvh, 0, spec['plateF'], True, 'plF'); plate(bvh, 0, spec['plateR'], False, 'plR')
        end_quad(bvh, -0.3, 0.3, spec['plateR'] + 0.15, spec['plateR'] + 0.175, False, 0.006, blk, 'tgstrip', 2, 1)     # tailgate handle strip
        d = spec.get('diff')
        if d: end_quad(bvh, -d[0], d[0], d[1], d[2], False, 0.006, mat('T', 0x1e1f21), 'diff', 2, 1)
        if not spec.get('hl'):
          for (role, y, z, sy, sz) in spec['lamps']:
            if role in ('head', 'tail'):
                ym = wf(st[-1]['x'] - 0.03 if role == 'head' else st[0]['x'] + 0.03) - 0.03     # stay on the end face (no sliver along the flank)
                for s in (1, -1):
                    y0, y1 = s * y - sy / 2 - 0.03, s * y + sy / 2 + 0.03; y0, y1 = max(-ym, y0), min(ym, y1)
                    end_quad(bvh, y0, y1, z - sz / 2 - 0.025, z + sz / 2 + 0.025, role == 'head', 0.005,
                             mat('T', 0x2b2f33 if role == 'head' else 0x3a0d0c), 'lh%s%d' % (role, s), 2, 1)
        # Red reflectors in the rear bumper corners
        rf = spec.get('refl')
        if rf:
            for s in (1, -1): end_quad(bvh, min(s * rf[0], s * rf[1]), max(s * rf[0], s * rf[1]), rf[2], rf[2] + 0.028, False, 0.006, mat('T', 0x8a1512), 'refl')
        # Door shut lines
        for (dx, dz) in spec.get('doors', []):
            for sy in (1, -1):
                z1 = zbelt(dx) - 0.01
                decal_grid(bvh, lambda u, vv, dx=dx, dz=dz, z1=z1, sy=sy: (dx - 0.0035 + 0.007 * u, sy * 3.0, dz + (z1 - dz) * vv), (0, -sy, 0), 1, 2, 0.004, mat('T', 0x2a2b2d), 'door')
        # Door mirrors on little arms, door handles
        mx, mz = spec['mirror']; MR = Acc()
        for s in (1, -1):
            # Mirror: rounded housing in body colour on a slim black stalk from the door, dark glass at the back,
            # an indicator repeater in the outer front edge
            yb = abs(surf_y(bvh, mx, mz - 0.04, s)); yh = yb + 0.135
            MR.add(box((mx - 0.015, s * yh, mz + 0.045), (0.11, 0.21, 0.125), s * 0.06, 0.1), paint)
            A.add(box((mx - 0.074, s * yh, mz + 0.045), (0.012, 0.18, 0.1), s * 0.06, 0.1), mat('T', 0x2a3138))
            A.add(beam((mx + 0.0, s * (yb - 0.01), mz - 0.03), (mx - 0.01, s * (yh - 0.06), mz + 0.02), 0.035, 0.05), blk)
            A.add(box((mx + 0.03, s * (yb + 0.005), mz - 0.035), (0.13, 0.03, 0.05)), blk)
            meta_extra.append(sim_lamp('indS', mx + 0.035, s * (yh + 0.075), mz + 0.035, 0.03, 0.06, 0.02))
            for hx in spec['handles']:
                hz = zbelt(hx) - 0.075; hy = abs(surf_y(bvh, hx, hz, s))
                A.add(box((hx - 0.005, s * (hy + 0.002), hz - 0.004), (0.15, 0.006, 0.045)), mat('T', 0x1e2022))     # recess behind the handle
                A.add(box((hx, s * (hy + 0.012), hz), (0.13, 0.022, 0.026)), paint)
        MR.obj('mirrors', bevel=(0.03, 2, 30), ang=50)
        # Wheel-arch lips in body colour (the SUV has black cladding instead)
        if not spec.get('clad'):
            for xa in spec['axles']:
                for s in (1, -1):
                    vv, ff = [], []; n = 10; r0 = spec['ra'] + 0.004; r1 = spec['ra'] + 0.05
                    for i in range(n + 1):
                        a = 0.12 + (PI - 0.24) * i / n; ca, sa = math.cos(a), math.sin(a)
                        xo, zo = xa + r1 * ca, spec['r'] + r1 * sa; xi, zi = xa + r0 * ca, spec['r'] + r0 * sa
                        yo = abs(surf_y(bvh, xo, zo, s))
                        vv += [(xo, s * (yo - 0.002), zo), (xi, s * (yo + 0.016), zi), (xi - 0.012 * ca, s * (yo - 0.045), zi - 0.012 * sa)]
                    for i in range(n):
                        a, b = 3 * i, 3 * i + 3; am = 0.12 + (PI - 0.24) * (i + 0.5) / n
                        A.add(face_dir((vv, [(a, b, b + 1, a + 1)]), (0, s, 0)), paint)
                        A.add(face_dir((vv, [(a + 1, b + 1, b + 2, a + 2)]), (-math.cos(am), 0, -math.sin(am))), paint)
        # Shark-fin aerial at the back of the roof, roof spoiler over the rear window
        ax = spec['rw'][1] + 0.3; az = ztop(ax) - 0.01
        A.add(prism([(ax - 0.07, az), (ax + 0.12, az), (ax - 0.05, az + 0.07)], -0.025, 0.025), blk)
        sp = spec.get('spoiler')
        if sp:
            x0 = spec['rw'][1] + 0.03; z0 = ztop(x0); hw = wf(x0) - tum(x0) - 0.06
            A.add(prism([(x0 + 0.02, z0 - 0.004), (x0 - sp, z0 - 0.022), (x0 - sp - 0.01, z0 - 0.05), (x0 - 0.04, z0 - 0.04)], -hw, hw), paint)
        # Window line trim along the bottom of the side windows
        if spec.get('chrome'):
            xa0 = spec['win'][0]['xb'][0] - 0.02; xa1 = spec['win'][-1]['xb'][1] + 0.03
            for s in (1, -1):
                decal_grid(bvh, lambda u, vv, s=s: (xa0 + (xa1 - xa0) * u, s * 3.0, zbelt(xa0 + (xa1 - xa0) * u) + 0.012 + 0.02 * vv), (0, -s, 0), 10, 1, 0.0075, mat('T', 0xa9afb5), 'belt')
        if spec.get('rails'):
            r0, r1 = spec['rails']
            for s in (1, -1):
                yr = wf((r0 + r1) / 2) - tum((r0 + r1) / 2) - 0.06
                A.add(box(((r0 + r1) / 2, s * yr, ztop((r0 + r1) / 2) - 0.035 + 0.055), (r1 - r0, 0.045, 0.035)), mat('T', 0x9ea3a8 if spec.get('chrome') else 0x1a1b1d))
                for xx in (r0 + 0.05, r1 - 0.05): A.add(box((xx, s * yr, ztop(xx) - 0.02), (0.1, 0.05, 0.06)), mat('T', 0x1a1b1d))
    if spec.get('clad') and not lo:
        for xa in spec['axles']:
            for s in (1, -1):
                yb = spec['w'] - 0.035
                vf = annulus((xa, 0, spec['r']), spec['ra'] - 0.005, spec['ra'] + 0.055, 0.0, PI, 6 if lo else 10, s * (yb - 0.01), s * (yb + 0.035))
                A.add(vf, clad_m())
    if lo:
        # Far model: the wheels are part of it (they do not turn), set out a little so they show on the flat sides
        for xa in spec['axles']:
            for s in (1, -1):
                A.add(revolve([(spec['r'], -0.1), (spec['r'], 0.1)], 6, (xa, s * (spec['track'] + 0.04), spec['r']), cap0=s < 0, cap1=s > 0, a0=PI / 6), mat('T', 0x1b1c1e))
    meta = car_meta(spec, bvh, st)
    if not lo and spec.get('hl'): clusters(spec, bvh, A, meta)
    meta['lamps'] += meta_extra
    A.obj('details', ang=40)
    if spec.get('extra'): spec['extra'](A, bvh, st, meta)
    return export_model(name, ao_dist=0.55), meta

def clad_m(): return mat('T', 0x2a2c2f)

# Body tables: stations from the rear to the front (x, bottom, beltline, top, half width, cabin tumblehome)
HATCH = dict(  # compact hatchback, about the size of a Golf: 4.26 m
    st=[(-2.13, .40, .95, .99, .76, .10), (-2.11, .32, 1.0, 1.05, .84, .11), (-2.05, .29, 1.01, 1.10, .87, .13), (-1.93, .28, 1.02, 1.30, .88, .25),
        (-1.80, .28, 1.02, 1.42, .89, .30), (-1.40, .28, 1.01, 1.46, .895, .295), (-0.60, .28, 0.99, 1.475, .895, .285), (0.12, .28, .97, 1.44, .895, .27),
        (0.52, .28, .95, 1.22, .895, .19), (0.92, .28, .93, 1.00, .895, .10), (1.35, .27, .90, .95, .89, .08), (1.75, .27, .86, .905, .875, .07),
        (2.00, .27, .83, .865, .85, .07), (2.10, .29, .79, .81, .81, .07), (2.135, .35, .74, .755, .73, .06)],
    w=.895, axles=[1.24, -1.38], r=.316, ra=.375, track=.77,
    win=[dict(xb=(0.86, -0.29), xt=(0.10, -0.29)), dict(xb=(-0.35, -1.06), xt=(-0.35, -0.95))],
    ws=(0.12, 0.92), rw=(-2.05, -1.80),
    grille=(.40, .615, .69), intake=(.56, .33, .50), plateF=.38, plateR=.60, diff=(.5, .32, .40),
    lamps=[('head', .6, .665, .30, .085), ('indF', .775, .655, .06, .06), ('tail', .66, .9, .22, .09), ('indR', .66, .835, .2, .035)], lo=[0, 2, 4, 6, 7, 9, 11, 13, 14],
    doors=[(0.86, 0.48), (-0.32, 0.33), (-1.03, 0.68)], cbl=(0, 1.385), mirror=(0.78, 1.0), handles=[0.25, -0.62], roof=(-0.5, 0),
    # near model: bumper lip at the back, the nose leans back to the bonnet, wrap-round lamp clusters
    stn=[(-2.14, .40, .55, .57, .66, .05), (-2.125, .32, .80, .84, .77, .07), (-2.10, .29, .97, 1.0, .815, .10), (-2.05, .285, 1.01, 1.11, .855, .14),
         (-1.96, .28, 1.02, 1.27, .877, .23), (-1.80, .28, 1.02, 1.42, .89, .30), (-1.40, .28, 1.01, 1.46, .895, .295), (-0.60, .28, 0.99, 1.475, .895, .285), (0.12, .28, .97, 1.44, .895, .27),
        (0.52, .28, .95, 1.22, .895, .19), (0.92, .28, .93, 1.00, .895, .10), (1.35, .27, .90, .95, .89, .08), (1.75, .27, .86, .905, .875, .07),
         (1.98, .27, .83, .865, .85, .07), (2.06, .285, .76, .80, .80, .065), (2.115, .32, .64, .68, .73, .05), (2.15, .40, .50, .52, .62, .04)],
    hl=dict(y0=.40, yc=.60, xc=1.80, th=0.95, z=((.615, .705), (.645, .745)), drl=0.2, proj=(0.32, 0.58)),
    tl=dict(y0=.46, yc=.66, xc=-1.80, th=1.05, z=((.865, .945), (.875, .99)), tail=0.72, ind=(0.32, 0.72, 0.3)),
    refl=(.56, .70, .45), spoiler=0.17,
)
ESTATE = dict(  # estate car, like a Passat Variant: 4.77 m
    st=[(-2.385, .42, .97, 1.0, .77, .10), (-2.36, .33, 1.01, 1.06, .85, .12), (-2.30, .30, 1.02, 1.12, .89, .16), (-2.24, .29, 1.03, 1.40, .90, .29),
        (-2.12, .29, 1.03, 1.47, .905, .31), (-1.40, .29, 1.01, 1.49, .91, .30), (-0.40, .29, 0.99, 1.495, .91, .29), (0.25, .29, .97, 1.45, .91, .28),
        (0.68, .29, .95, 1.22, .91, .19), (1.10, .29, .92, 1.00, .91, .10), (1.55, .28, .89, .945, .905, .08), (2.05, .28, .84, .885, .89, .07),
        (2.28, .28, .80, .835, .86, .07), (2.36, .30, .76, .78, .82, .07), (2.39, .36, .71, .725, .75, .06)],
    w=.91, axles=[1.455, -1.335], r=.33, ra=.385, track=.785,
    win=[dict(xb=(1.03, -0.15), xt=(0.23, -0.15)), dict(xb=(-0.21, -1.05), xt=(-0.21, -1.0)), dict(xb=(-1.13, -2.08), xt=(-1.08, -1.98))],
    ws=(0.25, 1.10), rw=(-2.30, -2.12),
    grille=(.46, .60, .67), intake=(.60, .32, .47), plateF=.40, plateR=.66, diff=(.55, .32, .40),
    lamps=[('head', .63, .645, .32, .075), ('indF', .8, .64, .06, .05), ('tail', .68, .92, .26, .085), ('indR', .68, .86, .24, .03)], lo=[0, 2, 4, 6, 7, 9, 11, 13, 14],
    doors=[(1.05, 0.5), (-0.18, 0.33), (-0.98, 0.68)], cbl=(0, 1.43), mirror=(1.0, 1.0), handles=[0.4, -0.55], rails=(-2.0, -0.1), chrome=True, roof=(-0.6, 0),
    stn=[(-2.395, .42, .56, .58, .68, .05), (-2.38, .33, .82, .86, .79, .07), (-2.355, .30, .99, 1.02, .835, .11), (-2.31, .295, 1.03, 1.14, .87, .17),
         (-2.24, .29, 1.03, 1.40, .90, .29), (-2.12, .29, 1.03, 1.47, .905, .31), (-1.40, .29, 1.01, 1.49, .91, .30), (-0.40, .29, 0.99, 1.495, .91, .29),
         (0.25, .29, .97, 1.45, .91, .28), (0.68, .29, .95, 1.22, .91, .19), (1.10, .29, .92, 1.00, .91, .10), (1.55, .28, .89, .945, .905, .08), (2.05, .28, .84, .885, .89, .07),
         (2.25, .28, .80, .84, .86, .07), (2.32, .295, .74, .78, .81, .065), (2.37, .33, .63, .67, .74, .05), (2.40, .41, .50, .52, .63, .04)],
    hl=dict(y0=.44, yc=.62, xc=2.08, th=0.9, z=((.60, .675), (.625, .715)), drl=0.22, proj=(0.3, 0.56)),
    tl=dict(y0=.50, yc=.68, xc=-2.08, th=1.1, z=((.885, .955), (.89, 1.0)), tail=0.7, ind=(0.3, 0.75, 0.3)),
    refl=(.58, .72, .46),
)
SUV = dict(  # compact SUV, like a Tiguan: 4.51 m, high ground clearance, black arch cladding
    st=[(-2.255, .50, 1.08, 1.12, .79, .10), (-2.23, .42, 1.12, 1.18, .87, .12), (-2.17, .40, 1.12, 1.22, .91, .16), (-2.08, .40, 1.14, 1.52, .92, .27),
        (-1.95, .40, 1.14, 1.63, .925, .29), (-1.30, .40, 1.13, 1.66, .93, .28), (-0.30, .40, 1.11, 1.67, .93, .27), (0.20, .40, 1.09, 1.64, .93, .26),
        (0.62, .40, 1.07, 1.40, .93, .18), (1.00, .40, 1.05, 1.13, .93, .10), (1.45, .39, 1.02, 1.08, .925, .08), (1.95, .39, .98, 1.02, .91, .07),
        (2.17, .40, .97, 1.0, .885, .07), (2.235, .43, .93, .955, .83, .07), (2.26, .49, .88, .895, .75, .06)],
    w=.93, axles=[1.335, -1.345], r=.355, ra=.415, track=.80, clad=True,
    win=[dict(xb=(0.94, -0.25), xt=(0.18, -0.25)), dict(xb=(-0.31, -1.1), xt=(-0.31, -1.02)), dict(xb=(-1.18, -1.93), xt=(-1.10, -1.82))],
    ws=(0.20, 1.00), rw=(-2.17, -1.95),
    grille=(.48, .74, .84), intake=(.62, .44, .62), plateF=.56, plateR=.74, diff=(.6, .42, .52),
    lamps=[('head', .65, .80, .30, .085), ('indF', .81, .79, .06, .06), ('tail', .70, 1.03, .24, .085), ('indR', .70, .97, .22, .03)], lo=[0, 2, 4, 6, 7, 9, 11, 13, 14],
    doors=[(0.9, 0.62), (-0.28, 0.47), (-0.95, 0.8)], cbl=(0, 1.58), mirror=(0.9, 1.12), handles=[0.3, -0.62], rails=(-1.9, -0.05), roof=(-0.6, 0),
    stn=[(-2.265, .50, .66, .68, .70, .05), (-2.25, .42, .92, .96, .81, .07), (-2.225, .40, 1.10, 1.13, .86, .11), (-2.17, .40, 1.13, 1.24, .895, .17),
         (-2.08, .40, 1.14, 1.52, .92, .27), (-1.95, .40, 1.14, 1.63, .925, .29), (-1.30, .40, 1.13, 1.66, .93, .28), (-0.30, .40, 1.11, 1.67, .93, .27), (0.20, .40, 1.09, 1.64, .93, .26),
         (0.62, .40, 1.07, 1.40, .93, .18), (1.00, .40, 1.05, 1.13, .93, .10), (1.45, .39, 1.02, 1.08, .925, .08), (1.95, .39, .98, 1.02, .91, .07),
         (2.14, .40, .955, .99, .885, .07), (2.21, .42, .88, .92, .84, .065), (2.25, .46, .76, .80, .77, .05), (2.275, .52, .62, .64, .66, .04)],
    hl=dict(y0=.46, yc=.64, xc=1.95, th=0.9, z=((.77, .855), (.80, .895)), drl=0.2, proj=(0.3, 0.56)),
    tl=dict(y0=.50, yc=.70, xc=-1.95, th=1.05, z=((.995, 1.07), (1.005, 1.11)), tail=0.72, ind=(0.3, 0.72, 0.3)),
    refl=(.58, .72, .56), spoiler=0.15,
)
VAN = dict(  # small van, like a Caddy: 4.50 m, tall and boxy
    st=[(-2.25, .42, .95, .98, .80, .06), (-2.235, .35, 1.0, 1.72, .87, .09), (-2.20, .33, 1.0, 1.80, .895, .12), (-1.6, .33, 1.0, 1.825, .90, .12),
        (0.20, .33, 1.0, 1.825, .90, .12), (0.55, .33, .99, 1.75, .90, .13), (1.00, .33, .98, 1.32, .90, .12), (1.27, .33, .97, 1.08, .90, .09),
        (1.65, .32, .93, 1.0, .895, .07), (2.05, .32, .88, .935, .88, .07), (2.20, .33, .84, .865, .845, .07), (2.25, .39, .79, .80, .77, .06)],
    w=.90, axles=[1.40, -1.35], r=.32, ra=.38, track=.775,
    win=[dict(xb=(1.20, 0.30), xt=(0.58, 0.30), zt=1.62), dict(xb=(0.22, -0.70), xt=(0.22, -0.70), zt=1.62), dict(xb=(-0.78, -2.02), xt=(-0.78, -2.02), zt=1.62)],
    ws=(0.55, 1.27), rw=(-2.25, -2.20), rwz=(1.08, 1.62),
    grille=(.44, .66, .75), intake=(.58, .36, .54), plateF=.42, plateR=.62, diff=(.55, .36, .44),
    lamps=[('head', .61, .71, .30, .09), ('indF', .78, .70, .06, .07), ('tail', .74, 1.12, .12, .30), ('indR', .74, .92, .12, .06)], lo=[0, 2, 4, 5, 6, 7, 9, 11],
    doors=[(1.0, 0.56), (0.28, 0.4), (-0.72, 0.4)], cbl=(0, 1.77), mirror=(1.12, 1.04), handles=[0.48, -0.1], roof=(-0.6, 0),
)

BIGVAN = dict(  # large panel van, like a Sprinter: 5.90 m; also the base of the ambulance
    st=[(-2.95, .48, 1.05, 1.10, .88, .05), (-2.93, .40, 1.12, 2.38, .96, .07), (-2.88, .38, 1.12, 2.50, .99, .09), (-2.0, .38, 1.12, 2.55, 1.0, .09),
        (0.75, .38, 1.12, 2.55, 1.0, .09), (1.25, .38, 1.11, 2.40, 1.0, .11), (1.80, .38, 1.10, 1.80, 1.0, .12), (2.10, .38, 1.08, 1.36, 1.0, .09),
        (2.50, .37, 1.04, 1.20, .99, .07), (2.80, .37, .98, 1.08, .96, .07), (2.92, .38, .93, .98, .92, .07), (2.95, .44, .87, .89, .84, .06)],
    w=1.0, axles=[1.95, -1.75], r=.35, ra=.42, track=.86,
    win=[dict(xb=(2.02, 1.05), xt=(1.62, 1.05), zt=1.95)],
    ws=(1.25, 2.10), rw=(-2.95, -2.88), rwz=(1.32, 2.0),
    grille=(.52, .80, .96), intake=(.68, .44, .64), plateF=.50, plateR=.72,
    lamps=[('head', .70, .88, .30, .12), ('indF', .885, .87, .06, .09), ('tail', .89, 1.27, .10, .34), ('indR', .89, 1.01, .10, .12)],
    doors=[(2.03, 0.66), (1.0, 0.45), (-0.35, 0.45)], cbl=(0, 2.46), mirror=(1.92, 1.22), handles=[1.15, -0.2], roof=(-0.6, 0),
)

def rtw_extra(A, bvh, st, meta):
    """Rettungswagen: the van cab with a white box body (Kofferaufbau) behind it, red high-visibility bands,
    red and yellow chevrons on the back, frosted windows, blue lights at the four top corners and in the
    grille (lit by the simulator). No names, emblems or organisation markings."""
    X0, X1, Y, Z0, Z1 = -3.0, 0.98, 1.1, 0.98, 2.8
    mk('koffer', *box2((X0, -Y, Z0), (X1, Y, Z1)), [mat('P', 0xffffff)], bevel=(0.07, 2))
    B = Acc(); blk = mat('T', 0x18191b); red = mat('T', 0xd9261c); yel = mat('T', 0xf2d21a); frost = mat('T', 0xd5dade); dglass = mat('T', 0x2a3138)
    e = 0.004
    for s in (1, -1):
        # bands along the box sides (and across its front above the cab), frosted side window, locker lines
        for (z0, z1) in ((1.06, 1.30), (2.50, 2.58)):
            B.add(box2((X0 + 0.07, s * Y - 0.002 if s > 0 else -Y - e, z0), (X1 - 0.07, s * Y + e if s > 0 else -Y + 0.002, z1)), red)
        B.add(box2((-1.2, Y - 0.002, 1.72) if s > 0 else (-1.2, -Y - e, 1.72), (-0.45, Y + e, 2.28) if s > 0 else (-0.45, -Y + 0.002, 2.28)), frost)
        for xl in (-2.2, -1.45):
            B.add(box2((xl, Y - 0.002, 1.0) if s > 0 else (xl, -Y - 0.006, 1.0), (xl + 0.012, Y + 0.006, 1.10) if s > 0 else (xl + 0.012, -Y + 0.002, 1.10)), blk)
        # blue lights: dark bases and lenses at the four top corners, flashers in the grille
        for (x, l) in ((X1 - 0.12, 0.2), (X0 + 0.12, 0.2)):
            B.add(box((x, s * (Y - 0.2), Z1 + 0.025), (0.24, 0.3, 0.05)), blk)
            meta['lamps'].append(sim_lamp('blue', x, s * (Y - 0.2), Z1 + 0.095, 0.2, 0.26, 0.09))
        meta['lamps'].append(sim_lamp('blue', surf_x(bvh, s * 0.3, 0.88, True) + 0.012, s * 0.3, 0.88, 0.03, 0.13, 0.045))
        # rear lamps on the box: tail/brake, indicator, and the rear door window
        meta['lamps'].append(sim_lamp('tail', X0 - 0.012, s * (Y - 0.13), 1.62, 0.02, 0.16, 0.26))
        meta['lamps'].append(sim_lamp('indR', X0 - 0.012, s * (Y - 0.13), 1.86, 0.02, 0.16, 0.14))
        B.add(box2((X0 - e, s * 0.12 if s > 0 else -0.78, 1.76), (X0 + 0.002, 0.78 if s > 0 else -0.12, 2.32)), dglass)
    # front band over the cab roof, rear: bands, door split, chevrons
    B.add(box2((X1 - 0.002, -Y + 0.07, 2.50), (X1 + e, Y - 0.07, 2.58)), red)
    B.add(box2((X0 - e, -Y + 0.07, 2.50), (X0 + 0.002, Y - 0.07, 2.58)), red)
    B.add(box2((X0 - 0.006, -0.008, Z0 + 0.05), (X0 + 0.002, 0.008, Z1 - 0.08)), blk)
    v, f = [], []; w = 0.16; zc0, zc1 = 1.06, 1.46; n = int(2 * (Y - 0.08) / w) + 2
    for i in range(-1, n):
        ya, yb = -Y + 0.08 + i * w, -Y + 0.08 + (i + 1) * w; q = [(ya, zc0), (yb, zc0), (yb + 0.2, zc1), (ya + 0.2, zc1)]
        q = [(max(-Y + 0.08, min(Y - 0.08, y)), z) for y, z in q]
        if q[1][0] - q[0][0] < 1e-3 and q[2][0] - q[3][0] < 1e-3: continue
        k = len(v); v += [(X0 - 0.006, y, z) for y, z in q]; f.append((k, k + 1, k + 2, k + 3))
        B.add(face_dir((v[k:], [(0, 1, 2, 3)]), (-1, 0, 0)), red if i % 2 else yel)
    meta['lamps'] = [l for l in meta['lamps'] if not (l[0] in ('tail', 'indR', 'cbl') and l[1] > X0 - 0.005)]
    meta['lamps'].append(sim_lamp('cbl', X0 - 0.012, 0, Z1 - 0.12, 0.02, 0.5, 0.05))
    # red bands on the cab doors, lined up with the box band
    for s in (1, -1):
        decal_grid(bvh, lambda u, vv, s=s: (1.05 + 1.45 * u, s * 3.0, 0.90 + 0.2 * vv), (0, -s, 0), 8, 1, 0.006, red, 'stripe')
    B.obj('rtwbar', ang=40)

# ------------------------------------------------------------------ export
def ao_tree(tris_world):
    """BVH of the whole model plus the ground, for the occlusion rays."""
    V, F = [], []
    for t in tris_world:
        k = len(V); V += t; F.append((k, k + 1, k + 2))
    k = len(V); V += [Vector((-30, -30, -0.002)), Vector((30, -30, -0.002)), Vector((30, 30, -0.002)), Vector((-30, 30, -0.002))]; F += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    return BVHTree.FromPolygons(V, F)

DIRS = []
random.seed(11)
while len(DIRS) < 20:
    _v = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
    if 0.1 < _v.length <= 1: DIRS.append(_v.normalized())

def export_model(name, ao_dist=0.5, ao_floor=0.62, glass_fade=(0x1a2127, 0x55636e)):
    """Evaluates every object of the model, splits the triangles by part, smooths normals by angle,
    bakes the occlusion into the vertex colours and writes models/traffic_<name>.glb."""
    dg = bpy.context.evaluated_depsgraph_get()
    objs = []
    for o in OBJS:
        eo = o.evaluated_get(dg); me = eo.to_mesh(); me.calc_loop_triangles()
        co = [eo.matrix_world @ v.co for v in me.vertices]
        tris = []
        for t in me.loop_triangles:
            m = me.materials[t.material_index] if len(me.materials) else None
            part, hx = (m['part'], m['hex']) if m is not None and 'part' in m else ('T', 0x808080)
            tris.append((tuple(t.vertices), part, hx))
        objs.append((o, co, tris)); eo.to_mesh_clear()
    allt = [[co[i] for i in t[0]] for (_, co, tris) in objs for t in tris]
    bvh = ao_tree(allt)
    cache = {}
    def occl(p, n):
        key = (round(p.x, 3), round(p.y, 3), round(p.z, 3), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in cache:
            q = p + n * 0.006; hit = tot = 0.0
            for d in DIRS:
                w = d.dot(n)
                if w <= 0: d = -d; w = -w
                tot += w; r = bvh.ray_cast(q, d, ao_dist)
                if r[0] is not None: hit += w * (1 - r[3] / ao_dist)
            cache[key] = ao_floor + (1 - ao_floor) * (1 - hit / tot) ** 1.2
        return cache[key]
    out = {'paint': ([], [], [], [], {}), 'glass': ([], [], [], [], {}), 'trim': ([], [], [], [], {})}
    PN = {'P': 'paint', 'G': 'glass', 'T': 'trim'}
    g0, g1 = lin(glass_fade[0]), lin(glass_fade[1])
    for (o, co, tris) in objs:
        cosA = math.cos(math.radians(o.get('ang', 38)))
        fn = []; adj = {}
        for ti, (vs, part, hx) in enumerate(tris):
            a, b, c = co[vs[0]], co[vs[1]], co[vs[2]]; n = (b - a).cross(c - a); ar = n.length
            fn.append((n.normalized() if ar > 1e-12 else Vector((0, 0, 1)), ar))
            for vi in vs: adj.setdefault(vi, []).append(ti)
        gz = [co[i].z for (vs, part, hx) in tris if part == 'G' for i in vs]
        z0, z1 = (min(gz), max(gz)) if gz else (0, 1)
        for ti, (vs, part, hx) in enumerate(tris):
            if fn[ti][1] < 1e-12: continue
            P, N, C, I, idx = out[PN[part]]
            for vi in vs:
                n = Vector()
                for tj in adj[vi]:
                    if tris[tj][1] == part and fn[tj][0].dot(fn[ti][0]) >= cosA: n += fn[tj][0] * fn[tj][1]
                n = n.normalized() if n.length > 1e-12 else fn[ti][0]
                p = co[vi]
                if part == 'G':
                    t = (p.z - z0) / max(1e-6, z1 - z0); t = t * t
                    col = tuple(g0[i] + (g1[i] - g0[i]) * t for i in range(3))
                else:
                    a = occl(p, n); base = lin(hx); col = tuple(base[i] * a for i in range(3))
                sp = (p.x, p.z, -p.y); sn = (n.x, n.z, -n.y)
                key = (round(sp[0], 4), round(sp[1], 4), round(sp[2], 4), round(sn[0], 2), round(sn[1], 2), round(sn[2], 2), round(col[0], 4), round(col[1], 4), round(col[2], 4))
                if key not in idx: idx[key] = len(P); P.append(sp); N.append(sn); C.append(col)
                I.append(idx[key])
    path = os.path.join(ROOT, 'models', 'traffic_%s.glb' % name)
    write_glb(path, {k: v[:4] for k, v in out.items()})
    ntri = {k: len(v[3]) // 3 for k, v in out.items()}
    print('MODEL %-10s tris %5d  %s  %6d bytes' % (name, sum(ntri.values()), ntri, os.path.getsize(path)))
    return path

def write_glb(path, parts):
    binb = bytearray(); views, accs, nodes, meshes = [], [], [], []
    def view(data, target, stride=None):
        while len(binb) % 4: binb.append(0)
        views.append(dict(buffer=0, byteOffset=len(binb), byteLength=len(data), target=target)); binb.extend(data)
        if stride: views[-1]['byteStride'] = stride
        return len(views) - 1
    def i8(x): return max(-127, min(127, int(round(x * 127))))
    for name, (P, N, C, I) in parts.items():
        if not I: continue
        pa = len(accs); accs.append(dict(bufferView=view(struct.pack('<%df' % (3 * len(P)), *[c for p in P for c in p]), 34962), componentType=5126, count=len(P), type='VEC3',
                                         min=[min(p[i] for p in P) for i in range(3)], max=[max(p[i] for p in P) for i in range(3)]))
        # Normals as normalised bytes (KHR_mesh_quantization), padded to 4 bytes per vertex: a quarter less data
        na = len(accs); accs.append(dict(bufferView=view(struct.pack('<%db' % (4 * len(N)), *[c for p in N for c in (i8(p[0]), i8(p[1]), i8(p[2]), 0)]), 34962, 4),
                                         componentType=5120, normalized=True, count=len(N), type='VEC3'))
        ca = len(accs); accs.append(dict(bufferView=view(struct.pack('<%dH' % (4 * len(C)), *[int(round(max(0.0, min(1.0, x)) * 65535)) for c in C for x in (c[0], c[1], c[2], 1.0)]), 34962),
                                         componentType=5123, normalized=True, count=len(C), type='VEC4'))
        big = len(P) > 65535
        ia = len(accs); accs.append(dict(bufferView=view(struct.pack('<%d%s' % (len(I), 'I' if big else 'H'), *I), 34963), componentType=5125 if big else 5123, count=len(I), type='SCALAR'))
        meshes.append(dict(name=name, primitives=[dict(attributes=dict(POSITION=pa, NORMAL=na, COLOR_0=ca), indices=ia, mode=4)]))
        nodes.append(dict(name=name, mesh=len(meshes) - 1))
    while len(binb) % 4: binb.append(0)
    gl = dict(asset=dict(version='2.0', generator='fahrsim tools/build_traffic.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes,
              accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(binb))])
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binb), 0x004E4942)); f.write(binb)

# ------------------------------------------------------------------ wheels
def build_wheel(name, r, w, segs, rim, rimcol=0xb9bdc2, spokes=5, steel=False):
    """Tyre with a rim on the -Y face, which is the right-hand side in the simulator (it turns left-hand wheels round)."""
    reset(); A = Acc(); tyre = mat('T', 0x1b1c1e); rimm = mat('T', rimcol); dark = mat('T', 0x2a2c2f)
    rr = r * (0.66 if not steel else 0.6)
    if rim:
        # Tyre with rounded shoulders and bulging sidewalls
        A.add(revolve([(rr + 0.012, -w / 2 + 0.02), (r * 0.86, -w / 2 - 0.004), (r * 0.95, -w / 2 + 0.012), (r, -w / 2 + 0.045), (r, w / 2 - 0.045),
                       (r * 0.95, w / 2 - 0.012), (r * 0.86, w / 2 + 0.004), (rr + 0.012, w / 2 - 0.02)], segs), tyre)
        yo = -w / 2 + 0.012
        # Rim: a lip at the outer face, the barrel going in, and a dark well at the back, so the gaps between the spokes have depth
        A.add(face_dir(revolve([(rr + 0.012, yo + 0.006), (rr, yo), (rr * 0.92, yo + 0.006), (rr * 0.9, yo + 0.075)], segs), (0, -1, 0)), rimm)
        A.add(face_dir(revolve([(rr * 0.9, yo + 0.075), (0.001, yo + 0.08)], segs), (0, -1, 0)), dark)
        # Hub with a cap and the spokes, slightly convex
        A.add(revolve([(rr * 0.27, yo + 0.04), (rr * 0.26, yo + 0.012), (rr * 0.16, yo + 0.004), (0.001, yo + 0.002)], segs, cap0=True), rimm)
        nsp = spokes if not steel else 8
        for k in range(nsp):
            a = 2 * PI * (k + 0.5) / nsp
            if steel:
                # steel wheel: a pressed disc with round vent holes (dark patches)
                if k == 0: A.add(face_dir(revolve([(rr * 0.9, yo + 0.03), (rr * 0.27, yo + 0.018)], segs), (0, -1, 0)), rimm)
                c = (rr * 0.62 * math.cos(a), yo + 0.026, rr * 0.62 * math.sin(a))
                A.add(face_dir(revolve([(rr * 0.11, 0), (0.001, 0)], 8, c), (0, -1, 0)), dark)
                continue
            hw0, hw1 = rr * 0.085, rr * 0.06
            ca, sa = math.cos(a), math.sin(a); px, pz = -sa, ca
            pts = [(rr * 0.24, -hw0, yo + 0.012), (rr * 0.92, -hw1, yo + 0.022), (rr * 0.92, hw1, yo + 0.022), (rr * 0.24, hw0, yo + 0.012)]
            front = [(rad * ca + o * px, yy, rad * sa + o * pz) for rad, o, yy in pts]
            back = [(x, yy + 0.03, z) for x, yy, z in front]
            v = front + back
            f = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
            A.add(face_dir((v, f[:1]), (0, -1, 0)), rimm); A.add((v, f[2:]), rimm)
    else:
        A.add(cyl((0, 0, 0), r, w, 'Y', segs), tyre)
        A.add(cyl((0, -w / 2 - 0.004, 0), rr, 0.01, 'Y', segs), rimm)
    A.obj('wheel', ang=55)
    return export_model(name, ao_dist=0.12, ao_floor=0.8)

def sim_lamp(role, x, y, z, sx, sy, sz):
    """Lamp box from Blender coordinates and sizes (sx along X, sy along Y, sz along Z) to the simulator frame."""
    return [role, round(x, 3), round(z, 3), round(-y, 3), sx, sz, sy]

def police_extra(A, bvh, st, meta):
    zt = interp(st, 'ztop'); x = -0.15; z = zt(x); A = Acc()
    A.add(box((x, 0, z + 0.025), (0.22, 1.0, 0.05)), mat('T', 0x18191b))
    A.add(box((x, 0, z + 0.075), (0.2, 0.36, 0.05)), mat('T', 0xd8dce0))
    for s in (1, -1): meta['lamps'].append(sim_lamp('blue', x, s * 0.31, z + 0.08, 0.2, 0.26, 0.06))
    A.obj('lightbar', ang=40)

# ------------------------------------------------------------------ bus, lorry
def build_bus():
    """City bus about the size of a Citaro: 11.5 m, low floor, three double doors on the right."""
    reset(); paint = mat('P', 0xffffff); glass = mat('G', 0x182027); blk = mat('T', 0x141516); grey = mat('T', 0x3b3f44)
    hx, hy, axf, axr, r = 5.75, 1.25, 3.05, -2.8, 0.5
    low = mk('low', *box2((-hx, -hy, 0.30), (hx, hy, 1.08)), [paint], bevel=(0.07, 2))
    cut = Acc()
    for xa in (axf, axr):
        for s in (1, -1): cut.add(cyl((xa, s * (hy + 0.05), r), 0.6, 0.7, 'Y', 16), mat('T', 0x101112))
    co = cut.obj('cut', export=False); co.hide_render = True
    md = low.modifiers.new('arch', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = co
    try: md.solver = 'EXACT'
    except Exception: pass
    try: md.material_mode = 'TRANSFER'
    except Exception: pass
    mk('band', *box2((-5.62, -1.225, 1.06), (5.73, 1.225, 2.69)), [glass], bevel=(0.06, 2), ang=50)
    A = Acc()
    A.add(box2((-hx, -hy, 2.66), (5.66, hy, 3.02)), paint)
    A.add(box2((-5.77, -1.24, 1.0), (-5.45, 1.24, 2.02)), paint)                      # engine compartment at the back
    A.add(box2((-1.2, -0.95, 3.0), (2.6, 0.95, 3.24)), paint)                         # air-conditioning pod
    roof = A.obj('roof', bevel=(0.07, 2))
    T = Acc()
    T.add(box2((5.69, -0.95, 2.38), (5.75, 0.95, 2.64)), blk)                        # destination display
    T.add(box2((-5.71, -1.275, 0.30), (5.71, 1.275, 0.41)), grey)                    # skirt
    T.add(box2((5.62, -1.24, 0.29), (5.80, 1.24, 0.56)), grey); T.add(box2((-5.80, -1.24, 0.29), (-5.62, 1.24, 0.56)), grey)
    for s in (1, -1):
        T.add(beam((5.55, s * 1.2, 2.55), (5.98, s * 1.36, 2.78), 0.05, 0.05), blk)
        T.add(box((5.98, s * 1.37, 2.42), (0.07, 0.14, 0.42)), blk)
        for (z0, z1) in ((0.62, 0.84),):
            T.add(box2((5.745, s * 0.62, z0), (5.765, s * 1.12, z1)), blk)           # headlamp housings
        T.add(box2((-5.765, s * 0.95, 0.75), (-5.745, s * 1.2, 1.7)), mat('T', 0x3a0d0c))
    for (x0, x1) in ((4.25, 5.35), (0.1, 1.35), (-4.85, -3.65)):                     # doors (right side = -Y)
        T.add(box2((x0, -1.27, 0.36), (x1, -1.2, 2.62)), glass)
        xm = (x0 + x1) / 2
        for (a, b) in ((x0, x0 + 0.06), (xm - 0.03, xm + 0.03), (x1 - 0.06, x1)):
            T.add(box2((a, -1.285, 0.33), (b, -1.19, 2.64)), blk)
        T.add(box2((x0, -1.285, 2.58), (x1, -1.19, 2.66)), blk); T.add(box2((x0, -1.285, 0.31), (x1, -1.19, 0.4)), blk)
        T.add(box2((x0 + 0.06, -1.28, 1.05), (x1 - 0.06, -1.25, 1.09)), blk)
    # Rear: framed window, engine grille, lamp clusters, number plate, frame of the advertising panel (its picture is drawn by the simulator)
    alu = mat('T', 0x8d9298)
    T.add(box2((-5.775, -0.72, 0.60), (-5.752, 0.72, 0.97)), blk)
    for z in (0.66, 0.74, 0.82, 0.90): T.add(box2((-5.787, -0.68, z - 0.018), (-5.77, 0.68, z + 0.018)), grey)
    for s in (1, -1):
        T.add(box2((-5.778, s * 0.93, 0.70), (-5.768, s * 1.22, 1.74)), blk)
        T.add(box2((-5.795, s * 1.0, 0.44), (-5.80 - 0.012, s * 1.16, 0.52)), mat('T', 0x8a1512))        # reflectors on the bumper
        T.add(box2((-5.66, s * 1.03, 2.04), (-5.61, s * 1.235, 2.68)), blk)                              # corner pillars of the rear window
    T.add(box2((-5.66, -1.2, 2.56), (-5.61, 1.2, 2.69)), blk); T.add(box2((-5.66, -1.2, 2.0), (-5.61, 1.2, 2.09)), blk)
    T.add(box2((-5.80, -0.86, 1.08), (-5.768, 0.86, 1.97)), alu); T.add(box2((-5.806, -0.80, 1.14), (-5.79, 0.80, 1.91)), mat('T', 0xe9e2cf))
    T.add(box2((-5.815, -0.26, 0.60 - 0.165), (-5.799, 0.26, 0.545)), mat('T', 0xf1f1ec)); T.add(box2((-5.819, 0.215, 0.44), (-5.80, 0.255, 0.54)), mat('T', 0x1f45a8))
    for c in (0.075, 0.125, 0.2, 0.25, 0.33, 0.38, 0.43): T.add(box2((-5.819, 0.26 - c - 0.04, 0.455), (-5.80, 0.26 - c, 0.525)), mat('T', 0x1b1b1b))
    T.obj('trim', ang=40)
    L = [sim_lamp('head', 5.77, s * 0.87, 0.73, 0.04, 0.4, 0.16) for s in (1, -1)] + [sim_lamp('indF', 5.77, s * 1.14, 0.73, 0.04, 0.1, 0.16) for s in (1, -1)]
    L += [sim_lamp('tail', -5.79, s * 1.075, 1.38, 0.04, 0.18, 0.5) for s in (1, -1)] + [sim_lamp('indR', -5.79, s * 1.075, 0.92, 0.04, 0.18, 0.22) for s in (1, -1)]
    L += [sim_lamp('indS', 4.0, s * 1.255, 0.95, 0.16, 0.04, 0.07) for s in (1, -1)] + [sim_lamp('cbl', -5.77, 0, 2.85, 0.04, 0.9, 0.06)]
    L += [sim_lamp('disp', 5.755, 0, 2.51, 0.02, 1.7, 0.18)] + [sim_lamp('tail', -5.77, s * 1.12, 2.80, 0.04, 0.14, 0.05) for s in (1, -1)]
    W = [[axf, r, s * 1.05] for s in (1, -1)] + [[axr, r, s * 1.05] for s in (1, -1)]
    return export_model('bus', ao_dist=1.0, glass_fade=(0x151c22, 0x46525c)), {'lamps': L, 'wheels': W, 'r': r, 'ad': [-5.81, 1.525, 1.6, 0.77]}

def build_cab():
    """Cab-over lorry cab, chassis, tank and side guards (the box body is its own model so it can have its own colour)."""
    reset(); paint = mat('P', 0xffffff); glass = mat('G', 0x182027); blk = mat('T', 0x151617); grey = mat('T', 0x4a4e54); alu = mat('T', 0xa9adb2)
    mk('cab', *box2((3.45, -1.24, 1.05), (5.74, 1.24, 3.0)), [paint], bevel=(0.1, 2))
    G = Acc(); G.add(box2((5.70, -1.12, 1.95), (5.765, 1.12, 2.83)), glass); G.add(box2((4.55, -1.265, 1.95), (5.55, 1.265, 2.78)), glass); G.obj('glass', bevel=(0.02, 1), ang=50)
    A = Acc()
    A.add(box2((5.70, -1.2, 2.86), (5.93, 1.2, 2.96)), paint)
    A.add(prism([(3.5, 2.98), (5.3, 2.98), (4.2, 3.62), (3.5, 3.66)], -1.14, 1.14), paint)
    A.obj('paint2', bevel=(0.03, 1))
    T = Acc()
    T.add(box2((5.72, -0.95, 1.15), (5.775, 0.95, 1.88)), blk)
    for z in (1.27, 1.44, 1.61, 1.78): T.add(box2((5.77, -0.9, z - 0.03), (5.792, 0.9, z + 0.03)), alu)
    T.add(box2((5.55, -1.25, 0.45), (5.84, 1.25, 1.05)), grey)
    for s in (1, -1):
        T.add(box2((5.835, s * 0.72, 0.68), (5.85, s * 1.2, 0.88)), blk)
        T.add(box2((4.4, s * 1.18, 0.5), (5.4, s * 1.26, 1.05)) if s > 0 else box2((4.4, -1.26, 0.5), (5.4, -1.18, 1.05)), blk)
        T.add(beam((5.5, s * 1.2, 2.62), (5.75, s * 1.42, 2.72), 0.04, 0.04), blk)
        T.add(box((5.73, s * 1.45, 2.35), (0.08, 0.12, 0.55)), blk)
        T.add(annulus((4.5, 0, 0.5), 0.55, 0.63, 0.0, PI, 8, s * 0.98, s * 1.27), blk)
        T.add(box2((-1.9, s * 1.2, 0.52), (2.2, s * 1.24, 0.6)) if s > 0 else box2((-1.9, -1.24, 0.52), (2.2, -1.2, 0.6)), alu)
        T.add(box2((-1.9, s * 1.2, 0.8), (2.2, s * 1.24, 0.88)) if s > 0 else box2((-1.9, -1.24, 0.8), (2.2, -1.2, 0.88)), alu)
    T.add(box2((-5.6, -0.5, 0.62), (5.5, 0.5, 1.0)), blk)
    T.add(box2((2.3, -1.2, 0.5), (3.35, -0.75, 1.0)), alu); T.add(box2((2.5, 0.8, 0.55), (3.3, 1.2, 1.0)), grey)
    T.obj('trim', ang=40)
    L = [sim_lamp('head', 5.855, s * 0.96, 0.78, 0.04, 0.42, 0.16) for s in (1, -1)] + [sim_lamp('indF', 5.855, s * 1.17, 0.95, 0.04, 0.1, 0.09) for s in (1, -1)]
    L += [sim_lamp('indS', 4.2, s * 1.255, 0.85, 0.16, 0.04, 0.07) for s in (1, -1)]
    return export_model('cab', ao_dist=0.9), {'lamps': L, 'wheels': [[4.5, 0.5, 1.05], [4.5, 0.5, -1.05]], 'r': 0.5, 'roof': [4.6, 3.0]}

def build_boxbody():
    reset(); paint = mat('P', 0xffffff); blk = mat('T', 0x151617); alu = mat('T', 0xa9adb2)
    mk('box', *box2((-5.92, -1.27, 1.12), (3.32, 1.27, 3.75)), [paint], bevel=(0.035, 1))
    T = Acc()
    T.add(box2((-5.9, -1.25, 1.0), (3.3, 1.25, 1.14)), blk)
    for y in (-1.15, -0.62, -0.05, 0.05, 0.62, 1.15): T.add(box2((-5.955, y - 0.03, 1.2), (-5.915, y + 0.03, 3.65)), alu)
    T.add(box2((-6.0, -1.15, 0.45), (-5.85, 1.15, 0.62)), alu)
    T.add(box2((-5.97, -1.22, 0.80), (-5.88, 1.22, 1.0)), blk)
    for s in (1, -1):
        T.add(box2((-4.65, s * 0.95, 1.0), (-1.9, s * 1.27, 1.09)) if s > 0 else box2((-4.65, -1.27, 1.0), (-1.9, -0.95, 1.09)), blk)
    T.add(box2((3.25, -1.2, 1.12), (3.34, 1.2, 3.6)), blk)
    T.obj('trim', ang=40)
    L = [sim_lamp('tail', -5.99, s * 1.0, 0.92, 0.04, 0.26, 0.12) for s in (1, -1)] + [sim_lamp('indR', -5.99, s * 0.68, 0.92, 0.04, 0.16, 0.12) for s in (1, -1)]
    L += [sim_lamp('cbl', -5.99, s * 0.35, 0.92, 0.04, 0.14, 0.1) for s in (1, -1)]
    for x in (-4.9, -1.5, 1.6):
        for s in (1, -1): L.append(sim_lamp('mark', x, s * 1.28, 1.06, 0.09, 0.02, 0.05))
    return export_model('box', ao_dist=0.9), {'lamps': L, 'wheels': [[-2.6, 0.5, 1.05], [-2.6, 0.5, -1.05], [-3.9, 0.5, 1.05], [-3.9, 0.5, -1.05]], 'r': 0.5}

# ------------------------------------------------------------------ roadworks
def build_digger():
    """Compact tracked excavator with a dozer blade."""
    reset(); yel = mat('T', 0xf0b400); blk = mat('T', 0x1e1f21); glass = mat('G', 0x1c252c); grey = mat('T', 0x55595e)
    T = Acc()
    for s in (1, -1): T.add(box2((-1.25, min(s * 0.5, s * 0.95), 0.03), (1.25, max(s * 0.5, s * 0.95), 0.6)), blk)
    T.obj('tracks', bevel=(0.22, 3, 40))
    A = Acc()
    A.add(box2((-0.6, -0.5, 0.55), (0.6, 0.5, 0.75)), blk)
    A.add(box2((-1.3, -0.92, 0.74), (0.9, 0.92, 1.45)), yel)
    A.add(box2((-0.2, -0.92, 1.44), (0.85, -0.06, 2.44)), yel)
    A.add(box2((-0.25, -0.96, 2.42), (0.9, -0.02, 2.5)), yel)
    A.add(box2((1.25, -0.95, 0.05), (1.42, 0.95, 0.52)), yel)
    A.add(box2((0.9, -0.3, 0.2), (1.3, 0.3, 0.4)), blk)
    A.obj('house', bevel=(0.05, 2))
    G = Acc(); G.add(box2((-0.15, -0.945, 1.5), (0.875, -0.035, 2.38)), glass); G.obj('glass', ang=50)
    B = Acc()
    B.add(beam((0.75, 0.38, 1.25), (2.05, 0.38, 2.6), 0.34, 0.26), yel)
    B.add(beam((2.05, 0.38, 2.6), (2.75, 0.38, 1.05), 0.26, 0.22), yel)
    B.add(beam((0.95, 0.38, 1.05), (1.75, 0.38, 2.15), 0.09, 0.09), mat('T', 0xc8ccd0))
    B.add(beam((1.9, 0.38, 2.75), (2.45, 0.38, 2.1), 0.08, 0.08), mat('T', 0xc8ccd0))
    B.add(prism([(2.55, 1.08), (2.98, 1.02), (3.02, 0.55), (2.72, 0.42)], 0.1, 0.66), grey)
    B.obj('boom', bevel=(0.025, 1))
    return export_model('digger', ao_dist=0.8), {'lamps': [sim_lamp('beacon', 0.35, -0.5, 2.56, 0.12, 0.12, 0.12)], 'wheels': []}

def build_barrier(name, Lb):
    """Red-and-white barrier board (Absperrschranke) on two posts with rubber feet; the warning lamp sits on top."""
    reset(); red = mat('T', 0xd8262e); wht = mat('T', 0xf2f2f2); blk = mat('T', 0x1d1d1d); post = mat('T', 0xd0d2d4)
    n = max(3, int(round(Lb / 0.26)) | 1); A = Acc()
    for i in range(n):
        x0 = -Lb / 2 + Lb * i / n; A.add(box2((x0, -0.022, 0.74), (x0 + Lb / n, 0.022, 0.99)), red if i % 2 == 0 else wht)
    A.obj('board', ang=40)
    T = Acc()
    for s in (1, -1):
        x = s * (Lb / 2 - 0.14)
        T.add(box2((x - 0.022, 0.024, 0.06), (x + 0.022, 0.068, 1.0)), post)
        T.add(box2((x - 0.07, -0.36, 0.0), (x + 0.07, 0.36, 0.07)), blk)
    T.add(box2((-0.06, -0.05, 0.99), (0.06, 0.05, 1.05)), blk)
    T.obj('posts', bevel=(0.01, 1))
    return export_model(name, ao_dist=0.4), {'lamps': [sim_lamp('beacon', 0, 0, 1.12, 0.13, 0.05, 0.14)], 'wheels': []}

def build_heap():
    """Spoil heap: a lumpy mound of earth with a few stones."""
    reset(); rnd = random.Random(5); cols = [mat('T', 0x7a6243), mat('T', 0x84694a), mat('T', 0x6e573b), mat('T', 0x8c7352)]
    R, S = 5, 14; v = [(0, 0, 0.78)]; f = []; fm = []
    for i in range(1, R + 1):
        r = i / R
        for k in range(S):
            a = 2 * PI * (k + 0.5 * (i % 2)) / S; h = 0.78 * (1 - r * r) ** 0.85 + (rnd.uniform(-0.05, 0.05) * (1 - r) if i < R else 0)
            v.append((1.7 * r * math.cos(a) * (1 + rnd.uniform(-0.06, 0.06) * r), 0.9 * r * math.sin(a) * (1 + rnd.uniform(-0.06, 0.06) * r), max(0.0, h)))
    for k in range(S): f.append((0, 1 + k, 1 + (k + 1) % S))
    for i in range(R - 1):
        a0, b0 = 1 + i * S, 1 + (i + 1) * S
        for k in range(S): f.append((a0 + k, b0 + k, b0 + (k + 1) % S, a0 + (k + 1) % S))
    me_faces = [tuple(reversed(q)) for q in f]
    mk('heap', v, me_faces, cols, [rnd.randrange(4) for _ in me_faces], ang=50)
    A = Acc()
    for _ in range(6):
        a = rnd.uniform(0, 2 * PI); r = rnd.uniform(0.6, 1.0)
        A.add(box((1.75 * r * math.cos(a), 0.95 * r * math.sin(a), 0.05), (0.16, 0.12, 0.1), rnd.uniform(0, 3)), mat('T', 0x8f8a82))
    A.obj('stones', bevel=(0.03, 1))
    return export_model('heap', ao_dist=0.6, ao_floor=0.55), {'lamps': [], 'wheels': []}

# ------------------------------------------------------------------ people
SKIN = [0xe0b090, 0xc58c64, 0x8d5a3b]

def taper(z0, z1, b0, b1, cx=0.0):
    """Box whose cross-section shrinks from b0 (at z0) to b1 (at z1); b = (half depth, half width)."""
    v = [(cx - b0[0], -b0[1], z0), (cx + b0[0], -b0[1], z0), (cx + b0[0], b0[1], z0), (cx - b0[0], b0[1], z0),
         (cx - b1[0], -b1[1], z1), (cx + b1[0], -b1[1], z1), (cx + b1[0], b1[1], z1), (cx - b1[0], b1[1], z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    if z1 < z0: f = [tuple(reversed(q)) for q in f]
    return v, f

def build_ped(name, skin, hair, female=False, hat=None):
    """Body of a pedestrian (legs and arms are separate models so they can swing). Feet at the origin."""
    reset(); jacket = mat('P', 0xffffff); sk = mat('T', skin); hr = mat('T', hair)
    mk('torso', *taper(0.84, 1.44, (0.11, 0.16 if female else 0.17), (0.1, 0.18 if female else 0.205)), [jacket], bevel=(0.04, 2))
    A = Acc()
    A.add(cyl((0, 0, 1.49), 0.05, 0.12, 'Z', 8), sk)
    A.add(sphere((0.012, 0, 1.63), 0.105, 10, 7, (0.95, 0.85, 1.1)), sk)
    A.add(box((0.105, 0, 1.615), (0.03, 0.028, 0.045)), sk)
    if hat: A.add(sphere((-0.02, 0, 1.685), 0.104, 10, 6, (1.02, 0.92, 0.85)), mat('T', hat))
    else: A.add(sphere((-0.028, 0, 1.675), 0.103, 10, 6, (1.0, 0.92, 0.95)), hr)
    if female and not hat: A.add(box2((-0.13, -0.095, 1.42), (-0.03, 0.095, 1.66)), hr)
    A.obj('head', ang=60)
    return export_model(name, ao_dist=0.25, ao_floor=0.7), {'lamps': [], 'wheels': []}

def build_leg():
    # the shoe is part of the paint, with a near-black tint, so a whole leg is one draw
    reset(); mk('leg', *taper(0.0, -0.8, (0.08, 0.08), (0.058, 0.058)), [mat('P', 0xffffff)], bevel=(0.02, 1))
    mk('shoe', *box2((-0.065, -0.052, -0.885), (0.15, 0.052, -0.795)), [mat('P', 0x161616)], bevel=(0.02, 1))
    return export_model('leg', ao_dist=0.15, ao_floor=0.75), {}

def build_arm():
    reset(); mk('arm', *taper(0.0, -0.52, (0.058, 0.058), (0.044, 0.044)), [mat('P', 0xffffff)], bevel=(0.015, 1))
    mk('hand', *box2((-0.04, -0.03, -0.64), (0.04, 0.03, -0.51)), [mat('T', SKIN[0])], bevel=(0.015, 1))
    return export_model('arm', ao_dist=0.15, ao_floor=0.75), {}

def build_bike():
    """City bike; the frame takes the instance colour. Rear axle x -0.53, front 0.53, crank at (-0.05, 0.30)."""
    reset(); frame = mat('P', 0xffffff); blk = mat('T', 0x18191b); alu = mat('T', 0xb8bcc1); spk = mat('T', 0x9ca0a5)
    W = Acc()
    for xa in (-0.53, 0.53):
        W.add(revolve([(0.31, -0.017), (0.34, -0.017), (0.34, 0.017), (0.31, 0.017), (0.31, -0.017)], 14, (xa, 0, 0.34)), blk)
        W.add(revolve([(0.29, 0.0), (0.31, -0.012), (0.31, 0.012), (0.29, 0.0)], 14, (xa, 0, 0.34)), mat('T', 0x6e7277))
        for k in range(3):
            a = PI * k / 3 + 0.3; d = Vector((math.cos(a), 0, math.sin(a))) * 0.285
            W.add(beam((xa - d.x, 0, 0.34 - d.z), (xa + d.x, 0, 0.34 + d.z), 0.008, 0.008), spk)
        W.add(cyl((xa, 0, 0.34), 0.03, 0.1, 'Y', 8), alu)
        W.add(annulus((xa, 0, 0.34), 0.36, 0.372, 0.25, 2.3 if xa < 0 else 2.6, 6, -0.03, 0.03), mat('T', 0x8c9096))
    W.obj('wheels', ang=50)
    F = Acc(); t = 0.036
    for (p0, p1) in (((-0.05, 0, 0.30), (-0.21, 0, 0.88)), ((-0.20, 0, 0.84), (0.40, 0, 0.88)), ((-0.05, 0, 0.30), (0.42, 0, 0.76)),
                     ((0.40, 0, 0.92), (0.44, 0, 0.70)), ((0.44, 0, 0.72), (0.53, 0, 0.34))):
        F.add(beam(p0, p1, t, t), frame)
    for s in (1, -1):
        F.add(beam((-0.05, s * 0.04, 0.30), (-0.53, s * 0.04, 0.34), 0.025, 0.025), frame)
        F.add(beam((-0.2, s * 0.03, 0.85), (-0.53, s * 0.04, 0.34), 0.022, 0.022), frame)
    F.obj('frame', ang=50)
    T = Acc()
    T.add(beam((-0.21, 0, 0.88), (-0.25, 0, 0.94), 0.025, 0.025), alu)
    T.add(box((-0.25, 0, 0.955), (0.25, 0.14, 0.05)), blk)
    T.add(beam((0.40, 0, 0.92), (0.36, 0, 1.05), 0.03, 0.03), alu)
    T.add(beam((0.36, -0.28, 1.05), (0.36, 0.28, 1.05), 0.025, 0.025), alu)
    for s in (1, -1): T.add(box((0.36, s * 0.25, 1.05), (0.04, 0.09, 0.04)), blk)
    T.add(cyl((-0.05, 0.05, 0.30), 0.09, 0.012, 'Y', 12), alu)
    T.add(box2((-0.56, -0.09, 0.66), (-0.3, 0.09, 0.69)), alu)                       # rack
    T.obj('parts', ang=50)
    return export_model('bike', ao_dist=0.2, ao_floor=0.75), {}

def build_rider():
    """Upper body of a cyclist (the legs are drawn as separate thigh/shin models that pedal)."""
    reset(); jacket = mat('P', 0xffffff); sk = mat('T', SKIN[0])
    A = Acc()
    A.add(beam((-0.25, 0, 0.98), (0.06, 0, 1.47), 0.17, 0.3), jacket)
    for s in (1, -1): A.add(beam((0.05, s * 0.18, 1.43), (0.35, s * 0.25, 1.07), 0.075, 0.075), jacket)
    A.obj('torso', bevel=(0.03, 1))
    H = Acc()
    for s in (1, -1): H.add(box((0.36, s * 0.25, 1.07), (0.07, 0.06, 0.07)), sk)
    H.add(cyl((0.1, 0, 1.52), 0.048, 0.1, 'Z', 8), sk)
    H.add(sphere((0.14, 0, 1.62), 0.1, 10, 7, (0.95, 0.85, 1.08)), sk)
    H.add(sphere((0.12, 0, 1.675), 0.112, 10, 6, (1.15, 0.92, 0.72)), mat('T', 0x2f4257))      # helmet
    H.obj('head', ang=60)
    return export_model('rider', ao_dist=0.25, ao_floor=0.7), {}

def build_limbs():
    reset(); mk('thigh', *taper(0.0, -0.45, (0.075, 0.07), (0.06, 0.058)), [mat('P', 0xffffff)], bevel=(0.015, 1))
    t = export_model('thigh', ao_dist=0.1, ao_floor=0.8)
    reset(); mk('shin', *taper(0.0, -0.42, (0.055, 0.052), (0.045, 0.045)), [mat('P', 0xffffff)], bevel=(0.012, 1))
    mk('shoe', *box2((-0.06, -0.048, -0.48), (0.13, 0.048, -0.41)), [mat('P', 0x161616)], bevel=(0.015, 1))
    s = export_model('shin', ao_dist=0.1, ao_floor=0.8)
    return t, s

# ------------------------------------------------------------------ main
os.makedirs(os.path.join(ROOT, 'models'), exist_ok=True)
META = {}
def car_set(name, spec, **kw):
    _, META[name] = build_car(name, spec, **kw)
    _, META[name + '_lo'] = build_car(name + '_lo', spec, lo=True, **kw)

car_set('hatch', HATCH); car_set('estate', ESTATE); car_set('suv', SUV); car_set('van', VAN)
PANEL = dict(VAN); PANEL['win'] = VAN['win'][:1]
_, META['vanp'] = build_car('vanp', PANEL)
POL = dict(ESTATE); POL['extra'] = police_extra
_, META['police'] = build_car('police', POL, livery={'low': 0x1d4a9a, 'up': 0xd3d7db})
_, META['dvan'] = build_car('dvan', BIGVAN)
RTW = dict(BIGVAN); RTW['extra'] = rtw_extra
_, META['rtw'] = build_car('rtw', RTW)
build_wheel('wheel', 0.316, 0.205, 22, True)
build_wheel('wheelT', 0.5, 0.3, 20, True, 0xc4c7cb, steel=True)
_, META['bus'] = build_bus(); _, META['cab'] = build_cab(); _, META['box'] = build_boxbody()
_, META['digger'] = build_digger(); _, META['barrier'] = build_barrier('barrier', 2.3); _, META['barrierS'] = build_barrier('barrierS', 1.0)
_, META['heap'] = build_heap()
_, META['pedA'] = build_ped('pedA', SKIN[0], 0x3b2a1e); _, META['pedB'] = build_ped('pedB', SKIN[0], 0xb08a52, female=True)
_, META['pedC'] = build_ped('pedC', SKIN[2], 0x161210); _, META['pedD'] = build_ped('pedD', SKIN[1], 0x2a1d16, female=True, hat=0x7a2a30)
build_leg(); build_arm(); build_bike(); build_rider(); build_limbs()

out = {}
for fn in sorted(os.listdir(os.path.join(ROOT, 'models'))):
    if fn.startswith('traffic_') and fn.endswith('.glb'):
        with open(os.path.join(ROOT, 'models', fn), 'rb') as f: out[fn[8:-4]] = base64.b64encode(f.read()).decode()
with open(os.path.join(ROOT, 'js', 'data', 'models_traffic.js'), 'w') as f:
    f.write("'use strict';\n// Traffic models built by tools/build_traffic.py (Blender), embedded so the page also works from a file\n")
    f.write("const MODELS_TRAFFIC = {\n" + ''.join("  %s: '%s',\n" % (k, v) for k, v in out.items()) + "};\n")
    f.write("// Lamp boxes [role, x, y, z, sx, sy, sz], wheel centres [x, y, z] and roof [x, height], simulator frame\n")
    f.write("const MODELS_TRAFFIC_META = " + json.dumps(META, separators=(',', ':')) + ";\n")
print('TOTAL base64 bytes', sum(len(v) for v in out.values()))
