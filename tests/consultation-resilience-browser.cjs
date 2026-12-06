"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = "http://127.0.0.1:8080/legal-platform/";

async function run(browser) {
    const failures = [
        ["config.js", 404], ["data.js", 503], ["common.js", 503], ["session.js", 503],
        ["consultation-state-v2.2.js", 503], ["consultation-controller-v1.1.js", 404],
        ["consultation-demo-schedule.js", 503], ["consultation-demo-session.js", "abort"],
        ["consultation-catalog.js", 404], ["consultation-page.js", 503],
        ["consultation-state-v2.2.js", "empty"], ["consultation-demo-session.js", "throws"]
    ];
    for (const [file, failure] of failures) {
        const context = await browser.newContext();
        try {
            const page = await context.newPage();
            const errors = [];
            page.on("pageerror", e => errors.push(e.message));
            const pattern = "**/" + file + "?*";
            await page.route(pattern, route => {
                if (failure === "abort") return route.abort();
                if (failure === "empty") return route.fulfill({ contentType:"application/javascript", body:"" });
                if (failure === "throws") return route.fulfill({ contentType:"application/javascript",
                    body:'function createConsultationDemoSession(){ throw new Error("SYNTHETIC_INIT_FAILURE"); }' });
                return route.fulfill({ status:failure });
            });
            await page.goto(base + "consultation.html");
            await page.waitForFunction(() => document.getElementById("consultationOperations")?.dataset.state === "FAILED", { }, {timeout: 3000});
            assert(await page.locator("#home button.primary").isDisabled());
            assert.match(await page.locator("#consultationStartupStatus").innerText(), /بخش مشاوره آماده نشد/);
            assert.deepEqual(errors, []);
            const action = await page.evaluate(() => window.instantBooking?.());
            assert(action === undefined || action === false);
            await page.unroute(pattern);
            await page.reload();
            await page.waitForFunction(() => document.getElementById("consultationOperations")?.dataset.state === "READY");
            await page.locator("#home button.primary").click();
            assert.equal(await page.locator(".page.active").getAttribute("id"), "topics");
            console.log("PASS resource failure and reload", file, failure);
        } finally { await context.close(); }
    }
}

module.exports = {run};
if (require.main === module) {
    (async () => {
        const browser = await chromium.launch({executablePath:process.env.QUALITY_CHROMIUM_PATH});
        try { await run(browser); } finally { await browser.close(); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
}
