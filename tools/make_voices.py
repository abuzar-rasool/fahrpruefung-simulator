"""Renders the examiner's sentences with Piper and writes js/audio/voice.js.
Run with the Python that has piper-tts installed: python make_voices.py <folder holding the .onnx voices>"""
import json, subprocess, sys, os, hashlib, wave
import piper
from piper import PiperVoice
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); vdir = os.path.abspath(sys.argv[1])
phrases = json.loads(subprocess.check_output(['node', os.path.join(root, 'tools', 'phrases.js')]))
# espeak cannot handle long paths, so load its data by a relative path
os.chdir(os.path.dirname(piper.__file__))
models = {'de': 'de_DE-thorsten-high.onnx', 'en': 'en_US-lessac-high.onnx'}
voices = {k: PiperVoice.load(os.path.join(vdir, m), espeak_data_dir='espeak-ng-data') for k, m in models.items()}
man = {'de': {}, 'en': {}}
for de, en in phrases:
    for lang, text in (('de', de), ('en', en)):
        name = lang + '_' + hashlib.md5(text.encode()).hexdigest()[:10] + '.m4a'; out = os.path.join(root, 'audio', name); man[lang][text] = name
        if os.path.exists(out): continue
        wav = out[:-4] + '.wav'
        spoken = text.replace('„', '').replace('“', '').replace('"', '').replace('km/h', 'Kilometer pro Stunde' if lang == 'de' else 'kilometres per hour')
        with wave.open(wav, 'wb') as w: voices[lang].synthesize_wav(spoken, w)
        subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '56000', wav, out], check=True); os.remove(wav)
open(os.path.join(root, 'js', 'audio', 'voice.js'), 'w').write("'use strict';\n// Recorded examiner sentences (made by tools/make_voices.py)\nconst VOICE = " + json.dumps(man, ensure_ascii=False, indent=1) + ";\n")
print(len(phrases), 'phrases')
