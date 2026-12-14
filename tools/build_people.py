"""Prepare Innerscene relaxed-walk GLBs with gltfpack 1.3 and cwebp."""
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile


def read(path):
    data = path.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20+size]), data[28+size:]


def write(path, doc, data):
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    header = struct.pack('<4s4I', b'glTF', 2, 28+len(text)+len(data), len(text), 0x4e4f534a)
    path.write_bytes(header + text + struct.pack('<II', len(data), 0x004e4942) + data)


def prepare(src, dst, tmp):
    doc, data = read(src)
    for n in doc['nodes']:
        if n.get('name') == 'teeth_base':
            n.pop('mesh')
            n.pop('skin', None)
    for mat in doc['materials']:
        if mat['name'].endswith(' top'):
            mat['name'] = 'shirt'
            mat['pbrMetallicRoughness'].pop('baseColorTexture', None)
    write(tmp, doc, data)
    subprocess.run(['gltfpack', '-i', tmp, '-o', dst, '-kn', '-km', '-si', '0.46', '-af', '24',
                    '-cc', '-ce', 'ext', '-vtf'], check=True)
    doc, data = read(dst)
    images = {im['bufferView']: im for im in doc['images']}
    views = [v.get('extensions', {}).get('EXT_meshopt_compression', v) for v in doc['bufferViews']]
    output = bytearray()
    for i, v in enumerate(views):
        assert v['buffer'] == 0
        start = v.get('byteOffset', 0)
        chunk = data[start:start+v['byteLength']]
        if i in images:
            image = images[i]
            w = struct.unpack_from('>I', chunk, 16)[0]
            limit = 1024 if 'lightskinned' in image['name'] else 512
            chunk = subprocess.check_output(['cwebp', '-quiet', '-q', '85', '-resize', str(min(w, limit)),
                                             '0', '-o', '-', '--', '-'], input=chunk)
            image['mimeType'] = 'image/webp'
        v.update(byteOffset=len(output), byteLength=len(chunk))
        output.extend(chunk)
        output.extend(bytes(-len(output) % 4))
    doc['buffers'][0]['byteLength'] = len(output)
    for tex in doc['textures']:
        tex.setdefault('extensions', {})['EXT_texture_webp'] = {'source': tex.pop('source')}
    for k in ['extensionsUsed', 'extensionsRequired']:
        doc[k].append('EXT_texture_webp')
    write(dst, doc, output)
    print(dst, dst.stat().st_size)


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1] / 'assets' / 'people'
    root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        for name in ['sam', 'maya']:
            prepare(next(Path(sys.argv[1]).glob(name+'-3d-person-animated-*.glb')),
                    root / (name+'.glb'), Path(td) / 'source.glb')
