"""Bake the Poly Haven potted_plant_01 glTF into one instanced prop."""
import base64
from pathlib import Path
import sys
import tempfile

import bpy
sys.path.insert(0, str(Path(__file__).parent))
from build_props import bake_ao, compact_glb, export, ROOT


def build(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    parts = []
    textures = {}
    for key in ['pot', 'leaves']:
        image = bpy.data.images.load(str(path.parent / 'textures' / f'potted_plant_01_{key}_diff_1k.jpg'))
        textures[key] = (image.pixels[:], *image.size)
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH':
            continue
        key = o.name.rsplit('_', 1)[-1]
        if key == 'pebbles':
            continue
        target = dict(pot=340, leaves=1750, stem=225)[key]
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new('Simplify', 'DECIMATE')
        mod.ratio = min(1.0, target / sum(len(f.vertices)-2 for f in o.data.polygons))
        bpy.ops.object.modifier_apply(modifier=mod.name)
        me = o.data
        me.materials.clear()
        for face in me.polygons:
            face.use_smooth = True
        attr = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
        pixels, w, h = textures['pot' if key == 'pot' else 'leaves']
        for i, loop in enumerate(me.uv_layers.active.data):
            u, v = loop.uv
            j = (int(v*h) % h * w + int(u*w) % w) * 4
            attr.data[i].color = pixels[j:j+3] + (1.0,)
        parts.append(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = obj.data.name = 'planter'
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.location.z = -min(v.co.z for v in obj.data.vertices)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    print('Plant dimensions', tuple(obj.dimensions))
    bake_ao(obj, rays=10, dist=.32, floor=.55)
    with tempfile.TemporaryDirectory() as td:
        glb = Path(td) / 'plant.glb'
        export(str(glb), [obj])
        compact_glb(str(glb), lambda name: False)
        data = base64.b64encode(glb.read_bytes()).decode('ascii')
        (Path(ROOT) / 'js/data/planter.js').write_text(f"export const PLANTER = '{data}';\n")


build(Path(sys.argv[-1]).resolve())
