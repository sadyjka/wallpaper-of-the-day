"""Local server for tests/run.js: good, truncated, non-image and missing files.

Like Spotlight's own server, it labels pictures as text/plain and compresses
them for clients that accept that.
"""
import gzip
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        start = b"<html>" if self.path == "/page.jpg" else b"\xff\xd8\xff"
        body = start.ljust(200000, b"x")
        self.send_response(404 if self.path == "/missing.jpg" else 200)
        self.send_header("Content-Type", "text/plain")
        if "gzip" in self.headers.get("Accept-Encoding", ""):
            body = gzip.compress(body)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body[: len(body) // 2] if self.path == "/cut.jpg" else body)


server = HTTPServer(("127.0.0.1", 0), Handler)
print(server.server_port, flush=True)
server.serve_forever()
