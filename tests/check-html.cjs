"use strict";

const { globSync, readFileSync } = require("node:fs");
const { HTMLHint } = require("htmlhint");

const rules = {
    "tag-pair": true,
    "tagname-lowercase": true,
    "attr-no-duplication": true,
    "id-unique": true
};

const files = globSync("**/*.html", { exclude: ["**/node_modules/**"] }).sort();
if (files.length === 0) throw new Error("No HTML files found");

for (const file of files) {
    for (const { line, col, message, rule } of HTMLHint.verify(readFileSync(file, "utf8"), rules)) {
        console.error(`${file}:${line}:${col}: ${message} (${rule.id})`);
        process.exitCode = 1;
    }
}

console.log(`Scanned ${files.length} HTML files`);
