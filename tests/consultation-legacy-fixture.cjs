"use strict";

const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const baseline = "0ecabb4ae38844d06d5ab323f5de1279fa02abd5";

async function fixture() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "legacy-demo-"));
    const archive = execFileSync("git", ["archive", baseline], {maxBuffer:16 * 1024 * 1024});
    execFileSync("tar", ["-xf", "-", "-C", directory], {input:archive});
    const server = http.createServer((request, response) => {
        const url = new URL(request.url, "http://localhost");
        const match = /^\/legal-platform\/([\w./-]+)$/.exec(url.pathname);
        if (!match || match[1].split("/").includes("..")) return response.writeHead(404).end();
        const file = path.join(directory, match[1]);
        if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) return response.writeHead(404).end();
        const types = {".html":"text/html", ".js":"application/javascript", ".css":"text/css"};
        response.setHeader("Content-Type", (types[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
        fs.createReadStream(file).pipe(response);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    return {
        base: "http://127.0.0.1:" + server.address().port + "/legal-platform/",
        close: () => new Promise(resolve => server.close(() => {
            fs.rmSync(directory, {recursive:true, force:true});
            resolve();
        }))
    };
}

module.exports = {fixture, baseline};
