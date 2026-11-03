import json
import os
from pathlib import Path
import re
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit


key = os.environ["FOXYTAIL_AUTOMATIC_TEST_KEY"]
nzb = Path("/fixture/download.nzb").read_bytes()
slots = []
counts = {"searches": 0, "grabs": 0, "submissions": 0}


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

    def do_POST(self):
        if urlsplit(self.path).path != "/sab/api":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 < length <= 1024 * 1024:
            self.send_error(400)
            return
        body = self.rfile.read(length)
        if self.headers.get("Content-Type", "").startswith("multipart/form-data"):
            if key.encode() not in body or nzb.strip() not in body:
                self.send_error(403)
                return
            marker = re.search(rb'name="nzbname"\r\n\r\n(foxytail-[a-f0-9-]{36})\r\n', body)
            if marker is None:
                self.send_error(400)
                return
            name = marker[1].decode()
            directory = Path("/data/incoming") / name
            directory.mkdir(parents=True)
            shutil.copyfile("/data/movies/Film.mkv", directory / "Automatic Movie.mkv")
            (directory / "Automatic Movie.nfo").write_text("<movie><title>Automatic Linux movie</title><uniqueid type='imdb'>tt0012345</uniqueid></movie>")
            identifier = name.removeprefix("foxytail-")
            slots.append({"nzo_id": identifier, "name": name, "status": "Completed", "loaded": False, "storage": "/downloads/" + name})
            counts["submissions"] += 1
            self.reply({"status": True, "nzo_ids": [identifier]})
            return
        fields = parse_qs(body.decode())
        if fields.get("apikey") != [key]:
            self.send_error(403)
            return
        mode = fields.get("mode", [""])[0]
        if mode == "queue":
            self.reply({"queue": {"slots": []}})
        elif mode == "history":
            self.reply({"history": {"slots": slots}})
        else:
            self.send_error(400)


ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
