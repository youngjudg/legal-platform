"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createHash } = require("node:crypto");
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
            const throwingModule = 'function createConsultationDemoSession(){ throw new Error("SYNTHETIC_INIT_FAILURE"); }';
            const fixturePage = "**/consultation.html";
            if (failure === "throws") {
                const hash = createHash("sha256").update(throwingModule).digest("base64");
                await page.route(fixturePage, async route => {
                    const response = await route.fetch();
                    const body = (await response.text()).replace(
                        /(<script[^>]+src="js\/consultation-demo-session\.js[^"]*" integrity=")[^"]+/,
                        '$1sha256-' + hash);
                    await route.fulfill({response, body});
                });
            }
            await page.route(pattern, route => {
                if (failure === "abort") return route.abort();
                if (failure === "empty") return route.fulfill({ contentType:"application/javascript", body:"" });
                if (failure === "throws") return route.fulfill({ contentType:"application/javascript",
                    body:throwingModule });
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
            if (failure === "throws") await page.unroute(fixturePage);
            await page.reload();
            await page.waitForFunction(() => document.getElementById("consultationOperations")?.dataset.state === "READY");
            await page.locator("#home button.primary").click();
            assert.equal(await page.locator(".page.active").getAttribute("id"), "topics");
            console.log("PASS resource failure and reload", file, failure);
        } finally { await context.close(); }
    }
    await lateResponse(browser);
    await preserveRecovery(browser);
    await mixedVersions(browser);
}

async function lateResponse(browser) {
    const context = await browser.newContext();
    try {
        const page = await context.newPage();
        await page.clock.install();
        let pending;
        await page.route("**/consultation-state-v2.2.js?*", route => { pending = route; });
        await page.goto(base + "consultation.html", {waitUntil:"commit"});
        await page.locator("#consultationOperations").waitFor();
        assert(await page.locator("#home button.primary").isDisabled());
        await page.clock.fastForward(16000);
        assert.equal(await page.locator("#consultationOperations").getAttribute("data-state"), "FAILED");
        assert(pending, "Expected the state request to be held");
        await pending.continue();
        await page.waitForLoadState("load");
        assert.equal(await page.locator("#consultationOperations").getAttribute("data-state"), "FAILED");
        assert(await page.locator("#home button.primary").isDisabled());
        console.log("PASS timeout stays failed after late response");
    } finally { await context.close(); }
}

async function preserveRecovery(browser) {
    for (const reserved of [false, true]) {
        const context = await browser.newContext();
        try {
            const page = await context.newPage();
            await page.clock.install({time:new Date("2027-01-05T05:30:00Z")});
            await page.goto(base + "consultation.html");
            await page.evaluate(reserved => {
                selectTopic(topics[0]);
                selectType("متنی");
                chooseLawyer(lawyers[0].id);
                if (reserved) {
                    document.querySelector("#bookingDate").value = "2027-01-05";
                    document.querySelector("#bookingTime").value = "10:00";
                    reserveBooking();
                } else instantBooking();
            }, reserved);
            await page.locator("#acceptRules").check();
            await page.locator("#payButton").click();
            await page.locator("#payment button[onclick='paymentSuccess()']").click();
            const receipt = await page.locator("#receiptContent").textContent();
            const key = "legal_platform_demo_consultation_v43";
            const saved = await page.evaluate(key => sessionStorage.getItem(key), key);
            assert(saved);
            const pattern = "**/consultation-demo-session.js?*";
            await page.route(pattern, route => route.fulfill({status:503}));
            await page.reload();
            await page.evaluate(() => {
                for (const name of ["instantBooking", "reserveBooking", "paymentSuccess", "enterRoom", "payForExtension"]) {
                    if (window[name]() !== false) throw new Error("Operation not closed: " + name);
                }
            });
            const afterFailure = JSON.parse(await page.evaluate(key => sessionStorage.getItem(key), key));
            const beforeFailure = JSON.parse(saved);
            assert.deepEqual(afterFailure.events, beforeFailure.events);
            assert.equal(afterFailure.owner, beforeFailure.owner);
            assert.equal(afterFailure.temporal.phase, "closed");
            assert(afterFailure.watermark >= beforeFailure.watermark);
            await page.unroute(pattern);
            await page.reload();
            const initial = await page.evaluate(() => consultationPage.getSnapshot());
            await page.evaluate(() => paymentSuccess());
            const after = await page.evaluate(() => consultationPage.getSnapshot());
            assert.equal(after.trackingCode, initial.trackingCode);
            assert.deepEqual(after.reservation, initial.reservation);
            assert.equal(await page.locator("#receiptContent").textContent(), receipt);
            console.log("PASS preserved", reserved ? "scheduled reservation and receipt" : "immediate receipt");
        } finally { await context.close(); }
    }
}

async function mixedVersions(browser) {
    const {execFileSync} = require("node:child_process");
    const baseline = "0bb77fdf26ca8e0e6d9ea027f3edad05fdbb7613";
    const old = file => execFileSync("git", ["show", baseline + ":" + file]);
    for (const oldHtml of [false, true]) {
        const context = await browser.newContext();
        try {
            const page = await context.newPage();
            if (oldHtml) {
                await page.route("**/consultation.html", route => route.fulfill({
                    contentType:"text/html", body:old("consultation.html")
                }));
            } else {
                await page.route("**/consultation-page.js?*", route => route.fulfill({
                    contentType:"application/javascript", body:old("js/consultation-page.js")
                }));
            }
            await page.goto(base + "consultation.html");
            assert(await page.locator("#home button.primary").isDisabled());
            assert.equal(await page.evaluate(() => window.instantBooking?.() ?? false), false);
            await page.unrouteAll();
            await page.reload();
            assert.equal(await page.locator("#consultationOperations").getAttribute("data-state"), "READY");
            console.log("PASS mixed versions and reload", oldHtml ? "old HTML" : "old JavaScript");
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
