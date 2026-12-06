"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const manifestName = "release-manifest.json";
const allowlistPath = "scripts/release-allowlist.json";
const runnablePages = ["index.html", "customer.html", "customer-auth.html",
    "lawyer.html", "lawyer-auth.html", "consultation.html"];

function git(root, args, encoding) {
    return execFileSync("git", args, { cwd: root, encoding, maxBuffer: 8 * 1024 * 1024 });
}

function readAllowlist(root, sha) {
    const { version, files, temporaryExceptions } = JSON.parse(
        git(root, ["show", sha + ":" + allowlistPath], "utf8")
    );
    if (version !== 1 || !Array.isArray(files)) throw new Error("Invalid release allowlist schema");
    const seen = new Set();
    for (const file of files) {
        if (typeof file !== "string" ||
            !/^(?:[a-z0-9][a-z0-9.-]*\/)*[a-z0-9][a-z0-9.-]*$/i.test(file) ||
            !/\.(?:html|css|js)$/.test(file) ||
            file.split("/").some(part => part.endsWith("."))) {
            throw new Error("Invalid release path: " + JSON.stringify(file));
        }
        const key = file.toLowerCase();
        if (seen.has(key)) throw new Error("Duplicate release destination: " + file);
        seen.add(key);
    }
    for (const page of runnablePages) {
        if (!files.includes(page)) throw new Error("Missing required page: " + page);
    }
    if (!temporaryExceptions || Array.isArray(temporaryExceptions) || typeof temporaryExceptions !== "object" ||
        Object.entries(temporaryExceptions).some(([file, reason]) =>
            !files.includes(file) || typeof reason !== "string" || !reason.trim())) {
        throw new Error("Invalid release exception metadata");
    }
    return { files: [...files].sort(), temporaryExceptions };
}

function assertStaticResources(staging, files) {
    const allowed = new Set(files);
    for (const file of files) {
        if (!/\.(?:html|css)$/.test(file)) continue;
        const source = fs.readFileSync(path.join(staging, file), "utf8");
        const references = file.endsWith(".html")
            ? source.matchAll(/<(?:script|link|img|a|source)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)
            : source.matchAll(/(?:url\(\s*|@import\s+)["']?([^"')\s;]+)/gi);
        for (const [, reference] of references) {
            if (reference.startsWith("#")) continue;
            const relative = reference.split(/[?#]/)[0];
            const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
            if (relative.startsWith("/") || !allowed.has(target)) {
                throw new Error("Missing or unsupported release reference: " + file + " -> " + reference);
            }
        }
    }
}

function build(root) {
    const sourceSha = git(root, ["rev-parse", "--verify", "HEAD^{commit}"], "utf8").trim();
    const { files, temporaryExceptions } = readAllowlist(root, sourceSha);
    const tracked = new Map(
        git(root, ["ls-tree", "-r", "-z", sourceSha], "utf8").split("\0").filter(Boolean).map(entry => {
            const [meta, file] = entry.split("\t");
            return [file, meta.split(" ")];
        })
    );
    const output = path.join(root, "dist");
    const staging = fs.mkdtempSync(path.join(root, ".release-staging-"));
    try {
        const manifest = { version: 1, sourceSha, temporaryExceptions, files: [] };
        for (const file of files) {
            const [mode, type, hash] = tracked.get(file) || [];
            if (type !== "blob" || !["100644", "100755"].includes(mode)) {
                throw new Error("Missing or non-regular release source: " + file);
            }
            const bytes = git(root, ["cat-file", "blob", hash]);
            const destination = path.join(staging, file);
            fs.mkdirSync(path.dirname(destination), { recursive: true });
            fs.writeFileSync(destination, bytes, { flag: "wx" });
            manifest.files.push({
                path: file, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex")
            });
        }
        assertStaticResources(staging, files);
        fs.writeFileSync(path.join(staging, manifestName), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
        // Never follow an existing symlink to a location outside this checkout.
        if (fs.lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink()) {
            throw new Error("Release output must not be a symlink");
        }
        fs.rmSync(output, { recursive: true, force: true });
        fs.renameSync(staging, output);
        return manifest;
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }
}

if (require.main === module) {
    try {
        const manifest = build(path.resolve(__dirname, ".."));
        console.log("Built " + manifest.files.length + " release files from " + manifest.sourceSha + " into dist/");
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { build, manifestName, readAllowlist };
