import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
import uuid


snapshot = Path(sys.argv.pop(1)).resolve()
identity = os.environ["MEDIA_BACKUP_IDENTITY"]
verifier = Path(__file__).resolve().parents[2] / "scripts" / "verify-backup.sh"


def command(arguments, data=None, check=True):
    return subprocess.run(arguments, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=check)


def database_command(arguments, data=None):
    return command(["docker", "compose", "exec", "-T", "db", *arguments], data)


def resources():
    response = database_command(["psql", "-U", "postgres", "-d", "foxytail", "-Atc", "SELECT datname FROM pg_database WHERE datname ~ '^foxytail_restore_[a-f0-9]{16}$' UNION ALL SELECT rolname FROM pg_roles WHERE rolname ~ '^foxytail_restore_[a-f0-9]{16}$'"])
    return set(response.stdout.decode().splitlines())


class EncryptedBackupTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        for name in ["database.dump.age", "identity.tar.age", "checksums.txt"]:
            if not (snapshot / name).is_file():
                raise ValueError("A completed encrypted snapshot is required")
        cls.recipient = command(["age-keygen", "-y", identity]).stdout.decode().strip()

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="foxytail-backup-negative-")
        self.path = Path(self.directory.name)
        for name in ["database.dump.age", "identity.tar.age"]:
            shutil.copyfile(snapshot / name, self.path / name)
        self.before = resources()

    def tearDown(self):
        try:
            self.assertEqual(resources(), self.before, "Restore databases or roles were left behind")
        finally:
            self.directory.cleanup()

    def manifest(self):
        lines = [f"{hashlib.sha256((self.path / name).read_bytes()).hexdigest()}  {name}\n" for name in ["database.dump.age", "identity.tar.age"]]
        (self.path / "checksums.txt").write_text("".join(lines), encoding="utf-8")

    def reject(self, expected=None, environment=None):
        result = subprocess.run(["bash", str(verifier), *[str(self.path / name) for name in ["database.dump.age", "identity.tar.age", "checksums.txt"]]], env=environment, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertNotEqual(result.returncode, 0, "Unsafe snapshot was accepted")
        if expected:
            self.assertIn(expected, result.stderr.decode())

    def encrypt(self, content, name):
        command(["age", "-r", self.recipient, "-o", str(self.path / name)], content)

    def test_extra_manifest_entry(self):
        self.manifest()
        with (self.path / "checksums.txt").open("a") as manifest:
            manifest.write("a" * 64 + "  ../outside\n")
        self.reject()

    def test_changed_encrypted_dump(self):
        self.manifest()
        with (self.path / "database.dump.age").open("ab") as database:
            database.write(b"tampered")
        self.reject()

    def test_wrong_decryption_identity(self):
        self.manifest()
        wrong = self.path / "wrong.agekey"
        command(["age-keygen", "-o", str(wrong)])
        self.reject(environment={**os.environ, "MEDIA_BACKUP_IDENTITY": str(wrong)})

    def test_identity_link_is_rejected_before_database_restore(self):
        content = io.BytesIO()
        with tarfile.open(fileobj=content, mode="w") as archive:
            entry = tarfile.TarInfo(".env")
            entry.type = tarfile.SYMTYPE
            entry.linkname = "/outside/secret"
            archive.addfile(entry)
        (self.path / "identity.tar.age").unlink()
        self.encrypt(content.getvalue(), "identity.tar.age")
        self.manifest()
        self.reject("Backup identity is invalid")

    def test_truncated_dump_with_valid_manifest_is_rejected_and_cleaned_up(self):
        database = self.path / "database.dump.age"
        content = database.read_bytes()
        database.write_bytes(content[:len(content) // 2])
        self.manifest()
        self.reject()

    def test_restore_cannot_execute_superuser_only_queries(self):
        source = "foxytail_negative_" + uuid.uuid4().hex
        database_command(["createdb", "-U", "postgres", "--template=template0", source])
        try:
            database_command(["psql", "-U", "postgres", "-d", source, "--set=ON_ERROR_STOP=1"], b"CREATE MATERIALIZED VIEW public.privilege_probe AS SELECT count(*) AS total FROM pg_authid;\n")
            dump = database_command(["pg_dump", "-U", "postgres", "-d", source, "--format=custom"]).stdout
            (self.path / "database.dump.age").unlink()
            self.encrypt(dump, "database.dump.age")
            self.manifest()
            self.reject("permission denied for table pg_authid")
        finally:
            database_command(["dropdb", "-U", "postgres", "--force", source])


if __name__ == "__main__":
    unittest.main()
