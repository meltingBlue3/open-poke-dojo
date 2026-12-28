#!/usr/bin/env python3
"""Stage a verified release, or explicitly switch a dedicated installation's current link."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
cmd = parser.add_subparsers(dest="verb", required=True)
stage = cmd.add_parser("stage")
stage.add_argument("archive", type=Path)
stage.add_argument("sha256")
activate = cmd.add_parser("activate")
activate.add_argument("release")
for p in (stage, activate):
    p.add_argument("root", type=Path)
args = parser.parse_args()
root = args.root.resolve()
releases = root / "releases"
if root == Path("/") or releases.is_symlink():
    sys.exit("Choose a dedicated installation directory")
releases.mkdir(parents=True, exist_ok=True)
pattern = r"opd-[0-9a-f]{40}-[a-z0-9][a-z0-9.-]{0,63}-linux-x64"


def retain_assets(previous: Path):
    """Publish only public, hashed assets before switching the current link."""
    source = previous / "web" / "assets"
    cache = root / "shared" / "previous-web" / "assets"
    if not source.is_dir() or source.resolve() != source:
        sys.exit("Invalid release asset path")
    for directory in (root / "shared", cache.parent, cache):
        if directory.is_symlink():
            sys.exit("Refusing a symlink in the asset cache path")
        if not directory.exists():
            directory.mkdir()
            directory.chmod(0o755)
    with tempfile.TemporaryDirectory(dir=cache.parent, prefix=".incoming-") as temp:
        for asset in source.rglob("*"):
            if asset.is_symlink():
                sys.exit("Unexpected symlink in web assets")
            if asset.is_dir():
                continue
            target = cache / asset.relative_to(source)
            if target.resolve() != target or target.is_symlink() or not asset.is_file():
                sys.exit("Invalid asset cache entry")
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists():
                pending = Path(temp) / asset.name
                shutil.copyfile(asset, pending)
                pending.chmod(0o644)
                os.replace(pending, target)


if args.verb == "stage":
    with args.archive.open("rb") as source:
        if not re.fullmatch(r"[0-9a-f]{64}", args.sha256) or hashlib.file_digest(source, "sha256").hexdigest() != args.sha256:
            sys.exit("Archive checksum mismatch")
        source.seek(0)
        with tempfile.TemporaryDirectory(dir=releases, prefix=".incoming-") as temp:
            dest = Path(temp) / "bundle"
            dest.mkdir(mode=0o755)
            with tarfile.open(fileobj=source, mode="r:gz") as archive:
                archive.extractall(dest, filter="data")
            manifest = json.loads((dest / "release.json").read_text())
            rid = manifest["id"]
            if not re.fullmatch(pattern, rid) or rid != f'opd-{manifest["commit"]}-{manifest["contentVersion"]}-linux-x64':
                sys.exit("Invalid release identity")
            if os.path.lexists(releases / rid):
                sys.exit("Release already exists; it was not changed")
            dest.rename(releases / rid)
            print(rid)
else:
    rid = args.release
    if not re.fullmatch(pattern, rid):
        sys.exit("Invalid release identity")
    release = releases / rid
    if release.is_symlink() or json.loads((release / "release.json").read_text())["id"] != rid:
        sys.exit("Unknown staged release")
    current = root / "current"
    if os.path.lexists(current):
        if not current.is_symlink():
            sys.exit("Refusing to replace a non-symlink current")
        previous = current.resolve(strict=True)
        if previous.parent != releases or not re.fullmatch(pattern, previous.name):
            sys.exit("Unknown current release")
        if previous != release:
            retain_assets(previous)
    with tempfile.TemporaryDirectory(dir=root, prefix=".switch-") as temp:
        link = Path(temp) / "current"
        link.symlink_to(Path("releases") / rid)
        os.replace(link, current)
    print(rid)
