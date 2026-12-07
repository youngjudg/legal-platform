"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const { execFileSync, spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const base = "http://127.0.0.1:8080/legal-platform/";
const prefix = new URL(base).pathname;
const baseline = "a49174f184af4d7b75f760e98d6cb9b62f597194";
const executablePath = process.env.QUALITY_CHROMIUM_PATH;
const mime = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
    ".json": "application/json" };
const allowed = new Set(require("../scripts/release-allowlist.json").files);
const published = new Set([...allowed, "release-manifest.json"]);

function startServer() {
    let source = "artifact";
    let revalidated = 0;
    let checkRequests = false;
    const failedRequests = [];
    function missing(response, url) {
        if (checkRequests && url.pathname !== "/favicon.ico") failedRequests.push(url.pathname);
        response.writeHead(404).end();
    }
    const baselineFiles = new Set(execFileSync("git", ["ls-tree", "-r", "--name-only", baseline],
        { cwd: root, encoding: "utf8" }).trim().split("\n"));
    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, base);
            if (!url.pathname.startsWith(prefix)) return missing(response, url);
            const file = url.pathname.slice(prefix.length) || "index.html";
            if (!/^(?:[\w][\w.-]*\/)*[\w][\w.-]*$/.test(file)) return missing(response, url);
            const data = source === "baseline" && baselineFiles.has(file)
                ? execFileSync("git", ["show", baseline + ":" + file], { cwd: root })
                : source === "artifact" ? await fs.readFile(path.join(process.env.RELEASE_TEST_ROOT || path.join(root, "dist"), file)) : null;
            if (!data) return missing(response, url);
            const tag = '"' + createHash("sha256").update(data).digest("hex") + '"';
            // Test-server fixture only. Force revalidation without changing deployed cache policy.
            response.setHeader("Cache-Control", "max-age=0");
            response.setHeader("ETag", tag);
            if (request.headers["if-none-match"] === tag) {
                if (source === "artifact" && /\.(js|css)$/.test(file)) revalidated++;
                return response.writeHead(304).end();
            }
            response.setHeader("Content-Type", (mime[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
            response.writeHead(200).end(data);
        } catch (error) {
            if (["ENOENT", "EISDIR", "ENOTDIR"].includes(error.code)) missing(response, new URL(request.url, base));
            else response.writeHead(500).end(error.message);
        }
    });
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(8080, "127.0.0.1", () => resolve({
            source(value) { source = value; },
            servingBaseline: () => source === "baseline",
            revalidated: () => revalidated,
            trackFailures() { checkRequests = true; },
            failedRequests,
            close: () => new Promise(done => server.close(done))
        }));
    });
}

function track(context, errors, servingBaseline) {
    context.on("requestfailed", request => errors.push(request.url() + ": " + request.failure()?.errorText));
    context.on("response", response => {
        const url = new URL(response.url());
        if (servingBaseline() && url.href === base + "js/platform-debug.js?v=1.0" &&
            response.ok()) return;
        if (url.origin !== new URL(base).origin || !url.pathname.startsWith(prefix)) {
            errors.push("Resource outside artifact: " + url);
        } else if (response.status() >= 400 || !published.has(url.pathname.slice(prefix.length) || "index.html")) {
            errors.push("Invalid artifact response: " + response.status() + " " + url);
        }
    });
    context.on("page", page => {
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
            const location = message.location().url;
            const implicitIcon = location === new URL("/favicon.ico", base).href &&
                /404/.test(message.text());
            if (message.type() === "error" && !implicitIcon) errors.push(location + ": " + message.text());
        });
        page.on("dialog", dialog => {
            if ([
                "آیا می‌خواهید از حساب کاربری خارج شوید؟",
                "آیا از خروج از حساب کاربری اطمینان دارید؟",
                "از حساب کاربری خارج شدید.",
                "با موفقیت از حساب کاربری خارج شدید.",
                "تصویر پروانه معتبر وکالت به‌صورت آزمایشی ثبت شد.",
                "تصویر کارت ملی به‌صورت آزمایشی ثبت شد.",
                "مدارک تحصیلی به‌صورت آزمایشی ثبت شد.",
                "تقاضای تصویری ثبت‌نام به‌صورت آزمایشی ثبت شد."
            ].includes(dialog.message())) return dialog.accept();
            errors.push("Unexpected dialog: " + dialog.message());
            return dialog.dismiss();
        });
    });
}

