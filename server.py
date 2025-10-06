#!/usr/bin/env python3
import http.server
import socketserver
import urllib.request
import urllib.parse
import sys
import os


UPSTREAM = "https://api-pub.bitfinex.com/v2/candles/trade:4h:tBTCUSD/hist"


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/api/candles"):
            return self.proxy_candles()
        return super().do_GET()

    def proxy_candles(self):
        try:
            parsed = urllib.parse.urlparse(self.path)
            qs = parsed.query
            target = UPSTREAM
            if qs:
                target = f"{UPSTREAM}?{qs}"

            req = urllib.request.Request(target, headers={
                "User-Agent": "cryptotester/1.0 (+https://example.local)"
            })
            with urllib.request.urlopen(req, timeout=15) as resp:
                body = resp.read()
                status = resp.getcode() or 200

            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:
            msg = {"error": str(e)}
            import json
            data = json.dumps(msg).encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(data)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    # Serve files from current directory
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with socketserver.TCPServer(("0.0.0.0", port), Handler) as httpd:
        print(f"cryptotester server running on http://0.0.0.0:{port}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

