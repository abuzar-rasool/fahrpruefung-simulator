"""Live drive log server (diagnostics). Receives events from js/dev/livelog.js (page opened with ?live).
Run:  python3 tools/livelog_server.py      (port 8766, this computer only)
Each event is one line in logs/live-<date>.jsonl; fault screenshots go to logs/shots/<time>_<code>.jpg."""
import base64, datetime, http.server, json, os, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGS = os.path.join(ROOT, 'logs')
SHOTS = os.path.join(LOGS, 'shots')
ORIGINS = {'http://localhost:8765', 'http://127.0.0.1:8765'}
MAX_BODY = 30 * 1024 * 1024
lock = threading.Lock()
os.makedirs(SHOTS, exist_ok=True)


class H(http.server.BaseHTTPRequestHandler):
    def cors(self):
        o = self.headers.get('Origin')
        self.send_header('Access-Control-Allow-Origin', o if o in ORIGINS else 'http://localhost:8765')
        self.send_header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Vary', 'Origin')

    def reply(self, code, text):
        b = text.encode()
        self.send_response(code); self.cors()
        self.send_header('Content-Type', 'text/plain'); self.send_header('Content-Length', str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.send_header('Content-Length', '0'); self.end_headers()

    def do_GET(self):
        self.reply(200, 'livelog ok\n' if self.path in ('/', '/ping') else 'not found\n')

    def do_POST(self):
        if self.path != '/ev':
            return self.reply(404, 'not found\n')
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > MAX_BODY:
            return self.reply(413, 'bad size\n')
        try:
            ev = json.loads(self.rfile.read(n))
        except Exception as e:
            return self.reply(400, 'bad json: %s\n' % e)
        now = datetime.datetime.now()
        ev['recv'] = now.isoformat(timespec='milliseconds')
        shot = ev.pop('shot', None)
        if isinstance(shot, str) and shot.startswith('data:image/jpeg;base64,'):
            code = ''.join(c for c in str((ev.get('fault') or {}).get('code', 'x')) if c.isalnum())[:24] or 'x'
            name = '%s_%s.jpg' % (now.strftime('%Y%m%d-%H%M%S-%f')[:-3], code)
            try:
                with open(os.path.join(SHOTS, name), 'wb') as f:
                    f.write(base64.b64decode(shot.split(',', 1)[1]))
                ev['shotPath'] = os.path.join('logs', 'shots', name)
            except Exception as e:
                ev['shotErr'] = str(e)
        line = json.dumps(ev, separators=(',', ':'), ensure_ascii=False)
        with lock:
            with open(os.path.join(LOGS, 'live-%s.jsonl' % now.strftime('%Y-%m-%d')), 'a', encoding='utf-8') as f:
                f.write(line + '\n')
        if ev.get('type') != 'track':
            fl = ev.get('fault') or {}
            print('%s %s %s %s' % (now.strftime('%H:%M:%S'), ev.get('type'), fl.get('code', ''), fl.get('en', ev.get('reason', ''))), flush=True)
        self.reply(200, 'ok\n')

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    print('livelog server on http://127.0.0.1:%d  ->  %s' % (port, LOGS), flush=True)
    http.server.ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
