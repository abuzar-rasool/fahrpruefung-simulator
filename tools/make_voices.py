import json, subprocess, sys, os, hashlib, wave
import piper
from piper import PiperVoice
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); vdir = os.path.abspath(sys.argv[1])
phrases = json.loads(subprocess.check_output(['node', os.path.join(root, 'tools', 'phrases.js')]))
os.chdir(os.path.dirname(piper.__file__))
models = {'de': 'de_DE-thorsten-high.onnx', 'en': 'en_GB-alan-medium.onnx'}
voices = {k: PiperVoice.load(os.path.join(vdir, m), espeak_data_dir='espeak-ng-data') for k, m in models.items()}
man = {'de': {}, 'en': {}}
for de, en in phrases:
    for lang, text in (('de', de), ('en', en)):
        name = lang + '_' + hashlib.md5((models[lang] + '|' + text).encode()).hexdigest()[:10] + '.m4a'; out = os.path.join(root, 'public', 'audio', name); man[lang][text] = name
        if os.path.exists(out): continue
        wav = out[:-4] + '.wav'
        spoken = text.replace('„', '').replace('“', '').replace('"', '').replace('km/h', 'Kilometer pro Stunde' if lang == 'de' else 'kilometres per hour')
        with wave.open(wav, 'wb') as w: voices[lang].synthesize_wav(spoken, w)
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '56000', wav, out], check=True); os.remove(wav)
keep = set(man['de'].values()) | set(man['en'].values())
for f in os.listdir(os.path.join(root, 'public', 'audio')):
    if f.endswith('.m4a') and f not in keep: os.remove(os.path.join(root, 'public', 'audio', f))
open(os.path.join(root, 'js', 'data', 'voice.js'), 'w').write("export const VOICE = " + json.dumps(man, ensure_ascii=False, indent=1) + ";\n")
print(len(phrases), 'phrases')
