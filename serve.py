#!/usr/bin/env python3
"""Static server for Chronoblocks that sends no-cache headers, so the
browser always re-fetches the .jsx/.css/.js on reload (the stock
http.server omits Cache-Control, and browsers then heuristically cache
the files — which served stale code during rapid iteration).

Uses ThreadingHTTPServer so concurrent requests (the page pulls many
files at once) don't deadlock a single-threaded server."""
import http.server

PORT = 8753


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), NoCacheHandler)
    print(f"Chronoblocks (no-cache) serving on http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.shutdown()