async function goto(page, file) {
    assert((await page.goto(base + file)).ok());
}

async function navigation(page) {
    await goto(page, "");
    await page.locator("button[onclick='openCustomer()']").click();
    await page.waitForURL(base + "customer.html*");
    assert(await page.locator("#guestPanel").isVisible());
    await goto(page, "");
    await page.locator("button[onclick='openLawyer()']").click();
    await page.waitForURL(base + "lawyer.html*");
}

async function customerJourney(page) {
    await goto(page, "customer-auth.html");
    await page.locator('#home button[onclick="showPage(\'register\')"]').click();
    await page.locator("#fullName").fill("کاربر آزمایشی");
    await page.locator("#registerPhone").fill("09000000000");
    await page.locator("#acceptRules").check();
    await page.locator("button[onclick='registerCustomer()']").click();
    await page.locator("#otpCode").fill("123456");
    await page.locator("button[onclick='verifyOTP()']").click();
    assert(await page.evaluate(() => isLoggedIn()));
    await page.locator("button[onclick='logoutCustomer()']").click();
    assert.equal(await page.evaluate(() => isLoggedIn()), false);
    await page.locator('#home button[onclick="showPage(\'login\')"]').click();
    await page.locator("#loginPhone").fill("09000000000");
    await page.locator("button[onclick='loginCustomer()']").click();
    await page.locator("#otpCode").fill("123456");
    await page.locator("button[onclick='verifyOTP()']").click();
    assert(await page.evaluate(() => isLoggedIn()));
    await goto(page, "customer.html");
    assert.match(await page.locator("#customerWelcome").textContent(), /کاربر آزمایشی/);
    await page.locator("button[onclick*=consultation]").click();
    await page.waitForURL(base + "consultation.html*");
    await page.locator("#home button.primary").click();
    await page.locator("#topicList button:first-child").click();
    assert(await page.evaluate(() => !!sessionStorage.getItem(CONSULTATION_DEMO_STORAGE_KEY)));
    await goto(page, "customer.html");
    await page.locator("button[onclick='logoutFromCustomer()']").click();
    assert(await page.evaluate(() => !isLoggedIn() &&
        sessionStorage.getItem("legal_platform_demo_consultation_v43") === null));
}

async function verifyPrint(page) {
    const opened = page.waitForEvent("popup");
    await page.locator(".page.active button[onclick='downloadSavedMembershipForm()']").click();
    const print = await opened;
    await print.locator("body").waitFor();
    const body = await print.locator("body").innerText();
    assert.match(body, /وکیل آزمایشی/);
    assert.match(body, /TEST-4201/);
    assert.match(body, /دانشگاه آزمایشی/);
    assert.match(body, /تأیید آزمایشی شده/);
    assert.equal(await print.locator("html").getAttribute("dir"), "rtl");
    await print.emulateMedia({media:"print"});
    const fits = await print.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll("td")].every(cell => cell.scrollWidth <= cell.clientWidth + 1));
    assert(fits, "Print data overflows the printable layout");

    const bytes = await print.pdf({format: "A4", preferCSSPageSize: true});
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
    const task = pdfjs.getDocument({data: new Uint8Array(bytes), useSystemFonts: false});
    try {
        const document = await task.promise;
        const text = [];
        for (let n = 1; n <= document.numPages; n++) {
            const pdfPage = await document.getPage(n);
            const viewport = pdfPage.getViewport({ scale: 1 });
            assert(Math.abs(viewport.width - 595) < 3 && Math.abs(viewport.height - 842) < 3);
            const content = await pdfPage.getTextContent();
            text.push(...content.items.map(item => item.str || ""));
        }
        const extracted = text.join(" ").replace(/[\u200e\u200f\u202a-\u202e]/g, "");
        assert.match(extracted, /TEST-4201/);
        // Chromium may store RTL glyphs in visual order and use Arabic presentation forms.
        const persian = extracted.normalize("NFKC").replace(/\s/g, "");
        assert(/آزمایشی|یشیامآز|یشیامزآ/.test(persian), "Expected Persian sample text in rendered PDF");
        console.log("PASS rendered PDF, readable Persian text and license ID, A4 pages: " + document.numPages);
    } finally { await task.destroy(); await print.close(); }
}

