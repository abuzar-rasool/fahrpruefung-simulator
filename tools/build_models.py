"""Builds the car interior and the traffic car body in Blender and writes js/data/models.js.
Run:  blender -b --python tools/build_models.py

Axes while modelling: X = forward, Y = left, Z = up, origin at the rear axle on the ground.
The glTF exporter turns that into the simulator's frame (x forward, y up, z right)."""
import bpy, bmesh, math, os, base64, random
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
random.seed(4)

def lin(h):
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))

def material(name, hexcol, rough=0.75, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin(hexcol), 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m

def finish(o, mat, bevel=0.0, subd=0, segs=3):
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = segs; md.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier='bev')
    if subd:
        md = o.modifiers.new('sub', 'SUBSURF'); md.levels = subd
        bpy.ops.object.modifier_apply(modifier='sub')
    o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    o.select_set(False)
    return o

def box(size, loc, mat, bevel=0.015, rot=(0, 0, 0), subd=0, segs=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = size
    return finish(o, mat, bevel, subd, segs)

def beam(p0, p1, tx, ty, mat, bevel=0.012):
    a, b = Vector(p0), Vector(p1); d = b - a
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    o = bpy.context.object; o.scale = (tx, ty, d.length); o.rotation_euler = d.to_track_quat('Z', 'X').to_euler()
    return finish(o, mat, bevel)

def cyl(r, depth, loc, mat, rot=(0, 0, 0), verts=24):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    return finish(bpy.context.object, mat, 0.004, 0, 2)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.data.name = name; o.select_set(False)
    return o

def bake_ao(o, rays=24, dist=0.55, floor=0.32):
    """Soft contact shading stored as vertex colours: how much of the hemisphere above each
    corner is blocked by nearby geometry."""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    dirs = []
    while len(dirs) < rays:
        v = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
        if 0.05 < v.length <= 1: dirs.append(v.normalized())
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    cache = {}
    for f in bm.faces:
        for lp in f.loops:
            n = (lp.vert.normal * 0.6 + f.normal * 0.4).normalized(); key = (lp.vert.index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
            if key not in cache:
                p = lp.vert.co + n * 0.004; hit = 0.0; tot = 0.0
                for d in dirs:
                    w = d.dot(n)
                    if w <= 0: d = -d; w = -w
                    tot += w
                    r = tree.ray_cast(p, d, dist)
                    if r[0] is not None: hit += w * (1 - r[3] / dist)
                cache[key] = floor + (1 - floor) * (1 - hit / tot) ** 1.3
            a = cache[key]; col.data[lp.index].color = (a, a, a, 1)
    bm.free(); me.color_attributes.active_color = col
    try: me.color_attributes.render_color_index = me.color_attributes.find('Col')
    except Exception: pass

def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False)
    for extra in (dict(export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True), dict()):
        try:
            bpy.ops.export_scene.gltf(**kw, **extra); return
        except TypeError: continue

# ------------------------------------------------------------------ interior
def build_cockpit():
    """The player's interior lives in tools/cockpit.py (modelled and texture-baked there)."""
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import cockpit
    cockpit.build(ROOT)

# ------------------------------------------------------------------ traffic car
def build_car():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    paint = material('CarPaint', 0xffffff, 0.35, 0.3); glass = material('CarGlass', 0x10171c, 0.08)
    # Top-of-body height along the length (0 = rear bumper, 1 = front bumper), for a hatchback
    prof = [(0.0, 0.9), (0.03, 1.0), (0.1, 1.2), (0.2, 1.4), (0.36, 1.45), (0.5, 1.44), (0.62, 1.33), (0.74, 0.98), (0.86, 0.9), (0.96, 0.84), (1.0, 0.76)]
    def top(u):
        for (a, za), (b, zb) in zip(prof, prof[1:]):
            if a <= u <= b:
                t = (u - a) / (b - a); t = t * t * (3 - 2 * t); return za + (zb - za) * t
        return prof[-1][1]
    N, M, z0 = 34, 24, 0.22
    bm = bmesh.new(); rings = []
    for i in range(N + 1):
        u = i / N; zt = top(u); end = min(u, 1 - u)
        wh = 0.5 * (1 - 0.13 * max(0, 1 - end / 0.08) ** 2)          # body narrows into the bumpers
        ring = []
        for k in range(M):
            a = 2 * math.pi * k / M; c, s = math.cos(a), math.sin(a)
            y = wh * math.copysign(abs(c) ** 0.22, c); z = (z0 + zt) / 2 + (zt - z0) / 2 * math.copysign(abs(s) ** (0.5 if s > 0 else 0.28), s)
            if z > 0.94: y *= 1 - 0.26 * min(1, (z - 0.94) / 0.5)        # cabin leans inwards above the waistline
            ring.append(bm.verts.new((u - 0.5, y, z)))
        rings.append(ring)
    gl = []
    for i in range(N):
        for k in range(M):
            f = bm.faces.new((rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % M], rings[i][(k + 1) % M]))
            u = (i + 0.5) / N; c = f.calc_center_median(); zt = top(u)
            side = abs(c.y) > 0.3 and 0.99 < c.z < zt - 0.085 and 0.1 < u < 0.7 and not (0.335 < u < 0.365)
            screen = abs(c.y) < 0.33 and c.z > 1.0 and ((0.625 < u < 0.735) or (0.05 < u < 0.19)) and c.z < 1.4
            if side or screen: gl.append(i * M + k)
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[N]); bm.normal_update()
    me = bpy.data.meshes.new('Car'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Car', me); bpy.context.collection.objects.link(o)
    o.data.materials.append(paint); o.data.materials.append(glass)
    for fi in gl: me.polygons[fi].material_index = 1
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    for p in o.data.polygons: p.use_smooth = True
    bake_ao(o, 12, 0.5, 0.55)
    export(os.path.join(ROOT, 'models', 'car.glb'), [o])

os.makedirs(os.path.join(ROOT, 'models'), exist_ok=True)
build_cockpit(); build_car()
out = {}
for n in ('cockpit', 'car'):
    with open(os.path.join(ROOT, 'models', n + '.glb'), 'rb') as f: out[n] = base64.b64encode(f.read()).decode()
with open(os.path.join(ROOT, 'js', 'data', 'models.js'), 'w') as f:
    f.write("'use strict';\n// 3D models built by tools/build_models.py (Blender), embedded so the page also works from a file\nconst MODELS = {\n" + ''.join("  %s: '%s',\n" % (k, v) for k, v in out.items()) + "};\n")
print('MODELS', {k: len(v) for k, v in out.items()})
