import http.server, os, functools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_env():
    try:
        with open(os.path.join(ROOT, '.env'), encoding='utf-8') as env_file:
            for line in env_file:
                key, separator, value = line.strip().partition('=')
                if separator and key and not key.startswith('#'):
                    os.environ.setdefault(key, value)
    except FileNotFoundError:
        pass


load_env()
os.chdir(ROOT)


class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?', 1)[0] == '/js/app/posthog-config.js':
            key = os.getenv('POSTHOG_KEY')
            host = os.getenv('POSTHOG_HOST')
            self.send_response(200)
            self.send_header('Content-Type', 'application/javascript')
            self.end_headers()
            if key and host:
                self.wfile.write(f'window.POSTHOG_CONFIG = {{ key: {key!r}, host: {host!r} }};'.encode())
            else:
                self.wfile.write(b'window.POSTHOG_CONFIG = {};')
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, max-age=0'); super().end_headers()

    def log_message(self, *a): pass


http.server.ThreadingHTTPServer(('127.0.0.1', 8765), H).serve_forever()
