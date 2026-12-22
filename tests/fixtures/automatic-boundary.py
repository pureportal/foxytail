import json
import os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit


key = os.environ["FOXYTAIL_AUTOMATIC_TEST_KEY"]
nzb = Path("/fixture/download.nzb").read_bytes()
counts = {"searches": 0, "grabs": 0}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def reply(self, value, content_type="application/json"):
        body = json.dumps(value).encode() if content_type == "application/json" else value
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        if query.get("apikey") != [key]:
            self.send_error(403)
            return
        if url.path == "/state":
            self.reply(counts)
            return
        if url.path != "/indexer/api":
            self.send_error(404)
            return
        operation = query.get("t", [""])[0]
        if operation == "caps":
            body = b"<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'/></categories></caps>"
        elif operation == "movie" and query.get("imdbid") == ["0012345"]:
            counts["searches"] += 1
            body = b"<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='1'/><item><title>Automatic.Movie.1080p</title><guid>verified</guid><n:attr name='category' value='2000'/><n:attr name='size' value='100000'/><n:attr name='imdbid' value='tt0012345'/></item></channel></rss>"
        elif operation == "get" and query.get("id") == ["verified"]:
            counts["grabs"] += 1
            body = nzb
        else:
            self.send_error(400)
            return
        self.reply(body, "application/xml")


ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
