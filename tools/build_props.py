"""Builds the street props and trees in Blender and writes js/data/models_props.js.
Run:  blender -b --python tools/build_props.py

Every prop is low-poly game geometry with its colour and ambient occlusion baked into the
vertex colours, so the simulator can draw thousands of them with one InstancedMesh per prop
and plain Lambert materials (no textures in the files; leaf, bark and poster textures are
painted at runtime in js/render/scenery.js).

Axes while modelling: Z up, the prop's front (the side that faces the road) points to -Y,
its width runs along X. The glTF exporter turns that into the simulator's frame (y up, front +z).
Trees: wood and leaf cards are separate meshes (<name>_wood, <name>_leaf). Leaf cards carry
UVs into a 4 x 2 leaf atlas (see LEAF_REGION) and are drawn alpha-tested."""
import bpy, bmesh, math, os, base64, random
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UP = Vector((0, 0, 1))

def lin(h):
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return Vector((c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255)))

# ------------------------------------------------------------------ mesh kit
class MB:
    """Collects faces with a colour and optional UVs per corner, then becomes a Blender mesh."""
    def __init__(s): s.V = []; s.F = []
    def vert(s, p): s.V.append(Vector(p)); return len(s.V) - 1
    def face(s, idx, col, uv=None, smooth=False):
        s.F.append((list(idx), uv, col if isinstance(col, list) else [Vector(col)] * len(idx), smooth))
    def quad(s, a, b, c, d, col, uv=None, smooth=False):
        s.face([s.vert(a), s.vert(b), s.vert(c), s.vert(d)], col, uv, smooth)
    def box(s, c, size, col, rz=0.0, top=None, uvs=None):
        """Axis box centred at c (size = full extents), turned rz around Z."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2; R = Matrix.Rotation(rz, 3, 'Z'); C = Vector(c)
        P = [C + R @ Vector((x, y, z)) for z in (-hz, hz) for y in (-hy, hy) for x in (-hx, hx)]
        I = [s.vert(p) for p in P]
        faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for k, f in enumerate(faces):
            s.face([I[i] for i in f], top if (top is not None and k == 1) else col)
    def beam(s, a, b, t, col, t2=None):
        """Square-section bar from a to b."""
        a, b = Vector(a), Vector(b); d = b - a; L = d.length; q = d.to_track_quat('Z', 'Y'); t2 = t2 or t
        P = [a + q @ Vector((x, y, z)) for z in (0, L) for y in (-t2 / 2, t2 / 2) for x in (-t / 2, t / 2)]
        I = [s.vert(p) for p in P]
        for f in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]: s.face([I[i] for i in f], col)
    def tube(s, pts, radii, sides, col, smooth=True, cap0=False, cap1=False, uvlen=1.0, colfn=None):
        """Generalised cylinder along a polyline, frames carried along by parallel transport."""
        pts = [Vector(p) for p in pts]; n = len(pts)
        T = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
        N = T[0].orthogonal().normalized(); rings = []; acc = 0.0; vv = []
        for i in range(n):
            if i:
                r = T[i - 1].rotation_difference(T[i]); N = (r @ N).normalized(); acc += (pts[i] - pts[i - 1]).length
            B = T[i].cross(N); ring = []
            for k in range(sides + 1):
                a = 2 * math.pi * k / sides
                ring.append(s.vert(pts[i] + (N * math.cos(a) + B * math.sin(a)) * radii[i]))
            rings.append(ring); vv.append(acc / uvlen)
        for i in range(n - 1):
            for k in range(sides):
                c = colfn(i, k) if colfn else col
                s.face([rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]], c,
                       [(k / sides, vv[i]), ((k + 1) / sides, vv[i]), ((k + 1) / sides, vv[i + 1]), (k / sides, vv[i + 1])], smooth)
        if cap0: s.face(list(reversed(rings[0][:sides])), col)
        if cap1: s.face(rings[-1][:sides], col)
    def cyl(s, p0, p1, r0, r1, sides, col, caps=True, smooth=True):
        s.tube([p0, p1], [r0, r1], sides, col, smooth, caps, caps)
    def disc(s, c, r, normal, sides, col):
        c = Vector(c); n = Vector(normal).normalized(); u = n.orthogonal().normalized(); v = n.cross(u)
        s.face([s.vert(c + (u * math.cos(2 * math.pi * k / sides) + v * math.sin(2 * math.pi * k / sides)) * r) for k in range(sides)], col)
    def card(s, c, u, v, col, uvr):
        """Quad centred at c with half-axes u, v, mapped to the UV rectangle uvr = (u0, v0, u1, v1)."""
        c = Vector(c); u0, v0, u1, v1 = uvr
        s.quad(c - u - v, c + u - v, c + u + v, c - u + v, col, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    def build(s, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in s.V], [], [f[0] for f in s.F]); me.update()
        uvl = me.uv_layers.new(name='UVMap'); col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for pi, p in enumerate(me.polygons):
            idx, uv, cl, sm = s.F[pi]; p.use_smooth = sm
            for j, li in enumerate(p.loop_indices):
                uvl.data[li].uv = uv[j] if uv else (0.0, 0.0)
                c = cl[j]; col.data[li].color = (c[0], c[1], c[2], 1.0)
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
        return o

def bake_ao(o, rays=20, dist=1.2, floor=0.35, ground=True, power=1.2):
    """Ambient occlusion into the vertex colours: how much of the hemisphere above each corner
    is blocked by the prop itself and by the ground."""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    verts = [v.co.copy() for v in bm.verts]; polys = [[v.index for v in f.verts] for f in bm.faces]
    if ground:
        b = len(verts); verts += [Vector((-60, -60, -0.002)), Vector((60, -60, -0.002)), Vector((60, 60, -0.002)), Vector((-60, 60, -0.002))]; polys.append([b, b + 1, b + 2, b + 3])
    tree = BVHTree.FromPolygons(verts, polys)
    rnd = random.Random(7); dirs = []
    while len(dirs) < rays:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.05 < v.length <= 1: dirs.append(v.normalized())
    col = me.color_attributes['Col']; cache = {}
    for f in bm.faces:
        for lp in f.loops:
            n = (lp.vert.normal * 0.5 + f.normal * 0.5).normalized()
            key = (lp.vert.index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in cache:
                p = lp.vert.co + n * 0.006; hit = tot = 0.0
                for d in dirs:
                    w = d.dot(n)
                    if w <= 0: d = -d; w = -w
                    tot += w; r = tree.ray_cast(p, d, dist)
                    if r[0] is not None: hit += w * (1 - r[3] / dist)
                cache[key] = floor + (1 - floor) * (1 - hit / tot) ** power
            k = cache[key]; c = col.data[lp.index].color
            col.data[lp.index].color = (c[0] * k, c[1] * k, c[2] * k, 1.0)
    bm.free()

def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False,
              export_materials='NONE', export_normals=True, export_texcoords=True)
    for extra in (dict(export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True), dict(export_colors=True), dict()):
        try:
            bpy.ops.export_scene.gltf(**kw, **extra); return
        except TypeError: continue

# ------------------------------------------------------------------ trees
# Leaf atlas in js/render/scenery.js: 4 x 2 cells of 256 px; V runs up (Blender convention).
def LEAF_REGION(i):
    cx, cy = i % 4, 1 - i // 4
    return (cx / 4 + 0.004, cy / 2 + 0.008, (cx + 1) / 4 - 0.004, (cy + 1) / 2 - 0.008)

SPECIES = {
    # height, trunk radius, crown base (fraction), crown radius, branch elevation, droop, primaries, card size, region, bark colour, leaf tint
    'linde':    dict(H=15.0, R=0.30, base=0.26, CR=4.8, elev=0.95, droop=0.10, n1=7, n2=3, card=3.0, reg=0, bark=0x6b5e52, tint=0xffffff, shape='ovate', shell=46, core=0.5),
    'birke':    dict(H=14.0, R=0.17, base=0.25, CR=3.0, elev=1.05, droop=0.55, n1=8, n2=3, card=2.0, reg=1, bark=0xe9e6df, tint=0xffffff, shape='narrow', shell=34),
    'kastanie': dict(H=12.5, R=0.40, base=0.24, CR=5.8, elev=0.62, droop=0.18, n1=7, n2=3, card=3.4, reg=2, bark=0x5a4c42, tint=0xffffff, shape='dome', shell=50, core=0.52),
    'saeule':   dict(H=10.0, R=0.17, base=0.36, CR=1.7, elev=1.32, droop=0.0, n1=8, n2=2, card=1.9, reg=0, bark=0x77695b, tint=0xf0fff0, shape='column', shell=26, core=0.55),
}

def envelope(shape, h):
    """Crown radius (0..1) at normalised crown height h."""
    h = max(0.0, min(1.0, h))
    if shape == 'ovate': return math.sin(math.pi * h ** 0.75) ** 0.8
    if shape == 'dome': return math.sqrt(max(0.0, 1 - ((h - 0.32) / 0.68) ** 2)) if h > 0.32 else 0.75 + 0.25 * h / 0.32
    if shape == 'narrow': return math.sin(math.pi * h ** 0.65) ** 0.9
    return 0.55 + 0.45 * math.sin(math.pi * h)  # column

def deciduous(name, sp, seed):
    rnd = random.Random(seed); P = SPECIES[sp]; H = P['H'] * rnd.uniform(0.92, 1.08)
    wood, wood1, leaf = MB(), MB(), MB()
    bark = lin(P['bark']); reg = LEAF_REGION(P['reg']); c0 = P['base'] * H; ch = H - c0
    centre = Vector((0, 0, c0 + ch * 0.5))
    def bark_col(i, k, n):  # darker at the foot; birch gets black lenticel marks
        k0 = 0.62 + 0.38 * min(1.0, i / max(1, n - 1) + 0.25)
        c = bark * k0
        if sp == 'birke' and rnd.random() < 0.22: c = Vector((0.03, 0.03, 0.03))
        return c
    # Trunk: slight lean and wobble, runs into the crown
    lean = Vector((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), 1)).normalized()
    nt = 7; tp = []; tr = []
    top = H * (0.80 if sp != 'saeule' else 0.92)
    for i in range(nt):
        t = i / (nt - 1); z = top * t
        tp.append(Vector((lean.x * z + rnd.uniform(-0.05, 0.05) * t, lean.y * z + rnd.uniform(-0.05, 0.05) * t, z)))
        tr.append(P['R'] * (1.35 - 0.95 * t ** 0.8) if i else P['R'] * 1.55)
    for m in (wood, wood1): m.tube(tp, tr, 7, None, colfn=lambda i, k: bark_col(i, k, nt), uvlen=1.2)
    tips = []
    def branch(m_list, p0, d, L, r, level, nseg):
        pts = [p0]; rad = [r]; p = p0.copy(); dd = d.copy()
        for j in range(1, nseg + 1):
            dd = (dd + Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.25), rnd.uniform(-0.12, 0.12))) - UP * P['droop'] * (0.6 if level == 1 else 1.0) / nseg).normalized()
            p = p + dd * (L / nseg)
            # Keep the wood inside the crown: no bare twigs poking out of the leaves
            hh = (p.z - c0) / ch; lim = max(0.35, P['CR'] * envelope(P['shape'], hh) * 0.82); rr0 = math.hypot(p.x, p.y)
            if rr0 > lim: p.x *= lim / rr0; p.y *= lim / rr0
            if p.z > c0 + ch * 0.93: p.z = c0 + ch * 0.93
            pts.append(p.copy()); rad.append(r * (1 - 0.85 * j / nseg) + 0.012)
        for m in m_list: m.tube(pts, rad, 5 if level == 1 else 3, None, colfn=lambda i, k: bark * (0.75 + 0.2 * i / nseg) if sp != 'birke' else (bark * 0.9 if level == 1 else Vector((0.12, 0.1, 0.09))), uvlen=1.2)
        return pts
    n1 = P['n1']; ga = rnd.uniform(0, 6.28)
    for i in range(n1):
        t = (i + rnd.uniform(0.1, 0.9)) / n1; z = c0 + ch * 0.62 * t ** 0.9
        az = ga + i * 2.39996 + rnd.uniform(-0.3, 0.3)
        hcrown = (z - c0) / ch; reach = P['CR'] * envelope(P['shape'], hcrown + 0.25) * rnd.uniform(0.85, 1.1)
        el = P['elev'] * rnd.uniform(0.85, 1.15) * (1 + 0.35 * t)
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))).normalized()
        L = max(1.2, reach / max(0.35, math.cos(el)) * 0.8)
        p0 = Vector((lean.x * z, lean.y * z, z))
        pts = branch([wood, wood1], p0, d, L, P['R'] * 0.55 * (1 - 0.4 * t), 1, 4)
        tips.append(pts[-1])
        for j in range(P['n2']):
            u = rnd.uniform(0.35, 0.92); k = int(u * (len(pts) - 1)); q = pts[k].lerp(pts[min(k + 1, len(pts) - 1)], 0.5)
            side = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.2, 0.9)))
            d2 = (d + side.normalized() * 0.9).normalized()
            p2 = branch([wood], q, d2, L * rnd.uniform(0.35, 0.55), P['R'] * 0.2, 2, 2)
            tips.append(p2[-1])
    tips.append(tp[-1] + Vector((0, 0, ch * 0.25)))
    # Fill the crown: clusters on the outer shell of the envelope so it reads as one mass, a few inside
    for i in range(P.get('shell', 40)):
        h = (i + rnd.uniform(0.2, 0.8)) / P.get('shell', 40) * 0.9 + 0.08; a = i * 2.39996 + rnd.uniform(-0.3, 0.3)
        rr = P['CR'] * envelope(P['shape'], h) * rnd.uniform(0.72, 0.98)
        tips.append(Vector((math.cos(a) * rr, math.sin(a) * rr, c0 + ch * h)))
    for i in range(10):
        h = rnd.uniform(0.25, 0.8); a = rnd.uniform(0, 6.28); rr = P['CR'] * envelope(P['shape'], h) * rnd.uniform(0.3, 0.6)
        tips.append(Vector((math.cos(a) * rr, math.sin(a) * rr, c0 + ch * h)))
    # Dense species get a dark inner core so the crown does not look see-through in the middle
    if P.get('core'):
        core = lin(0x2b4523); rings = 6
        for m in (wood, wood1):
            pts = []; rad = []
            for j in range(rings + 1):
                h = 0.12 + 0.8 * j / rings; pts.append((0, 0, c0 + ch * h)); rad.append(max(0.05, P['CR'] * envelope(P['shape'], h) * P['core']))
            m.tube(pts, rad, 7, core, cap0=True, cap1=True, uvlen=3.0)
    # No lone clusters on sticks: pull every cluster back inside the crown envelope
    for i, q in enumerate(tips):
        h = (q.z - c0) / ch; lim = P['CR'] * envelope(P['shape'], h) * 1.02 + 0.3; r = math.hypot(q.x, q.y)
        if r > lim: tips[i] = Vector((q.x * lim / r, q.y * lim / r, q.z))
        if q.z > H * 1.02: tips[i].z = H * 1.02
    # Leaf clusters: crossed cards facing mostly sideways, one flatter card for cover from below
    tint = lin(P['tint']); cs = P['card']
    for q in tips:
        out = (q - centre); out.z *= 0.6; od = out.length / max(P['CR'], ch / 2); out = out.normalized() if out.length > 1e-3 else UP
        ncard = 3
        for j in range(ncard):
            s = cs * rnd.uniform(0.8, 1.2) / 2
            if j < 2: n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.35, 0.35))).normalized()
            else: n = (UP * 1.5 + out + Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0))).normalized()
            u = n.cross(UP if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized(); v = n.cross(u).normalized()
            if v.z < 0: v = -v
            rot = Quaternion(n, rnd.uniform(-0.6, 0.6)); u = rot @ u; v = rot @ v
            c = q + out * s * 0.25 + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.3)))
            # Inner and lower leaves are darker (self shadowing); a little colour variation per card
            ao = 0.5 + 0.5 * min(1.0, od) ** 0.8; ao *= 0.82 + 0.18 * min(1.0, max(0.0, (c.z - c0) / ch + 0.2))
            var = rnd.uniform(0.88, 1.1); col = Vector((tint.x * ao * var, tint.y * ao * var * rnd.uniform(0.97, 1.03), tint.z * ao * var))
            uvr = reg if rnd.random() < 0.5 else (reg[2], reg[1], reg[0], reg[3])
            leaf.card(c, u * s, v * s, col, uvr)
    return [wood.build(name + '_wood'), wood1.build(name + '_wood1'), leaf.build(name + '_leaf')]

def conifer(name, seed):
    """Fichte: straight trunk, whorls of drooping branch cards that shrink towards the tip."""
    rnd = random.Random(seed); H = 17.0 * rnd.uniform(0.9, 1.1); wood, leaf = MB(), MB()
    bark = lin(0x5c4a3c); reg = LEAF_REGION(3); reg2 = LEAF_REGION(7)
    wood.tube([(0, 0, 0), (0, 0, H * 0.5), (0, 0, H * 0.97)], [0.32, 0.18, 0.03], 6, None, colfn=lambda i, k: bark * (0.7 + 0.3 * i), uvlen=1.2)
    z = 1.6 + rnd.uniform(0, 0.4); wi = 0
    while z < H - 0.6:
        h = z / H; L = 3.3 * (1 - h) ** 0.95 + 0.35; nb = 6 if h < 0.75 else 5; a0 = rnd.uniform(0, 6.28)
        for b in range(nb):
            a = a0 + b * 6.283 / nb + rnd.uniform(-0.25, 0.25); d = Vector((math.cos(a), math.sin(a), 0))
            dr = 0.28 + 0.25 * rnd.random()  # droop
            tip = Vector((0, 0, z)) + d * L + Vector((0, 0, -dr * L))
            mid = Vector((0, 0, z)) + d * (L * 0.5) + Vector((0, 0, -dr * L * 0.3))
            side = d.cross(UP).normalized() * (L * 0.55 + 0.35)
            ao = 0.48 + 0.52 * min(1.0, h * 1.25 + 0.15); var = rnd.uniform(0.9, 1.08); col = Vector((ao * var,) * 3)
            # Two cards in a shallow V so the branch has body from the side
            r = reg if (wi + b) % 2 else reg2
            for sg in (1, -1):
                up = Vector((0, 0, 0.18 * L)) * sg
                o = Vector((0, 0, z)); p1 = mid; c = (o + tip) / 2
                leaf.quad(o - side * 0.15 + up * 0.3, tip - side * 0.25 + up, tip + side * 0.25 + up, o + side * 0.15 + up * 0.3, col,
                          [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])])
        z += 0.55 + rnd.uniform(-0.08, 0.1); wi += 1
    # Dark core cone: the shaded inside of the tree, so it does not look like a skeleton
    pts = []; rad = []
    for j in range(7):
        z2 = 1.4 + (H - 1.8) * j / 6; h = z2 / H; pts.append((0, 0, z2)); rad.append(max(0.05, (3.3 * (1 - h) ** 0.95 + 0.35) * 0.42))
    wood.tube(pts, rad, 8, lin(0x2a3f24), cap0=True, uvlen=3.0)
    # Leader at the top
    c = Vector((0, 0, H - 0.4)); leaf.card(c, Vector((0.35, 0, 0)), Vector((0, 0, 0.7)), Vector((1, 1, 1)), (reg[0], reg[1], reg[2], reg[3]))
    leaf.card(c, Vector((0, 0.35, 0)), Vector((0, 0, 0.7)), Vector((1, 1, 1)), (reg[0], reg[1], reg[2], reg[3]))
    w = wood.build(name + '_wood')
    # The mid LOD reuses the same trunk
    w1 = MB(); w1.tube([(0, 0, 0), (0, 0, H * 0.97)], [0.32, 0.03], 5, bark * 0.8)
    w1.tube(pts, rad, 6, lin(0x2a3f24), cap0=True, uvlen=3.0)
    return [w, w1.build(name + '_wood1'), leaf.build(name + '_leaf')]

# ------------------------------------------------------------------ street furniture
ANTH = lin(0x3f444a); GALV = lin(0x9ea4a8); STEEL = lin(0xb9bec2); DARK = lin(0x1b1d20); WHITE = lin(0xf2f2ee)

def lamp_led():
    m = MB(); H = 8.0
    m.cyl((0, 0, 0), (0, 0, 0.06), 0.17, 0.16, 18, ANTH * 0.8)                 # foot flange
    m.cyl((0, 0, 0.06), (0, 0, 0.5), 0.13, 0.12, 18, ANTH * 0.9)
    m.box((0, -0.123, 0.3), (0.07, 0.012, 0.22), ANTH * 0.7)                  # maintenance door
    m.cyl((0, 0, 0.5), (0, 0, 0.56), 0.125, 0.105, 18, ANTH * 0.85)            # collar
    m.cyl((0, 0, 0.56), (0, 0, H), 0.1, 0.055, 18, ANTH)
    # Short arm tilted up 8 degrees towards the road, slim flat LED head
    a0 = Vector((0, 0, H - 0.05)); a1 = a0 + Vector((0, -1.25, 0.17))
    m.tube([a0, a0 + Vector((0, -0.35, 0.03)), a1], [0.045, 0.04, 0.035], 12, ANTH)
    hc = a1 + Vector((0, -0.32, 0.02)); R = Matrix.Rotation(-0.14, 3, 'X')
    # housing with a chamfered top (two stacked boxes), cooling fins, and the LED panel underneath
    for (dx, dy, dz, sx, sy, sz, col) in ((0, 0, -0.01, 0.34, 0.72, 0.07, ANTH), (0, -0.01, 0.04, 0.28, 0.64, 0.04, ANTH * 1.1), (0, 0.02, -0.05, 0.27, 0.56, 0.02, lin(0xd9dde0)),
                                          (0.09, -0.05, 0.065, 0.015, 0.4, 0.012, ANTH * 0.8), (0, -0.05, 0.065, 0.015, 0.4, 0.012, ANTH * 0.8), (-0.09, -0.05, 0.065, 0.015, 0.4, 0.012, ANTH * 0.8)):
        c = hc + R @ Vector((dx, dy, dz)); m.box(c, (sx, sy, sz), col)
    return m

def lamp_peitsche():
    """Peitschenmast: galvanised pole that bends over into a horizontal tip with the luminaire."""
    m = MB(); H = 9.0; pts = [(0, 0, 0), (0, 0, 3), (0, 0, H - 2.2)]; rad = [0.12, 0.1, 0.075]
    for i in range(1, 9):
        a = i / 8 * math.pi / 2; R = 1.9
        pts.append((0, -R * (1 - math.cos(a)), H - 2.2 + R * math.sin(a))); rad.append(0.075 - 0.025 * i / 8)
    pts.append((0, -1.9 - 0.5, H - 0.3)); rad.append(0.05)
    m.tube(pts, rad, 14, GALV, cap1=True)
    m.cyl((0, 0, 0), (0, 0, 0.35), 0.15, 0.14, 16, GALV * 0.8)
    m.cyl((0, 0, 0.35), (0, 0, 0.4), 0.14, 0.12, 16, GALV * 0.85)
    # Luminaire: flat elongated body with a light bowl underneath
    c = Vector((0, -2.75, H - 0.33))
    m.box(c, (0.36, 0.8, 0.13), lin(0x8d9296)); m.box(c + Vector((0, 0.02, -0.08)), (0.28, 0.62, 0.04), lin(0xe7ebee))
    return m

def lamp_post():
    """Residential post-top luminaire (Tempo-30 streets): slim pole, cylinder head with a cap."""
    m = MB(); H = 4.4
    m.cyl((0, 0, 0), (0, 0, 0.3), 0.1, 0.085, 14, ANTH * 0.85)                 # base sleeve
    m.cyl((0, 0, 0.3), (0, 0, H), 0.07, 0.045, 14, ANTH)
    m.cyl((0, 0, H), (0, 0, H + 0.08), 0.12, 0.12, 20, ANTH)
    m.cyl((0, 0, H + 0.08), (0, 0, H + 0.52), 0.19, 0.19, 20, lin(0xe9ecee))
    for k in range(4):                                                         # slim struts in front of the diffuser
        a = k * math.pi / 2; m.box((0.195 * math.cos(a), 0.195 * math.sin(a), H + 0.3), (0.018, 0.018, 0.44), ANTH, rz=a)
    m.cyl((0, 0, H + 0.52), (0, 0, H + 0.62), 0.25, 0.2, 20, ANTH)
    m.cyl((0, 0, H + 0.62), (0, 0, H + 0.7), 0.1, 0.03, 12, ANTH)
    return m

def shelter():
    """Wartehäuschen: anthracite frame, glass back and sides, flat roof, bench, timetable, lit poster."""
    m = MB(); g = MB(); lit = MB(); W, D, H = 4.0, 1.5, 2.45; fr = lin(0x50565c)
    for x in (-W / 2, W / 2):
        for y in (-D / 2, D / 2): m.box((x, y, H / 2), (0.07, 0.07, H), fr)
    m.box((0, 0.05, H + 0.07), (W + 0.3, D + 0.4, 0.12), lin(0x5a6066), top=lin(0x7c8288))
    m.box((0, -D / 2 - 0.12, H + 0.07), (W + 0.3, 0.04, 0.16), lin(0x2a6fb5))  # blue fascia band
    m.box((0, D / 2, H - 0.05), (W, 0.05, 0.08), fr); m.box((0, D / 2, 0.15), (W, 0.05, 0.06), fr)
    # Glass: back wall and one side (the other side is the poster box)
    gc = lin(0xbcd4dc)
    g.quad((-W / 2, D / 2, 0.18), (W / 2, D / 2, 0.18), (W / 2, D / 2, H - 0.1), (-W / 2, D / 2, H - 0.1), gc)
    g.quad((W / 2, D / 2 - 0.03, 0.18), (W / 2, -D / 2 + 0.05, 0.18), (W / 2, -D / 2 + 0.05, H - 0.1), (W / 2, D / 2 - 0.03, H - 0.1), gc)
    # Dotted safety band on the glass
    for x in range(-9, 10):
        m.box((x * 0.2, D / 2 - 0.004, 1.45), (0.07, 0.004, 0.07), WHITE)
    # City-Light poster box at the left side, lit from inside
    m.box((-W / 2, 0, 1.2), (0.16, D - 0.05, 2.2), fr)
    for sx in (-1, 1):
        lit.quad((-W / 2 + sx * 0.085, D / 2 - 0.15, 0.25) if sx < 0 else (-W / 2 + 0.085, -D / 2 + 0.15, 0.25),
                 (-W / 2 + sx * 0.085, -D / 2 + 0.15, 0.25) if sx < 0 else (-W / 2 + 0.085, D / 2 - 0.15, 0.25),
                 (-W / 2 + sx * 0.085, -D / 2 + 0.15, 2.15) if sx < 0 else (-W / 2 + 0.085, D / 2 - 0.15, 2.15),
                 (-W / 2 + sx * 0.085, D / 2 - 0.15, 2.15) if sx < 0 else (-W / 2 + 0.085, -D / 2 + 0.15, 2.15),
                 WHITE, [(0, 0), (1, 0), (1, 1), (0, 1)])
    # Bench on two brackets, slats facing the road
    for x in (-1.2, 0.6):
        m.box((x, D / 2 - 0.25, 0.25), (0.05, 0.45, 0.5), fr)
    for k in range(3): m.box((-0.3, D / 2 - 0.42 + k * 0.13, 0.48), (2.4, 0.1, 0.035), lin(0xa06a3a))
    # Timetable case on a post at the front right, and a small "H" board up on the roof edge
    m.box((W / 2 + 0.45, -D / 2, 1.0), (0.07, 0.07, 2.0), fr); m.box((W / 2 + 0.45, -D / 2 - 0.05, 1.45), (0.55, 0.05, 0.7), fr)
    m.box((W / 2 + 0.45, -D / 2 - 0.08, 1.45), (0.48, 0.01, 0.62), lin(0xf4f2ea))
    for k in range(8): m.box((W / 2 + 0.45, -D / 2 - 0.09, 1.7 - k * 0.07), (0.38, 0.004, 0.012), lin(0x3a3f45))
    return m, g, lit

def bench():
    m = MB(); wood = lin(0x8a5a32); iron = ANTH
    for x in (-0.75, 0.75):
        m.box((x, 0, 0.21), (0.06, 0.5, 0.42), iron); m.beam((x, 0.18, 0.4), (x, 0.3, 0.86), 0.06, iron, 0.05)
    for k in range(3): m.box((0, -0.18 + k * 0.15, 0.44), (1.9, 0.12, 0.04), wood * (0.95 + 0.05 * k))
    for k in range(2):
        z = 0.6 + k * 0.17; y = 0.22 + k * 0.05; m.box((0, y, z), (1.9, 0.04, 0.12), wood, top=wood * 1.05)
    return m

def bin_():
    m = MB(); orange = lin(0xe0701c)
    m.cyl((0, 0, 0), (0, 0, 1.05), 0.04, 0.04, 6, ANTH)
    m.cyl((0, -0.27, 0.45), (0, -0.27, 1.0), 0.22, 0.24, 12, lin(0x5d636a))
    m.cyl((0, -0.27, 0.82), (0, -0.27, 0.92), 0.245, 0.245, 12, orange)
    m.cyl((0, -0.27, 1.0), (0, -0.27, 1.06), 0.25, 0.12, 12, lin(0x4a5056))
    m.disc((0, -0.27, 1.061), 0.11, (0, 0, 1), 10, DARK)
    return m

def bollard():
    m = MB(); m.cyl((0, 0, 0), (0, 0, 0.9), 0.065, 0.06, 8, ANTH); m.cyl((0, 0, 0.72), (0, 0, 0.8), 0.067, 0.067, 8, lin(0xe8e8e8))
    m.cyl((0, 0, 0.9), (0, 0, 0.95), 0.06, 0.02, 8, ANTH); return m

def bikerack():
    m = MB()
    for x in (-1.0, 0.0, 1.0):
        pts = [(x - 0.35, 0, 0)] + [(x - 0.35 * math.cos(a), 0, 0.62 + 0.18 * math.sin(a)) for a in [i / 6 * math.pi for i in range(7)]] + [(x + 0.35, 0, 0)]
        m.tube(pts, [0.024] * len(pts), 6, STEEL)
        m.beam((x - 0.33, 0, 0.32), (x + 0.33, 0, 0.32), 0.02, STEEL)
    return m

def bicycle():
    """Parked bike, frame white so the instance colour paints it; tyres stay dark."""
    m = MB(); tyre = lin(0x1a1a1a); fr = WHITE; rw = 0.34
    for cx in (-0.52, 0.52):
        pts = [(cx + rw * math.cos(a), 0, rw + rw * math.sin(a)) for a in [i / 14 * 2 * math.pi for i in range(15)]]
        m.tube(pts, [0.022] * 15, 4, tyre)
        m.beam((cx, -0.01, rw), (cx, 0.01, rw), 0.03, STEEL)
    bb = Vector((0, 0, 0.3)); seat = Vector((-0.18, 0, 0.82)); head = Vector((0.4, 0, 0.88)); ra = Vector((-0.52, 0, rw)); fa = Vector((0.52, 0, rw))
    for a, b in ((bb, seat), (bb, head - Vector((0.02, 0, 0.1))), (seat - Vector((0, 0, 0.06)), head - Vector((0, 0, 0.06))), (bb, ra), (seat - Vector((0, 0, 0.05)), ra), (head, fa)):
        m.beam(a, b, 0.035, fr)
    m.beam(seat, seat + Vector((0, 0, 0.1)), 0.02, STEEL); m.box(seat + Vector((-0.02, 0, 0.12)), (0.24, 0.1, 0.05), DARK)
    m.beam(head, head + Vector((-0.06, 0, 0.12)), 0.03, STEEL); m.beam(head + Vector((-0.06, -0.28, 0.12)), head + Vector((-0.06, 0.28, 0.12)), 0.025, DARK)
    m.box((-0.52, 0, 0.62), (0.34, 0.14, 0.02), STEEL)  # rear rack
    return m

def litfass():
    """Litfaßsäule: dark green cast plinth and cornice, posters on the drum (separate textured mesh)."""
    m = MB(); p = MB(); gr = lin(0x2e4a3b); R = 0.62
    m.cyl((0, 0, 0), (0, 0, 0.35), R + 0.08, R + 0.06, 20, gr); m.cyl((0, 0, 0.35), (0, 0, 0.45), R + 0.04, R + 0.02, 20, gr * 1.1)
    m.cyl((0, 0, 2.95), (0, 0, 3.08), R + 0.03, R + 0.1, 20, gr); m.cyl((0, 0, 3.08), (0, 0, 3.2), R + 0.1, R + 0.1, 20, gr * 1.1)
    pts = [(0, 0, 3.2 + 0.55 * math.sin(a)) for a in [0, 0.5, 1.0, 1.4, 1.5707]]; rr = [R + 0.04, R * 0.95, R * 0.65, R * 0.25, 0.02]
    m.tube([(0, 0, 3.2), (0, 0, 3.32), (0, 0, 3.48), (0, 0, 3.62), (0, 0, 3.72)], [R + 0.05, R * 0.92, R * 0.62, R * 0.28, 0.02], 20, gr)
    m.cyl((0, 0, 3.72), (0, 0, 3.95), 0.04, 0.01, 6, lin(0xb08d3a))
    p.tube([(0, 0, 0.45), (0, 0, 2.95)], [R, R], 24, WHITE, uvlen=2.5)
    return m, p

def glass_bin():
    """One Glascontainer (Weiß/Braun/Grün by instance colour): body white, lid and holes dark."""
    m = MB(); W, D, H = 1.35, 1.3, 1.55
    m.box((0, 0, H / 2 + 0.06), (W, D, H), WHITE, top=WHITE * 0.95)
    m.box((0, 0, H + 0.09), (W * 0.9, D * 0.9, 0.08), lin(0x9a9a9a))
    m.box((0, 0, H + 0.2), (0.3, 0.3, 0.2), lin(0x777777))  # lifting knob
    for x in (-0.35, 0.35): m.disc((x, -D / 2 - 0.003, H - 0.25), 0.12, (0, -1, 0), 10, DARK)
    m.box((0, -D / 2 - 0.004, 0.8), (W * 0.8, 0.004, 0.28), lin(0xf4f4f0))  # label plate
    for x in (-0.5, 0.5):
        for y in (-0.45, 0.45): m.box((x, y, 0.03), (0.12, 0.12, 0.06), DARK)
    return m

def fence_jaeger():
    """Jägerzaun: crossed diagonal laths between two posts, 2.5 m bay."""
    m = MB(); w = lin(0x8a6743); L = 2.5; h = 0.95
    for x in (-L / 2, L / 2): m.box((x, 0, h / 2 + 0.05), (0.08, 0.08, h + 0.1), w * 0.85)
    for k in range(-4, 5):
        x = k * 0.32
        for sg in (1, -1):
            a = (x - sg * 0.27, 0.02 * sg, 0.08); b = (x + sg * 0.27, 0.02 * sg, h - 0.02)
            if abs(a[0]) < L / 2 and abs(b[0]) < L / 2: m.beam(a, b, 0.055, w, 0.02)
    for z in (0.28, h - 0.2): m.box((0, 0.045, z), (L, 0.02, 0.05), w * 0.9)
    return m

def fence_metal():
    """Doppelstabmatte: anthracite welded mesh fence, posts every 2.5 m."""
    m = MB(); c = lin(0x33373c); L = 2.5; h = 1.03
    m.box((-L / 2, 0, h / 2 + 0.05), (0.06, 0.06, h + 0.1), c)
    for z in (0.1, 0.12, 0.55, 0.57, h, h + 0.02): m.box((0, 0, z), (L, 0.012, 0.008), c)
    for k in range(25):
        x = -L / 2 + 0.05 + k * 0.1; m.box((x, -0.008, h / 2 + 0.05), (0.008, 0.008, h - 0.04), c)
    return m

def wall_garden():
    m = MB(); c = lin(0xe9e3d6); L = 2.5
    m.box((0, 0, 0.3), (L, 0.24, 0.6), c); m.box((0, 0, 0.63), (L + 0.02, 0.3, 0.06), lin(0xb7b1a6), top=lin(0xc4beb3))
    return m

def hedge():
    """2.5 m of trimmed hedge with a lumpy surface (textured in the simulator with a leaf tile)."""
    m = MB(); rnd = random.Random(5); L, D, H = 2.5, 0.7, 1.25; nx, nz = 6, 3
    g = lin(0xffffff)
    def P(x, y, z):
        n = 1 + 0.07 * math.sin(x * 5.1 + z * 3.3) + 0.05 * math.sin(y * 7 + x * 2.2) + rnd.uniform(-0.03, 0.03)
        return Vector((x, y * n, z * (1 + 0.03 * math.sin(x * 6.3)) if z > 0.1 else z))
    def strip(fn):
        pass
    # front, back, top: grids so the noise shows; UVs in metres
    for sy in (-1, 1):
        for i in range(nx):
            for j in range(nz):
                x0, x1 = -L / 2 + i * L / nx, -L / 2 + (i + 1) * L / nx; z0, z1 = j * H / nz, (j + 1) * H / nz
                q = [P(x0, sy * D / 2, z0), P(x1, sy * D / 2, z0), P(x1, sy * D / 2, z1), P(x0, sy * D / 2, z1)]
                if sy > 0: q = [q[1], q[0], q[3], q[2]]
                ao = [g * (0.55 + 0.45 * min(1, p.z / H + 0.1)) for p in q]
                m.face([m.vert(p) for p in q], ao, [(p.x, p.z) for p in q], True)
    for i in range(nx):
        for j in range(2):
            x0, x1 = -L / 2 + i * L / nx, -L / 2 + (i + 1) * L / nx; y0, y1 = -D / 2 + j * D / 2, -D / 2 + (j + 1) * D / 2
            q = [P(x0, y0, H), P(x1, y0, H), P(x1, y1, H), P(x0, y1, H)]
            m.face([m.vert(p) for p in q], g, [(p.x, p.y) for p in q], True)
    return m

def wheelie_bin():
    m = MB(); W, D, H = 0.58, 0.72, 1.0
    q = [(-W / 2, -D / 2, 0.06), (W / 2, -D / 2, 0.06), (W / 2 + 0.03, -D / 2 - 0.03, H), (-W / 2 - 0.03, -D / 2 - 0.03, H)]
    # tapered body as a box with a slightly wider top
    m.box((0, 0, (H + 0.06) / 2), (W, D, H - 0.06), WHITE)
    m.box((0, -0.02, H + 0.03), (W + 0.06, D + 0.1, 0.06), WHITE * 0.85)
    m.box((0, D / 2 + 0.04, H - 0.05), (W * 0.8, 0.06, 0.05), DARK)
    for x in (-W / 2 + 0.05, W / 2 - 0.05): m.cyl((x, D / 2 - 0.05, 0.1), (x + (0.04 if x > 0 else -0.04), D / 2 - 0.05, 0.1), 0.1, 0.1, 10, DARK)
    return m

def garage():
    """Fertiggarage, 3 x 6 m, flat roof with drip edge, up-and-over door facing the road."""
    m = MB(); W, D, H = 3.0, 6.0, 2.6; wall = WHITE * 0.95; door = lin(0xd8d8d2)
    m.box((0, 0, H / 2), (W, D, H), wall)
    m.box((0, 0, H + 0.05), (W + 0.1, D + 0.1, 0.1), lin(0x9a9a96), top=lin(0x6e6e6a))
    m.box((0, -D / 2 - 0.02, 1.05), (2.45, 0.04, 2.1), door * 0.85)
    for k in range(9): m.box((0, -D / 2 - 0.045, 0.14 + k * 0.23), (2.4, 0.02, 0.09), door)
    m.box((0, -D / 2 - 0.06, 1.0), (0.18, 0.03, 0.06), lin(0x888888))
    return m

def satdish():
    m = MB(); R = 0.4; c = lin(0xe9e9e6)
    rings = [(0.0, 0.0), (0.12, 0.012), (0.24, 0.05), (0.33, 0.09), (R, 0.13)]
    pts = []; n = 14
    for i in range(len(rings) - 1):
        (r0, z0), (r1, z1) = rings[i], rings[i + 1]
        for k in range(n):
            a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            P = lambda r, z, a: Vector((r * math.cos(a), -0.25 - z, 0.55 + r * math.sin(a) * 1.1))
            m.face([m.vert(P(r0, z0, a0)), m.vert(P(r1, z1, a0)), m.vert(P(r1, z1, a1)), m.vert(P(r0, z0, a1))], c, None, True)
            m.face([m.vert(P(r0, z0, a1) + Vector((0, 0.01, 0))), m.vert(P(r1, z1, a1) + Vector((0, 0.01, 0))), m.vert(P(r1, z1, a0) + Vector((0, 0.01, 0))), m.vert(P(r0, z0, a0) + Vector((0, 0.01, 0)))], c * 0.8, None, True)
    m.beam((0, -0.25, 0.1), (0, -0.25, 0.55), 0.04, GALV); m.beam((0, 0, 0.1), (0, -0.25, 0.1), 0.04, GALV); m.box((0, 0, 0.1), (0.12, 0.03, 0.2), GALV)
    m.beam((0, -0.27, 0.15), (0, -0.62, 0.5), 0.02, GALV); m.box((0, -0.64, 0.52), (0.06, 0.08, 0.06), DARK)
    return m

def balcony():
    """Balcony slab with a coloured parapet panel (instance colour) on steel posts, 3 m wide."""
    m = MB(); W, D = 3.0, 1.35; c = WHITE
    m.box((0, -D / 2, 0.09), (W, D, 0.18), lin(0xd6d3cc), top=lin(0xbfbbb3))
    for x in (-W / 2 + 0.03, W / 2 - 0.03):
        m.box((x, -D + 0.03, 0.6), (0.04, 0.04, 0.85), ANTH)
    m.box((0, -D + 0.02, 0.58), (W - 0.04, 0.03, 0.72), c)
    for x in (-W / 2 + 0.02, W / 2 - 0.02): m.box((x, -D / 2, 0.58), (0.03, D - 0.06, 0.72), c)
    m.box((0, -D + 0.02, 1.02), (W, 0.05, 0.04), ANTH)
    return m

def treeguard():
    m = MB()
    m.box((0, 0, 0.005), (1.6, 1.6, 0.01), lin(0x3b3128))
    for k in range(4):
        a = k * math.pi / 2; dx, dy = math.cos(a) * 0.55, math.sin(a) * 0.55; tx, ty = -math.sin(a) * 0.4, math.cos(a) * 0.4
        pts = [(dx - tx, dy - ty, 0), (dx - tx, dy - ty, 0.75), (dx - tx * 0.8, dy - ty * 0.8, 0.85), (dx + tx * 0.8, dy + ty * 0.8, 0.85), (dx + tx, dy + ty, 0.75), (dx + tx, dy + ty, 0)]
        m.tube(pts, [0.025] * 6, 5, ANTH)
    return m

def postbox():
    m = MB(); y = lin(0xf2c200)
    m.box((0, 0, 0.5), (0.08, 0.08, 1.0), ANTH)
    m.box((0, -0.18, 1.05), (0.42, 0.3, 0.56), y, top=y * 0.9)
    m.box((0, -0.335, 1.18), (0.26, 0.01, 0.03), DARK); m.box((0, -0.335, 0.92), (0.3, 0.01, 0.1), lin(0xf4f4f0))
    return m

def cabinet():
    """Grey street cabinet (telecom / power distribution) on the pavement."""
    m = MB(); c = lin(0xc2c0b4)
    m.box((0, 0, 0.62), (0.95, 0.34, 1.24), c, top=c * 0.85); m.box((0, -0.175, 0.62), (0.01, 0.01, 1.1), lin(0x8a897f))
    m.box((0.2, -0.176, 0.8), (0.04, 0.01, 0.12), DARK); m.box((-0.2, -0.176, 0.8), (0.04, 0.01, 0.12), DARK)
    return m

# ------------------------------------------------------------------ compact files
def compact_glb(path, keep_uv):
    """Rewrites the exported GLB small enough to embed: positions as int16 millimetres
    (KHR_mesh_quantization, undone by a node scale of 0.001), UVs as uint16, colours as
    uint8, no normals (the simulator recomputes them), uint16 indices."""
    import json, struct
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n])
    o = 20 + n; bn = struct.unpack('<I', b[o:o + 4])[0]; BIN = b[o + 8:o + 8 + bn]
    def read(ai):
        a = J['accessors'][ai]; bv = J['bufferViews'][a['bufferView']]; comp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        fmt = {5126: 'f', 5123: 'H', 5125: 'I', 5121: 'B'}[a['componentType']]; sz = struct.calcsize(fmt)
        st = bv.get('byteStride', sz * comp); base = bv.get('byteOffset', 0) + a.get('byteOffset', 0); out = []
        for i in range(a['count']):
            out.append(struct.unpack_from('<' + fmt * comp, BIN, base + i * st))
        norm = {5123: 65535.0, 5121: 255.0}.get(a['componentType']) if a.get('normalized') else None
        return [tuple(v / norm for v in t) for t in out] if norm else out
    nb = bytearray(); views = []; accs = []; meshes = []; nodes = []
    def put(data, comp_type, typ, count, stride=None, target=None, normalized=False, minmax=None):
        while len(nb) % 4: nb.append(0)
        bv = {'buffer': 0, 'byteOffset': len(nb), 'byteLength': len(data)}
        if stride: bv['byteStride'] = stride
        if target: bv['target'] = target
        nb.extend(data); views.append(bv)
        a = {'bufferView': len(views) - 1, 'componentType': comp_type, 'count': count, 'type': typ}
        if normalized: a['normalized'] = True
        if minmax: a['min'], a['max'] = minmax
        accs.append(a); return len(accs) - 1
    for nd in J['nodes']:
        if 'mesh' not in nd: continue
        me = J['meshes'][nd['mesh']]; pr = me['primitives'][0]; at = pr['attributes']; name = me['name']
        P = read(at['POSITION']); I = [t[0] for t in read(pr['indices'])]
        C = read(at['COLOR_0']) if 'COLOR_0' in at else [(1, 1, 1, 1)] * len(P)
        q = [tuple(max(-32767, min(32767, round(c * 1000))) for c in p) for p in P]
        pos = b''.join(struct.pack('<hhhh', *v, 0) for v in q)
        mn = [min(v[k] for v in q) for k in range(3)]; mx = [max(v[k] for v in q) for k in range(3)]
        A = {'POSITION': put(pos, 5122, 'VEC3', len(P), 8, 34962, False, (mn, mx))}
        def lin2s(c):
            c = max(0.0, min(1.0, c)); return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
        # Colours stored sRGB-encoded in 8 bits (enough precision in the darks); the loader decodes them
        A['COLOR_0'] = put(b''.join(struct.pack('<BBBB', *[round(lin2s(c[k]) * 255) for k in range(3)], 255) for c in C), 5121, 'VEC4', len(P), 4, 34962, True)
        if keep_uv(name):
            T = read(at['TEXCOORD_0'])
            A['TEXCOORD_0'] = put(b''.join(struct.pack('<HH', *[max(0, min(65535, round(c * 65535))) for c in t]) if max(t) <= 1.0 and min(t) >= 0.0 else b'' for t in T) if all(0 <= c <= 1 for t in T for c in t) else b''.join(struct.pack('<ff', *t) for t in T), 5123 if all(0 <= c <= 1 for t in T for c in t) else 5126, 'VEC2', len(P), None, 34962, all(0 <= c <= 1 for t in T for c in t))
        ii = put(b''.join(struct.pack('<H', i) for i in I), 5123, 'SCALAR', len(I), None, 34963)
        meshes.append({'name': name, 'primitives': [{'attributes': A, 'indices': ii}]})
        nodes.append({'name': name, 'mesh': len(meshes) - 1, 'scale': [0.001, 0.001, 0.001]})
    while len(nb) % 4: nb.append(0)
    J2 = {'asset': {'version': '2.0', 'generator': 'tools/build_props.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
          'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(nb)}]}
    js = json.dumps(J2, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(nb)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(nb), 0x004E4942) + bytes(nb)
    open(path, 'wb').write(out)

# ------------------------------------------------------------------ build
def run():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(os.path.join(ROOT, 'models'), exist_ok=True)
    trees = []
    for sp, seeds in (('linde', (11, 12)), ('birke', (21, 22)), ('kastanie', (31, 32)), ('saeule', (41,))):
        for k, sd in enumerate(seeds): trees += deciduous('%s%d' % (sp, k), sp, sd)
    for k, sd in enumerate((51, 52)): trees += conifer('fichte%d' % k, sd)
    export(os.path.join(ROOT, 'models', 'props_trees.glb'), trees)
    compact_glb(os.path.join(ROOT, 'models', 'props_trees.glb'), lambda n: True)
    for o in trees: bpy.data.objects.remove(o)
    street = []
    def add(name, mb, ao=True, **kw):
        o = mb.build(name)
        if ao: bake_ao(o, **kw)
        street.append(o)
    add('lamp_led', lamp_led(), dist=0.6); add('lamp_peitsche', lamp_peitsche(), dist=0.6); add('lamp_post', lamp_post(), dist=0.5)
    s, g, l = shelter(); add('shelter', s, dist=1.5); add('shelter_glass', g, False); add('shelter_lit', l, False)
    add('bench', bench(), dist=0.6); add('bin', bin_(), dist=0.5); add('bollard', bollard(), dist=0.4); add('bikerack', bikerack(), dist=0.5)
    add('bicycle', bicycle(), False)
    a, b = litfass(); add('litfass', a, dist=0.8); add('litfass_poster', b, dist=0.6)
    add('glassbin', glass_bin(), dist=0.9); add('fence_jaeger', fence_jaeger(), dist=0.4); add('fence_metal', fence_metal(), False)
    add('wall_garden', wall_garden(), dist=0.5); add('hedge', hedge(), dist=0.8, floor=0.5); add('wheeliebin', wheelie_bin(), dist=0.5)
    add('garage', garage(), dist=1.8); add('satdish', satdish(), dist=0.4); add('balcony', balcony(), dist=0.8, ground=False)
    add('treeguard', treeguard(), dist=0.5); add('postbox', postbox(), dist=0.5); add('cabinet', cabinet(), dist=0.6)
    export(os.path.join(ROOT, 'models', 'props_street.glb'), street)
    compact_glb(os.path.join(ROOT, 'models', 'props_street.glb'), lambda n: n in ('litfass_poster', 'hedge', 'shelter_lit'))
    out = {}
    for n in ('trees', 'street'):
        with open(os.path.join(ROOT, 'models', 'props_' + n + '.glb'), 'rb') as f: out[n] = base64.b64encode(f.read()).decode()
    with open(os.path.join(ROOT, 'js', 'data', 'models_props.js'), 'w') as f:
        f.write("// Street props and trees built by tools/build_props.py (Blender), embedded as GLB (ES module)\nexport const MODELS_PROPS = {\n" + ''.join("  %s: '%s',\n" % (k, v) for k, v in out.items()) + "};\n")
    print('MODELS_PROPS', {k: len(v) for k, v in out.items()})

run()
