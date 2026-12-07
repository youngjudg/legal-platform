"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const test = require("node:test");
const { build, manifestName } = require("../scripts/build-release.cjs");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist");
const baseline = "a49174f184af4d7b75f760e98d6cb9b62f597194";
const git = (cwd, ...args) =>
    execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function verifyArtifact(expected) {
    const actual = fs.readdirSync(output, { recursive: true, withFileTypes: true })
        .filter(entry => !entry.isDirectory())
        .map(entry => {
            assert(entry.isFile(), "Non-regular artifact file: " + entry.name);
            return path.relative(output, path.join(entry.parentPath, entry.name));
        }).sort();
    assert.deepEqual(actual, [...expected, manifestName].sort());
    const manifest = JSON.parse(fs.readFileSync(path.join(output, manifestName), "utf8"));
    assert.deepEqual(manifest.files.map(entry => entry.path), expected);
    assert.equal(manifest.sourceSha, git(root, "rev-parse", "HEAD").toString().trim());
    for (const { path: file, size, sha256 } of manifest.files) {
        const bytes = fs.readFileSync(path.join(output, file));
        assert.equal(bytes.length, size, file);
        assert.equal(hash(bytes), sha256, file);
        assert.deepEqual(bytes, git(root, "show", manifest.sourceSha + ":" + file), file);
        if (file === "lawyer-auth.html") {
            assert.doesNotMatch(bytes.toString(), /platform-debug\.js|PlatformDebug|platformDebugPanel/);
        } else if (file === "consultation.html") {
            const html = bytes.toString();
            const script = git(root, "show", manifest.sourceSha + ":js/consultation-page.js");
            assert(html.includes('integrity="sha256-' + createHash("sha256").update(script).digest("base64") + '"'));
            assert.match(html, /id="consultationOperations" data-state="LOADING" disabled/);
        } else if (file === "js/consultation-page.js") {
            assert.match(bytes.toString(), /if \(!consultationReady\(\)\) return false/);
        } else if (file === "js/config.js") {
            const original = git(root, "show", baseline + ":" + file).toString();
            assert.match(original, /periodicInquiryEnabled: true/);
            assert.equal(bytes.toString(), original.replace(
                "periodicInquiryEnabled: true", "periodicInquiryEnabled: false"
            ), "Unexpected central configuration change");
        } else if (file === "js/lawyer-inquiry.js") {
            // Reviewed B1.3.1 implementation of the disabled periodic inquiry policy.
            assert.equal(hash(bytes), "c8301450ff98eb03a3fbc2cee35d69f8b412c7cad4de8ac35476e7a4bbb062d9");
        } else if (file === "js/common.js") {
            const original = git(root, "show", baseline + ":" + file).toString();
            const expected = original.replace(
                'console.warn(\n            "Invalid platform page:",\n            id\n        );',
                'console.warn("[PLATFORM_INVALID_PAGE] Invalid platform page.");'
            ).replace(
                '} catch (error) {\n\n        console.error(\n            "Platform back guard failed:",\n            error\n        );',
                '} catch {\n\n        console.error("[PLATFORM_BACK_GUARD_FAILED] Platform back guard failed.");'
            );
            assert.equal(bytes.toString(), expected, "Unexpected shared navigation change");
        } else {
            assert.deepEqual(bytes, git(root, "show", baseline + ":" + file), "Changed baseline asset: " + file);
        }
    }
    assert.deepEqual(manifest.temporaryExceptions, {});
    assert.equal(manifest.files.length, 33);
    assert(!expected.includes("js/platform-debug.js"));
    assert(!expected.some(file => file === "AGENTS.md" || file.startsWith("docs/") || file.startsWith("backend/")));
    return fs.readFileSync(path.join(output, manifestName));
}

test("two clean builds match the allowlist, baseline assets, and complete manifest", () => {
    const first = build(root);
    const expected = JSON.parse(git(root, "show", first.sourceSha + ":scripts/release-allowlist.json")).files.sort();
    const before = verifyArtifact(expected);
    const stale = path.join(output, "previous-build.txt");
    fs.writeFileSync(stale, "must never survive");
    assert.throws(() => verifyArtifact(expected), { name: "AssertionError" });
    fs.rmSync(path.join(output, "index.html"));
    assert.throws(() => verifyArtifact(expected), { name: "AssertionError" });
    build(root);
    assert.deepEqual(verifyArtifact(expected), before);
    assert(!fs.existsSync(stale));
    assert.equal(git(root, "ls-files", "dist/").length, 0);
});

function fixture(callback) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "artifact-negative-"));
    try {
        git(directory, "init", "-q");
        fs.mkdirSync(path.join(directory, "scripts"));
        const files = ["index.html", "customer.html", "customer-auth.html", "lawyer.html",
            "lawyer-auth.html", "consultation.html"];
        for (const file of files) fs.writeFileSync(path.join(directory, file), "<!doctype html>");
        const { expected, beforeBuild } = callback(directory, files);
        fs.writeFileSync(path.join(directory, "scripts/release-allowlist.json"),
            JSON.stringify({ version: 1, files, temporaryExceptions: {} }));
        git(directory, "add", ".");
        git(directory, "-c", "user.name=Artifact Test", "-c", "user.email=artifact@example.invalid",
            "commit", "-qm", "test fixture");
        if (beforeBuild) beforeBuild();
        assert.throws(() => build(directory), expected);
        if (!beforeBuild) assert(!fs.existsSync(path.join(directory, "dist")));
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

test("bad allowlists, missing input, missing dependency and non-regular input fail closed", () => {
    fixture((_, files) => { files.pop(); return {expected: /Missing required page/}; });
    fixture((_, files) => { files.push("../other.js"); return {expected: /Invalid release path/}; });
    fixture((_, files) => { files.push("INDEX.html"); return {expected: /Duplicate release destination/}; });
    fixture((_, files) => { files.push("absent.js"); return {expected: /Missing or non-regular release source/}; });
    fixture(directory => {
        fs.writeFileSync(path.join(directory, "index.html"), '<script src="need.js?v=1"></script>');
        return {expected: /Missing or unsupported release reference/};
    });
    fixture((directory, files) => {
        files.push("link.js");
        fs.symlinkSync("index.html", path.join(directory, "link.js"));
        return {expected: /Missing or non-regular release source/};
    });
    fixture(directory => ({
        expected: /output must not be a symlink/,
        beforeBuild() { fs.symlinkSync("scripts", path.join(directory, "dist")); }
    }));
});
