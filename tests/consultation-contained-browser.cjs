"use strict";

const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const assert = require("node:assert/strict");
const {fixture} = require("./consultation-legacy-fixture.cjs");

async function run(browser, base) {
    const historical = await fixture();
    const context = await browser.newContext();
    const key = "legal_platform_demo_consultation_v43";
    try {
        const page = await context.newPage();
        await page.clock.install({time:new Date("2027-01-05T05:30:00Z")});
        await page.goto(historical.base + "consultation.html");
        await page.evaluate(() => createSession({id:"synthetic-customer", phone:"09000000000"}));
        await page.reload();
        const seed = await page.evaluate(key => {
            for (let count = 0; count < 320; count++) {
                selectTopic(topics[count % 2]);
            }
            selectTopic(topics[0]);
            selectType("متنی");
            chooseLawyer(lawyers[0].id);
            if (!instantBooking() || !consultationPage.acceptRules(true) ||
                !consultationPage.beginPayment() ||
                !consultationPage.confirmPayment("TEST-CONTAINMENT", "TEST-PAYMENT")) return null;
            return Object.fromEntries([SESSION_KEY, CUSTOMER_KEY, key].map(name => [name, sessionStorage.getItem(name)]));
        }, key);
        assert(seed?.[key], "Historical demo fixture must create a valid receipt");
        assert(JSON.parse(seed[key]).events.length >= 320, "Expected long valid history");
        // Keep a fully loaded historical document while verifying the contained one.
        const old = page;
        const contained = await context.newPage();
        await contained.clock.install({time:new Date("2027-01-05T05:30:00Z")});
        const errors = [];
        const scripts = [];
        contained.on("pageerror", error => errors.push(error.message));
        contained.on("request", request => {
            if (request.resourceType() === "script") scripts.push(request.url());
        });
        await contained.addInitScript(({seed, origin}) => {
            if (location.origin === origin && !sessionStorage.getItem("containment-fixture")) {
                for (const [name, value] of Object.entries(seed)) sessionStorage.setItem(name, value);
                sessionStorage.setItem("containment-fixture", "1");
            }
        }, {seed, origin:new URL(base).origin});
        await contained.goto(base + "consultation.html#payment");
        assert.match(await contained.locator("#containedReceipt").innerText(), /TEST-CONTAINMENT/);
        assert.equal(await contained.locator("main button, main form").count(), 0);
        assert(!scripts.some(url => /consultation-page\.js|platform-debug\.js/.test(url)));
        assert(await contained.evaluate(() => typeof consultationPage === "undefined" &&
            typeof paymentSuccess === "undefined" && typeof instantBooking === "undefined" &&
            typeof enterRoom === "undefined" && createConsultationDemoSession({}) === null));
        const healthy = await context.newPage();
        const lateErrors = [];
        healthy.on("pageerror", error => lateErrors.push(error.message));
        await healthy.goto(base + "consultation.html");
        await new Promise(resolve => setTimeout(resolve, 15500));
        assert.deepEqual(lateErrors, [], "Late errors on a healthy contained page");
        await healthy.close();
        const work = await contained.evaluate(() => {
            const original = createConsultationDemoSchedule;
            let replays = 0;
            const text = document.getElementById("containedReceiptText");
            const observer = new MutationObserver(() => {});
            observer.observe(text, {childList:true});
            createConsultationDemoSchedule = (...args) => {
                replays++;
                return original(...args);
            };
            const start = performance.now();
            for (let count = 0; count < 10; count++) {
                window.dispatchEvent(new PageTransitionEvent("pageshow"));
            }
            const result = {replays, rewrites:observer.takeRecords().length, elapsed:performance.now() - start};
            observer.disconnect();
            createConsultationDemoSchedule = original;
            return result;
        });
        console.log("Contained receipt repeated reads", work);
        assert.equal(work.replays, 0);
        assert.equal(work.rewrites, 0);
        const validSession = await contained.evaluate(() => sessionStorage.getItem(SESSION_KEY));
        await contained.evaluate(() => {
            const session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
            session.expiresAt = Date.now() + 500;
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        });
        await contained.clock.fastForward(1500);
        assert(await contained.locator("#containedReceipt").isHidden());
        assert.equal(await contained.locator("#containedReceiptText").textContent(), "");
        await contained.evaluate(value => {
            sessionStorage.setItem(SESSION_KEY, value);
            window.dispatchEvent(new PageTransitionEvent("pageshow"));
        }, validSession);
        const outage = await context.newPage();
        const outageErrors = [];
        outage.on("pageerror", error => outageErrors.push(error.message));
        await outage.route("**/js/consultation-state-v2.2.js?*", route =>
            route.fulfill({status:503, body:"fixture unavailable"}));
        await outage.addInitScript(({seed, origin}) => {
            if (location.origin === origin) {
                for (const [name, value] of Object.entries(seed)) sessionStorage.setItem(name, value);
            }
        }, {seed, origin:new URL(base).origin});
        await outage.clock.install({time:new Date("2027-01-05T05:30:00Z")});
        await outage.goto(base + "consultation.html#payment");
        assert(await outage.locator("#containedReceipt").isHidden());
        assert.equal(await outage.locator("main button, main form").count(), 0);
        assert.deepEqual(outageErrors, []);
        assert.equal(await outage.evaluate(key => sessionStorage.getItem(key), key), seed[key]);
        await outage.close();
        await contained.goto(base + "customer.html");
        await contained.goBack();
        assert.match(await contained.locator("#containedReceipt").innerText(), /TEST-CONTAINMENT/);
        await contained.goForward();
        await contained.goBack();
        assert.equal(await contained.evaluate(key => sessionStorage.getItem(key), key), seed[key]);
        await contained.evaluate(() => {
            const session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
            session.consultationScope = "synthetic-other-owner";
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
            window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
        });
        assert(await contained.locator("#containedReceipt").isHidden());
        assert.equal(await contained.locator("#containedReceiptText").textContent(), "");
        for (const [name, value] of Object.entries(seed)) {
            await contained.evaluate(([k,v]) => sessionStorage.setItem(k,v), [name,value]);
        }
        await contained.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
        assert.match(await contained.locator("#containedReceipt").innerText(), /TEST-CONTAINMENT/);
        const unknown = JSON.stringify({version:100, data:"SYNTHETIC_PRIVATE_MARKER"});
        await contained.evaluate(({key, unknown}) => {
            sessionStorage.setItem(key, unknown);
            window.dispatchEvent(new PageTransitionEvent("pageshow"));
        }, {key, unknown});
        assert(await contained.locator("#containedReceipt").isHidden());
        assert.equal(await contained.evaluate(key => sessionStorage.getItem(key), key), unknown);
        assert(!(await contained.locator("body").innerText()).includes("SYNTHETIC_PRIVATE_MARKER"));
        await contained.route("**/consultation-emergency-fixture.html", route => route.fulfill({
            contentType: "text/html",
            body: readFileSync(join(__dirname, "consultation-emergency-fixture.html"), "utf8")
        }));
        await contained.goto(base + "consultation-emergency-fixture.html");
        assert.equal(await contained.locator("script, input, button, form").count(), 0);
        const preserved = await contained.evaluate(key => sessionStorage.getItem(key), key);
        assert.equal(preserved, unknown);
        await contained.goto(base + "consultation.html");
        await contained.evaluate(() => clearSession());
        assert.equal(await contained.evaluate(key => sessionStorage.getItem(key), key), null);
        assert.deepEqual(errors, []);
        const navigation = await context.newPage();
        await navigation.addInitScript(() => {
            window.addEventListener("pageshow", event => {
                if (event.isTrusted && event.persisted) window.observedRealBFCache = true;
            });
        });
        await navigation.goto(base + "consultation.html");
        await navigation.goto(base + "customer.html");
        await navigation.goBack({waitUntil:"commit"});
        console.log("Trusted BFCache pageshow:",
            await navigation.evaluate(() => window.observedRealBFCache === true));
        await navigation.close();
        assert(await old.evaluate(() => typeof consultationPage.startSession === "function"));
        assert(await old.evaluate(() => consultationPage.getSnapshot().trackingCode === "TEST-CONTAINMENT"));
        console.log("PASS direct entry, ownership, receipt, Back/Forward, pageshow, containment and logout");
    } finally {
        await context.close();
        await historical.close();
    }
}

module.exports = {run};
