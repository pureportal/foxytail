#!/usr/bin/env python3
"""Move media on each disk into the Foxytail library layout.

Run on the media server as a user that may rename the files, for example:

    sudo python3 migrate-media-layout.py /mnt/Media1 /mnt/Media2            # preview
    sudo python3 migrate-media-layout.py --apply /mnt/Media1 /mnt/Media2    # move
    sudo python3 migrate-media-layout.py --undo foxytail-layout-<time>.jsonl # move back

Files are only renamed inside the disk they are on; nothing is copied, deleted
or overwritten. When a title folder already exists at the destination the two
folders are merged and files that exist on both sides stay where they are.
The emptied old folders are left in place.

Stop Foxytail and every service that writes into these folders before --apply.
Afterwards delete the old libraries in Foxytail (the files stay) and add one
library with both disks.
"""

import argparse
import datetime
import json
import os
import sys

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


class Plan:
    def __init__(self, journal):
        self.journal = journal
        self.moves = []
        self.conflicts = []
        self.created = []
        self.planned = {}

    def mkdir(self, path):
        if os.path.isdir(path):
            return
        self.created.append(path)
        if self.journal:
            os.makedirs(path, exist_ok=True)

    def rename(self, source, target):
        if os.lstat(source).st_dev != os.stat(nearest(os.path.dirname(target))).st_dev:
            self.conflicts.append({"source": source, "target": target, "reason": "different disk"})
            return
        move = {"source": source, "target": target}
        self.moves.append(move)
        if self.journal:
            os.rename(source, target)
            print(json.dumps(move), file=self.journal)
            self.journal.flush()
        else:
            self.planned[target] = source

    def current(self, path):
        probe = path
        while probe != os.path.dirname(probe):
            if probe in self.planned:
                return self.planned[probe] + path[len(probe):]
            probe = os.path.dirname(probe)
        return path

    def place(self, source, target):
        existing = self.current(target)
        if not os.path.lexists(existing):
            self.rename(source, target)
            return
        if os.path.isdir(source) and not os.path.islink(source) and os.path.isdir(existing):
            for name in sorted(os.listdir(source)):
                self.place(os.path.join(source, name), os.path.join(target, name))
            return
        self.conflicts.append({"source": source, "target": target, "reason": "already exists"})


def nearest(path):
    while not os.path.exists(path):
        path = os.path.dirname(path)
    return path


def migrate_disk(plan, disk):
    for parts in LAYOUT:
        plan.mkdir(os.path.join(disk, *parts))
    for source_name, target_parts in MOVES:
        source = os.path.join(disk, source_name)
        if not os.path.isdir(source):
            continue
        target = os.path.join(disk, *target_parts)
        for name in sorted(os.listdir(source)):
            if source_name in ("Movies", "Series") and name in SECTION_NAMES:
                continue
            plan.place(os.path.join(source, name), os.path.join(target, name))


def undo(manifest):
    with open(manifest, encoding="utf-8") as handle:
        recorded = [json.loads(line) for line in handle if line.strip()]
    failed = 0
    for move in reversed(recorded):
        if os.path.lexists(move["source"]) or not os.path.lexists(move["target"]):
            print(f"skip  {move['target']}")
            failed += 1
            continue
        os.makedirs(os.path.dirname(move["source"]), exist_ok=True)
        os.rename(move["target"], move["source"])
        print(f"back  {move['source']}")
    return 1 if failed else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("disks", nargs="*", help="disk folders, for example /mnt/Media1 /mnt/Media2")
    parser.add_argument("--apply", action="store_true", help="move the files instead of only listing the moves")
    parser.add_argument("--undo", metavar="MANIFEST", help="move files back using a manifest written by --apply")
    parser.add_argument("--manifest", help="where --apply records each move, one JSON object per line")
    arguments = parser.parse_args()
    if arguments.undo:
        return undo(arguments.undo)
    if not arguments.disks:
        parser.error("name at least one disk")
    for disk in arguments.disks:
        if not os.path.isdir(disk):
            parser.error(f"{disk} is not a folder")
    journal = None
    if arguments.apply:
        manifest = arguments.manifest or f"foxytail-layout-{datetime.datetime.now():%Y%m%d-%H%M%S}.jsonl"
        journal = open(manifest, "x", encoding="utf-8")
        print(f"manifest {os.path.abspath(manifest)}")
    plan = Plan(journal)
    try:
        for disk in arguments.disks:
            migrate_disk(plan, os.path.abspath(disk))
    finally:
        if journal:
            journal.close()
    for path in plan.created:
        print(f"mkdir {path}")
    for move in plan.moves:
        print(f"move  {move['source']} -> {move['target']}")
    for conflict in plan.conflicts:
        print(f"keep  {conflict['source']} ({conflict['reason']}: {conflict['target']})")
    print(
        f"{len(plan.moves)} moves, {len(plan.created)} new folders, {len(plan.conflicts)} kept in place"
        + ("" if arguments.apply else " (preview only, add --apply to move)")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
