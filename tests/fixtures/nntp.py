import asyncio
from contextlib import suppress
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import sys
import zlib


content = Path(sys.argv[1]).read_bytes()
ready = Path(sys.argv[2])
if not 0 < len(content) <= 1048576:
    raise ValueError("NNTP fixture must contain at most 1 MiB")
password = os.environ["NNTP_TEST_PASSWORD"]
connections = asyncio.Semaphore(8)


def encode():
    lines = []
    line = bytearray()
    for byte in content:
        encoded = (byte + 42) % 256
        sequence = bytes([61, (encoded + 64) % 256]) if encoded in {0, 9, 10, 13, 61} else bytes([encoded])
        if len(line) + len(sequence) > 128:
            lines.append(bytes(line))
            line.clear()
        line.extend(sequence)
    if line:
        lines.append(bytes(line))
    return b"\r\n".join([
        f"=ybegin line=128 size={len(content)} name=track.flac".encode(),
        *lines,
        f"=yend size={len(content)} crc32={zlib.crc32(content):08x}".encode(),
    ])


article = encode()


async def serve(reader, writer):
    async with connections:
        authenticated = False
        user = False
        writer.write(b"200 Foxytail test articles\r\n")
        try:
            while True:
                raw = await asyncio.wait_for(reader.readline(), 60)
                if not raw:
                    break
                fields = raw.rstrip(b"\r\n").decode("ascii").split(" ", 1)
                operation = fields[0].upper()
                argument = fields[1] if len(fields) == 2 else ""
                if operation == "QUIT":
                    writer.write(b"205 Closing connection\r\n")
                    await writer.drain()
                    break
                if operation == "CAPABILITIES":
                    writer.write(b"101 Capabilities\r\nVERSION 2\r\nREADER\r\nPIPELINING\r\nAUTHINFO USER\r\n.\r\n")
                elif operation == "AUTHINFO" and argument[:5].upper() == "USER ":
                    user = argument[5:] == "fixture"
                    writer.write(b"381 Password required\r\n")
                elif operation == "AUTHINFO" and argument[:5].upper() == "PASS ":
                    authenticated = user and argument[5:] == password
                    writer.write(b"281 Authentication accepted\r\n" if authenticated else b"481 Authentication rejected\r\n")
                elif not authenticated:
                    writer.write(b"480 Authentication required\r\n")
                elif operation == "MODE" and argument.upper() == "READER":
                    writer.write(b"200 Reader mode\r\n")
                elif operation == "DATE":
                    writer.write(f"111 {datetime.now(timezone.utc):%Y%m%d%H%M%S}\r\n".encode())
                elif operation == "GROUP" and argument == "alt.binaries.foxytail-fixture":
                    writer.write(b"211 1 1 1 alt.binaries.foxytail-fixture\r\n")
                elif operation in {"STAT", "BODY", "HEAD", "ARTICLE"}:
                    identifier = argument.strip("<>")
                    match = re.fullmatch(r"foxytail-(fixture|delayed)-([a-f0-9-]{36})@media\.invalid", identifier)
                    if match is None or match[1] == "delayed" and not (ready / match[2]).is_file():
                        writer.write(b"430 Article not found\r\n")
                    elif operation == "STAT":
                        writer.write(f"223 0 <{identifier}>\r\n".encode())
                    else:
                        headers = f"Message-ID: <{identifier}>\r\nNewsgroups: alt.binaries.foxytail-fixture\r\nSubject: track.flac\r\n".encode()
                        code = {"HEAD": 221, "BODY": 222, "ARTICLE": 220}[operation]
                        body = headers.rstrip(b"\r\n") if operation == "HEAD" else article if operation == "BODY" else headers + b"\r\n" + article
                        body = b"\r\n".join(b"." + line if line.startswith(b".") else line for line in body.split(b"\r\n"))
                        writer.write(f"{code} 0 <{identifier}>\r\n".encode() + body + b"\r\n.\r\n")
                else:
                    writer.write(b"500 Unsupported command\r\n")
                await writer.drain()
        except (asyncio.TimeoutError, ConnectionError, UnicodeError, ValueError):
            pass
        finally:
            writer.close()
            with suppress(ConnectionError):
                await writer.wait_closed()


async def main():
    server = await asyncio.start_server(serve, "0.0.0.0", 8119, limit=4096)
    async with server:
        await server.serve_forever()


asyncio.run(main())
