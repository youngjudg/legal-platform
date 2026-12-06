"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const base = "http://127.0.0.1:8080/legal-platform/";
const debugPath = "/legal-platform/js/platform-debug.js";
const syntheticError = "SYNTHETIC_DEBUG_ONLY";
const publicMessage = "بخشی از صفحه آماده نشد. لطفاً صفحه را دوباره بارگذاری کنید.";

async function withPage(browser, test) {
    const context = await browser.newContext();
    try { await test(await context.newPage()); }
    finally { await context.close(); }
}

async function defaultIsolation(browser) {
    await withPage(browser, async page => {
        const requests = [];
        const errors = [];
        page.on("request", r => {
            if (new URL(r.url()).pathname === debugPath) requests.push(r.url());
        });
        page.on("pageerror", e => errors.push(e.message));
        await page.addInitScript(() => {
            for (const storage of [localStorage, sessionStorage]) {
                storage.setItem("platformDebug", "true");
                storage.setItem("debug", "1");
            }
        });
        assert((await page.goto(base + "lawyer-auth.html?debug=1&platformDebug=true#debug")).ok());
        assert.deepEqual(requests, []);
        assert.equal(await page.locator("#platformDebugPanel").count(), 0);
        assert.equal(await page.evaluate(() => typeof window.PlatformDebug), "undefined");
        assert(await page.locator("#moduleError").isHidden());
        await page.locator('button[onclick="safeStartRegistration()"]').click();
        assert.equal(await page.evaluate(() => currentLawyerStep), 1);
        assert.deepEqual(errors, []);
    });
}

async function absentDebug(browser) {
    await withPage(browser, async page => {
        await page.route(url => url.pathname === debugPath, route => route.abort());
        assert((await page.goto(base + "lawyer-auth.html")).ok());
        assert(await page.locator("#moduleError").isHidden(), "Optional debug absence raised a public error");
    });
}

async function requiredModuleFailure(browser) {
    await withPage(browser, async page => {
        await page.route("**/js/lawyer-auth.js?*", route => route.abort());
        assert((await page.goto(base + "lawyer-auth.html")).ok());
        assert.equal(await page.locator("#moduleError").innerText(), publicMessage);
        await page.locator('button[onclick="safeStartRegistration()"]').click();
        assert.equal(await page.locator("#moduleError").innerText(), publicMessage);
    });
    await withPage(browser, async page => {
        assert((await page.goto(base + "lawyer-auth.html")).ok());
        await page.evaluate(message => {
            startLawyerRegistration = () => { throw new Error(message); };
        }, syntheticError);
        await page.locator('button[onclick="safeStartRegistration()"]').click();
        assert.equal(await page.locator("#moduleError").innerText(), publicMessage);
        assert(!(await page.locator("body").innerText()).includes(syntheticError));
    });
}

async function developmentOptIn(browser) {
    await withPage(browser, async page => {
        assert((await page.goto(base + "lawyer-auth.html")).ok());
        await page.addScriptTag({url: base + "js/platform-debug.js"});
        assert(await page.locator("#platformDebugPanel").isVisible());
        await page.evaluate(message => window.dispatchEvent(new ErrorEvent("error", {
            message, filename: "fixture.js", lineno: 42, colno: 7
        })), syntheticError);
        const panel = await page.locator("#platformDebugPanel").innerText();
        for (const marker of [syntheticError, "fixture.js", "42"]) assert(panel.includes(marker));
        assert(await page.locator("#moduleError").isHidden());
        await page.evaluate(() => {
            window.PlatformDebug.disable();
            window.dispatchEvent(new ErrorEvent("error", {message:"after disable"}));
        });
        assert.equal(await page.locator("#platformDebugPanel").count(), 0);
        assert.equal(await page.evaluate(() => typeof window.PlatformDebug), "undefined");
    });
}

async function run(browser, development = false) {
    const checks = [defaultIsolation, absentDebug, requiredModuleFailure];
    if (development) checks.push(developmentOptIn);
    for (const check of checks) {
        await check(browser);
        console.log("PASS " + check.name);
    }
}

module.exports = {run};

if (require.main === module) {
    (async () => {
        const browser = await chromium.launch({executablePath: process.env.QUALITY_CHROMIUM_PATH});
        try { await run(browser, true); }
        finally { await browser.close(); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
}
