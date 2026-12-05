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
            await page.clock.pauseAt(new Date("2027-01-05T05:30:01Z"));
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
            await page.reload();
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
            await page.reload();
            assert.equal(await active(), "extension-payment");
            await click("#extensionPaymentConfirm");
            assert.equal(await active(), "room");
            const extended = await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline);
            assert(extended > deadline);
            await page.reload();
            assert.equal(await page.evaluate(() => consultationPage.getSnapshot().sessionDeadline), extended);
            await page.clock.fastForward(46 * 60000);
            assert.equal(await active(), "review");
            await click(".stars button:last-child");
            await click("#review button.primary");
            assert.equal(await active(), "completed");
            assert.deepEqual(errors, []);
            await context.close();
            console.log("PASS browser " + mode + " consultation, reload, failure, extension and expiry");
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
