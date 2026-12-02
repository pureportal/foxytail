#!/usr/bin/env python3
"""Move media on each disk into the Foxytail library layout.

Run on the media server as a user that may rename the files, for example:

    sudo python3 migrate-media-layout.py /mnt/Media1 /mnt/Media2            # preview
    sudo python3 migrate-media-layout.py --apply /mnt/Media1 /mnt/Media2    # move
    sudo python3 migrate-media-layout.py --undo /mnt/Media1 /mnt/Media2     # move back

Each old root folder (for example Movies) is first renamed to <name>Old, then
the layout folders are created and every title folder is moved from the Old
folder to its new place. Files are only renamed inside the disk they are on;
nothing is copied, deleted or overwritten. When a title folder already exists
at the destination the two folders are merged and files that exist on both
sides stay in the Old folder. Old folders are removed once they are empty.

Every step is recorded in <disk>/.foxytail-layout.jsonl before it runs. A
failed move is retried and then skipped; running --apply again resumes with
whatever is still left in the Old folders.

Stop Foxytail and every service that writes into these folders before --apply.
Afterwards add one library with both disks in Foxytail and delete the old
libraries (the files stay).
"""

import argparse
import datetime
import errno
import json
import os
import sys
import time

LAYOUT = [
    ("Movies", "TV"),
    ("Movies", "Anime"),
    ("Movies", "Adult"),
    ("Movies", "Hentai"),
    ("Series", "TV"),
    ("Series", "Anime"),
    ("Series", "Adult"),
    ("Series", "Hentai"),
    ("Books", "Books"),
    ("Books", "Children"),
    ("Books", "Comics"),
    ("Books", "Manga"),
    ("Music",),
]

MOVES = [
    ("Movies", ("Movies", "TV")),
    ("Movies-4K", ("Movies", "TV")),
    ("Series", ("Series", "TV")),
    ("Series-4K", ("Series", "TV")),
    ("Anime", ("Series", "Anime")),
    ("Anime-4K", ("Series", "Anime")),
]

SECTION_NAMES = {"TV", "Anime", "Adult", "Hentai"}
MANIFEST = ".foxytail-layout.jsonl"
MADE = object()


class Skipped(Exception):
    pass


class Disk:
    def __init__(self, root, apply, retries, delay):
        self.root = root
        self.apply = apply
        self.retries = retries
        self.delay = delay
        self.operations = []
        self.journal = open(os.path.join(root, MANIFEST), "a", encoding="utf-8") if apply else None
        self.moved = 0
        self.kept = []
        self.failed = []

    def close(self):
        if self.journal:
            self.journal.close()

    def record(self, **operation):
        self.operations.append(operation)
        if self.journal:
            print(json.dumps(operation), file=self.journal)
            self.journal.flush()
            os.fsync(self.journal.fileno())

    def resolve(self, path):
        if self.apply:
            return path if os.path.lexists(path) else None
        for operation in reversed(self.operations):
            if operation["op"] == "rename":
                if inside(path, operation["target"]):
                    path = operation["source"] + path[len(operation["target"]):]
                elif inside(path, operation["source"]):
                    return None
            elif operation["op"] == "mkdir" and inside(path, operation["path"]):
                return MADE if path == operation["path"] else None
            elif operation["op"] == "rmdir" and inside(path, operation["path"]):
                return None
        return path if os.path.lexists(path) else None

    def is_dir(self, path):
        real = self.resolve(path)
        return real is MADE or (real is not None and os.path.isdir(real) and not os.path.islink(real))

    def children(self, path):
        real = self.resolve(path)
        if real is MADE or real is None:
            return []
        present = [name for name in os.listdir(real) if self.resolve(os.path.join(path, name)) is not None]
        return sorted(present)

    def mkdir(self, path):
        if self.resolve(path) is not None:
            return
        self.mkdir(os.path.dirname(path))
        self.record(op="mkdir", path=path)
        if self.apply:
            os.mkdir(path)

    def rmdir(self, path):
        if not self.is_dir(path) or self.children(path):
            return
        self.record(op="rmdir", path=path)
        if self.apply:
            os.rmdir(path)

    def rename(self, source, target):
        parent = self.resolve(os.path.dirname(target))
        device = os.stat(self.root if parent is MADE or parent is None else parent).st_dev
        if os.lstat(self.resolve(source)).st_dev != device:
            raise Skipped("different disk")
        self.record(op="rename", source=source, target=target)
        if self.apply:
            os.rename(source, target)
        self.moved += 1

    def place(self, source, target):
        if self.resolve(target) is None:
            self.rename(source, target)
            return
        if self.is_dir(source) and self.is_dir(target):
            for name in self.children(source):
                self.attempt(os.path.join(source, name), os.path.join(target, name))
            self.rmdir(source)
            return
        raise Skipped("already exists")

    def attempt(self, source, target):
        for attempt in range(self.retries + 1):
            try:
                self.place(source, target)
                return
            except Skipped as reason:
                self.kept.append((source, target, str(reason)))
                return
            except OSError as error:
                if attempt == self.retries:
                    self.failed.append((source, target, error.strerror or str(error)))
                    self.record(op="failed", source=source, target=target, error=error.strerror or str(error))
                    return
                time.sleep(self.delay * 2**attempt)

    def stage(self, name):
        source = os.path.join(self.root, name)
        old = source + "Old"
        if self.is_dir(old) or not self.is_dir(source):
            return
        if name in ("Movies", "Series") and set(self.children(source)) <= SECTION_NAMES:
            return
        self.record(op="rename", source=source, target=old)
        if self.apply:
            os.rename(source, old)

    def migrate(self):
        for name, _ in MOVES:
            self.stage(name)
        for parts in LAYOUT:
            self.mkdir(os.path.join(self.root, *parts))
        for name, target_parts in MOVES:
            old = os.path.join(self.root, name + "Old")
            target = os.path.join(self.root, *target_parts)
            for entry in self.children(old):
                source = os.path.join(old, entry)
                if name in ("Movies", "Series") and entry in SECTION_NAMES and self.is_dir(source):
                    section = os.path.join(self.root, name, entry)
                    for title in self.children(source):
                        self.attempt(os.path.join(source, title), os.path.join(section, title))
                    self.rmdir(source)
                else:
                    self.attempt(source, os.path.join(target, entry))
            self.rmdir(old)

    def remaining(self):
        return {name + "Old": len(self.children(os.path.join(self.root, name + "Old"))) for name, _ in MOVES}


