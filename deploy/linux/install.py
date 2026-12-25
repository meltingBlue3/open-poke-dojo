#!/usr/bin/env python3
"""Stage a verified release, or explicitly switch a dedicated installation's current link."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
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


def read_json(path, limit=8192):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= limit:
        sys.exit("Invalid release metadata")
    return json.loads(path.read_text())


def digest(path):
    if path.is_symlink() or not path.is_file():
        sys.exit("Missing or non-regular release artifact")
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def verified_release(directory):
    manifest = read_json(directory / "release.json")
    rid = manifest["id"]
    if not re.fullmatch(pattern, rid) or rid != f'opd-{manifest["commit"]}-{manifest["contentVersion"]}-linux-x64':
        sys.exit("Invalid release identity")
    content = directory / "content"
    if content.is_symlink() or not content.is_dir():
        sys.exit("Invalid content directory")
    if manifest["schema"] == 1:
        package = content / "package.json"
        if (digest(package) != manifest["contentFileSha256"]
                or read_json(package, 16 * 1024 * 1024)["version"] != manifest["contentVersion"]):
            sys.exit("Invalid frozen package checksum or version")
    elif manifest["schema"] == 2:
        path = content / "manifest.json"
        if digest(path) != manifest["rulesManifestSha256"]:
            sys.exit("Invalid indexed manifest checksum")
        rules = read_json(path)
        sha = rules["artifactSha256"]
        if (rules["schemaVersion"] != 1 or rules["version"] != manifest["contentVersion"]
                or rules["packageSha256"] != manifest["packageSha256"]
                or not re.fullmatch(r"[0-9a-f]{64}", sha) or sha != manifest["rulesArtifactSha256"]
                or rules["artifactFile"] != sha + ".sqlite"):
            sys.exit("Invalid indexed artifact metadata")
        if set(p.name for p in content.iterdir()) != {"manifest.json", rules["artifactFile"]}:
            sys.exit("Unexpected indexed content artifacts")
        if digest(content / rules["artifactFile"]) != sha:
            sys.exit("Indexed artifact checksum mismatch")
    else:
        sys.exit("Unknown release schema")
    return rid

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
            rid = verified_release(dest)
            if os.path.lexists(releases / rid):
                sys.exit("Release already exists; it was not changed")
            dest.rename(releases / rid)
            print(rid)
else:
    rid = args.release
    if not re.fullmatch(pattern, rid):
        sys.exit("Invalid release identity")
    release = releases / rid
    if release.is_symlink() or not release.is_dir() or verified_release(release) != rid:
        sys.exit("Unknown staged release")
    current = root / "current"
    if os.path.lexists(current) and not current.is_symlink():
        sys.exit("Refusing to replace a non-symlink current")
    with tempfile.TemporaryDirectory(dir=root, prefix=".switch-") as temp:
        link = Path(temp) / "current"
        link.symlink_to(Path("releases") / rid)
        os.replace(link, current)
    print(rid)
