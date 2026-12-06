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
}

async function safePublicDiagnostics(browser) {
    await withPage(browser, async page => {
        const markers = [
            "IDENTITY", "NATIONAL_ID", "PHONE", "CASE", "DOCUMENT", "PAYMENT",
            "SESSION", "AUTH_TOKEN", "MESSAGE", "STACK", "CAUSE", "NESTED"
        ].map(label => "FAKE_DIAGNOSTIC_" + label);
        const browserMessages = [];
        const pageErrors = [];
        page.on("console", event => browserMessages.push(event.text()));
        page.on("pageerror", error => pageErrors.push(error.message));
        await page.addInitScript(() => {
            window.capturedDiagnostics = [];
            for (const method of ["log", "error", "warn", "info", "debug", "table", "trace", "dir"]) {
                const original = console[method].bind(console);
                console[method] = (...args) => {
                    // Record object type as well: JSON serialization can omit Error fields.
                    capturedDiagnostics.push([method, ...args.map(arg =>
                        typeof arg === "string" ? arg : "<" + typeof arg + ">")]);
                    original(...args);
                };
            }
        });
        assert((await page.goto(base + "lawyer-auth.html")).ok());
        await page.evaluate(markers => {
            const error = new Error(markers.slice(0, 9).join(" "), {
                cause: {message: markers[10], nested: {secret: markers[11]}}
            });
            error.stack = markers[9];
            startLawyerRegistration = () => { throw error; };
            if (!registerPlatformBackGuard("home", () => { throw error; })) throw new Error("Missing guard fixture");
            if (checkPlatformBackGuard() !== false) throw new Error("Guard should deny navigation");
            if (showPage(markers[0]) !== false) throw new Error("Unknown page should be rejected");
        }, markers);
        await page.locator('button[onclick="safeStartRegistration()"]').click();
        assert.equal(await page.locator("#moduleError").innerText(), publicMessage);
        const diagnostics = await page.evaluate(() => capturedDiagnostics);
        const observed = JSON.stringify([diagnostics, browserMessages, pageErrors, await page.locator("body").innerText()]);
        assert(!markers.some(marker => observed.includes(marker)), "Synthetic marker escaped to Console or UI");
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(diagnostics, [
            ["error", "[PLATFORM_BACK_GUARD_FAILED] Platform back guard failed."],
            ["warn", "[PLATFORM_INVALID_PAGE] Invalid platform page."],
            ["error", "[LAWYER_REGISTRATION_START_FAILED] Lawyer registration could not start."]
        ]);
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
    const checks = [defaultIsolation, absentDebug, requiredModuleFailure, safePublicDiagnostics];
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
