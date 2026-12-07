"use strict";

// Lawyer Inquiry Quality Tests
// Version 4.3

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const context = vm.createContext({
    console,
    Intl,
    Date,
    Math
});

function load(file) {
    const source = fs.readFileSync(
        path.join(root, file),
        "utf8"
    );

    vm.runInContext(source, context, {
        filename: file
    });
}

load("js/lawyer-license.js");
load("js/lawyer-inquiry.js");

vm.runInContext(`
    var PLATFORM_CONFIG = {
        licenseInquiry: {
            periodicInquiryEnabled: true,
            periodicIntervalMonths: 3,
            warningBeforeDueDays: 7,
            gracePeriodDays: 7,
            blockNewRequestsAfterGrace: true
        }
    };

    function resetSettings() {
        PLATFORM_CONFIG.licenseInquiry = {
            periodicInquiryEnabled: true,
            periodicIntervalMonths: 3,
            warningBeforeDueDays: 7,
            gracePeriodDays: 7,
            blockNewRequestsAfterGrace: true
        };
    }

    function makeLicense() {
        return {
            firstIssueDate: "2018-01-01",
            currentIssueDate: "2026-01-01",
            expiryDate: "2027-01-01",
            status: "valid",
            verified: true,
            demo: true
        };
    }

    function addResult(record, date, result, source) {
        return registerLawyerInquiry(
            record,
            {
                inquiryDate: date,
                result,
                source,
                reviewer: source + "-reviewer",
                adminConfirmed: true
            },
            "2026-12-10"
        );
    }

    function makeInquiry() {
        const record = createLawyerInquiryRecord();

        addResult(
            record,
            "2026-09-01",
            "valid",
            "NEW"
        );

        return record;
    }
`, context);

let passed = 0;
let failed = 0;

function test(name, code) {
    try {
        vm.runInContext(
            "resetSettings();",
            context
        );

        const result = vm.runInContext(
            code,
            context
        );

        assert.equal(result, true);

        passed++;
        console.log("PASS: " + name);

    } catch (error) {
        failed++;
        console.error(
            "FAIL: " + name,
            error.message
        );
    }
}

test("01 - Due date acceptance", `
    (() => {
        return canAcceptRequestsByInquiry(
            makeInquiry(),
            makeLicense(),
            "2026-12-01"
        );
    })()
`);

test("02 - Seventh grace day acceptance", `
    (() => {
        return canAcceptRequestsByInquiry(
            makeInquiry(),
            makeLicense(),
            "2026-12-08"
        );
    })()
`);

test("03 - Eighth day restriction", `
    (() => {
        return !canAcceptRequestsByInquiry(
            makeInquiry(),
            makeLicense(),
            "2026-12-09"
        );
    })()
`);

test("04 - Central grace period setting", `
    (() => {
        PLATFORM_CONFIG.licenseInquiry
            .gracePeriodDays = 3;

        const record = makeInquiry();
        const license = makeLicense();

        return (
            canAcceptRequestsByInquiry(
                record,
                license,
                "2026-12-04"
            ) &&
            !canAcceptRequestsByInquiry(
                record,
                license,
                "2026-12-05"
            )
        );
    })()
`);

test("05 - Central blocking setting", `
    (() => {
        PLATFORM_CONFIG.licenseInquiry
            .blockNewRequestsAfterGrace = false;

        const record = makeInquiry();

        return (
            getLawyerInquiryStatus(
                record,
                "2026-12-09"
            ) === "overdue" &&
            canAcceptRequestsByInquiry(
                record,
                makeLicense(),
                "2026-12-09"
            )
        );
    })()
`);

test("06 - Older inquiry protection", `
    (() => {
        const record = makeInquiry();

        addResult(
            record,
            "2026-08-01",
            "suspended",
            "OLD"
        );

        return (
            record.lastResult === "valid" &&
            record.lastSource === "NEW" &&
            record.lastReviewer === "NEW-reviewer" &&
            record.lastSuccessfulInquiryDate
                === "2026-09-01" &&
            record.nextInquiryDate
                === "2026-12-01"
        );
    })()
`);

test("07 - Unsuccessful inquiry protection", `
    (() => {
        const record = makeInquiry();

        addResult(
            record,
            "2026-10-01",
            "unavailable",
            "FAILED"
        );

        addResult(
            record,
            "2026-11-01",
            "inconclusive",
            "UNCERTAIN"
        );

        return (
            record.lastResult === "valid" &&
            record.lastSource === "NEW" &&
            record.lastReviewer === "NEW-reviewer" &&
            record.lastSuccessfulInquiryDate
                === "2026-09-01"
        );
    })()
`);

