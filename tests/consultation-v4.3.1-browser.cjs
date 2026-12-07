"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const url = (process.env.CONSULTATION_TEST_BASE || "http://127.0.0.1:8080/legal-platform/") + "consultation.html";

async function prepare(page, { reserved = false, type = "متنی" } = {}) {
    assert(await page.evaluate(({ reserved, type }) => {
        if (!selectTopic(topics[0]) || !selectType(type) || !chooseLawyer(lawyers[0].id)) return false;
        if (!reserved) return instantBooking();
        document.getElementById("bookingDate").value = "2027-01-05";
        document.getElementById("bookingTime").value = "18:00";
        return reserveBooking();
    }, { reserved, type }));
}

async function settle(page) {
    await page.locator("#acceptRules").check();
    await page.locator("#payButton").click();
    await page.locator("#payment button[onclick='paymentSuccess()']").click();
}

const state = page => page.evaluate(() => consultationPage.getSnapshot());

async function pressureAndFailure(page) {
    for (const [type, price] of [["متنی",450000], ["صوتی",550000], ["تصویری",650000]]) {
        await prepare(page, { type });
        assert.equal((await state(page)).invoice.amount, price);
        if (type !== "تصویری") {
            assert(await page.evaluate(() => consultationPage.cancelConsultation() && consultationPage.reset()));
        }
    }

    await page.evaluate(() => {
        for (let i = 0; i < 500; i++) consultationPage.acceptRules(i % 2 === 0);
    });
    await settle(page);
    const receipt = await page.locator("#receiptContent").textContent();
    assert.match(receipt, /تاریخ ثبت:.*وضعیت: پرداخت موفق/);
    await page.reload();
    assert.equal(await page.locator("#receiptContent").textContent(), receipt);
    await page.locator("#roomButton").click();
    const before = await state(page);
    assert.equal(before.consultationId, 3);
    await page.locator("#room button[onclick*=extension]").click();
    await page.locator("#extensionDurations button:first-child").click();
    await page.locator("#extensionApprove").click();
    await page.locator("#extensionPaymentFail").click();
    await page.reload();
    assert(await page.locator("#extensionPaymentFailureNotice").isVisible());
    assert.equal((await state(page)).sessionDeadline, before.sessionDeadline);
    await page.locator("#extensionPaymentConfirm").click();
    assert((await state(page)).sessionDeadline > before.sessionDeadline);
    await page.clock.fastForward(46 * 60000);
    await page.locator(".stars button:last-child").click();
    await page.locator("#review button.primary").click();
    assert.equal(await page.locator(".stars button.selected").count(), 0);

    await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key === CONSULTATION_DEMO_STORAGE_KEY) throw new DOMException("Test quota", "QuotaExceededError");
            return original.call(this, key, value);
        };
        consultationPage.tick();
    });
    await page.clock.fastForward(1000);
    assert(await page.locator("#consultationRecoveryStatus").isVisible());
}

async function calendar(page, reserved) {
    await prepare(page, { reserved });
    await settle(page);
    const before = await state(page);
    await page.clock.fastForward(90 * 60000);
    await page.locator("#roomButton").click();
    const after = await state(page);
    assert.equal(after.state, reserved ? "reserved" : "paid");
    assert.equal(after.trackingCode, before.trackingCode);
    assert.match(await page.locator("#consultationNotice").textContent(), /تداخل/);
}

async function rollbackAndResume(page) {
    await prepare(page);
    await settle(page);
    await page.locator("#roomButton").click();
    const original = await state(page);
    await page.clock.setSystemTime(new Date("2027-01-05T13:00:00Z"));
    await page.reload();
    assert.equal((await state(page)).sessionDeadline, original.sessionDeadline);

    // Advance the clock without delivering interval ticks, then simulate the return
    // of a visible tab. Visibility changes cannot create an additional interval.
    await page.evaluate(() => {
        clearInterval(consultationTimer);
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.setSystemTime(original.sessionDeadline + 1000);
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: false });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal((await state(page)).state, "ended");
    assert.equal(await page.locator(".page.active").getAttribute("id"), "review");
}

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.QUALITY_CHROMIUM_PATH });
    try {
        for (const [name, run] of [
            ["recovery pressure, prices, receipt, failed retry, rating and quota notice", pressureAndFailure],
            ["late immediate start preserves paid receipt", page => calendar(page, false)],
            ["late reserved start preserves paid receipt", page => calendar(page, true)],
            ["clock rollback, stopped ticks and visible-tab expiry", rollbackAndResume]
        ]) {
            const context = await browser.newContext({ timezoneId: "America/Los_Angeles" });
            try {
                const page = await context.newPage();
                const errors = [];
                page.on("pageerror", error => errors.push(error.message));
                page.setDefaultTimeout(5000);
                await page.clock.install({ time: new Date("2027-01-05T14:00:00Z") });
                await page.goto(url);
                await run(page);
                assert.deepEqual(errors, [], name);
                console.log("PASS " + name);
            } finally {
                await context.close();
            }
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
