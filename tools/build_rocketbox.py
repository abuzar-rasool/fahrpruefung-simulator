"""Bake Microsoft Rocketbox adults for Glowlane. Run with Blender 5, gltfpack and cwebp on PATH.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/build_rocketbox.py -- /path/to/Microsoft-Rocketbox
"""
import sys
import subprocess
from pathlib import Path
import tempfile
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
from build_people import read, write

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/people/rocketbox'
ARGS = sys.argv[sys.argv.index('--')+1:]
SRC = Path(ARGS[0]).resolve() / 'Assets'
CAST = {
    'leon': ('Male_Adult_04', 'neutral_01', 'breathe_01'),
    'sara': ('Female_Adult_07', 'neutral_01', 'breathe_01'),
    'paul': ('Male_Adult_11', 'fast_01', 'neutral_02'),
    'nina': ('Female_Adult_12', 'fast_01', 'neutral_02'),
    'jonas': ('Male_Adult_15', 'neutral_02', 'breathe_01'),
    'lara': ('Female_Adult_03', 'neutral_02', 'breathe_01'),
}


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path), use_anim=True)
    return next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')


def motion(clip):
    rig = load(next((SRC/'Animations').glob('*/'+clip+'.max.fbx')))
    start, end = rig.animation_data.action.frame_range
    frames = []
    for frame in range(int(start), int(end)+1):
        bpy.context.scene.frame_set(frame)
        pose = {b.name: (rig.matrix_world @ b.matrix).to_quaternion() for b in rig.pose.bones}
        pose['root'] = rig.matrix_world @ rig.pose.bones['Bip01 Pelvis'].head
        frames.append(pose)
    return frames


def bake(rig, frames, name):
    anim = rig.animation_data_create()
    pelvis = rig.pose.bones['Bip01 Pelvis']
    inv = rig.matrix_world.inverted()
    travel = frames[-1]['root'] - frames[0]['root']
    distance = travel.xy.length
    print(name, len(frames), distance)
    for i, pose in enumerate(frames):
        root = pose['root'] - travel * (i/(len(frames)-1))
        pelvis.location = pelvis.bone.matrix_local.inverted() @ (inv @ root)
        pelvis.keyframe_insert('location', frame=i)
        for b in rig.pose.bones:
            if b.name not in pose or b.name.startswith(('Bip01 M', 'Bip01 LEye','Bip01 REye')):
                continue
            parent = pose[b.parent.name] if b.parent else rig.matrix_world.to_quaternion()
            rest = b.bone.matrix_local.to_quaternion()
            if b.parent:
                rest = b.parent.bone.matrix_local.to_quaternion().inverted() @ rest
            q = rest.inverted() @ parent.inverted() @ pose[b.name]
            q.make_compatible(b.rotation_quaternion)
            b.rotation_mode = 'QUATERNION'
            b.rotation_quaternion = q
            b.keyframe_insert('rotation_quaternion', frame=i)
    action = anim.action
    action.name = name
    track = anim.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, action)
    anim.action = None
    return distance


def material(mat, files):
    kind = mat.name.split('_')[-1].lower()
    if not mat.use_nodes:
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    connect = mat.node_tree.links.new
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    connect(shader.outputs[0], out.inputs[0])
    shader.inputs['Roughness'].default_value = .76
    for channel in ['color', 'normal']:
        path = next(files.glob(f'*_{kind}_{channel}.tga'), None)
        if not path:
            if channel == 'color':
                raise ValueError(mat.name)
            continue
        tex = nodes.new('ShaderNodeTexImage')
        image = tex.image = bpy.data.images.load(str(path))
        size = 1024 if kind=='body' and channel=='color' else 512
        if channel=='normal':
            image.colorspace_settings.name = 'Non-Color'
        image.scale(size, size)
        if channel == 'color':
            connect(tex.outputs[0], shader.inputs['Base Color'])
            if kind=='opacity':
                connect(tex.outputs[1],shader.inputs['Alpha'])
        else:
            normal = nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value = .58
            connect(tex.outputs[0], normal.inputs['Color'])
            connect(normal.outputs[0], shader.inputs['Normal'])


def build(key, temp):
    actor, style, idle = CAST[key]
    sex = actor[0].lower()
    walk = motion(sex+'_walk_'+style)
    stand = motion(sex+'_idle_'+idle)
    src = SRC/'Avatars/Adults'/actor
    rig = load(src/'Export'/(actor+'.fbx'))
    rig.animation_data_clear()
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH':
            o.animation_data_clear()
            for mat in o.data.materials:
                material(mat, src/'Textures')
        elif o != rig:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.scene.frame_start = 0
    bpy.context.scene.frame_end = max(len(walk),len(stand))-1
    stride = bake(rig, walk, 'Walk')
    bake(rig, stand, 'Stand')
    raw = temp/'raw.glb'
    packed = temp/'packed.glb'
    bpy.ops.export_scene.gltf(filepath=str(raw),export_format='GLB', export_animation_mode='NLA_TRACKS',
        export_force_sampling=True,export_image_format='AUTO',export_optimize_animation_size=True)
    subprocess.run(['gltfpack','-i',raw,'-o',packed,'-cc','-ce','ext','-kn','-km','-af','30','-vtf'],check=True)
    doc, data = read(packed)
    print(key,[a['name'] for a in doc['animations']],len(doc['images']))
    doc['scenes'][0]['extras'] = {'stride':round(stride,5)}
    for m in doc['materials']:
        if 'opacity' in m['name']:
            m.update(alphaMode='MASK',alphaCutoff=.45,doubleSided=True)
    images = {im['bufferView']: im for im in doc['images']}
    views = [v.get('extensions', {}).get('EXT_meshopt_compression',v) for v in doc['bufferViews']]
    output = bytearray()
    for i,v in enumerate(views):
        assert v['buffer']==0
        start = v['byteOffset']
        chunk = data[start:start+v['byteLength']]
        if i in images:
            chunk = subprocess.check_output(['cwebp','-quiet','-q','86','-o','-','--','-'],input=chunk)
            images[i]['mimeType']='image/webp'
        v.update(byteOffset=len(output),byteLength=len(chunk))
        output.extend(chunk)
        output.extend(bytes(-len(output)%4))
    doc['buffers'][0]['byteLength']=len(output)
    for tex in doc['textures']:
        tex.setdefault('extensions',{})['EXT_texture_webp']={'source':tex.pop('source')}
    for k in ['extensionsUsed','extensionsRequired']:
        doc[k].append('EXT_texture_webp')
    write(OUT/(key+'.glb'),doc,output)


with tempfile.TemporaryDirectory() as td:
    for key in ARGS[1:] or CAST:
        build(key,Path(td))
