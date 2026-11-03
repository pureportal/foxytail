import re
import sys
import tarfile


class BoundedArchive:
    def __init__(self, stream):
        self.stream = stream
        self.remaining = 262144

    def read(self, size=-1):
        data = self.stream.read(min(size, self.remaining + 1) if size >= 0 else self.remaining + 1)
        if len(data) > self.remaining:
            raise ValueError("Backup identity archive is too large")
        self.remaining -= len(data)
        return data


def validate(stream):
    expected = {
        ".env",
        "secrets/postgres_password",
        "secrets/app_db_password",
        "secrets/migrator_db_password",
        "secrets/redis_password",
        "secrets/master_key",
    }
    seen = set()
    directory = False
    with tarfile.open(fileobj=BoundedArchive(stream), mode="r|") as archive:
        for entry in archive:
            if entry.isdir() and entry.name in {"secrets", "secrets/"}:
                if directory:
                    raise ValueError("Duplicate secrets directory")
                directory = True
                continue
            if entry.name not in expected or entry.name in seen or entry.type not in {tarfile.REGTYPE, tarfile.AREGTYPE}:
                raise ValueError("Unexpected backup entry")
            maximum = 65536 if entry.name == ".env" else 8192
            if not 0 < entry.size <= maximum:
                raise ValueError("Invalid backup entry size")
            source = archive.extractfile(entry)
            if source is None:
                raise ValueError("Backup entry cannot be read")
            content = source.read(maximum + 1)
            if len(content) != entry.size or b"\x00" in content:
                raise ValueError("Invalid backup entry content")
            value = content.decode("utf-8").strip()
            if not value:
                raise ValueError("Empty backup setting")
            if entry.name == "secrets/master_key" and not re.fullmatch(r"[a-fA-F0-9]{64}", value):
                raise ValueError("Invalid backup master key")
            if entry.name != ".env" and any(character in value for character in "\r\n"):
                raise ValueError("Invalid multiline secret")
            seen.add(entry.name)
    if seen != expected:
        raise ValueError("Backup entries are missing")


if __name__ == "__main__":
    try:
        validate(sys.stdin.buffer)
    except (ValueError, UnicodeError, tarfile.TarError, OSError):
        raise SystemExit("Backup identity is invalid. Choose an intact snapshot.") from None
