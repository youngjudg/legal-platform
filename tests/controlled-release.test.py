"""Executable checks for the isolated release candidate."""
from importlib import import_module
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
release = import_module("verify-release")


class ReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.root = Path(cls.tmp.name)
        cls.sha = release.git("rev-parse", "HEAD").decode().strip()
        names = release.allowlist(cls.sha)
        cls.contents = {name: release.git("show", f"{cls.sha}:{name}") for name in names}
        # Use the actual build, including its manifest, in an isolated worktree.
        checkout = cls.root / "source"
        subprocess.run(["git", "worktree", "add", "--detach", str(checkout), cls.sha], check=True)
        cls.addClassCleanup(subprocess.run, ["git", "worktree", "remove", "--force", str(checkout)], check=True)
        subprocess.run(["node", "scripts/build-release.cjs"], cwd=checkout, check=True)
        cls.package = cls.root / "artifact.tar"
        cls.receipt = release.pack(checkout / "dist", cls.package, cls.sha)
        cls.contents[release.MANIFEST] = (checkout / "dist" / release.MANIFEST).read_bytes()

    def test_valid_and_restore_exact_bytes(self):
        target = self.root / "restored"
        self.assertEqual(release.validate(self.package, self.sha, self.receipt, target), self.receipt)
        self.assertEqual({name: (target / name).read_bytes() for name in self.contents}, self.contents)
        retained = self.root / "retained.tar"
        retained.write_bytes(self.package.read_bytes())
        self.assertEqual(release.validate(retained, self.sha, self.receipt), self.receipt)

    def test_trust_and_availability(self):
        for field in ("sha", "package", "manifest"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                release.validate(self.package, self.sha, {**self.receipt, field: "incorrect"})
        with self.assertRaises(FileNotFoundError):
            release.validate(self.root / "unavailable.tar", self.sha, self.receipt)

    def test_reject_bad_members_before_writing(self):
        names = sorted(self.contents)
        mutations = {
            "extra": names + ["unexpected.js"],
            "missing": names[:-1],
            "debug": sorted(names + ["js/platform-debug.js"]),
            "traversal": ["../outside"] + names,
            "absolute": ["/outside"] + names,
            "duplicate": names[:1] + names,
            "symlink": names,
            "hardlink": names,
        }
        for kind, members in mutations.items():
            with self.subTest(kind=kind):
                package = self.root / (kind + ".tar")
                with tarfile.open(package, "w", format=tarfile.USTAR_FORMAT) as archive:
                    for idx, name in enumerate(members):
                        if idx == 0 and kind in ("symlink", "hardlink"):
                            member = tarfile.TarInfo(name)
                            member.type = tarfile.SYMTYPE if kind == "symlink" else tarfile.LNKTYPE
                            member.linkname = "../outside"
                            archive.addfile(member)
                        else:
                            release.add_file(archive, name, self.contents.get(name, b""))
                target = self.root / ("extract-" + kind)
                with self.assertRaises(ValueError):
                    release.validate(package, self.sha, self.receipt, target)
                self.assertFalse(target.exists())

    def test_reject_modified_manifest_even_with_matching_receipt(self):
        manifest = json.loads(self.contents[release.MANIFEST])
        for kind in ("size", "sha256", "sourceSha", "version", "temporaryExceptions"):
            with self.subTest(kind=kind):
                modified = json.loads(json.dumps(manifest))
                if kind in ("size", "sha256"):
                    modified["files"][0][kind] = 0
                else:
                    modified[kind] = 0
                data = json.dumps(modified).encode()
                package = self.root / ("manifest-" + kind + ".tar")
                with tarfile.open(package, "w", format=tarfile.USTAR_FORMAT) as archive:
                    for name, blob in sorted(self.contents.items()):
                        release.add_file(archive, name, data if name == release.MANIFEST else blob)
                forged = {**self.receipt, "package": release.digest(package.read_bytes()),
                          "manifest": release.digest(data)}
                with self.assertRaisesRegex(ValueError, "Invalid manifest"):
                    release.validate(package, self.sha, forged)

    def test_strict_manifest_contract(self):
        manifest = json.loads(self.contents[release.MANIFEST])
        original = json.dumps(manifest)
        cases = {
            "duplicate root": '{"version":0,' + original[1:],
            "duplicate entry": original.replace('"path":', '"path":"discarded","path":', 1),
            "duplicate nested": original.replace('"temporaryExceptions": {}',
                                                   '"temporaryExceptions":{"x":0,"x":1}'),
            "non-object": "[]",
            "malformed": "{",
        }
        for value in (True, "1", 1.0, -1, None, [], {}, float("nan"), float("inf"), -float("inf"),
                      release.MAX_BYTES + 1):
            modified = json.loads(original)
            modified["files"][0]["size"] = value
            cases[repr(value)] = json.dumps(modified)
        modified = json.loads(original)
        modified["files"][0]["size"] = float(modified["files"][0]["size"])
        cases["numerically equal float"] = json.dumps(modified)
        for field in ("version", "sourceSha", "temporaryExceptions", "files"):
            modified = json.loads(original)
            del modified[field]
            cases["missing " + field] = json.dumps(modified)
        cases["extra root"] = json.dumps({**manifest, "extra": 1})
        for i, (name, data) in enumerate(cases.items()):
            with self.subTest(case=name):
                package = self.root / f"strict-{i}.tar"
                raw = data.encode()
                with tarfile.open(package, "w", format=tarfile.USTAR_FORMAT) as archive:
                    for path, block in sorted(self.contents.items()):
                        release.add_file(archive, path, raw if path == release.MANIFEST else block)
                receipt = {**self.receipt, "package": release.digest(package.read_bytes()),
                           "manifest": release.digest(raw)}
                target = self.root / f"strict-output-{i}"
                with self.assertRaises(ValueError):
                    release.validate(package, self.sha, receipt, target)
                self.assertFalse(target.exists())

    def test_run_metadata(self):
        metadata = {"id": 321, "name": "pages-candidate-123-1", "expired": False,
                    "workflow_run": {"id": 123, "head_sha": self.sha}}
        args = ["123", "321", metadata["name"], self.sha]
        release.check_identity(metadata, *args)
        for index in range(len(args)):
            wrong = args.copy()
            wrong[index] += "wrong"
            with self.subTest(index=index), self.assertRaises(ValueError):
                release.check_identity(metadata, *wrong)
        with self.assertRaises(ValueError):
            release.check_identity({**metadata, "expired": True}, *args)

    def test_fail_closed_and_freshness_after_queue(self):
        args = ["success", "success", "workflow_dispatch", "refs/heads/main", "new", "new"]
        gate = release.release_candidate
        self.assertTrue(gate(*args))
        for index in (0, 1):
            for result in ("failure", "cancelled", "skipped", ""):
                case = args.copy()
                case[index] = result
                self.assertFalse(gate(*case))
        self.assertFalse(gate("success", "success", "pull_request", "refs/pull/42/merge", "new", "new"))
        self.assertFalse(gate("success", "success", "workflow_dispatch", "refs/heads/development", "new", "new"))
        self.assertEqual([gate(*args[:4], sha, "new") for sha in ("new", "old", "middle")],
                         [True, False, False])


if __name__ == "__main__":
    unittest.main(verbosity=2)
