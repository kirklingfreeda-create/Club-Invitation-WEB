from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.0"


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8802), Handler)
    print("serving dist at http://127.0.0.1:8802/", flush=True)
    server.serve_forever()
