"""Serves the calc in ../site on http://localhost:<port> for this computer only.

Needs Python 3.8 or newer and nothing else.
Usage: python3 serve.py [port] [--no-browser]
"""
import functools
import http.server
import os
import sys
import webbrowser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "site"))


def site_headers():
    """The same headers the hosted site sends (site/_headers)."""
    out = {}
    try:
        with open(os.path.join(ROOT, "_headers"), encoding="utf-8") as fh:
            for line in fh:
                if line[:1] in " \t" and ":" in line:
                    k, v = line.strip().split(":", 1)
                    out[k.strip()] = v.strip()
    except OSError:
        pass
    return out


HEADERS = site_headers()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map, **{
        ".js": "text/javascript", ".woff2": "font/woff2", ".lua": "text/plain",
    })

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        for k, v in HEADERS.items():
            self.send_header(k, v)
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_error(self, code, message=None, explain=None):
        page = os.path.join(ROOT, "404.html")
        if code == 404 and os.path.isfile(page):
            with open(page, "rb") as fh:
                body = fh.read()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return
        super().send_error(code, message, explain)

    def log_message(self, fmt, *args):
        pass


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8124
    handler = functools.partial(Handler, directory=ROOT)
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    except OSError:
        sys.exit(f"Port {port} is busy. Close the other calc window, or run: python3 tools/serve.py 8125")
    url = f"http://localhost:{port}/"
    print(f"Crystal Noir calc: {url}")
    print("Only this computer can open it. Close this window (or press Ctrl+C) to stop.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
