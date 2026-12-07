"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const base = "http://127.0.0.1:8080/legal-platform/";

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.QUALITY_CHROMIUM_PATH });
    try {
        for (const mode of ["instant", "reserved"]) {
            const context = await browser.newContext({ timezoneId: "America/Los_Angeles" });
            const page = await context.newPage();
            const errors = [];
            page.on("pageerror", error => errors.push(error.message));
            await page.clock.install({ time: new Date("2027-01-05T05:30:00Z") });
            page.setDefaultTimeout(5000);
            await page.goto(base + "consultation.html");
            const click = selector => page.locator(selector).click();
            const active = () => page.locator(".page.active").getAttribute("id");
            assert.equal(await page.evaluate(() => navigateConsultation("payment")), false);
            await click("#home button.primary");
            await click("#topicList button:first-child");
            await click("#types button[onclick*='متنی']");
            await click("#lawyerList .card:first-child button.primary");
            if (mode === "reserved") {
                await page.locator("#bookingDate").fill("2027-01-05");
                await page.locator("#bookingTime").selectOption("19:00");
                await click("#booking button[onclick='reserveBooking()']");
                assert.equal(await active(), "booking");
                await page.locator("#bookingTime").selectOption("10:00");
                await click("#booking button[onclick='reserveBooking()']");
            } else {
                await click("#instantOption button");
            }
            assert.equal(await active(), "invoice");
            await page.locator("#acceptRules").check();
            await click("#payButton");
            assert.equal(await active(), "payment");
            await click("#payment button[onclick='paymentFailure()']");
            assert.equal(await active(), "failed");
            await click("#failed button.primary");
            await click("#payment button[onclick='paymentSuccess()']");
            assert.equal(await active(), "receipt");
            if (mode === "reserved") {
                assert(await page.locator("#roomButton").isDisabled());
                await page.clock.fastForward(3600000);
            }
            await click("#roomButton");
            assert.equal(await active(), "room");
            const deadline = await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline);
            await page.locator("#messageInput").fill("متن ساختگی برای آزمون");
            await click("#sendButton");
            assert.match(await page.locator("#chatBox").textContent(), /متن ساختگی/);
            assert(!(await page.evaluate(() => sessionStorage.getItem(CONSULTATION_DEMO_STORAGE_KEY)))
                .includes("متن ساختگی"));
            await click("#room button[onclick*=extension]");
            await click("#extensionDurations button:first-child");
            await click("#extensionApprove");
            await click("#extensionPaymentFail");
            assert.equal(await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline), deadline);
            assert.equal(await active(), "extension-payment");
            await click("#extensionPaymentConfirm");
            assert.equal(await active(), "room");
            const extended = await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline);
            assert(extended > deadline);
            assert.equal(await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline), extended);
            await page.clock.fastForward(46 * 60000);
            assert.equal(await active(), "review");
            await click(".stars button:last-child");
            await click("#review button.primary");
            assert.equal(await active(), "completed");
            const tracking = await page.evaluate(() => consultationPage.getSnapshot().trackingCode);
            const key = "legal_platform_demo_consultation_v43";
            await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
            await page.evaluate(() => consultationPage.checkpoint());
            const saved = await page.evaluate(key => sessionStorage.getItem(key), key);
            const bridge = "72ecbd011e3c152b8fecbf36d6ac0447a0ca4b9a";
            const route = /\/(consultation\.html|js\/consultation-(?:page|demo-session)\.js)(?:\?|$)/;
            const {execFileSync} = require("node:child_process");
            await page.route(route, request => {
                const file = new URL(request.request().url()).pathname.slice("/legal-platform/".length);
                return request.fulfill({
                    contentType: file.endsWith(".html") ? "text/html" : "application/javascript",
                    body: execFileSync("git", ["show", bridge + ":" + file])
                });
            });
            await page.reload();
            assert.equal(await active(), "receipt");
            assert(await page.locator("#roomButton").isDisabled());
            assert.equal(await page.evaluate(() => consultationPage.confirmPayment("TEST-RETRY", "TEST-RETRY")), false);
            assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), saved);
            await page.unroute(route);
            await page.reload();
            assert.equal(await active(), "receipt");
            assert(await page.locator("#roomButton").isDisabled());
            assert.equal(await page.evaluate(() => consultationPage.getSnapshot().trackingCode), tracking);
            assert.equal(await page.evaluate(() => consultationPage.getRecoveryTrust()), "UNCERTAIN");
            assert.deepEqual(errors, []);
            await context.close();
            console.log("PASS browser " + mode + " consultation, reload, failure, extension and expiry");
        }
        const page = await browser.newPage({ timezoneId: "Pacific/Auckland" });
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.clock.install({ time: new Date("2027-01-05T05:30:00Z") });
        await page.route(/\/js\/config\.js\?/, async route => {
            const response = await route.fetch();
            const source = await response.text();
            assert.match(source, /initialDurationMinutes: 30/);
            await route.fulfill({ response, body: source
                .replace("initialDurationMinutes: 30", "initialDurationMinutes: 12")
                .replace("warningBeforeEndMinutes: 5", "warningBeforeEndMinutes: 2") });
        });
        await page.goto(base + "consultation.html");
        await page.evaluate(() => createSession({ id: "demo-customer", phone: "09000000000" }));
        await page.reload();
        await page.locator("#home button.primary").click();
        await page.locator("#topicList button:first-child").click();
        await page.locator("#types button[onclick*='متنی']").click();
        await page.locator("#lawyerList .card:first-child button.primary").click();
        await page.locator("#instantOption button").click();
        assert.match(await page.locator("#invoiceContent").textContent(), /12 دقیقه/);
        await page.locator("#acceptRules").check();
        await page.locator("#payButton").click();
        await page.locator("#payment button[onclick='paymentSuccess()']").click();
        await page.locator("#roomButton").click();
        await page.clock.fastForward(10 * 60000 + 1000);
        assert(await page.locator("#timeWarning").isVisible());
        await page.evaluate(() => clearSession());
        await page.reload();
        assert.equal(await page.locator(".page.active").getAttribute("id"), "home");
        assert.deepEqual(errors, []);
        await page.close();
        console.log("PASS browser central duration and warning overrides, plus explicit logout recovery");
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