def inside(path, folder):
    return path == folder or path.startswith(folder.rstrip(os.sep) + os.sep)


def undo(root):
    manifest = os.path.join(root, MANIFEST)
    if not os.path.exists(manifest):
        print(f"{root}: nothing to undo")
        return 0
    with open(manifest, encoding="utf-8") as handle:
        operations = [json.loads(line) for line in handle if line.strip()]
    skipped = 0
    for operation in reversed(operations):
        try:
            if operation["op"] == "rename":
                if os.path.lexists(operation["source"]) or not os.path.lexists(operation["target"]):
                    continue
                os.makedirs(os.path.dirname(operation["source"]), exist_ok=True)
                os.rename(operation["target"], operation["source"])
                print(f"back  {operation['source']}")
            elif operation["op"] == "mkdir" and os.path.isdir(operation["path"]):
                os.rmdir(operation["path"])
            elif operation["op"] == "rmdir":
                os.makedirs(operation["path"], exist_ok=True)
        except OSError as error:
            if not (operation["op"] == "mkdir" and error.errno == errno.ENOTEMPTY):
                print(f"skip  {operation} ({error.strerror})")
                skipped += 1
    if not skipped:
        os.rename(manifest, os.path.join(root, f".foxytail-layout-undone-{datetime.datetime.now():%Y%m%d-%H%M%S}.jsonl"))
    return skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("disks", nargs="+", help="disk folders, for example /mnt/Media1 /mnt/Media2")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="move the files instead of only listing the moves")
    mode.add_argument("--undo", action="store_true", help="move everything recorded on these disks back")
    parser.add_argument("--retries", type=int, default=3, help="retries per failed move (default 3)")
    parser.add_argument("--delay", type=float, default=1.0, help="seconds before the first retry, doubled each time")
    arguments = parser.parse_args()
    disks = [os.path.abspath(disk) for disk in arguments.disks]
    for disk in disks:
        if not os.path.isdir(disk):
            parser.error(f"{disk} is not a folder")
    if arguments.undo:
        return 1 if sum(undo(disk) for disk in disks) else 0
    complete = True
    for root in disks:
        disk = Disk(root, arguments.apply, arguments.retries, arguments.delay)
        try:
            disk.migrate()
        finally:
            disk.close()
        if not arguments.apply:
            for operation in disk.operations:
                if operation["op"] == "rename":
                    print(f"move  {operation['source']} -> {operation['target']}")
                elif operation["op"] in ("mkdir", "rmdir"):
                    print(f"{operation['op']}  {operation['path']}")
        for source, target, reason in disk.kept:
            print(f"keep  {source} ({reason}: {target})")
        for source, target, reason in disk.failed:
            print(f"fail  {source} ({reason})")
        left = {name: count for name, count in disk.remaining().items() if count}
        complete = complete and not left and not disk.failed
        print(
            f"{root}: {disk.moved} moved, {len(disk.kept)} kept, {len(disk.failed)} failed"
            + "".join(f", {count} left in {name}" for name, count in left.items())
            + ("" if arguments.apply else " (preview only, add --apply to move)")
        )
    return 0 if complete or not arguments.apply else 1


if __name__ == "__main__":
    sys.exit(main())
