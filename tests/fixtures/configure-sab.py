import json
import os
import urllib.parse
import urllib.request


url = os.environ["SAB_DOWNLOAD_TEST_URL"].rstrip("/") + "/api"
key = os.environ["SAB_DOWNLOAD_TEST_API_KEY"]


def configure(parameters):
    data = urllib.parse.urlencode({"apikey": key, "output": "json", "mode": "set_config", **parameters}).encode()
    with urllib.request.urlopen(url, data=data, timeout=20) as response:
        result = json.load(response)
    if result.get("status") is False or "config" not in result:
        raise RuntimeError("SABnzbd fixture configuration failed")


configure({
    "section": "servers",
    "name": "fixture",
    "host": "foxytail-fixture-nntp",
    "port": "8119",
    "username": "fixture",
    "password": os.environ["NNTP_TEST_PASSWORD"],
    "connections": "1",
    "ssl": "0",
    "enable": "1",
})
configure({"section": "misc", "keyword": "complete_dir", "value": "/downloads"})
configure({"section": "misc", "keyword": "download_dir", "value": "/incomplete-downloads"})
