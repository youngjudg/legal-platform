"""Pack and verify the exact static payload without extracting archive paths."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile

MANIFEST = "release-manifest.json"
MAX_BYTES = 16 * 1024 * 1024
PATH = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)*")
SECRET = re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[A-Z0-9]{16}")
FORBIDDEN = {"tests", "scripts", "platform-debug.js", "node_modules"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args])


def allowlist(sha):
    require(bool(re.fullmatch(r"[a-f0-9]{40}", sha)), "Invalid expected SHA")
    values = json.loads(git("show", f"{sha}:scripts/release-allowlist.json"))
    require(values["version"] == 1 and values["temporaryExceptions"] == {}, "Invalid allowlist")
    files = values["files"]
    require(len(files) == len(set(files)) == 33 and MANIFEST not in files, "Unexpected allowlist")
    for name in files:
        require(PATH.fullmatch(name) and not FORBIDDEN.intersection(name.lower().split("/")),
                "Forbidden release path")
    require(len({name.lower() for name in files}) == 33, "Case-insensitive path collision")
    return sorted(files)


def read_package(package, files):
    require(package.stat().st_size <= MAX_BYTES, "Oversized package")
    raw = package.read_bytes()
    contents = {}
    canonical = io.BytesIO()
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        with tarfile.open(fileobj=canonical, mode="w", format=tarfile.USTAR_FORMAT) as checked:
            expected = sorted([*files, MANIFEST])
            for member in archive:
                require(len(contents) < len(expected) and member.name == expected[len(contents)],
                        "Unexpected, duplicate or invalid archive path")
                require(member.type == tarfile.REGTYPE and 0 <= member.size <= MAX_BYTES,
                        "Non-regular or oversized member")
                data = archive.extractfile(member).read()
                require(len(data) == member.size, "Truncated member")
                contents[member.name] = data
                add_file(checked, member.name, data)
    require(set(contents) == set(files) | {MANIFEST}, "Missing file")
    require(raw == canonical.getvalue(), "Noncanonical or trailing archive data")
    return raw, contents


def add_file(archive, name, data):
    member = tarfile.TarInfo(name)
    member.size = len(data)
    archive.addfile(member, io.BytesIO(data))


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate manifest key")
        result[key] = value
    return result


def reject_constant(_value):
    raise ValueError("Nonstandard JSON constant")


def read_manifest(raw, sha):
    manifest = json.loads(raw, object_pairs_hook=unique_object, parse_constant=reject_constant)
    require(isinstance(manifest, dict) and
            set(manifest) == {"version", "sourceSha", "temporaryExceptions", "files"},
            "Invalid manifest fields")
    require(type(manifest["version"]) is int and manifest["version"] == 1, "Invalid manifest version")
    require(isinstance(manifest["sourceSha"], str) and manifest["sourceSha"] == sha,
            "Invalid manifest source SHA")
    require(manifest["temporaryExceptions"] == {} and isinstance(manifest["files"], list),
            "Invalid manifest release files")
    for entry in manifest["files"]:
        require(isinstance(entry, dict) and set(entry) == {"path", "size", "sha256"},
                "Invalid manifest file fields")
        require(isinstance(entry["path"], str) and PATH.fullmatch(entry["path"]),
                "Invalid manifest path")
        require(type(entry["size"]) is int and 0 <= entry["size"] <= MAX_BYTES,
                "Invalid manifest file size")
        require(isinstance(entry["sha256"], str) and re.fullmatch(r"[a-f0-9]{64}", entry["sha256"]),
                "Invalid manifest file hash")
    return manifest


def validate(package, sha, receipt=None, destination=None):
    files = allowlist(sha)
    raw, contents = read_package(package, files)
    evidence = {"sha": sha, "package": digest(raw), "manifest": digest(contents[MANIFEST])}
    if receipt is not None:
        require(evidence == receipt, "Package or manifest does not match trusted evidence")
    manifest = read_manifest(contents[MANIFEST], sha)
    expected = []
    for name in files:
        data = contents[name]
        require(not SECRET.search(data), "Potential credentials in package")
        require(data == git("show", f"{sha}:{name}"), "Contents differ from reviewed source")
        expected.append({"path": name, "size": len(data), "sha256": digest(data)})
    require(manifest["files"] == expected,
            "Invalid manifest")
    if destination:
        destination.mkdir(exist_ok=False)
        for name, data in contents.items():
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(data)
    return evidence


def pack(source, package, sha):
    files = sorted([*allowlist(sha), MANIFEST])
    actual = []
    for entry in source.rglob("*"):
        require(not entry.is_symlink(), "Symbolic link in source")
        if not entry.is_dir():
            require(entry.is_file() and entry.stat().st_nlink == 1, "Non-regular or linked source file")
            actual.append(entry.relative_to(source).as_posix())
    require(sorted(actual) == files, "Unexpected source payload")
    with tarfile.open(package, "x", format=tarfile.USTAR_FORMAT) as archive:
        for name in files:
            add_file(archive, name, (source / name).read_bytes())
    return validate(package, sha)


def check_identity(metadata, run, artifact, name, sha):
    require(not metadata.get("expired") and metadata.get("expired") is False, "Expired or missing artifact")
    require(str(metadata["id"]) == artifact and metadata["name"] == name, "Artifact identity mismatch")
    origin = metadata["workflow_run"]
    require(str(origin["id"]) == run and origin["head_sha"] == sha, "Workflow identity mismatch")


def release_candidate(source, artifact, event, ref, sha, main):
    return (source == artifact == "success" and event == "workflow_dispatch"
            and ref == "refs/heads/main" and sha == main)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["pack", "verify"])
    parser.add_argument("package", type=Path)
    parser.add_argument("sha")
    parser.add_argument("--source", type=Path)
    parser.add_argument("--destination", type=Path)
    parser.add_argument("--receipt")
    parser.add_argument("--metadata", type=Path)
    parser.add_argument("--run")
    parser.add_argument("--id")
    parser.add_argument("--name")
    args = parser.parse_args()
    if args.mode == "pack":
        evidence = pack(args.source, args.package, args.sha)
    else:
        if args.metadata:
            check_identity(json.loads(args.metadata.read_text()), args.run, args.id, args.name, args.sha)
        evidence = validate(args.package, args.sha, json.loads(args.receipt), args.destination)
    print(json.dumps(evidence, separators=(",", ":")))


if __name__ == "__main__":
    main()
