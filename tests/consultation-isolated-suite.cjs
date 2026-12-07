"use strict";

const {spawn} = require("node:child_process");
const {fixture} = require("./consultation-legacy-fixture.cjs");

async function run() {
    const site = await fixture();
    try {
        for (const file of ["consultation-browser-security.cjs", "consultation-resilience-browser.cjs",
            "consultation-v4.3-browser.cjs", "consultation-v4.3.1-browser.cjs"]) {
            await new Promise((resolve, reject) => {
                const child = spawn(process.execPath, ["tests/" + file], {
                    env:{...process.env, CONSULTATION_TEST_BASE:site.base}, stdio:"inherit"
                });
                child.once("error", reject);
                child.once("exit", code => code === 0 ? resolve() : reject(new Error(file + " failed")));
            });
        }
    } finally { await site.close(); }
}

module.exports = {run};
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