test("08 - Complete inquiry history", `
    (() => {
        const record = makeInquiry();

        addResult(
            record,
            "2026-08-01",
            "valid",
            "OLD"
        );

        addResult(
            record,
            "2026-10-01",
            "unavailable",
            "FAILED"
        );

        return (
            record.history.length === 3 &&
            record.history[0].source === "NEW" &&
            record.history[1].source === "OLD" &&
            record.history[2].source === "FAILED"
        );
    })()
`);

test("09 - License expiry during grace", `
    (() => {
        const license = makeLicense();

        license.expiryDate = "2026-12-03";

        return !canAcceptRequestsByInquiry(
            makeInquiry(),
            license,
            "2026-12-04"
        );
    })()
`);

test("10 - Immediate professional restriction", `
    (() => {
        const record = makeInquiry();

        PLATFORM_CONFIG.licenseInquiry
            .blockNewRequestsAfterGrace = false;

        const statuses = [
            "expired",
            "suspended",
            "revoked",
            "deposited",
            "prohibited",
            "restricted"
        ];

        return statuses.every(status => {
            const license = makeLicense();

            license.status = status;

            return !canAcceptRequestsByInquiry(
                record,
                license,
                "2026-12-04"
            );
        });
    })()
`);

test("11 - Missing valid inquiry", `
    (() => {
        const record = createLawyerInquiryRecord();

        addResult(
            record,
            "2026-09-01",
            "unavailable",
            "FAILED"
        );

        return (
            getLawyerInquiryStatus(
                record,
                "2026-12-01"
            ) === "required" &&
            !canAcceptRequestsByInquiry(
                record,
                makeLicense(),
                "2026-12-01"
            )
        );
    })()
`);

test("12 - Inquiry report consistency", `
    (() => {
        const record = makeInquiry();

        addResult(
            record,
            "2026-08-01",
            "suspended",
            "OLD"
        );

        addResult(
            record,
            "2026-10-01",
            "unavailable",
            "FAILED"
        );

        const report = getLawyerInquiryReport(
            record,
            makeLicense(),
            "2026-12-04"
        );

        return (
            report.status === "grace" &&
            report.lastResult === "valid" &&
            report.lastSource === "NEW" &&
            report.lastReviewer === "NEW-reviewer" &&
            report.lastInquiryDate === "2026-09-01" &&
            report.nextInquiryDate === "2026-12-01" &&
            report.graceEndDate === "2026-12-08" &&
            report.inquiryConditionSatisfied === true
        );
    })()
`);

test("13 - Latest blocking inquiry", `
    (() => {
        const record = makeInquiry();

        addResult(
            record,
            "2026-10-01",
            "suspended",
            "BLOCKED"
        );

        PLATFORM_CONFIG.licenseInquiry
            .blockNewRequestsAfterGrace = false;

        return (
            getLawyerInquiryStatus(
                record,
                "2026-12-04"
            ) === "blocked" &&
            !canAcceptRequestsByInquiry(
                record,
                makeLicense(),
                "2026-12-04"
            )
        );
    })()
`);

console.log("============================");
console.log("Inquiry Quality Check V4.3");
console.log("Passed: " + passed);
console.log("Failed: " + failed);
console.log("Total: " + (passed + failed));
console.log("============================");

if (failed > 0) {
    process.exitCode = 1;
}

// END lawyer-inquiry.test.cjs V4.3


vm.runInContext(`
    resetSettings();
    PLATFORM_CONFIG.licenseInquiry.periodicInquiryEnabled = false;
    const disabledRecord = addResult(createLawyerInquiryRecord(), "2026-09-01", "valid", "TEST");
    const disabledReport = getLawyerInquiryReport(disabledRecord, makeLicense(), "2026-12-10");
    if (disabledRecord.nextInquiryDate !== null || disabledReport.nextInquiryDate !== null ||
        disabledReport.status !== "current" || !disabledReport.inquiryConditionSatisfied ||
        getLawyerInquiryStatus(createLawyerInquiryRecord(), "2026-12-10") !== "required" ||
        getLawyerInquiryStatus(addResult(createLawyerInquiryRecord(), "2026-09-01", "revoked", "TEST"),
            "2026-12-10") !== "blocked") {
        throw new Error("Disabled periodic inquiry must preserve initial and blocking inquiry checks");
    }
`, context);
