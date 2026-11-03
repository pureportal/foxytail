import importlib.util
import io
from pathlib import Path
import tarfile
import unittest

source = Path(__file__).resolve().parents[2] / "scripts" / "check-backup-identity.py"
spec = importlib.util.spec_from_file_location("backup_identity", source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class BackupIdentityTests(unittest.TestCase):
    def entries(self):
        return [
            (".env", b"MEDIA_PUBLIC_BASE_URL=https://example.invalid\n", tarfile.REGTYPE),
            *[(f"secrets/{name}", b"fixture-password\n", tarfile.REGTYPE) for name in ["postgres_password", "app_db_password", "migrator_db_password", "redis_password"]],
            ("secrets/master_key", b"a" * 64 + b"\n", tarfile.REGTYPE),
        ]

    def archive(self, entries):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w") as archive:
            for name, content, kind in entries:
                entry = tarfile.TarInfo(name)
                entry.type = kind
                entry.size = len(content) if kind == tarfile.REGTYPE else 0
                if kind in [tarfile.SYMTYPE, tarfile.LNKTYPE]:
                    entry.linkname = "/outside/secret"
                archive.addfile(entry, io.BytesIO(content) if kind == tarfile.REGTYPE else None)
        stream.seek(0)
        return stream

    def test_accepts_complete_regular_identity_without_extracting(self):
        module.validate(self.archive(self.entries()))

    def test_rejects_duplicate_environment_and_extra_or_missing_entries(self):
        entries = self.entries()
        for altered in [entries + [entries[0]], entries + [("../outside", b"secret", tarfile.REGTYPE)], entries[:-1]]:
            with self.subTest(), self.assertRaises(ValueError):
                module.validate(self.archive(altered))

    def test_rejects_links_and_devices(self):
        for kind in [tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.CHRTYPE]:
            entries = self.entries()
            entries[0] = (".env", b"", kind)
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                module.validate(self.archive(entries))

    def test_rejects_invalid_key_empty_secrets_and_oversized_entries(self):
        for name, content in [("secrets/master_key", b"invalid-key"), ("secrets/redis_password", b"\n"), ("secrets/app_db_password", b"a" * 8193), (".env", b"a" * 65537), (".env", b"setting=\x00value"), ("secrets/postgres_password", b"line1\nline2")]:
            entries = [(entry_name, content if entry_name == name else value, kind) for entry_name, value, kind in self.entries()]
            with self.subTest(name=name), self.assertRaises(ValueError):
                module.validate(self.archive(entries))

    def test_bounds_extended_headers_before_reading_their_contents(self):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w", format=tarfile.PAX_FORMAT) as archive:
            entry = tarfile.TarInfo(".env")
            entry.pax_headers = {"comment": "a" * 300000}
            entry.size = 1
            archive.addfile(entry, io.BytesIO(b"x"))
        stream.seek(0)
        with self.assertRaises(ValueError):
            module.validate(stream)


if __name__ == "__main__":
    unittest.main()