async function lawyerJourney(page) {
    await goto(page, "lawyer-auth.html");
    const submitted = await page.evaluate(() => {
        const field = id => document.getElementById(id);
        const fill = values => Object.entries(values).forEach(([id,value]) => { field(id).value = value; });
        startLawyerRegistration();
        fill({lawyerName:"وکیل آزمایشی",nationalCode:"0000000000",lawyerPhone:"09000000000"});
        nextLawyerStep(1);
        fill({licenseNumber:"TEST-4201",licenseAuthority:"bar",workCity:"تهران",
              hasInternship:"no",firstIssueDate:"1402/01/01",expiryDate:"1410/01/01",
              degree:"master",university:"دانشگاه آزمایشی",studyField:"حقوق",
              caseCount:"150",disciplinaryHistory:"no",resume:"رزومه فرضی برای آزمون",activityArea:"province"});
        updateLicenseAuthority();
        field("authorityBranch").selectedIndex = 1;
        field("workProvince").selectedIndex = 1;
        field("neverRenewed").checked = true;
        document.querySelector('input[name="lawyerSpecialty"]').checked = true;
        nextLawyerStep(2);
        document.querySelector('input[name="lawyerService"]').checked = true;
        nextLawyerStep(3);
        for (const type of ["license","identity","degree","video"]) simulateDocument(type);
        nextLawyerStep(4);
        field("acceptMembershipForm").checked = true;
        updateMembershipConfirmation();
        field("confirmInformation").checked = true;
        field("acceptLawyerRules").checked = true;
        submitLawyerApplication();
        return getSavedLawyerApplication()?.licenseNumber;
    });
    assert.equal(submitted, "TEST-4201");
    await verifyPrint(page);
    assert(await page.evaluate(() => {
        document.getElementById("lawyerLoginPhone").value = "09000000000";
        loginLawyer();
        document.getElementById("lawyerOTPCode").value = "123456";
        verifyLawyerOTP();
        const application = getSavedLawyerApplication();
        const threshold = getBlueTickConfig().minimumCaseCount;
        const fixture = {...application, expiryDate:"2099-01-01",
            professionalExperience:{valid:true,totalMonths:120,verified:true}};
        return getLawyerSession()?.role === "lawyer" && threshold === 150 &&
            !evaluateBlueTick({...fixture,caseCount:149}).eligible &&
            evaluateBlueTick({...fixture,caseCount:150}).eligible &&
            !evaluateBlueTick({...fixture,caseCount:150}).awarded;
    }));
    await goto(page, "lawyer.html");
    await page.locator('#dashboardBottomNav [data-page="account"]').click();
    assert(await page.locator("#dashboardAccount").isVisible());
}

