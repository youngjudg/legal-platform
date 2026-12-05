"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function main() {
    const browser = await chromium.launch({
        executablePath: process.env.QUALITY_CHROMIUM_PATH
    });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        const url = "http://127.0.0.1:8080/legal-platform/lawyer.html";
        await page.goto(url);

        await page.evaluate(() => {
            const today = getLicenseToday();
            const firstIssueDate = "2010-01-01";
            const license = createLawyerLicenseRecord({
                firstIssueDate, currentIssueDate: today, expiryDate: "2099-01-01"
            });
            Object.assign(license, { status: "valid", verified: true });
            const inquiry = createLawyerInquiryRecord();
            registerLawyerInquiry(inquiry, {
                inquiryDate: today, result: "valid", source: "TEST",
                reviewer: "TEST", adminConfirmed: true
            }, today);
            const trackingCode = "LAW-TEST-DASHBOARD";
            sessionStorage.setItem(DASHBOARD_APPLICATION_KEY, JSON.stringify({
                demo: true, phone: "09000000000", nationalCode: "0000000000",
                licenseNumber: "TEST-42", trackingCode, firstIssueDate,
                firstIssueDateVerified: true, inactivePeriodsVerified: true, hasInternship: false,
                degree: "master", caseCount: 150, disciplinaryHistory: "no",
                license, inquiry, licenseChange: createLicenseChangeRecord(),
                verification: { status: "approved", professionalVerified: true, blueTickAwarded: true }
            }));
            sessionStorage.setItem(DASHBOARD_SESSION_KEY, JSON.stringify({
                role: "lawyer", demo: true, trackingCode, expiresAt: Date.now() + 60000
            }));
        });

        await page.reload();
        await page.locator("#dashboardBlueTick").waitFor({ state: "visible", timeout: 5000 });

        const expiry = page.locator("#dashboardLicenseExpiry");
        const validExpiry = await expiry.textContent();
        assert.notEqual(validExpiry, "تعیین نشده");

        for (const [label, replacement] of [
            ["missing", ""], ["renamed", "approvalRequired: true,"],
            ["invalid", 'requireAdminApproval: "true",']
        ]) {
            const matcher = /\/js\/config\.js\?/;
            await page.route(matcher, async route => {
                const response = await route.fetch();
                const source = await response.text();
                assert.match(source, /requireAdminApproval: true,/);
                await route.fulfill({ response, body: source.replace("requireAdminApproval: true,", replacement) });
            });
            await page.reload();
            assert.equal(await page.evaluate(() => getDashboardReports().blue.awarded), false, label);
            assert.equal(await page.locator("#dashboardBlueTick").isVisible(), false, label);
            assert.equal(await expiry.textContent(), validExpiry);
            await page.locator('#dashboardBottomNav [data-page="account"]').click();
            assert.equal(await page.locator("#dashboardAccount").isVisible(), true, label);
            await page.locator('#dashboardBottomNav [data-page="home"]').click();
            assert.deepEqual(errors, [], label);
            await page.unroute(matcher);
            console.log("PASS dashboard with " + label + " management approval configuration");
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