async function calendarJourney(page) {
    await page.clock.install({time:new Date("2027-01-05T08:00:00Z")});
    await goto(page, "lawyer-auth.html");
    await page.evaluate(() => { startLawyerRegistration(); showLawyerStep(2); });
    for (const id of ["firstIssueDate", "expiryDate"]) {
        await page.locator("#" + id).click();
        const panel = page.locator(".pdp-panel");
        assert(await panel.isVisible());
        await panel.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
        const bounds = await panel.boundingBox();
        const viewport = page.viewportSize();
        assert(bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= viewport.width + 1 &&
            bounds.y + bounds.height <= viewport.height + 1, "Calendar is clipped");
        const boundsForDays = await panel.locator(".pdp-day").evaluateAll(days => ({
            today: days.findIndex(day => day.classList.contains("pdp-today")),
            disabled: days.map(day => day.disabled)
        }));
        const {today, disabled} = boundsForDays;
        assert(today > 0 && today < disabled.length - 1 && !disabled[today]);
        assert.equal(disabled[today + (id === "firstIssueDate" ? 1 : -1)], true);
        await panel.locator(".pdp-today").click();
        assert.match(await page.locator("#" + id).inputValue(), /[۰-۹0-9]/);
    }
}

async function checkedContext(browser, options, scenario, servingBaseline = () => false) {
    const context = await browser.newContext(options);
    const errors = [];
    track(context, errors, servingBaseline);
    try {
        const page = await context.newPage();
        await scenario(page);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
}

function runExisting(name) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["tests/" + name], { cwd: root, stdio: "inherit" });
        child.once("error", reject);
        child.once("exit", code => code === 0 ? resolve() : reject(new Error(name + " failed: " + code)));
    });
}

async function main() {
    const server = await startServer();
    try {
        const tracked = execFileSync("git", ["ls-files", "-z"], {cwd: root, encoding:"utf8"}).split("\0");
        const excluded = tracked.filter(file => file && !published.has(file));
        for (const file of excluded) {
            assert.equal((await fetch(base + file)).status, 404, file);
        }
        console.log("PASS " + excluded.length + " excluded files return HTTP 404");
        server.trackFailures();

        const browser = await chromium.launch({executablePath});
        try {
            await require("./lawyer-debug-browser.cjs").run(browser);
            await require("./consultation-resilience-browser.cjs").run(browser);
            await require("./consultation-temporal-browser.cjs").run(browser);
            await checkedContext(browser, {}, navigation);
            await checkedContext(browser, {}, customerJourney);
            await checkedContext(browser, {}, lawyerJourney);
            await checkedContext(browser, {viewport:{width:390,height:844},isMobile:true,hasTouch:true}, calendarJourney);
            await checkedContext(browser, {viewport:{width:1280,height:800}}, calendarJourney);
            await checkedContext(browser, {}, async page => {
                server.source("baseline");
                await goto(page, "consultation.html");
                await goto(page, "lawyer-auth.html");
                assert(await page.locator("#platformDebugPanel").isVisible());
                await page.goto("about:blank");
                server.source("artifact");
                await goto(page, "consultation.html");
                assert(await page.evaluate(() => consultationPage.getSnapshot().demoMode &&
                    !PLATFORM_CONFIG.features.realPayments && !PLATFORM_CONFIG.features.realDocumentUpload &&
                    !PLATFORM_CONFIG.features.realLegalServices));
                await goto(page, "lawyer-auth.html");
                assert(await page.evaluate(() => typeof printMembershipPDF === "function" &&
                    typeof window.PersianDatepicker.initialize === "function"));
                assert.equal(await page.locator("#platformDebugPanel").count(), 0);
                assert(await page.locator("#moduleError").isHidden());
                assert(server.revalidated() > 0, "No warm CSS or JavaScript cache revalidation was observed");
                console.log("PASS baseline-warmed cache revalidated " + server.revalidated() + " resources");
            }, server.servingBaseline);
        } finally { await browser.close(); }

        for (const script of ["consultation-v4.3-browser.cjs", "consultation-v4.3.1-browser.cjs",
            "lawyer-dashboard-config-browser.cjs"]) await runExisting(script);
        assert.deepEqual(server.failedRequests, []);
        console.log("PASS all six pages and checked dynamic dependencies on /legal-platform/");
    } finally { await server.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
